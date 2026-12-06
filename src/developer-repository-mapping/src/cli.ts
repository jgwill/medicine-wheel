#!/usr/bin/env node
/**
 * mw-repomap — make, check, observe and serve a repository mapping.
 *
 *   mw-repomap init [<hub-dir>] --owner <login> [--meta] [--description <text>]
 *   mw-repomap validate [<path>] [--local] [--json]
 *   mw-repomap list [<path>] [--lifecycle <state>] [--drift <drift>] [--revision <state>] [--field <id>] [--local] [--json]
 *   mw-repomap show <repository> [<path>] [--local] [--json]
 *   mw-repomap observe <clone>... [--dir <path>] [--by <observer>] [--write]
 *   mw-repomap move <repository> <event> [<path>] --by <who> [--grounding <evidence>]
 *   mw-repomap hub [<path>] [--json]
 *   mw-repomap serve [<path>] [--port <n>] [--host <address>] [--local]
 *   mw-repomap wheel [<path>] [--local]
 *   mw-repomap capabilities scan [<clone>] [--write|--check] [--ref <ref>] [--repository <owner/name>] [--package-folders <dir>,…]
 *   mw-repomap capabilities state <kind>/<name> [<statement>] --by <who> [--realizes <capability:slug>,…] [--achieves <words>] [--stage <stage> [--stage-grounding <evidence>,…]] [--specification <path|rise://…>,…] [--system <rise://…sysdf.json>,…] [--component <miadi-capability://…>,…] [--issue <owner/repo#n>,…] [--path <app or plugin folder, or a command's file>] [--consumer <miadi-capability://…|https://…>,… [--reads <words>]] [--deployed-by <who> --hosting-grounding <evidence>,… [--hosted-at <url>,…] [--authored-in <where>] [--change <words>]] [--episode <miadi-chronicle://n>,…] [--clone <path>]
 *   mw-repomap capabilities show [<clone>] [--ref <ref>] [--repository <owner/name>] [--json]
 *   mw-repomap capabilities map [<clone>...] [--root <dir>] [--list <file>] [--out <file>] [--packages <file>] [--ref <ref>] [--design] [--npm-consumer <owner/repo:folder>] [--package-evidence <jsonl>] [--json]
 *   mw-repomap capabilities index <hub> [<clone>...] [--root <dir>] [--list <file>] [--write|--check] [--ref <ref>] [--json]
 *   mw-repomap skill list | show <name> | install <name>...|--all [--dir <folder>] [--replace]
 *   mw-repomap --version
 *
 * <path> is a mapping folder, or an owner hub clone holding
 * .miadi/repository-mapping/; the current directory when absent. A meta hub
 * reads every owner hub it registers, unless --local. <repository> is
 * owner/name or repository:owner/name.
 *
 * `observe --write` and `move` rewrite the folder's JSONL, and refuse while
 * any row fails to parse: a row that did not parse would not be written back.
 *
 * `capabilities scan --write` keeps .miadi/capabilities.jsonl in the clone's
 * working tree and commits nothing. `--check` writes nothing and exits 1 when
 * the file would change. `capabilities map` goes through clones, reads each
 * one's own file or its files, and prints one map. `capabilities index`
 * copies into a hub's provided.jsonl what the repositories it lists say they
 * provide, and nothing of a repository it does not list.
 *
 * `skill` lists, prints and installs the skills this package ships: the
 * method for writing a repository's capability file and for keeping a hub.
 *
 * Exit codes: 0 done, 1 the mapping has errors or a read failed, 2 usage error.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { indexProvidedCapabilities } from './node/capability-index';
import { DEFAULT_SKILL_INSTALL_DIR, installShippedSkills, listShippedSkills, readShippedSkill } from './node/skills';
import * as os from 'node:os';
import * as path from 'node:path';
import { hasErrors } from './check';
import { toRepositoryNodeId, repositoryUrl } from './ids';
import { reconcileLifecycle, transition } from './lifecycle';
import { LifecycleEventSchema, MappingManifestSchema } from './schemas';
import { summarize } from './summary';
import { MAPPING_DIR, MAPPING_SCHEMA, type LifecycleEvent, type MappingIssue, type RepositoryMapping } from './types';
import { toWheelEdges, toWheelNodes } from './wheel';
import { CAPABILITY_STAGES, type CapabilityFacet, type CapabilityStage } from '@medicine-wheel/capabilities';
import { findMappingDir, initMappingDir, readMappingDir, writeMappingDir } from './node/fs';
import { originRepository, readActivity } from './node/git';
import { readHub, type HubRead } from './node/hub';
import { LOOPBACK_HOSTS, createMappingServer } from './node/server';
import { CAPABILITY_KINDS, UNSAFE_CHARACTER, kindOf, type CapabilityKind } from './capability-scan';
import { CAPABILITY_FILE, CapabilityInputError } from './capability-file';
import { buildCapabilityMap, findClones, readRepositoryCapabilities, scanRepository, stateCapability, writeCapabilityFile } from './node/capability-scan';
import { buildDesignProjection } from './node/design-projection';
import { readNpmLockEvidence, readPackageEvidenceFile } from './node/package-evidence';

const USAGE = [
  'usage: mw-repomap init [<hub-dir>] --owner <login> [--meta] [--description <text>]',
  '       mw-repomap validate [<path>] [--local] [--json]',
  '       mw-repomap list [<path>] [--lifecycle <state>] [--drift <drift>] [--revision <state>] [--field <id>] [--local] [--json]',
  '       mw-repomap show <repository> [<path>] [--local] [--json]',
  '       mw-repomap observe <clone>... [--dir <path>] [--by <observer>] [--write]',
  '       mw-repomap move <repository> <event> [<path>] --by <who> [--grounding <evidence>]',
  '       mw-repomap hub [<path>] [--json]',
  '       mw-repomap serve [<path>] [--port <n>] [--host <address>] [--local]',
  '       mw-repomap wheel [<path>] [--local]',
  '       mw-repomap capabilities scan [<clone>] [--write|--check] [--ref <ref>] [--repository <owner/name>] [--package-folders <dir>,…]',
  '       mw-repomap capabilities state <kind>/<name> [<statement>] --by <who> [--realizes <capability:slug>,…] [--achieves <words>] [--stage <stage> [--stage-grounding <evidence>,…]] [--specification <path|rise://…>,…] [--system <rise://…sysdf.json>,…] [--component <miadi-capability://…>,…] [--issue <owner/repo#n>,…] [--path <app or plugin folder, or a command\'s file>] [--consumer <miadi-capability://…|https://…>,… [--reads <words>]] [--deployed-by <who> --hosting-grounding <evidence>,… [--hosted-at <url>,…] [--authored-in <where>] [--change <words>]] [--episode <miadi-chronicle://n>,…] [--clone <path>]',
  '       mw-repomap capabilities show [<clone>] [--ref <ref>] [--repository <owner/name>] [--json]',
  '       mw-repomap capabilities map [<clone>...] [--root <dir>] [--list <file>] [--out <file>] [--packages <file>] [--ref <ref>] [--design] [--npm-consumer <owner/repo:folder>] [--package-evidence <jsonl>] [--json]',
  '       mw-repomap capabilities index <hub> [<clone>...] [--root <dir>] [--list <file>] [--write|--check] [--ref <ref>] [--json]',
  '       mw-repomap skill list | show <name> | install <name>...|--all [--dir <folder>] [--replace]',
  '       mw-repomap --version',
].join('\n');

const BOOLEAN_FLAGS = new Set(['meta', 'local', 'json', 'write', 'check', 'design', 'help', 'version', 'all', 'replace']);

/** The flags each command takes. Any other flag is a usage error, so a misspelling never passes silently. */
const COMMAND_FLAGS: Record<string, readonly string[]> = {
  init: ['owner', 'meta', 'description'],
  validate: ['local', 'json'],
  list: ['lifecycle', 'drift', 'revision', 'field', 'local', 'json'],
  show: ['local', 'json'],
  observe: ['dir', 'by', 'write'],
  capabilities: ['write', 'check', 'ref', 'repository', 'package-folders', 'by', 'clone', 'realizes', 'achieves', 'stage', 'stage-grounding', 'specification', 'system', 'component', 'issue', 'path', 'consumer', 'reads', 'hosted-at', 'deployed-by', 'authored-in', 'change', 'hosting-grounding', 'episode', 'root', 'list', 'out', 'packages', 'design', 'npm-consumer', 'package-evidence', 'json'],
  skill: ['dir', 'all', 'replace'],
  move: ['by', 'grounding'],
  hub: ['json'],
  serve: ['port', 'host', 'local'],
  wheel: ['local'],
};

class UsageError extends Error {}

function parse(argv: string[]) {
  const positional: string[] = [];
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) {
      positional.push(arg);
      continue;
    }
    const key = arg.slice(2);
    if (BOOLEAN_FLAGS.has(key)) {
      flags[key] = true;
      continue;
    }
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) throw new UsageError(`--${key} needs a value`);
    flags[key] = value;
  }
  const allowed = COMMAND_FLAGS[positional[0]];
  if (allowed) {
    // --help is every command's: it prints the usage and exits 0.
    const unknown = Object.keys(flags).filter((key) => key !== 'help' && key !== 'version' && !allowed.includes(key));
    if (unknown.length) {
      throw new UsageError(`${positional[0]} does not take ${unknown.map((k) => `--${k}`).join(', ')}; it takes ${allowed.map((k) => `--${k}`).join(', ') || 'no flags'}`);
    }
  }
  return { positional, flags };
}

/** A flag's value, `undefined` when absent. An empty value is a usage error, not an absent flag. */
const text = (flags: Record<string, string | true>, key: string) => {
  const value = flags[key];
  if (typeof value !== 'string') return undefined;
  if (!value.trim()) throw new UsageError(`--${key} needs a value`);
  return value;
};

function printIssues(issues: readonly MappingIssue[]): void {
  for (const i of issues) {
    const where = `${i.file ?? ''}${i.line ? `:${i.line}` : ''}`;
    console.error(`${i.severity.padEnd(7)} ${where}${i.nodeId ? ` ${i.nodeId}` : ''} — ${i.message}`);
  }
}

async function mappingDir(arg: string | undefined): Promise<string> {
  const start = arg ?? process.cwd();
  const dir = await findMappingDir(start);
  if (!dir) {
    throw new Error(`no mapping folder at ${path.resolve(start)} (mw-repomap init --owner <login> makes one)`);
  }
  return dir;
}

async function hubOrFail(arg: string | undefined, local: boolean): Promise<HubRead & { merged: NonNullable<HubRead['merged']> }> {
  const read = await readHub(await mappingDir(arg), { local });
  if (!read.merged) {
    printIssues(read.issues);
    throw new Error('the manifest could not be read');
  }
  return read as HubRead & { merged: NonNullable<HubRead['merged']> };
}

/** Read the folder for a rewrite; refuse while any row fails to parse. */
async function forRewrite(dir: string): Promise<RepositoryMapping> {
  const read = await readMappingDir(dir);
  if (!read.mapping || hasErrors(read.issues)) {
    printIssues(read.issues);
    throw new Error('rows fail to parse; fix them before rewriting this folder (mw-repomap validate)');
  }
  return read.mapping;
}

const defaultObserver = () => `${os.userInfo().username}@${os.hostname()}`;

async function init(positional: string[], flags: Record<string, string | true>): Promise<number> {
  const owner = text(flags, 'owner');
  if (!owner) throw new UsageError('init needs --owner <login>');
  const hubDir = path.resolve(positional[1] ?? process.cwd());
  const dir = hubDir.endsWith(MAPPING_DIR) ? hubDir : path.join(hubDir, MAPPING_DIR);
  const manifest = MappingManifestSchema.safeParse({
    schema: MAPPING_SCHEMA,
    version: 1,
    owner,
    hub: `${owner}/${owner}`,
    kind: flags.meta ? 'meta' : 'owner',
    ...(text(flags, 'description') ? { description: text(flags, 'description') } : {}),
  });
  if (!manifest.success) throw new UsageError(manifest.error.issues.map((i) => i.message).join('; '));
  await initMappingDir(dir, manifest.data);
  console.log(`${manifest.data.kind} hub ${manifest.data.hub}: ${dir}`);
  return 0;
}

async function validate(positional: string[], flags: Record<string, string | true>): Promise<number> {
  const read = await readHub(await mappingDir(positional[1]), { local: flags.local === true });
  const errors = read.issues.filter((i) => i.severity === 'error').length;
  const warnings = read.issues.length - errors;
  if (flags.json) {
    console.log(JSON.stringify({ errors, warnings, hubs: read.hubs, issues: read.issues }, null, 2));
  } else {
    printIssues(read.issues);
    const m = read.merged;
    const rows = m ? `${m.repositories.length} repositories, ${m.features.length} features, ${m.capabilities.length} capabilities, ${m.relations.length} relations${m.provided?.length ? `, ${m.provided.length} provided capabilities` : ''}` : 'nothing read';
    console.error(`${errors} errors, ${warnings} warnings across ${read.hubs.length} hub(s): ${rows}`);
  }
  return errors ? 1 : 0;
}

async function list(positional: string[], flags: Record<string, string | true>): Promise<number> {
  const { merged } = await hubOrFail(positional[1], flags.local === true);
  const readings = new Map(summarize(merged).readings.map((r) => [r.nodeId, r]));
  const rows = merged.repositories.filter((r) => {
    const reading = readings.get(r.nodeId);
    return (
      (!text(flags, 'lifecycle') || r.lifecycle === text(flags, 'lifecycle')) &&
      (!text(flags, 'drift') || reading?.drift === text(flags, 'drift')) &&
      (!text(flags, 'revision') || r.revision === text(flags, 'revision')) &&
      (!text(flags, 'field') || r.fields.includes(text(flags, 'field') as string))
    );
  });
  if (flags.json) {
    console.log(JSON.stringify(rows.map((r) => ({ ...r, reading: readings.get(r.nodeId) })), null, 2));
    return 0;
  }
  const width = Math.max(10, ...rows.map((r) => r.nodeId.length - 'repository:'.length));
  for (const r of rows) {
    const reading = readings.get(r.nodeId);
    const git = reading?.activity ? `${reading.activity}${reading.daysSinceLastCommit === undefined ? '' : ` ${reading.daysSinceLastCommit}d`}` : '-';
    const purpose = r.purpose ? (r.purpose.length > 70 ? `${r.purpose.slice(0, 69)}…` : r.purpose) : `(${r.status})`;
    console.log(
      [r.nodeId.slice('repository:'.length).padEnd(width), r.lifecycle.padEnd(14), git.padEnd(12), (reading?.drift ?? '').padEnd(10), r.revision.padEnd(8), purpose].join('  '),
    );
  }
  console.error(`${rows.length} of ${merged.repositories.length} repositories`);
  return 0;
}

async function show(positional: string[], flags: Record<string, string | true>): Promise<number> {
  const id = positional[1] ? toRepositoryNodeId(positional[1]) : undefined;
  if (!id) throw new UsageError('show needs a repository: owner/name');
  const { merged } = await hubOrFail(positional[2], flags.local === true);
  const repo = merged.repositories.find((r) => r.nodeId.toLowerCase() === id.toLowerCase());
  if (!repo) {
    console.error(`mw-repomap: ${id} is not in this mapping`);
    return 1;
  }
  const features = merged.features.filter((f) => f.repository === repo.nodeId);
  const relations = merged.relations.filter((r) => r.from === repo.nodeId || r.to === repo.nodeId);
  const provided = (merged.provided ?? []).filter((c) => c.providedBy.some((p) => p.toLowerCase() === repo.nodeId.toLowerCase()));
  const reading = reconcileLifecycle(repo);
  if (flags.json) {
    console.log(JSON.stringify({ repository: repo, reading, features, relations, provided, source: merged.sources[repo.nodeId] }, null, 2));
    return 0;
  }
  const lines = [
    `${repo.nodeId}  ${repositoryUrl(repo.nodeId) ?? ''}`,
    `  ${repo.lifecycle} · ${repo.origin} · purpose ${repo.status} · ${repo.revision}`,
    `  git: ${reading.reason} (${reading.drift})`,
    repo.purpose ? `  purpose: ${repo.purpose}` : '',
    repo.horizon ? `  horizon: ${repo.horizon}` : '',
    repo.fields.length ? `  fields: ${repo.fields.join(', ')}` : '',
    repo.prototypes.length ? `  prototypes: ${repo.prototypes.join(', ')}` : '',
    `  features (${features.length}):`,
    ...features.map((f) => `    ${f.name} [${f.status}${f.stage ? `, ${f.stage.stage}` : ''}]${f.realizes ? ` → ${f.realizes}` : ''}${f.statement ? `: ${f.statement}` : ''}${f.episodes?.length ? ` · episodes ${f.episodes.join(', ')}` : ''}${f.issues?.length ? ` · issues ${f.issues.join(', ')}` : ''}`),
    `  relations (${relations.length}):`,
    ...relations.map((r) => `    ${r.from} ${r.type} ${r.to}`),
    ...(provided.length
      ? [
          `  provides (${provided.length}, from its own capability file as the hub last indexed it):`,
          ...provided.map((c) => printable(`    ${(kindOf(c.nodeId) ?? 'other').padEnd(8)} ${c.name}${c.stage ? ` (${c.stage.stage})` : ''}${c.statement ? ` — ${c.statement}` : ` [${c.status}]`}`)),
        ]
      : []),
    `  read: ${repo.grounding.join(', ')}`,
    `  stated by ${repo.statedBy} at ${repo.statedAt}${repo.revisedBy ? `, ${repo.revision} by ${repo.revisedBy} at ${repo.revisedAt}` : ''}`,
    `  from ${merged.sources[repo.nodeId]}`,
  ];
  console.log(lines.filter(Boolean).join('\n'));
  return 0;
}

async function observe(positional: string[], flags: Record<string, string | true>): Promise<number> {
  const clones = positional.slice(1);
  if (!clones.length) throw new UsageError('observe needs at least one clone');
  const observedBy = text(flags, 'by') ?? defaultObserver();
  const dir = flags.write ? await mappingDir(text(flags, 'dir')) : undefined;
  const mapping = dir ? await forRewrite(dir) : undefined;
  let failed = 0;
  let written = 0;
  for (const clone of clones) {
    try {
      const observed = await readActivity(path.resolve(clone), { observedBy });
      const nodeId = await originRepository(path.resolve(clone));
      console.log(JSON.stringify({ clone, nodeId: nodeId ?? null, observed }));
      if (!mapping) continue;
      // GitHub names are case-insensitive: a clone of JGWill/miadi is jgwill/Miadi's row.
      const row = nodeId ? mapping.repositories.find((r) => r.nodeId.toLowerCase() === nodeId.toLowerCase()) : undefined;
      if (!row) {
        console.error(`mw-repomap: ${nodeId ?? clone} is not in the mapping yet; reading not written`);
        continue;
      }
      row.observed = observed;
      written += 1;
    } catch (error) {
      failed += 1;
      console.error(`mw-repomap: ${clone}: ${(error as Error).message}`);
    }
  }
  if (dir && mapping) {
    await writeMappingDir(dir, mapping);
    console.error(`${written} reading(s) written to ${dir}`);
  }
  return failed ? 1 : 0;
}

async function move(positional: string[], flags: Record<string, string | true>): Promise<number> {
  const id = positional[1] ? toRepositoryNodeId(positional[1]) : undefined;
  const event = LifecycleEventSchema.safeParse(positional[2]);
  const by = text(flags, 'by');
  if (!id || !event.success) throw new UsageError(`move needs a repository and an event: ${LifecycleEventSchema.options.join(', ')}`);
  if (!by) throw new UsageError('move needs --by <who>: a lifecycle change is a statement someone makes');
  const dir = await mappingDir(positional[3]);
  const mapping = await forRewrite(dir);
  const row = mapping.repositories.find((r) => r.nodeId.toLowerCase() === id.toLowerCase());
  if (!row) {
    console.error(`mw-repomap: ${id} is not in ${dir}`);
    return 1;
  }
  const result = transition(row.lifecycle, event.data as LifecycleEvent);
  if (!result.ok) {
    console.error(`mw-repomap: ${result.reason}`);
    return 1;
  }
  row.lifecycle = result.to;
  row.statedBy = by;
  row.statedAt = new Date().toISOString();
  row.revision = 'pending';
  delete row.revisedBy;
  delete row.revisedAt;
  const grounding = text(flags, 'grounding');
  if (grounding && !row.grounding.includes(grounding)) row.grounding.push(grounding);
  await writeMappingDir(dir, mapping);
  console.log(`${id}: ${result.from} --${result.event}--> ${result.to}`);
  return 0;
}

async function hub(positional: string[], flags: Record<string, string | true>): Promise<number> {
  const read = await hubOrFail(positional[1], false);
  if (flags.json) {
    console.log(JSON.stringify({ hubs: read.hubs, summary: summarize(read.merged) }, null, 2));
  } else {
    for (const h of read.hubs) {
      const errors = h.issues.filter((i) => i.severity === 'error').length;
      console.log(`${h.hub.padEnd(40)} ${h.read ? `${h.repositories} repositories` : 'not read'}  ${errors} errors, ${h.issues.length - errors} warnings  ${h.source}`);
    }
  }
  return read.hubs.some((h) => !h.read) ? 1 : 0;
}

async function serve(positional: string[], flags: Record<string, string | true>): Promise<number> {
  const dir = await mappingDir(positional[1]);
  const port = Number(text(flags, 'port') ?? 3967);
  const host = text(flags, 'host') ?? '127.0.0.1';
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new UsageError('--port needs a port number');
  // Bound to loopback, answer only loopback names: a page that rebinds its own
  // name to 127.0.0.1 is refused. Bound wider, the person chose who reaches it.
  const loopback = (LOOPBACK_HOSTS as readonly string[]).includes(host.toLowerCase()) || host === '::1';
  const server = createMappingServer(() => readHub(dir, { local: flags.local === true }), {
    ...(loopback ? { allowedHosts: LOOPBACK_HOSTS } : {}),
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });
  const address = server.address();
  const shown = typeof address === 'object' && address ? `http://${host}:${address.port}/` : `http://${host}:${port}/`;
  console.error(`mw-repomap: serving ${dir} at ${shown}`);
  return new Promise<number>(() => {});
}

async function wheel(positional: string[], flags: Record<string, string | true>): Promise<number> {
  const { merged } = await hubOrFail(positional[1], flags.local === true);
  console.log(JSON.stringify({ nodes: toWheelNodes(merged), edges: toWheelEdges(merged) }, null, 2));
  return 0;
}

const SCAN_OBSERVER = () => `mw-repomap capabilities (${os.userInfo().username}@${os.hostname()})`;

/** The flags each capabilities subcommand takes: a flag another subcommand takes is a usage error here, never ignored. */
const CAPABILITY_FLAGS: Record<string, readonly string[]> = {
  scan: ['write', 'check', 'ref', 'repository', 'package-folders'],
  state: ['by', 'clone', 'realizes', 'achieves', 'stage', 'stage-grounding', 'specification', 'system', 'component', 'issue', 'path', 'consumer', 'reads', 'hosted-at', 'deployed-by', 'authored-in', 'change', 'hosting-grounding', 'episode'],
  show: ['ref', 'repository', 'json'],
  map: ['root', 'list', 'out', 'packages', 'ref', 'design', 'npm-consumer', 'package-evidence', 'json'],
  index: ['root', 'list', 'write', 'check', 'ref', 'json'],
};

/** Text from a file someone else committed, printable: a control or bidirectional character never reaches the terminal. */
const UNSAFE_GLOBAL = new RegExp(UNSAFE_CHARACTER.source, 'g');
const printable = (text: string) => text.replace(UNSAFE_GLOBAL, '?');

function changeLine(result: { added: string[]; removed: string[]; changed: string[]; keptByPerson: string[] }): string {
  return `${result.added.length} added, ${result.changed.length} changed, ${result.removed.length} removed, ${result.keptByPerson.length} kept by a person`;
}

function printCapabilityIssues(issues: readonly MappingIssue[], where?: string): void {
  for (const i of issues) console.error(printable(`${i.severity} ${where ? `${where} ` : ''}${i.file ?? ''}${i.line ? `:${i.line}` : ''} — ${i.message}`));
}

async function capabilitiesScan(positional: string[], flags: Record<string, string | true>): Promise<number> {
  if (positional.length > 3) throw new UsageError('capabilities scan takes one clone');
  if (flags.write && flags.check) throw new UsageError('--write changes the file and --check does not: pick one');
  const clone = positional[2] ?? '.';
  // The commit being worked on: a person writes the file on the branch they will commit it to.
  const repository = text(flags, 'repository');
  const ref = text(flags, 'ref') ?? 'HEAD';
  // The folders to read beside the workspace's. `.` alone declares none: the root is always read.
  const packageFolders = text(flags, 'package-folders')?.split(',').map((f) => f.trim().replace(/^\.\//, '').replace(/\/+$/, '')).filter((f) => f && f !== '.');
  const scan = await scanRepository(clone, {
    ref,
    ...(repository ? { repository } : {}),
    ...(ref === 'HEAD' ? { includeWorkingPluginEnrollments: true } : {}),
    ...(packageFolders ? { packageFolders } : {}),
    observedBy: SCAN_OBSERVER(),
  });
  printCapabilityIssues(scan.issues);
  const result = await writeCapabilityFile(clone, scan, { write: flags.write === true, ...(repository ? { repository } : {}) });
  const origin = scan.repository.replace(/^repository:/, '');
  if (result.repository.toLowerCase() !== origin.toLowerCase()) {
    console.error(`note: the file is written for ${result.repository}; this clone's origin is ${origin}. Its addresses stay ${result.repository}'s; --repository ${origin} adopts it.`);
  }
  if (result.ignored) console.error(`warning: this repository's ignore rules match ${CAPABILITY_FILE}, so git add leaves it out. Add the line !${CAPABILITY_FILE} after the rule that matches it.`);
  const at = `${result.repository} @ ${scan.commit.slice(0, 12)}`;
  if (scan.packageFolders.length) console.error(printable(`package folders the file declares: ${scan.packageFolders.join(', ')}`));
  if (flags.write) {
    console.error(`${at}: ${scan.fileRows.length} found. ${result.wrote ? `wrote ${result.file}` : `${CAPABILITY_FILE} is up to date`} (${changeLine(result)})`);
    return 0;
  }
  if (flags.check) {
    console.error(result.differs ? `${CAPABILITY_FILE} is behind ${at} (${changeLine(result)}): run capabilities scan --write` : `${CAPABILITY_FILE} is up to date with ${at}`);
    return result.differs ? 1 : 0;
  }
  process.stdout.write(result.text);
  console.error(`${at}: ${scan.fileRows.length} found, nothing written (--write keeps them in ${CAPABILITY_FILE})`);
  return 0;
}

async function capabilitiesState(positional: string[], flags: Record<string, string | true>): Promise<number> {
  const target = positional[2];
  const slash = target?.indexOf('/') ?? -1;
  const kind = target?.slice(0, slash) as CapabilityKind;
  if (!target || slash < 1 || !CAPABILITY_KINDS.includes(kind)) throw new UsageError(`capabilities state needs <kind>/<name>, kind one of ${CAPABILITY_KINDS.join(', ')}`);
  const by = text(flags, 'by');
  if (!by) throw new UsageError('capabilities state needs --by <who>: a statement is something someone says');
  if (positional.length > 4) throw new UsageError('quote the statement: capabilities state <kind>/<name> "<at most 55 words>"');
  const items = (flag: string) => text(flags, flag)?.split(',').map((r) => r.trim()).filter(Boolean);
  const realizes = items('realizes');
  const achieves = text(flags, 'achieves');
  const stage = text(flags, 'stage');
  if (stage !== undefined && !CAPABILITY_STAGES.includes(stage as CapabilityStage)) throw new UsageError(`--stage is one of ${CAPABILITY_STAGES.join(', ')}`);
  const stageGrounding = items('stage-grounding');
  if (stageGrounding && stage === undefined) throw new UsageError('--stage-grounding says what shows a --stage: give the stage');
  const specifications = items('specification');
  const systems = items('system');
  const components = items('component');
  const issues = items('issue');
  const providedPath = text(flags, 'path');
  const deployedBy = text(flags, 'deployed-by');
  const hostedAt = items('hosted-at');
  const authoredIn = text(flags, 'authored-in');
  const change = text(flags, 'change');
  const hostingGrounding = items('hosting-grounding');
  const episodes = items('episode');
  const consumers = items('consumer');
  const reads = text(flags, 'reads');
  if (reads !== undefined && !consumers?.length) throw new UsageError('--reads says what a consumer reads: give --consumer <miadi-capability://…|https://…>');
  if (!deployedBy && (hostedAt || authoredIn !== undefined || change !== undefined || hostingGrounding)) {
    throw new UsageError('--hosted-at, --authored-in, --change and --hosting-grounding describe where it is hosted: give --deployed-by <who>');
  }
  const { file, row } = await stateCapability(text(flags, 'clone') ?? '.', {
    kind,
    name: target.slice(slash + 1),
    by,
    ...(positional[3] !== undefined ? { statement: positional[3] } : {}),
    ...(realizes ? { realizes } : {}),
    ...(achieves !== undefined ? { achieves } : {}),
    ...(stage !== undefined ? { stage: stage as CapabilityStage } : {}),
    ...(stageGrounding ? { stageGrounding } : {}),
    ...(specifications ? { specifications } : {}),
    ...(systems ? { systems } : {}),
    ...(components ? { components } : {}),
    ...(issues ? { issues } : {}),
    ...(providedPath !== undefined ? { path: providedPath } : {}),
    ...(deployedBy
      ? { hosting: { deployedBy, grounding: hostingGrounding ?? [], ...(hostedAt ? { urls: hostedAt } : {}), ...(authoredIn !== undefined ? { authoredIn } : {}), ...(change !== undefined ? { change } : {}) } }
      : {}),
    ...(episodes ? { episodes } : {}),
    ...(consumers ? { consumers } : {}),
    ...(reads !== undefined ? { reads } : {}),
  });
  const said = [
    row.realizes ? `realizes ${row.realizes.map((r) => r.capability).join(', ')}` : '',
    row.stage ? `stage ${row.stage.stage}` : '',
    row.achieves ? 'achieves stated' : '',
    row.specifications ? `${row.specifications.length} specification(s)` : '',
    row.systems ? `${row.systems.length} system(s)` : '',
    row.components ? `${row.components.length} component(s)` : '',
    row.issues ? `issues ${row.issues.join(', ')}` : '',
    row.hosting ? `hosted by ${row.hosting.deployedBy}` : '',
    row.episodes ? `episodes ${row.episodes.join(', ')}` : '',
    row.cli ? `a command of ${row.cli}` : '',
    row.consumers ? `${row.consumers.length} consumer(s)` : '',
  ].filter(Boolean);
  console.error(`${row.kind}/${row.name} ${row.revision} by ${by}${said.length ? `, ${said.join(', ')}` : ''} in ${file}`);
  return 0;
}

async function capabilitiesShow(positional: string[], flags: Record<string, string | true>): Promise<number> {
  if (positional.length > 3) throw new UsageError('capabilities show takes one clone');
  const repository = text(flags, 'repository');
  // HEAD, the commit a person works on; `map` reads each clone's default branch.
  const read = await readRepositoryCapabilities(positional[2] ?? '.', { ref: text(flags, 'ref') ?? 'HEAD', ...(repository ? { repository } : {}), observedBy: SCAN_OBSERVER() });
  printCapabilityIssues(read.issues);
  const failed = read.issues.some((i) => i.severity === 'error') ? 1 : 0;
  if (flags.json) {
    console.log(JSON.stringify({ repository: read.repository, commit: read.commit, source: read.source, capabilities: read.capabilities, packages: read.packages, realizes: read.realizes, issues: read.issues, ...(read.drift ? { drift: read.drift } : {}) }, null, 2));
    return failed;
  }
  console.log(`${read.repository.replace(/^repository:/, '')} @ ${read.commit.slice(0, 12)} provides ${read.capabilities.length} (read from ${read.source === 'file' ? CAPABILITY_FILE : 'its files; it holds no capability file'})`);
  for (const c of read.capabilities) {
    const kind = kindOf(c.nodeId) ?? 'other';
    const realizes = read.realizes.filter((r) => r.from === c.nodeId).map((r) => r.to);
    console.log(printable(`  ${kind.padEnd(8)} ${c.name}${c.stage ? ` (${c.stage.stage})` : ''}${c.statement ? ` — ${c.statement}` : ` [${c.status}]`}${realizes.length ? `  (realizes ${realizes.join(', ')})` : ''}`));
    if (c.achieves) console.log(printable(`           achieves: ${c.achieves.statement} (${c.achieves.statedBy})`));
    for (const spec of c.specifications ?? []) console.log(printable(`           specified in ${spec}`));
    for (const system of c.systems ?? []) console.log(printable(`           drawn in ${system}`));
    for (const component of c.components ?? []) console.log(printable(`           contains ${component}`));
    if (c.plugin) console.log(printable(`           carried by ${c.plugin}`));
    for (const command of c.commands ?? []) console.log(printable(`           carries ${command}`));
    if (c.cli) console.log(printable(`           a command of ${c.cli}`));
    for (const x of c.consumers ?? []) console.log(printable(`           read by ${x.consumer}${x.reads ? `: ${x.reads}` : ''} (${x.statedBy})`));
    if (c.issues?.length) console.log(printable(`           tracked by ${c.issues.join(', ')}`));
    for (const line of hostingLines(c)) console.log(printable(`           ${line}`));
    if (c.episodes?.length) console.log(printable(`           held by ${c.episodes.join(', ')}`));
  }
  return failed;
}

/** Where a capability is hosted, as `show` prints it: where it runs, who deploys it, where it is written, how a change reaches it. */
function hostingLines(c: Pick<CapabilityFacet, 'hosting'>): string[] {
  const h = c.hosting;
  if (!h) return [];
  return [
    `hosted${h.urls?.length ? ` at ${h.urls.join(', ')}` : ''}, deployed by ${h.deployedBy} (${h.statedBy})`,
    ...(h.authoredIn ? [`authored in ${h.authoredIn}: the copy here is replaced at the next import`] : []),
    ...(h.change ? [`change: ${h.change}`] : []),
  ];
}

async function capabilitiesMap(positional: string[], flags: Record<string, string | true>): Promise<number> {
  const clones = [...positional.slice(2)];
  const skipped: { dir: string; reason: string }[] = [];
  const root = text(flags, 'root');
  if (root) {
    // A root that cannot be read is a failure to read, not a wrong command.
    if (!existsSync(root)) throw new Error(`--root ${root} does not exist`);
    clones.push(...findClones(root, { onSkip: (dir, reason) => skipped.push({ dir, reason }) }));
    const unread = skipped.find((s) => path.resolve(s.dir) === path.resolve(root));
    if (unread) throw new Error(`--root ${root} cannot be read: ${unread.reason}`);
  }
  const list = text(flags, 'list');
  if (list) clones.push(...readFileSync(list, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')));
  const unique = [...new Set(clones.map((c) => path.resolve(c)))];
  for (const s of skipped) console.error(printable(`skipped ${s.dir}: ${s.reason}`));
  if (!unique.length) throw new UsageError('capabilities map needs clones: name them, or --root <dir>, or --list <file>');
  // Each clone's default branch as it was last fetched: fetch first for today's.
  const map = await buildCapabilityMap(unique, { ...(text(flags, 'ref') ? { ref: text(flags, 'ref') } : {}), observedBy: SCAN_OBSERVER() });
  const consumer = text(flags, 'npm-consumer');
  const evidenceFile = text(flags, 'package-evidence');
  let lockedEvidence;
  if (consumer !== undefined) {
    const match = /^([^:]+):(.+)$/.exec(consumer);
    if (!match) throw new UsageError('--npm-consumer needs owner/repo:folder');
    const repository = `repository:${match[1]}`;
    const sources = map.repositories.filter((entry) => entry.repository?.toLowerCase() === repository.toLowerCase());
    const [source] = sources;
    if (sources.length !== 1 || !source?.commit) {
      throw new UsageError(`--npm-consumer must name exactly one mapped repository: ${match[1]}`);
    }
    lockedEvidence = readNpmLockEvidence(source.clone, { ref: source.commit, repository: source.repository, consumerPath: match[2]! });
  }
  const [design, receipts, npm] = await Promise.all([
    flags.design ? buildDesignProjection(map) : undefined,
    evidenceFile ? readPackageEvidenceFile(evidenceFile) : undefined,
    lockedEvidence,
  ]);
  const packageEvidence = receipts || npm ? {
    rows: [...(npm?.rows ?? []), ...(receipts?.rows ?? [])],
    issues: [...(npm?.issues ?? []), ...(receipts?.issues ?? [])],
  } : undefined;

  const out = text(flags, 'out');
  if (out) writeFileSync(out, map.capabilities.map((c) => JSON.stringify(c)).join('\n') + '\n', 'utf8');
  const packages = text(flags, 'packages');
  if (packages) writeFileSync(packages, map.packages.map((p) => JSON.stringify(p)).join('\n') + '\n', 'utf8');
  const failed = map.repositories.filter((r) => r.error);
  const erred = map.repositories.filter((r) => r.issues.some((i) => i.severity === 'error'));
  if (flags.json) {
    console.log(JSON.stringify({ ...map, skipped, ...(design ? { design } : {}), ...(packageEvidence ? { packageEvidence } : {}) }, null, 2));
  } else {
    for (const r of map.repositories) {
      if (r.error) {
        console.log(printable(`  ${path.basename(r.clone).padEnd(36)} could not be read: ${r.error}`));
        continue;
      }
      const c = r.counts!;
      const plugins = `${c.plugin ? ` ${c.plugin} plugin${c.plugin === 1 ? '' : 's'}` : ''}${c.command ? ` ${c.command} command${c.command === 1 ? '' : 's'}` : ''}`;
      const stale = r.drift && (r.drift.added.length || r.drift.removed.length) ? `  file behind by ${r.drift.added.length + r.drift.removed.length}` : '';
      console.log(`  ${r.repository!.replace(/^repository:/, '').padEnd(36)} ${r.source!.padEnd(5)} ${String(c.package).padStart(3)} packages ${String(c.cli).padStart(3)} CLIs ${String(c.skill).padStart(3)} skills${plugins}  @${r.commit!.slice(0, 12)}${stale}`);
      printCapabilityIssues(r.issues, r.repository!.replace(/^repository:/, ''));
    }
    for (const c of map.collisions) console.error(printable(`warning: ${c.names.join(' and ')} share the id ${c.nodeId}, so one wheel node stands for both`));
    for (const s of map.shared) console.error(printable(`note: ${s.nodeId} is provided by ${s.repositories.map((r) => r.replace(/^repository:/, '')).join(' and ')}; each speaks for its own`));
    console.log(`${map.capabilities.length} capabilities from ${map.repositories.length - failed.length} repositories, ${map.consumes.length} consumes relations between their packages${map.consumedBy.length ? `, ${map.consumedBy.length} read by what no package.json declares` : ''}${map.realizes.length ? `, ${map.realizes.length} realizes` : ''}${failed.length ? `, ${failed.length} could not be read` : ''}${skipped.length ? `, ${skipped.length} folders skipped` : ''}`);
    if (design) {
      console.log(`${design.nodes.length} design projection nodes and ${design.edges.length} relations`);
      printCapabilityIssues(design.issues);
    }
    if (packageEvidence) {
      console.log(`${packageEvidence.rows.length} package evidence rows (--json shows their sources)`);
      printCapabilityIssues(packageEvidence.issues);
    }
  }
  return failed.length || erred.length || hasErrors(design?.issues ?? []) || hasErrors(packageEvidence?.issues ?? []) ? 1 : 0;
}

async function capabilities(positional: string[], flags: Record<string, string | true>): Promise<number> {
  const sub = positional[1];
  if (flags.help) {
    console.log(USAGE);
    return 0;
  }
  const allowed = sub ? CAPABILITY_FLAGS[sub] : undefined;
  if (!allowed) throw new UsageError('capabilities needs scan, state, show, map or index');
  const unknown = Object.keys(flags).filter((k) => !allowed.includes(k));
  if (unknown.length) throw new UsageError(`capabilities ${sub} does not take ${unknown.map((k) => `--${k}`).join(', ')}; it takes ${allowed.map((k) => `--${k}`).join(', ')}`);
  if (sub === 'scan') return capabilitiesScan(positional, flags);
  if (sub === 'state') return capabilitiesState(positional, flags);
  if (sub === 'show') return capabilitiesShow(positional, flags);
  if (sub === 'index') return capabilitiesIndex(positional, flags);
  return capabilitiesMap(positional, flags);
}

/** The clones a command names, under --root and in --list, each once. */
function clonesFrom(named: readonly string[], flags: Record<string, string | true>): { clones: string[]; skipped: { dir: string; reason: string }[] } {
  const clones = [...named];
  const skipped: { dir: string; reason: string }[] = [];
  const root = text(flags, 'root');
  if (root) {
    if (!existsSync(root)) throw new Error(`--root ${root} does not exist`);
    clones.push(...findClones(root, { onSkip: (dir, reason) => skipped.push({ dir, reason }) }));
    const unread = skipped.find((s) => path.resolve(s.dir) === path.resolve(root));
    if (unread) throw new Error(`--root ${root} cannot be read: ${unread.reason}`);
  }
  const list = text(flags, 'list');
  if (list) clones.push(...readFileSync(list, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')));
  return { clones: [...new Set(clones.map((c) => path.resolve(c)))], skipped };
}

async function capabilitiesIndex(positional: string[], flags: Record<string, string | true>): Promise<number> {
  if (!positional[2]) throw new UsageError('capabilities index needs the hub: a mapping folder, or a hub clone holding .miadi/repository-mapping/');
  if (flags.write && flags.check) throw new UsageError('--write changes the index and --check does not: pick one');
  const dir = await mappingDir(positional[2]);
  const { clones, skipped } = clonesFrom(positional.slice(3), flags);
  for (const s of skipped) console.error(printable(`skipped ${s.dir}: ${s.reason}`));
  if (!clones.length) throw new UsageError('capabilities index needs clones: name them, or --root <dir>, or --list <file>');
  const result = await indexProvidedCapabilities(dir, clones, { ...(text(flags, 'ref') ? { ref: text(flags, 'ref') } : {}), observedBy: SCAN_OBSERVER(), write: flags.write === true });
  if (flags.json) {
    const { text: _text, ...answer } = result;
    console.log(JSON.stringify(answer, null, 2));
  } else {
    for (const i of result.indexed) console.log(printable(`  ${i.repository.replace(/^repository:/, '').padEnd(36)} ${String(i.capabilities).padStart(3)} capabilities  @${i.commit.slice(0, 12)}`));
    for (const n of result.noFile) console.error(printable(`not indexed: ${n.repository.replace(/^repository:/, '')} holds no capability file of its own (capabilities scan --write there, commit it, then index)`));
    for (const n of result.notListed) console.error(printable(`not indexed: ${n.repository.replace(/^repository:/, '')} is not a repository this hub lists, so nothing of it is written here`));
    for (const f of result.failed) console.error(printable(`could not be read: ${f.clone}: ${f.error}`));
    printCapabilityIssues(result.issues);
    const kept = result.kept.length ? `, ${result.kept.length} repositories kept as they were` : '';
    const state = flags.write ? (result.wrote ? `wrote ${result.file}` : 'the index is up to date') : flags.check ? (result.differs ? 'the index is behind: run capabilities index --write' : 'the index is up to date') : `nothing written (--write keeps them in ${result.file})`;
    console.error(`${result.rows.length} provided capabilities from ${result.indexed.length} repositories read${kept}. ${state}`);
  }
  if (result.failed.length) return 1;
  return flags.check && result.differs ? 1 : 0;
}

const COMMANDS: Record<string, (positional: string[], flags: Record<string, string | true>) => Promise<number>> = {
  init,
  validate,
  list,
  show,
  observe,
  move,
  hub,
  serve,
  wheel,
  capabilities,
  skill,
};

/** The package's own version, read from the manifest installed beside the build. */
function packageVersion(): string {
  try {
    return (JSON.parse(readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')) as { version?: string }).version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

/** List, print or install the skills this package ships. A skill is a document: nothing here runs one. */
async function skill(positional: string[], flags: Record<string, string | true>): Promise<number> {
  const sub = positional[1];
  const shipped = listShippedSkills();
  if (sub === 'list' || sub === undefined) {
    for (const s of shipped) console.log(printable(`${s.name}${s.description ? ` — ${s.description}` : ''}`));
    console.error(`${shipped.length} skill(s) shipped with @medicine-wheel/developer-repository-mapping ${packageVersion()}. Read one: mw-repomap skill show <name>. Install: mw-repomap skill install --all --dir <folder>`);
    return 0;
  }
  if (sub === 'show') {
    const name = positional[2];
    if (!name || positional.length > 3) throw new UsageError(`skill show needs one name: ${shipped.map((s) => s.name).join(', ')}`);
    const body = readShippedSkill(name);
    if (body === undefined) throw new UsageError(`no skill named ${name}: ${shipped.map((s) => s.name).join(', ')}`);
    process.stdout.write(body.endsWith('\n') ? body : `${body}\n`);
    return 0;
  }
  if (sub === 'install') {
    const names = flags.all ? shipped.map((s) => s.name) : positional.slice(2);
    if (!names.length) throw new UsageError(`skill install needs a name or --all: ${shipped.map((s) => s.name).join(', ')}`);
    const unknown = names.find((n) => !shipped.some((s) => s.name === n));
    if (unknown) throw new UsageError(`no skill named ${unknown}: ${shipped.map((s) => s.name).join(', ')}`);
    const into = path.resolve(text(flags, 'dir') ?? DEFAULT_SKILL_INSTALL_DIR);
    const results = installShippedSkills(names, into, { replace: flags.replace === true });
    for (const r of results) {
      console.log(
        r.outcome === 'installed'
          ? `installed ${r.name} in ${r.target}`
          : r.outcome === 'current'
            ? `${r.name} is already in ${r.target}, the same text`
            : `${r.name}: ${r.target} holds a different SKILL.md, left as it is (--replace writes this version over it)`,
      );
    }
    if (!text(flags, 'dir')) console.error('written under .mw/skills/ here. An agent that loads skills from a folder reads them from its own: --dir ~/.claude/skills for Claude Code, --dir ~/.agents/skills for agents that read that one.');
    return results.some((r) => r.outcome === 'differs') ? 1 : 0;
  }
  throw new UsageError('skill needs list, show <name> or install <name>...|--all');
}

async function main(): Promise<number> {
  const { positional, flags } = parse(process.argv.slice(2));
  const command = positional[0];
  if (flags.version) {
    console.log(packageVersion());
    return 0;
  }
  if (command === 'help' || flags.help) {
    console.log(USAGE);
    return 0;
  }
  if (!command) throw new UsageError('a command is needed');
  const run = COMMANDS[command];
  if (!run) throw new UsageError(`unknown command: ${command}`);
  return run(positional, flags);
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error) => {
    if (error instanceof UsageError) {
      console.error(`mw-repomap: ${error.message}`);
      console.error(USAGE);
      process.exitCode = 2;
      return;
    }
    // What a person typed cannot be written (no such row, words that do not fit): a bad argument, exit 2.
    if (error instanceof CapabilityInputError) {
      console.error(`mw-repomap: ${printable(error.message)}`);
      process.exitCode = 2;
      return;
    }
    console.error(`mw-repomap: ${(error as Error).message}`);
    process.exitCode = 1;
  },
);
