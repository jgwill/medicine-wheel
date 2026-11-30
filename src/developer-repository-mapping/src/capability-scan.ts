/**
 * Capabilities, pure: what a git repository provides, read from its own files.
 * Its packages (package.json), its CLIs (a package's `bin`), the commands of
 * a CLI that someone enrolled by naming the file that defines each one, its
 * skills (SKILL.md, or a reader written for a file that defines them in code)
 * and the decisions its code makes (a reader written for the file that makes
 * one) become `capability` nodes of @medicine-wheel/capabilities, and the
 * repository `provides` each one. A row states what the files say, never what a model
 * guesses: a description over 55 words is not cut, the row is
 * `needs-resolution` without a statement. Every row is pending until a person
 * reads it.
 */

import { checkStatement, type CapabilityFacet } from "@medicine-wheel/capabilities";

/**
 * `decision`: a decision a repository's code makes, such as which model runs a
 * mission, one row per decision (Guillaume, jgwill/Miadi#1030, 2026-11-16).
 *
 * `app`: an application a person opens or a service calls, such as a web app,
 * named by its package.json. A person names its folder in the repository's own
 * file; the scan reads that package.json at each commit and never guesses an
 * app (Guillaume, jgwill/medicine-wheel#177, 2026-11-19).
 *
 * A `plugin` is an installable unit named by a manifest. Its agents, commands,
 * hooks and MCP servers are scoped by plugin name. Skills keep their existing
 * capability addresses.
 *
 * A `command` is also a command of a CLI, named `<cli>/<command>`. It names
 * its CLI in `cli` and the CLI lists it in `commands` (format version 5,
 * jgwill/medicine-wheel#188). A person or an agent enrolls it by naming the
 * file that defines it; the scan confirms the file and the CLI at each commit.
 */
export type CapabilityKind = "package" | "cli" | "skill" | "decision" | "app" | "plugin" | "agent" | "command" | "hook" | "mcp-server";

export const CAPABILITY_KINDS: readonly CapabilityKind[] = ["package", "cli", "skill", "decision", "app", "plugin", "agent", "command", "hook", "mcp-server"];

const KIND_PREFIX = new RegExp(`^capability:(${CAPABILITY_KINDS.join("|")})-`);

const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

/** `capability:<kind>-<slug>`: `@miadi/inquiry-weave` → `capability:package-miadi-inquiry-weave`. */
export function capabilityId(kind: CapabilityKind, name: string): string {
  return `capability:${kind}-${slug(name)}`;
}

/** The kind a capability id names, or undefined for a capability no scan wrote. */
export function kindOf(nodeId: string): CapabilityKind | undefined {
  const m = KIND_PREFIX.exec(nodeId);
  return m ? (m[1] as CapabilityKind) : undefined;
}

/** One thing a repository's files say it provides. */
export interface Artefact {
  kind: CapabilityKind;
  name: string;
  /** what the files say it is, uncut */
  description?: string;
  /** the file that says so, relative to the repository */
  path: string;
  /** for a CLI, or a skill inside a package's folder that the package's `files` ship: that package */
  package?: string;
  components?: string[];
  plugin?: string;
  /** for a command of a CLI: the capability address of that CLI */
  cli?: string;
  /** for a CLI: the capability addresses of the commands this commit carries */
  commands?: string[];
}

/** The fields of a package.json the scan reads. Never throws: an unreadable manifest has no name. */
export function parsePackageJson(text: string): {
  name?: string;
  version?: string;
  description?: string;
  bins: string[];
  /** runtime dependencies (dependencies, peerDependencies, optionalDependencies): name → range */
  dependsOn: Record<string, string>;
  /** `"private": true`: never published, so not offered to others */
  private?: boolean;
  /** the `files` list, when the manifest holds one: what a release ships beside its defaults */
  files?: string[];
} {
  try {
    const p = JSON.parse(text) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
    const name = str(p.name);
    const version = str(p.version);
    const description = str(p.description);
    let bins: string[] = [];
    if (typeof p.bin === "string" && name) bins = [name.replace(/^@[^/]+\//, "")];
    else if (p.bin && typeof p.bin === "object") bins = Object.keys(p.bin as Record<string, unknown>);
    const dependsOn: Record<string, string> = {};
    for (const key of ["optionalDependencies", "peerDependencies", "dependencies"]) {
      const deps = p[key];
      if (deps && typeof deps === "object") {
        for (const [dep, range] of Object.entries(deps as Record<string, unknown>)) if (typeof range === "string") dependsOn[dep] = range;
      }
    }
    const files = Array.isArray(p.files) ? p.files.filter((f): f is string => typeof f === "string" && f.trim() !== "") : undefined;
    return { ...(name ? { name } : {}), ...(version ? { version } : {}), ...(description ? { description } : {}), bins, dependsOn, ...(p.private === true ? { private: true } : {}), ...(files ? { files } : {}) };
  } catch {
    return { bins: [], dependsOn: {} };
  }
}

/** `name` and `description` from a SKILL.md front matter, plain, quoted or folded (`>`, `|`). */
export function parseSkillFrontMatter(text: string): { name?: string; description?: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return {};
  const lines = m[1].split(/\r?\n/);
  const field = (key: string): string | undefined => {
    const i = lines.findIndex((l) => new RegExp(`^${key}:`).test(l));
    if (i < 0) return undefined;
    let value = lines[i].slice(key.length + 1).trim();
    if (/^[>|][+-]?$/.test(value)) {
      const folded: string[] = [];
      for (const l of lines.slice(i + 1)) {
        if (/^\S/.test(l)) break;
        folded.push(l.trim());
      }
      value = folded.join(" ").trim();
    }
    value = value.replace(/^(["'])([\s\S]*)\1$/, "$2").trim();
    return value || undefined;
  };
  const name = field("name");
  const description = field("description");
  return { ...(name ? { name } : {}), ...(description ? { description } : {}) };
}

/** A package folder as a declaration names it: no leading `./`, no trailing slash, `.` for the root. */
function packageFolderGlob(glob: string): string {
  const dir = glob.trim().replace(/^\.\//, "").replace(/\/+$/, "");
  return dir === "" ? "." : dir;
}

/**
 * The folders a repository declares as its packages. `.` is the root, always
 * read: npm and pnpm both count the root as a package of its own workspace.
 * Then `workspaces` of the root package.json (an array, or `{ packages }`),
 * else the `packages:` list of pnpm-workspace.yaml. Then `declared`, the
 * folders the repository's own capability file names in its header: for a
 * repository whose packages sit in folders that no package manager joins, or a
 * workspace that leaves some out (jgwill/medicine-wheel#185). Only `dir` and
 * `dir/*` are expanded.
 */
export function workspaceGlobs(rootPackageJson?: string, pnpmWorkspace?: string, declared: readonly string[] = []): string[] {
  let managed: string[] = [];
  try {
    const root = rootPackageJson ? (JSON.parse(rootPackageJson) as { workspaces?: unknown }) : {};
    const w = root.workspaces;
    const list = Array.isArray(w) ? w : w && typeof w === "object" ? (w as { packages?: unknown }).packages : undefined;
    if (Array.isArray(list)) managed = list.filter((x): x is string => typeof x === "string");
  } catch {
    // an unreadable root manifest declares nothing
  }
  if (!managed.length && pnpmWorkspace) {
    const block = /(^|\n)packages:\s*\n((?:[ \t]+-[^\n]*\n?)+)/.exec(pnpmWorkspace);
    if (block) {
      managed = block[2]
        .split("\n")
        .map((l) => l.replace(/^[ \t]+-\s*/, "").replace(/\s+#.*$/, "").replace(/^['"]|['"]$/g, "").trim())
        .filter(Boolean);
    }
  }
  const globs = ["."];
  for (const glob of [...managed, ...declared]) {
    const dir = packageFolderGlob(glob);
    if (!globs.includes(dir)) globs.push(dir);
  }
  return globs;
}

/** The folder of a package.json: `""` for the root's, `a/b` for `a/b/package.json`. */
export function packageFolder(manifest: string): string {
  return manifest === "package.json" ? "" : manifest.replace(/\/package\.json$/, "");
}

function filesEntryPattern(entry: string): RegExp {
  const parts = entry.split("/");
  let re = "^";
  parts.forEach((part, i) => {
    const last = i === parts.length - 1;
    if (part === "**") {
      re += last ? ".*" : "(?:[^/]+/)*";
      return;
    }
    re += part.replace(/[.+^$(){}|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]");
    if (!last) re += "/";
  });
  return new RegExp(`${re}(?:/.*)?$`);
}

/**
 * Whether a package's `files` list ships a path inside its folder. A folder
 * entry ships what it holds; `*`, `**` and `?` are read as npm reads them; a
 * later `!entry` takes back what an earlier one gave. A manifest with no
 * `files` list answers false: what it ships then depends on ignore files the
 * scan does not read, and the scan never guesses.
 */
export function shipsFile(files: readonly string[] | undefined, relative: string): boolean {
  let shipped = false;
  for (const raw of files ?? []) {
    const negated = raw.startsWith("!");
    const entry = (negated ? raw.slice(1) : raw).trim().replace(/^\.\//, "").replace(/^\/+/, "").replace(/\/+$/, "");
    if (!entry) continue;
    if (filesEntryPattern(entry).test(relative)) shipped = !negated;
  }
  return shipped;
}

const NOT_A_PACKAGE_FOLDER = /(^|\/)(node_modules|archives?|archived-[^/]*|dist|\.next|tests?|__tests__|fixtures?|__fixtures__|examples?|templates?)\//;

/**
 * The package.json files a commit holds that a scan did not read, nearest the
 * root first: candidates for a declaration, outside dependencies, archives,
 * build output, tests, fixtures, examples and templates. A package that is
 * published from one of those folders is still read when its folder is declared.
 */
export function unreadPackageManifests(files: readonly string[], read: readonly string[]): string[] {
  const seen = new Set(read);
  const depth = (f: string) => f.split("/").length;
  return files
    .filter((f) => /(^|\/)package\.json$/.test(f) && !seen.has(f) && !NOT_A_PACKAGE_FOLDER.test(f))
    .sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0));
}

/** The package.json paths of a repository's declared packages, among the files it holds. */
export function packageManifests(globs: readonly string[], files: readonly string[]): string[] {
  const manifests = new Set<string>();
  const held = new Set(files);
  for (const glob of globs) {
    const dir = glob.replace(/^\.\//, "").replace(/\/+$/, "");
    if (dir === "." || dir === "") {
      if (held.has("package.json")) manifests.add("package.json");
    } else if (dir.endsWith("/*")) {
      const base = `${dir.slice(0, -2)}/`;
      for (const f of files) {
        const rest = f.startsWith(base) ? f.slice(base.length) : "";
        if (/^[^/]+\/package\.json$/.test(rest)) manifests.add(f);
      }
    } else if (held.has(`${dir}/package.json`)) {
      manifests.add(`${dir}/package.json`);
    }
  }
  return [...manifests].sort();
}

/** The SKILL.md files a repository holds, outside dependencies and archives. */
/**
 * The address a person cites a capability by, in an episode, an issue, an
 * inquiry, a ceremony diary or a circle turn (Episode 568's Capability
 * Registry, the scheme decided by William on 2026-11-01), for the repository
 * that provides it: `miadi-capability://jgwill/medicine-wheel/cli/mw`.
 */
export function capabilityAddress(repository: string, kind: CapabilityKind, name: string): string {
  return `miadi-capability://${repository.replace(/^repository:/, "")}/${kind}/${name}`;
}

/**
 * A capability a repository defines in code rather than in a file of its own,
 * read by a reader written for that repository and that file, never guessed
 * from a name (Episode 568, P15). `read` gets the file's text at the scanned
 * commit and answers what it defines.
 */
export interface CodeReader {
  /** `repository:<owner>/<name>`, compared case-folded */
  repository: string;
  path: string;
  read(text: string): Artefact[];
}

/**
 * The medicine wheel's skills: `cli/skills.ts` defines each one as a
 * `{ name, title, description, target, … }` record, and `mw skill install` /
 * `mwsrv skill install` write it out as a SKILL.md. The statement is the
 * record's own description.
 */
export function medicineWheelSkills(text: string): Artefact[] {
  const out: Artefact[] = [];
  const re = /\{\s*name:\s*'([a-z0-9][a-z0-9-]*)',\s*title:\s*'(?:[^'\\\n]|\\.)*',\s*description:\s*'((?:[^'\\\n]|\\.)*)',\s*target:\s*'(?:cli|srv)'/g;
  for (const m of text.matchAll(re)) {
    out.push({ kind: "skill", name: m[1]!, description: m[2]!.replace(/\\(.)/g, "$1"), path: "cli/skills.ts" });
  }
  return out;
}

/**
 * Which Claude Code model a Miadi Factory mission launches on, decided in
 * `packages/connector/src/claude-models.ts` (jgwill/Miadi#943). The decision is
 * named by the contract the file declares (`MODEL_ROUTING_CONTRACT`), which every
 * routing receipt carries, and stated by the first paragraph of the file's
 * opening comment. A file that no longer declares the contract or no longer
 * exports `routeModel` makes no decision this reader can name.
 */
export function miadiModelRouting(text: string): Artefact[] {
  const contract = /^export const MODEL_ROUTING_CONTRACT = "([a-z0-9][a-z0-9._-]*)";$/m.exec(text)?.[1];
  if (!contract || !/^export async function routeModel\(/m.test(text)) return [];
  const opening = /^\/\*\*\r?\n([\s\S]*?)\*\//.exec(text)?.[1];
  const paragraph: string[] = [];
  for (const l of opening?.split(/\r?\n/) ?? []) {
    const words = l.replace(/^\s*\*\s?/, "").trim();
    if (!words) {
      if (paragraph.length) break;
      continue;
    }
    paragraph.push(words);
  }
  const description = paragraph.join(" ");
  return [{ kind: "decision", name: contract, ...(description ? { description } : {}), path: "packages/connector/src/claude-models.ts" }];
}

/** The readers written so far, one per repository file that defines capabilities in code. */
export const CODE_READERS: readonly CodeReader[] = [
  { repository: "repository:jgwill/medicine-wheel", path: "cli/skills.ts", read: medicineWheelSkills },
  { repository: "repository:jgwill/Miadi", path: "packages/connector/src/claude-models.ts", read: miadiModelRouting },
];

export function skillFiles(files: readonly string[]): string[] {
  return files
    .filter((f) => /(^|\/)SKILL\.md$/.test(f))
    .filter((f) => !/(^|\/)(node_modules|archives?|archived-[^/]*|dist|\.next)\//.test(f))
    .sort();
}

export interface CapabilityRowContext {
  /** `repository:<owner>/<name>` */
  repository: string;
  /** the commit the files were read at */
  commit: string;
  observedBy: string;
  /** ISO 8601 */
  observedAt: string;
}

/**
 * Characters that never reach a terminal or a page from a file someone else
 * committed: control characters, bidirectional controls, and the line and
 * paragraph separators.
 */
export const UNSAFE_CHARACTER = /[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

export const holdsUnsafeCharacter = (text: string): boolean => UNSAFE_CHARACTER.test(text);

/** A length as a person and JSON Schema count it: in code points, not UTF-16 units. */
export const codePoints = (text: string): number => [...text].length;

/** The longest statement a row holds, in code points. */
export const STATEMENT_MAX_CHARACTERS = 1200;

/**
 * The statement a file's description makes: each run of whitespace (a line
 * break included) read as one space. None when what is left holds an unsafe
 * character, is longer than {@link STATEMENT_MAX_CHARACTERS}, or does not fit
 * 55 words, so the scan never writes words its own reader refuses.
 */
export function statementFromFiles(description: string | undefined): string | undefined {
  if (!description) return undefined;
  const text = description.replace(/\s+/g, " ").trim();
  if (!text || holdsUnsafeCharacter(text) || codePoints(text) > STATEMENT_MAX_CHARACTERS) return undefined;
  return checkStatement(text).fits ? text : undefined;
}

/**
 * Capability rows for one repository. One row per id: two files naming the
 * same skill are one capability with both files as its grounding.
 */
export function capabilityRows(artefacts: readonly Artefact[], ctx: CapabilityRowContext): CapabilityFacet[] {
  const where = `${ctx.repository.replace(/^repository:/, "")}@${ctx.commit.slice(0, 12)}`;
  const rows = new Map<string, CapabilityFacet>();
  for (const a of artefacts) {
    const nodeId = capabilityId(a.kind, a.name);
    const grounding = `${where}:${a.path}`;
    const existing = rows.get(nodeId);
    if (existing) {
      if (!existing.grounding.includes(grounding)) existing.grounding.push(grounding);
      continue;
    }
    const statement = statementFromFiles(a.description);
    rows.set(nodeId, {
      nodeId,
      name: a.name,
      ...(statement ? { statement } : {}),
      status: statement ? "clear" : "needs-resolution",
      providedBy: [ctx.repository],
      ...(a.components?.length ? { components: a.components } : {}),
      ...(a.plugin ? { plugin: a.plugin } : {}),
      ...(a.cli ? { cli: a.cli } : {}),
      ...(a.commands?.length ? { commands: a.commands } : {}),
      statedBy: ctx.observedBy,
      statedAt: ctx.observedAt,
      grounding: [grounding],
      revision: "pending",
    });
  }
  return [...rows.values()];
}

const providersKey = (row: CapabilityFacet) => row.providedBy.map((p) => p.toLowerCase()).sort().join(",");

/**
 * Rows from several repositories as one inventory. Each repository speaks for
 * what it provides: two repositories with a capability of the same kind and
 * name (a fork and its upstream, or two tools with one command name) are two
 * rows with one id, each with its own provider, words and attribution, so
 * neither one's statement is ever shown as the other's. Rows of the same
 * provider for one id are one row with the files of both as its grounding.
 */
export function mergeCapabilityRows(rows: readonly CapabilityFacet[]): CapabilityFacet[] {
  const merged = new Map<string, CapabilityFacet>();
  for (const row of rows) {
    const key = `${row.nodeId}\u0000${providersKey(row)}`;
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...row, providedBy: [...row.providedBy], grounding: [...row.grounding] });
      continue;
    }
    for (const g of row.grounding) if (!existing.grounding.includes(g)) existing.grounding.push(g);
  }
  return [...merged.values()].sort((a, b) => (a.nodeId < b.nodeId ? -1 : a.nodeId > b.nodeId ? 1 : 0) || (providersKey(a) < providersKey(b) ? -1 : providersKey(a) > providersKey(b) ? 1 : 0));
}

/** One `provides` edge: a repository provides a capability, said by whoever said the capability. */
export interface ProvidesEdge {
  from: string;
  to: string;
  type: "provides";
  statedBy: string;
  statedAt: string;
  grounding: string[];
  revision: CapabilityFacet["revision"];
}

/** The `provides` edges a set of capability rows holds, one per provider. */
export function providesEdges(capabilities: readonly CapabilityFacet[]): ProvidesEdge[] {
  return capabilities.flatMap((c) =>
    c.providedBy.map((from) => ({
      from,
      to: c.nodeId,
      type: "provides" as const,
      statedBy: c.statedBy,
      statedAt: c.statedAt,
      grounding: c.grounding,
      revision: c.revision,
    })),
  );
}

/** The capabilities a repository provides, matched case-folded, by kind then id. */
export function capabilitiesOf(repository: string, capabilities: readonly CapabilityFacet[]): CapabilityFacet[] {
  const id = (repository.startsWith("repository:") ? repository : `repository:${repository}`).toLowerCase();
  return capabilities.filter((c) => c.providedBy.some((p) => p.toLowerCase() === id));
}
