/**
 * Capabilities on Node: read a clone at one commit, from git objects.
 * A scan preparing a capability file can include pending plugin enrollments;
 * its evidence still comes from the selected commit. `readRepositoryCapabilities`
 * takes the repository's own committed file first;
 * `writeCapabilityFile` writes it; `buildCapabilityMap` goes through many
 * clones and answers one map. Reading runs git ls-tree, git show and git
 * rev-parse only. Writing touches the one file and commits nothing.
 */

import { execFile } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readdirSync, mkdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';
import type { CapabilityFacet, CapabilityStage } from '@medicine-wheel/capabilities';
import { parseGithubRemote, repositoryNodeId } from '../ids';
import type { MappingIssue } from '../types';
import {
  CAPABILITY_KINDS,
  CODE_READERS,
  capabilityAddress,
  capabilityId,
  capabilityRows,
  holdsUnsafeCharacter,
  kindOf,
  mergeCapabilityRows,
  packageFolder,
  packageManifests,
  parsePackageJson,
  parseSkillFrontMatter,
  shipsFile,
  skillFiles,
  unreadPackageManifests,
  workspaceGlobs,
  type Artefact,
  type CapabilityKind,
} from '../capability-scan';
import { consumesEdges, type ConsumesEdge, type PackageReading } from '../capability-impact';
import {
  CAPABILITY_FILE,
  CapabilityInputError,
  appManifestIn,
  appManifestOf,
  builtElsewhere,
  CapabilityNameSchema,
  commandCliName,
  commandFileIn,
  PackageFolderSchema,
  REPOSITORY_NAME,
  capabilityFileFacets,
  capabilityFileRows,
  mergeCapabilityFile,
  parseCapabilityFile,
  renderCapabilityFile,
  stateCapabilityRow,
  stagedWithoutCode,
  type CapabilityFileMerge,
  type CapabilityFileRow,
} from '../capability-file';
import { pluginManifestCandidates, pluginManifestOf, readPluginManifest, scanPlugins } from './plugin-capabilities';

const run = promisify(execFile);

async function git(clone: string, args: string[]): Promise<string | undefined> {
  try {
    const { stdout } = await run('git', ['-C', clone, ...args], { maxBuffer: 256 * 1024 * 1024 });
    return stdout;
  } catch {
    return undefined;
  }
}

/** `owner/name` from any remote URL: GitHub's forms first, else the last two path segments. */
function remoteRepository(url: string): { owner: string; name: string } | undefined {
  const github = parseGithubRemote(url);
  if (github) return github;
  const m = /([A-Za-z0-9][A-Za-z0-9._-]*)\/([A-Za-z0-9][A-Za-z0-9._-]*?)(?:\.git)?\/?$/.exec(url.trim());
  return m && m[1] && m[2] ? { owner: m[1], name: m[2] } : undefined;
}

export interface ScanOptions {
  /** the ref to read; default the remote's default branch (`origin/HEAD`), else HEAD */
  ref?: string;
  /** `owner/name` or `repository:owner/name`; default from the `origin` remote */
  repository?: string;
  /** For preparing the working file: use its plugin and command enrollments and its declared package folders, with committed evidence. */
  includeWorkingPluginEnrollments?: boolean;
  /** The package folders to read beside the workspace's, instead of the ones the capability file's header declares. */
  packageFolders?: readonly string[];
  observedBy: string;
  now?: Date;
}

export interface ScanResult {
  repository: string;
  ref: string;
  commit: string;
  capabilities: CapabilityFacet[];
  /** each package's version, the ranges it declares and the commands it ships, all of them */
  packages: PackageReading[];
  /** the rows this commit's files make, as the repository's own file would hold them */
  fileRows: CapabilityFileRow[];
  /** the package folders read beside the workspace's: the header's, or the ones given */
  packageFolders: string[];
  /** what could not be read: a package.json that is not JSON, a name no id can be made from */
  issues: MappingIssue[];
}

export async function scanRepository(clone: string, options: ScanOptions): Promise<ScanResult> {
  if ((await git(clone, ['rev-parse', '--git-dir'])) === undefined) throw new Error(`not a git clone: ${clone}`);
  const ref = options.ref ?? ((await git(clone, ['rev-parse', '--verify', '-q', 'origin/HEAD'])) ? 'origin/HEAD' : 'HEAD');
  const commit = (await git(clone, ['rev-parse', '--verify', `${ref}^{commit}`]))?.trim();
  if (!commit) throw new Error(`${clone}: no commit at ${ref}`);

  let repository = options.repository
    ? options.repository.startsWith('repository:')
      ? options.repository
      : `repository:${options.repository}`
    : undefined;
  if (!repository) {
    const remote = remoteRepository((await git(clone, ['remote', 'get-url', 'origin']))?.trim() ?? '');
    if (!remote) throw new Error(`${clone}: no origin remote to name it by; pass --repository owner/name`);
    repository = repositoryNodeId(remote.owner, remote.name);
  }

  // -z: a path with a character git would quote (é, a space, a tab) is read as it is.
  const files = ((await git(clone, ['ls-tree', '-r', '-z', '--name-only', commit])) ?? '').split('\0').filter(Boolean);
  const show = (file: string) => git(clone, ['show', `${commit}:${file}`]);
  // The repository's own file: the committed one, and for a scan that prepares the working file, the working one.
  const committedFile = files.includes(CAPABILITY_FILE) ? parseCapabilityFile((await show(CAPABILITY_FILE)) ?? '') : undefined;
  const workingFile = options.includeWorkingPluginEnrollments ? readWorkingFile(path.join(await workingRoot(clone), CAPABILITY_FILE)) : undefined;
  const enrolled = workingFile ?? committedFile;
  const packageFolders = [...new Set(options.packageFolders ?? enrolled?.header?.packages ?? [])];
  const badFolder = packageFolders.find((folder) => !PackageFolderSchema.safeParse(folder).success);
  if (badFolder !== undefined) throw new CapabilityInputError(`${JSON.stringify(badFolder)} is not a package folder: write dir, or dir/* for each folder under it (nothing was written)`);
  const globs = workspaceGlobs(await show('package.json'), files.includes('pnpm-workspace.yaml') ? await show('pnpm-workspace.yaml') : undefined, packageFolders);

  const artefacts: Artefact[] = [];
  const packages: PackageReading[] = [];
  const issues: MappingIssue[] = [];
  const manifests = packageManifests(globs, files);
  // A declared folder that holds no package.json is said: a misspelled folder would otherwise read as nothing.
  for (const folder of packageFolders) {
    if (!packageManifests([folder], files).length) issues.push({ severity: 'warning', file: CAPABILITY_FILE, message: `the declared package folder ${folder} holds no package.json in this commit` });
  }
  /** Each published package read: its folder, and what its `files` list ships. */
  const shipping: { folder: string; name: string; files?: string[] }[] = [];
  for (const manifest of manifests) {
    const text = (await show(manifest)) ?? '';
    try {
      JSON.parse(text);
    } catch (error) {
      issues.push({ severity: 'error', file: manifest, message: `not JSON, so its package and commands are not read: ${(error as Error).message}` });
      continue;
    }
    const pkg = parsePackageJson(text);
    if (!pkg.name) continue;
    // A private package is read for what consumes what, and not listed as something the repository provides.
    packages.push({
      capability: capabilityId('package', pkg.name),
      name: pkg.name,
      ...(pkg.version ? { version: pkg.version } : {}),
      repository,
      path: manifest,
      commit: commit.slice(0, 12),
      dependsOn: pkg.dependsOn,
      ...(pkg.bins.length ? { bins: pkg.bins } : {}),
      ...(pkg.private ? { private: true } : {}),
    });
    if (pkg.private) continue;
    shipping.push({ folder: packageFolder(manifest), name: pkg.name, ...(pkg.files ? { files: pkg.files } : {}) });
    artefacts.push({ kind: 'package', name: pkg.name, ...(pkg.description ? { description: pkg.description } : {}), path: manifest });
    for (const bin of pkg.bins) {
      artefacts.push({ kind: 'cli', name: bin, description: `The ${bin} command, shipped by ${pkg.name}.`, path: manifest, package: pkg.name });
    }
  }
  // A SKILL.md inside a package's folder that the package's `files` ship is that package's skill: innermost package first.
  const innermostFirst = [...shipping].sort((a, b) => b.folder.length - a.folder.length);
  for (const file of skillFiles(files)) {
    const front = parseSkillFrontMatter((await show(file)) ?? '');
    const name = front.name ?? file.split('/').slice(-2, -1)[0];
    if (!name) continue;
    const shippedBy = innermostFirst.find((p) => (p.folder === '' ? shipsFile(p.files, file) : file.startsWith(`${p.folder}/`) && shipsFile(p.files, file.slice(p.folder.length + 1))));
    artefacts.push({ kind: 'skill', name, ...(front.description ? { description: front.description } : {}), path: file, ...(shippedBy ? { package: shippedBy.name } : {}) });
  }
  // Capabilities defined in code, each by the reader written for its repository's file.
  for (const reader of CODE_READERS) {
    if (reader.repository.toLowerCase() !== repository.toLowerCase() || !files.includes(reader.path)) continue;
    artefacts.push(...reader.read((await show(reader.path)) ?? ''));
  }
  // Applications, from the folders the repository's own file names: never guessed.
  const committed = committedFile?.rows ?? [];
  for (const row of committed) {
    const manifest = appManifestOf(row);
    if (!manifest || !files.includes(manifest)) continue;
    const pkg = parsePackageJson((await show(manifest)) ?? '');
    if (pkg.name !== row.name) {
      issues.push({ severity: 'warning', file: manifest, message: `names ${JSON.stringify(pkg.name ?? '')}, not the app ${JSON.stringify(row.name)} the capability file names here` });
      continue;
    }
    artefacts.push({ kind: 'app', name: row.name, ...(pkg.description ? { description: pkg.description } : {}), path: manifest });
  }
  const pluginRows = options.includeWorkingPluginEnrollments ? workingFile?.rows ?? [] : committed;
  await scanPlugins(repository, pluginRows, new Set(files), show, artefacts, issues);

  // The commands of a CLI, from the rows that enroll them: each names the file that defines it, and its CLI is one this commit ships.
  for (const row of pluginRows) {
    const owner = row.kind === 'command' && row.cli ? commandCliName(row.name) : undefined;
    if (!owner) continue;
    const file = row.grounding.map((g) => commandFileIn(g)).find((g): g is string => g !== undefined && files.includes(g));
    const cli = artefacts.find((a) => a.kind === 'cli' && a.name === owner);
    if (!file || !cli) {
      // A command still being built, or one written down before its code, is the file's to say; any other is reported.
      if (!stagedWithoutCode(row) && !builtElsewhere(row)) {
        issues.push({ severity: 'warning', file: CAPABILITY_FILE, message: !cli ? `command/${row.name}: this commit ships no ${owner} command line, so it is not read` : `command/${row.name}: the file that defines it (${row.grounding.join(', ')}) is not in this commit, so it is not read` });
      }
      continue;
    }
    if (artefacts.some((a) => a.kind === 'command' && a.name === row.name)) {
      issues.push({ severity: 'warning', file, message: `command/${row.name} is already a plugin's command: the CLI's is not read` });
      continue;
    }
    const address = capabilityAddress(repository, 'command', row.name);
    artefacts.push({ kind: 'command', name: row.name, path: file, cli: capabilityAddress(repository, 'cli', owner) });
    cli.commands = [...new Set([...(cli.commands ?? []), address])].sort();
  }

  // A package.json nobody declared names a package this scan did not read: said, with the declaration that reads it.
  // Said to whoever prepares the file (capabilities scan), not to every reader of the repository.
  const readManifests = [
    ...manifests,
    ...committed.map((row) => appManifestOf(row)).filter((m): m is string => m !== undefined),
    ...pluginRows.filter((row) => row.kind === 'plugin').map((row) => pluginManifestOf(row.grounding)).filter((m): m is string => m !== undefined),
  ];
  const unread = options.includeWorkingPluginEnrollments ? unreadPackageManifests(files, readManifests) : [];
  const published: { folder: string; name: string }[] = [];
  for (const manifest of unread.slice(0, UNREAD_MANIFESTS_OPENED)) {
    const pkg = parsePackageJson((await show(manifest)) ?? '');
    if (pkg.name && !pkg.private) published.push({ folder: packageFolder(manifest), name: pkg.name });
  }
  if (published.length) {
    const shown = published.slice(0, 5).map((p) => `${p.name} in ${p.folder}`).join(', ');
    const more = published.length > 5 ? `, and ${published.length - 5} more` : '';
    const unopened = unread.length > UNREAD_MANIFESTS_OPENED ? ` (${unread.length - UNREAD_MANIFESTS_OPENED} more package.json files were not opened)` : '';
    issues.push({
      severity: 'warning',
      file: CAPABILITY_FILE,
      message: `${published.length} package.json file${published.length === 1 ? ' names a package' : 's name packages'} this scan did not read (${shown}${more})${unopened}: no workspace declares ${published.length === 1 ? 'its folder' : 'their folders'}. To read ${published.length === 1 ? 'it' : 'them'}: capabilities scan --write --package-folders ${[...packageFolders, ...published.map((p) => p.folder)].join(',')}`,
    });
  }

  // A name no id can be made from, or a name, a path or a shipping package carrying control characters, is reported and not read.
  const readable = artefacts.filter((a) => {
    const named = CapabilityNameSchema.safeParse(a.name);
    const shipper = a.package === undefined ? undefined : CapabilityNameSchema.safeParse(a.package);
    const why = !named.success
      ? named.error.issues[0]?.message
      : holdsUnsafeCharacter(a.path)
        ? 'its path holds a control character'
        : shipper && !shipper.success
          ? `the package that ships it: ${shipper.error.issues[0]?.message}`
          : undefined;
    if (why) issues.push({ severity: 'warning', file: JSON.stringify(a.path).slice(1, -1), message: `${a.kind} name ${JSON.stringify(a.name)} is not read: ${why}` });
    return why === undefined;
  });
  const observedAt = (options.now ?? new Date()).toISOString();
  return {
    repository,
    ref,
    commit,
    capabilities: capabilityRows(readable, { repository, commit, observedBy: options.observedBy, observedAt }),
    packages,
    fileRows: capabilityFileRows(readable, { repository, statedAt: observedAt }),
    packageFolders,
    issues,
  };
}

/** How many undeclared package.json files a scan opens to see whether each names a published package. */
const UNREAD_MANIFESTS_OPENED = 64;

/** A provided capability serves a platform capability (`capability:<slug>`), said by a person in the repository's file. */
export interface RealizesEdge {
  /** the provided capability's id, `capability:<kind>-<slug>` */
  from: string;
  /** the platform capability, `capability:<slug>` */
  to: string;
  type: 'realizes';
  repository: string;
  statedBy: string;
  statedAt: string;
}

export interface RepositoryCapabilities extends ScanResult {
  /** what the file says each capability serves; none when the repository holds no file */
  realizes: RealizesEdge[];
  /** `file` when the commit holds the repository's own file, `scan` when only its files were read */
  source: 'file' | 'scan';
  issues: MappingIssue[];
  /** with a file: how it differs from what the commit's files say */
  drift?: Pick<CapabilityFileMerge, 'added' | 'removed' | 'changed' | 'keptByPerson'>;
}

/** Move only locally scoped capability references when reading or adopting a fork. */
function withRepositoryAddress(row: CapabilityFileRow, from: string, to: string): CapabilityFileRow {
  const prefix = `miadi-capability://${from.replace(/^repository:/, '')}/`;
  const next = `miadi-capability://${to.replace(/^repository:/, '')}/`;
  const rewrite = (ref: string) => ref.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase()
    ? next + ref.slice(prefix.length)
    : ref;
  return {
    ...row,
    address: capabilityAddress(to, row.kind, row.name),
    ...(row.components ? { components: row.components.map(rewrite) } : {}),
    ...(row.declaredComponents ? { declaredComponents: row.declaredComponents.map(rewrite) } : {}),
    ...(row.plugin ? { plugin: rewrite(row.plugin) } : {}),
    ...(row.cli ? { cli: rewrite(row.cli) } : {}),
    ...(row.commands ? { commands: row.commands.map(rewrite) } : {}),
    ...(row.consumers ? { consumers: row.consumers.map((c) => ({ ...c, consumer: rewrite(c.consumer) })) } : {}),
  };
}

/**
 * What a repository provides at one commit: its own file when the commit
 * holds one, merged with what the commit's files say by the rule a rescan
 * uses, so a file behind its repository still answers every capability.
 * Versions and ranges always come from the commit's package.json files.
 */
export async function readRepositoryCapabilities(clone: string, options: ScanOptions): Promise<RepositoryCapabilities> {
  const scan = await scanRepository(clone, options);
  const text = await git(clone, ['show', `${scan.commit}:${CAPABILITY_FILE}`]);
  if (text === undefined) return { ...scan, source: 'scan', realizes: [] };
  const parsed = parseCapabilityFile(text);
  const from = parsed.header?.repository ?? scan.repository;
  const merge = mergeCapabilityFile(parsed.rows.map((row) => withRepositoryAddress(row, from, scan.repository)), scan.fileRows);
  const issues = [...scan.issues, ...parsed.issues];
  const named = `repository:${parsed.header?.repository ?? ''}`;
  if (parsed.header && named.toLowerCase() !== scan.repository.toLowerCase()) {
    issues.push({ severity: 'warning', file: CAPABILITY_FILE, message: `written for ${parsed.header.repository}; read here as ${scan.repository.replace(/^repository:/, '')}` });
  }
  // A row the commit does not provide is the file's claim, not the repository's: reported, never read as a capability.
  // Unless its stage says no code is expected: specified (not yet) or retired (no longer). It is read at that stage, under this repository's address.
  // Or its stage says it is being built somewhere else, and names the issue, the pull request or the branch.
  const grounded = merge.rows.filter((r) => {
    const found = scan.fileRows.some((s) => s.kind === r.kind && s.name === r.name);
    if (!found && (stagedWithoutCode(r) || builtElsewhere(r))) return true;
    if (!found) issues.push({ severity: 'warning', file: CAPABILITY_FILE, message: `${r.kind}/${r.name} is in the file but this commit provides no such ${r.kind}; it is not read` });
    return found;
  });
  return {
    ...scan,
    capabilities: capabilityFileFacets(grounded, { repository: scan.repository, commit: scan.commit }),
    realizes: grounded.flatMap((r) =>
      (r.realizes ?? []).map((x) => ({ from: capabilityId(r.kind, r.name), to: x.capability, type: 'realizes' as const, repository: scan.repository, statedBy: x.statedBy, statedAt: x.statedAt })),
    ),
    source: 'file',
    issues,
    drift: { added: merge.added, removed: merge.removed, changed: merge.changed, keptByPerson: merge.keptByPerson },
  };
}

async function workingRoot(clone: string): Promise<string> {
  const root = (await git(clone, ['rev-parse', '--show-toplevel']))?.trim();
  if (!root) throw new Error(`not a git working tree: ${clone}`);
  return root;
}

/** The working tree's file, read to be rewritten: anything this version does not know is an error, because the rewrite would lose it. */
function readWorkingFile(file: string): ReturnType<typeof parseCapabilityFile> | undefined {
  return existsSync(file) ? parseCapabilityFile(readFileSync(file, 'utf8'), { mode: 'write' }) : undefined;
}

export interface WriteCapabilityFileResult extends Pick<CapabilityFileMerge, 'added' | 'removed' | 'changed' | 'keptByPerson'> {
  file: string;
  text: string;
  /** the repository the file is written for: its header's when it has one, else the scan's */
  repository: string;
  /** the file would change (or does not exist yet) */
  differs: boolean;
  wrote: boolean;
  /** the repository's ignore rules match the file, so `git add` would leave it out */
  ignored: boolean;
}

/**
 * Bring the working tree's file up to what a scan found, keeping what a person
 * wrote. With `write: false` nothing is touched and `differs` says whether a
 * write would change it. Refuses a file with a bad line, because a line that
 * did not parse would not be written back.
 */
export async function writeCapabilityFile(
  clone: string,
  scan: ScanResult,
  options: { write: boolean; /** names the repository instead of the file's header */ repository?: string },
): Promise<WriteCapabilityFileResult> {
  const root = await workingRoot(clone);
  const file = path.join(root, CAPABILITY_FILE);
  const current = readWorkingFile(file);
  const bad = current?.issues.find((i) => i.severity === 'error');
  if (bad) throw new Error(`${CAPABILITY_FILE}${bad.line ? `:${bad.line}` : ''}: ${bad.message} (nothing was written)`);
  const unread = scan.issues.find((i) => i.severity === 'error');
  if (unread) throw new Error(`${unread.file}: ${unread.message}; its rows would be removed, so nothing was written`);
  // A fork, a mirror or a remote spelled in another case keeps the repository the file was written for.
  const named = options.repository?.replace(/^repository:/, '') ?? current?.header?.repository ?? scan.repository.replace(/^repository:/, '');
  if (!REPOSITORY_NAME.test(named)) throw new CapabilityInputError(`${JSON.stringify(named)} is not owner/name as an address names it (nothing was written)`);
  const scanned = scan.fileRows.map((row) => withRepositoryAddress(row, scan.repository, named));
  const existing = current?.rows.map((row) => withRepositoryAddress(row, current.header?.repository ?? named, named)) ?? [];
  const merge = mergeCapabilityFile(existing, scanned);
  const text = renderCapabilityFile(named, merge.rows, { packages: scan.packageFolders });
  // Never write a file the next reader refuses.
  const unreadable = parseCapabilityFile(text, { mode: 'write' }).issues.find((i) => i.severity === 'error');
  if (unreadable) throw new Error(`the file this scan would write is not readable at line ${unreadable.line}: ${unreadable.message} (nothing was written)`);
  const differs = !existsSync(file) || readFileSync(file, 'utf8') !== text;
  if (differs && options.write) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text, 'utf8');
  }
  const ignored = (await git(root, ['check-ignore', '-q', '--', CAPABILITY_FILE])) !== undefined;
  return { file, text, repository: named, differs, wrote: differs && options.write, ignored, added: merge.added, removed: merge.removed, changed: merge.changed, keptByPerson: merge.keptByPerson };
}

/** A person states or affirms one capability in the working tree's file. */
export async function stateCapability(
  clone: string,
  input: {
    kind: CapabilityKind;
    name: string;
    by: string;
    statement?: string;
    realizes?: string[];
    achieves?: string;
    stage?: CapabilityStage;
    stageGrounding?: string[];
    specifications?: string[];
    issues?: string[];
    /** For an app or plugin: its folder, whose manifest must name it. For a command of a CLI: the file that defines it. */
    path?: string;
    hosting?: { urls?: string[]; deployedBy: string; authoredIn?: string; change?: string; grounding: string[] };
    episodes?: string[];
    systems?: string[];
    components?: string[];
    /** What reads it: capability addresses or https:// URLs. */
    consumers?: string[];
    /** What those consumers read, at most 55 words. */
    reads?: string;
    now?: Date;
  },
): Promise<{ file: string; row: CapabilityFileRow }> {
  const root = await workingRoot(clone);
  const file = path.join(root, CAPABILITY_FILE);
  const current = readWorkingFile(file);
  if (!current) throw new Error(`${CAPABILITY_FILE} does not exist: run capabilities scan --write first`);
  const bad = current.issues.find((i) => i.severity === 'error');
  if (bad) throw new Error(`${CAPABILITY_FILE}${bad.line ? `:${bad.line}` : ''}: ${bad.message} (nothing was written)`);
  if (!current.header) throw new Error(`${CAPABILITY_FILE} has no header line (nothing was written)`);
  if (input.path !== undefined && input.kind === 'app') {
    // An app is named by the package.json in its folder: the folder a person names holds one with that name.
    const manifest = appManifestIn(input.path);
    const full = manifest ? path.join(root, manifest) : undefined;
    if (!full || !existsSync(full)) throw new CapabilityInputError(`${input.path} holds no package.json (nothing was written)`);
    const named = parsePackageJson(readFileSync(full, 'utf8')).name;
    if (named !== input.name) throw new CapabilityInputError(`${manifest} names ${JSON.stringify(named ?? '')}, not ${JSON.stringify(input.name)} (nothing was written)`);
  }
  if (input.path !== undefined && input.kind === 'command') {
    // A command is defined by a file the working tree holds: a person names it, and the scan confirms it at each commit.
    const named = commandFileIn(input.path);
    const full = named ? path.join(root, named) : undefined;
    if (!full || !lstatSync(full, { throwIfNoEntry: false })?.isFile()) throw new CapabilityInputError(`${input.path} is not a file in this repository (nothing was written)`);
  }
  let pluginManifest: string | undefined;
  if (input.kind === 'plugin' && input.path !== undefined) {
    for (const candidate of pluginManifestCandidates(input.path)) {
      const full = path.join(root, candidate);
      const info = lstatSync(full, { throwIfNoEntry: false });
      if (!info?.isFile() || realpathSync(full) !== full) continue;
      if (readPluginManifest(candidate, readFileSync(full, 'utf8'))?.name === input.name) {
        pluginManifest = candidate;
        break;
      }
    }
    if (pluginManifest === undefined) {
      throw new CapabilityInputError(`${input.path} holds no Claude or Pi plugin manifest naming ${JSON.stringify(input.name)} (nothing was written)`);
    }
  }
  const answer = stateCapabilityRow(current.rows, {
    kind: input.kind,
    name: input.name,
    by: input.by,
    at: (input.now ?? new Date()).toISOString(),
    ...(input.statement !== undefined ? { statement: input.statement } : {}),
    ...(input.realizes ? { realizes: input.realizes } : {}),
    ...(input.achieves !== undefined ? { achieves: input.achieves } : {}),
    ...(input.stage ? { stage: input.stage } : {}),
    ...(input.stageGrounding ? { stageGrounding: input.stageGrounding } : {}),
    ...(input.specifications ? { specifications: input.specifications } : {}),
    ...(input.issues ? { issues: input.issues } : {}),
    ...(input.path !== undefined ? { path: input.path } : {}),
    ...(pluginManifest ? { pluginManifest } : {}),
    ...(input.hosting ? { hosting: input.hosting } : {}),
    ...(input.episodes ? { episodes: input.episodes } : {}),
    ...(input.systems ? { systems: input.systems } : {}),
    ...(input.components ? { components: input.components } : {}),
    ...(input.consumers ? { consumers: input.consumers } : {}),
    ...(input.reads !== undefined ? { reads: input.reads } : {}),
    repository: current.header.repository,
  });
  if ('error' in answer) throw new CapabilityInputError(answer.error);
  const text = renderCapabilityFile(current.header.repository, answer.rows, { packages: current.header.packages });
  const unreadable = parseCapabilityFile(text, { mode: 'write' }).issues.find((i) => i.severity === 'error');
  if (unreadable) throw new CapabilityInputError(`line ${unreadable.line} would not be readable: ${unreadable.message} (nothing was written)`);
  writeFileSync(file, text, 'utf8');
  return { file, row: answer.rows.find((r) => r.kind === input.kind && r.name === input.name)! };
}

/**
 * The git clones under a folder: itself when it is one, else its children, or
 * `owner/name` two levels down. Hidden folders are skipped, a symlinked folder
 * is followed once, and a folder that cannot be read is skipped and said
 * through `onSkip`, so one locked folder never stops the others.
 */
export function findClones(root: string, options: { onSkip?: (dir: string, reason: string) => void } = {}): string[] {
  const isClone = (dir: string) => existsSync(path.join(dir, '.git'));
  if (isClone(root)) return [root];
  const seen = new Set<string>();
  const children = (dir: string): string[] => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch (error) {
      options.onSkip?.(dir, (error as Error).message);
      return [];
    }
    const out: string[] = [];
    for (const d of entries) {
      if (d.name.startsWith('.')) continue;
      const full = path.join(dir, d.name);
      let isDir = d.isDirectory();
      if (d.isSymbolicLink()) {
        try {
          isDir = statSync(full).isDirectory();
        } catch (error) {
          options.onSkip?.(full, `a link that does not resolve: ${(error as Error).message}`);
          continue;
        }
      }
      if (!isDir) continue;
      let real = full;
      try {
        real = realpathSync(full);
      } catch {
        // read it by its own path
      }
      if (seen.has(real)) continue;
      seen.add(real);
      out.push(full);
    }
    return out;
  };
  const clones: string[] = [];
  for (const child of children(root)) {
    if (isClone(child)) clones.push(child);
    else for (const grandchild of children(child)) if (isClone(grandchild)) clones.push(grandchild);
  }
  return clones.sort();
}

export interface CapabilityMapRepository {
  clone: string;
  repository?: string;
  commit?: string;
  source?: 'file' | 'scan';
  counts?: Record<CapabilityKind, number>;
  issues: MappingIssue[];
  drift?: RepositoryCapabilities['drift'];
  /** why this clone could not be read */
  error?: string;
}

export interface CapabilityMap {
  repositories: CapabilityMapRepository[];
  /** ids that two different names make (`@a/b` and `a-b`): one row stands for both, and that is said */
  collisions: { nodeId: string; names: string[] }[];
  /** ids several repositories provide (a fork and its upstream, or one command name in two tools): each repository's row speaks for its own */
  shared: { nodeId: string; repositories: string[] }[];
  /** one row per capability; a capability two repositories provide is one row both provide */
  capabilities: CapabilityFacet[];
  packages: PackageReading[];
  /** which package consumes which, across every repository read */
  consumes: ConsumesEdge[];
  /** what each repository's file says its capabilities serve */
  realizes: RealizesEdge[];
  /** what each repository's file says reads its capabilities, where no package.json declares it */
  consumedBy: ConsumedByEdge[];
}

/** Something reads a capability, said by a person or an agent in the provider's own file. */
export interface ConsumedByEdge {
  /** the capability read, `capability:<kind>-<slug>` */
  from: string;
  /** what reads it: a capability address or an https:// URL */
  to: string;
  type: 'consumed-by';
  /** the repository that provides the capability and says so */
  repository: string;
  /** what the consumer reads, when it was said */
  reads?: string;
  statedBy: string;
  statedAt: string;
}

/** The `consumed-by` edges a set of capability rows holds, one per consumer. */
export function consumedByEdges(capabilities: readonly CapabilityFacet[]): ConsumedByEdge[] {
  return capabilities.flatMap((c) =>
    (c.consumers ?? []).flatMap((x) =>
      c.providedBy.map((repository) => ({
        from: c.nodeId,
        to: x.consumer,
        type: 'consumed-by' as const,
        repository,
        ...(x.reads ? { reads: x.reads } : {}),
        statedBy: x.statedBy,
        statedAt: x.statedAt,
      })),
    ),
  );
}

/**
 * Go through clones and answer one map of what they provide. A clone that
 * cannot be read is reported and the others are still read.
 */
export async function buildCapabilityMap(clones: readonly string[], options: { observedBy: string; ref?: string; now?: Date }): Promise<CapabilityMap> {
  const repositories: CapabilityMapRepository[] = [];
  const facets: CapabilityFacet[] = [];
  const packages: PackageReading[] = [];
  const realizes: RealizesEdge[] = [];
  for (const clone of clones) {
    try {
      const read = await readRepositoryCapabilities(clone, options);
      const counts = Object.fromEntries(CAPABILITY_KINDS.map((k) => [k, 0])) as Record<CapabilityKind, number>;
      for (const r of read.capabilities) {
        const kind = kindOf(r.nodeId);
        if (kind) counts[kind] += 1;
      }
      repositories.push({ clone, repository: read.repository, commit: read.commit, source: read.source, counts, issues: read.issues, ...(read.drift ? { drift: read.drift } : {}) });
      facets.push(...read.capabilities);
      packages.push(...read.packages);
      realizes.push(...read.realizes);
    } catch (error) {
      repositories.push({ clone, issues: [], error: (error as Error).message });
    }
  }
  // One reading per repository and package: a fork and its upstream each keep their own.
  const seen = new Set<string>();
  const unique = packages.filter((p) => {
    const key = `${p.repository.toLowerCase()}|${p.name}`;
    return seen.has(key) ? false : (seen.add(key), true);
  });
  const names = new Map<string, Set<string>>();
  for (const f of facets) names.set(f.nodeId, (names.get(f.nodeId) ?? new Set()).add(f.name));
  const collisions = [...names].filter(([, n]) => n.size > 1).map(([nodeId, n]) => ({ nodeId, names: [...n].sort() }));
  const capabilities = mergeCapabilityRows(facets);
  const providers = new Map<string, Set<string>>();
  for (const c of capabilities) for (const p of c.providedBy) providers.set(c.nodeId, (providers.get(c.nodeId) ?? new Set()).add(p));
  const shared = [...providers].filter(([, r]) => r.size > 1).map(([nodeId, r]) => ({ nodeId, repositories: [...r].sort() }));
  return { repositories, collisions, shared, capabilities, packages: unique, consumes: consumesEdges(unique), realizes, consumedBy: consumedByEdges(capabilities) };
}
