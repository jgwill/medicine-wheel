#!/usr/bin/env node

/**
 * mw — Medicine Wheel CLI
 *
 * Talks to the running HTTP server by default (MW_API_URL).
 * Falls back to MCP via JSON-RPC (node mcp/dist/index.js).
 *
 * Usage:  mw <command> [args...]
 */

import { spawnSync } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import { viewSkills, installSkill, explainSkillRunUnavailable } from './skills';
import { registerEpisodeBeats, describeArc } from './beats-register';
import { cmdOrient } from './orientation';
import { asyncApiDocument, shortName, wheelEventsJsonSchema, type WheelEvent } from '@medicine-wheel/events';

// ── Config ────────────────────────────────────────────────────────
const MW_API_URL = process.env.MW_API_URL ?? 'http://localhost:8040';
const MW_FORMAT = process.env.MW_FORMAT ?? 'pretty';

function resolvePackageRoot(): string {
  try {
    const scriptDir = path.dirname(fs.realpathSync(process.argv[1]));
    return path.resolve(scriptDir, '..', '..');
  } catch {
    return process.cwd();
  }
}

function resolveMcpPath(): string {
  if (process.env.MW_MCP_PATH) return process.env.MW_MCP_PATH;
  const packageRoot = resolvePackageRoot();

  try {
    const scriptDir = path.dirname(fs.realpathSync(process.argv[1]));
    // dist/cli/mw.js → ../../mcp/dist/index.js
    const fromScript = path.resolve(scriptDir, '..', '..', 'mcp', 'dist', 'index.js');
    if (fs.existsSync(fromScript)) return fromScript;
  } catch { /* ignore */ }

  const fromCwd = path.join(process.cwd(), 'mcp', 'dist', 'index.js');
  if (fs.existsSync(fromCwd)) return fromCwd;

  // Optional installed @medicine-wheel/mcp package, if available.
  const fromModules = path.join(
    packageRoot, 'node_modules', '@medicine-wheel', 'mcp', 'dist', 'index.js',
  );
  if (fs.existsSync(fromModules)) return fromModules;

  // The package itself, not a file inside it. @medicine-wheel/mcp has an
  // `exports` map whose "." is ./dist/index.js (the server) and which does not
  // export "./dist/index.js", so resolving that subpath throws
  // ERR_PACKAGE_PATH_NOT_EXPORTED. A global install of app and mcp side by side
  // (`npm i -g @medicine-wheel/app @medicine-wheel/mcp`) therefore found no
  // server, and every installed `mw chart` said "MCP server path not found"
  // until 0.24.1. Found by RELEASING.md step 7 on 0.24.0.
  try {
    return require.resolve('@medicine-wheel/mcp', {
      paths: [packageRoot, process.cwd()],
    });
  } catch {
    // Fall through to empty result below.
  }

  return '';
}

const MW_MCP_PATH = resolveMcpPath();

// ── Colors ────────────────────────────────────────────────────────
const C = {
  east:  '\x1b[33m',
  south: '\x1b[31m',
  west:  '\x1b[34m',
  north: '\x1b[37m',
  green: '\x1b[32m',
  dim:   '\x1b[2m',
  bold:  '\x1b[1m',
  reset: '\x1b[0m',
};

// ── Exit codes ────────────────────────────────────────────────────
// A command that did not do what it was asked must never exit 0.
//   0  the command did what it said
//   1  the command ran and failed
//   2  usage error — unknown command / sub-command, or a missing argument
//   3  the sub-command is recognised but has no implementation yet
const EXIT_USAGE = 2;
const EXIT_UNIMPLEMENTED = 3;

/**
 * Report an unknown sub-command and mark the process as failed.
 *
 * Uses `process.exitCode` rather than `process.exit()` so buffered stderr is
 * flushed before the process leaves.
 */
function unknownSub(group: string, sub: string, available: string[]): void {
  console.error(`${C.south}Unknown ${group} sub-command: ${sub}${C.reset}`);
  console.error(`  Available: ${available.join(', ')}`);
  process.exitCode = EXIT_USAGE;
}

// ── Arg parsing ───────────────────────────────────────────────────
interface ParsedArgs {
  flags: Record<string, string | boolean>;
  positional: string[];
}

function parseArgs(argv: string[]): ParsedArgs {
  const args = argv.slice(2);
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--') {
      positional.push(...args.slice(i + 1));
      break;
    } else if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('-')) {
        flags[key] = args[++i];
      } else {
        flags[key] = true;
      }
    } else if (arg.startsWith('-') && arg.length === 2) {
      const key = arg.slice(1);
      const next = args[i + 1];
      if (next !== undefined && !next.startsWith('-')) {
        flags[key] = args[++i];
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(arg);
    }
  }

  return { flags, positional };
}

// ── HTTP API ──────────────────────────────────────────────────────
async function api(method: string, urlPath: string, body?: unknown): Promise<unknown> {
  const url = `${MW_API_URL}${urlPath}`;
  const opts: RequestInit = { method, headers: { 'Content-Type': 'application/json' } };
  if (body !== undefined) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  return res.json();
}

async function checkApi(): Promise<boolean> {
  try {
    const res = await fetch(`${MW_API_URL}/api/directions`, {
      signal: AbortSignal.timeout(2000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

// ── MCP JSON-RPC ──────────────────────────────────────────────────
// One MCP session per command, over the server's stdio. The stdio transport
// reads newline-delimited JSON-RPC messages, and a client opens the session
// with `initialize` and the `notifications/initialized` notification before
// any request.
//
// Until 0.24.0 this sent a lone request with no handshake and no trailing
// newline. The server never read a complete message, answered nothing, and
// every `mw chart` and `mw tools` command printed nothing and exited 0
// (Miadi Chronicle Episode 297, finding F1).
const MCP_PROTOCOL_VERSION = '2025-06-18';
const MCP_REQUEST_ID = 2;

function mcpRaw(rpcMethod: string, params: Record<string, unknown>): string {
  if (!MW_MCP_PATH) {
    console.error('Error: MCP server path not found. Set MW_MCP_PATH or use the HTTP server via MW_API_URL.');
    process.exit(1);
  }

  const messages = [
    {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: 'mw', version: '1' } },
    },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: MCP_REQUEST_ID, method: rpcMethod, params },
  ];
  const result = spawnSync('node', [MW_MCP_PATH], {
    input: messages.map((m) => JSON.stringify(m) + '\n').join(''),
    encoding: 'utf8',
    timeout: 10000,
    maxBuffer: 64 * 1024 * 1024,
  });

  if (result.error) {
    console.error('MCP error:', result.error.message);
    process.exitCode = 1;
    return '';
  }

  // One JSON line per response; keep the one that answers the request.
  for (const line of (result.stdout ?? '').split('\n')) {
    const text = line.trim();
    if (!text) continue;
    try {
      if (JSON.parse(text)?.id === MCP_REQUEST_ID) return text;
    } catch { /* not a JSON-RPC line */ }
  }

  const stderrTail = (result.stderr ?? '').trim().split('\n').slice(-5).join('\n');
  console.error(`MCP error: no response to ${rpcMethod} from ${MW_MCP_PATH} (exit ${result.status ?? result.signal})`);
  if (stderrTail) console.error(stderrTail);
  process.exitCode = 1;
  return '';
}

function mcpCall(toolName: string, args: Record<string, unknown>): void {
  const raw = mcpRaw('tools/call', { name: toolName, arguments: args });
  if (!raw) return;
  try {
    const data = JSON.parse(raw);
    const text = data?.result?.content?.[0]?.text ?? raw;
    if (data?.error || data?.result?.isError || toolSaysError(text)) process.exitCode = 1;
    pp(text);
  } catch {
    pp(raw);
  }
}

/** The tools answer a failure with `{ "status": "error", ... }` rather than throwing. */
function toolSaysError(text: string): boolean {
  try {
    return JSON.parse(text)?.status === 'error';
  } catch {
    return false;
  }
}

// ── Pretty print ──────────────────────────────────────────────────
function pp(raw: string): void {
  if (MW_FORMAT === 'json') { console.log(raw); return; }
  if (MW_FORMAT === 'quiet') return;
  try {
    const data = JSON.parse(raw);
    console.log(JSON.stringify(data, null, 2));
  } catch {
    console.log(raw);
  }
}

function ppValue(val: unknown): void {
  pp(JSON.stringify(val));
}

// ── Help ──────────────────────────────────────────────────────────
function cmdHelp(): void {
  console.log(`
${C.bold}🌿 mw — Medicine Wheel CLI${C.reset}

  ORIENTATION
    mw orient "<outcome>"                  Which orientation does this call for?
      [--restores "<prior state>"]         A prior state you are returning to
      [--evidence "<when it existed>"]     When that state was actually true

    Ask before problem-solving, debugging, fixing, troubleshooting, root-cause
    or creative-problem-solving work. It reads the claim you supply:

      --restores named  → a restore; a gap analysis looks for what is missing,
                          then the turn to the creative orientation follows
      --restores absent → you are creating; structural tension is the instrument

    Urgency is not evidence — under pressure every situation feels like a fire.
    It reports and offers a restatement; it never refuses.

  CEREMONY LIFECYCLE
    mw ceremony open <intention>           Open ceremony (starts in East)
    mw ceremony close <id> [summary]       Close ceremony
    mw ceremony list [--direction east]    List ceremonies
    mw ceremony get <id>                   Get ceremony by ID

  DIRECTIONS
    mw direction [east|south|west|north]   Show direction metadata
    mw directions                          Show all four directions

  CYCLES
    mw cycle create <research_question>    Create research cycle
    mw cycle list                          List all cycles
    mw cycle advance <id> <direction>      Advance cycle direction

  NODES
    mw node create <name> <type> <desc>    Create relational node
    mw node list [--type human] [--direction east]
    mw node get <id>                       Get node by ID
    mw node search <query>                 Search nodes

  NARRATIVE
    mw beat create <dir> <title> <desc>    Create narrative beat
    mw beat register <episode-dir>         Register authored beats via the door
    mw beat register <episode-dir> --dry-run   Check legality, write nothing
    mw beat list [--direction east]        List beats
    mw arc <cycle_id>                      Get narrative arc

  STRUCTURAL TENSION
    mw chart create <outcome> <reality> <dir>        Create STC
    mw chart list [--direction east]                  List charts
    mw chart progress <id>                            Get progress
    mw chart get <id>                                 The chart, whole
    mw chart delay <chart> <step> <resolve_by> <reason> --by <who>
      [--primary <text>] [--wake-on <cue>]            Choose to delay a step's resolution
      [--session <id> --cwd <dir> --resume <cmd>]     ...with the session to rehydrate
      [--trace <miadi-...> --rehydrate-with <miadi-...>]  ...its LLMOps trace and rehydrating prompt
      [--follow-up-prompt <miadi-...> --follow-up-text <text> --follow-up-by <who>]
                                                      ...the follow-up prompt composed now
    mw chart delayed [--within <days>] [--all]        Delays by resolve_by, owed first
    mw chart end-delay <chart> <step> <rehydrated|released> --by <who> [--note <text>]
    mw mmot <chart_id> <expected> <actual> <analysis> MMOT review

  RELATIONS
    mw edge create <from> <to> <type>     Create edge
    mw edge list [--node <id>]            List edges
    mw web <node_id> [depth]              Relational web

  VALIDATION
    mw validate wilson <description>       Wilson paradigm check
    mw validate ocap <data_plan_json>      OCAP® compliance check
    mw validate accountability <plan_json> Accountability audit
    mw validate bridge <concept> [dir]     Two-Eyed Seeing bridge

  SKILLS
    mw skill view                          List available CLI skills
    mw skill install [name]                Install a skill (or all)
    mw skill run <name>                    NOT AVAILABLE — skills are definitions,
                                           not programs. Exits ${EXIT_UNIMPLEMENTED}.

  MEMORY
    mw memory store <key> <value> [dir]   Store relational memory

  EVENTS (what happened on the wheel, kept in events.jsonl)
    mw events [--type cycle.] [--subject <id>] [--correlation <id>]
              [--since <iso>] [--limit 20]  List events, newest first
    mw events status                       What each destination owes and promises
    mw events publish                      Send what waits now, to every destination
    mw events replay <event-id|all> [--publisher <name>]  Send again from that event
    mw events sync                         Commit (and push) events.jsonl now
    mw events schema [--asyncapi]          Print the JSON Schema (or AsyncAPI)

  SYSTEM
    mw status                              Show system status
    mw tools                               List all MCP tools
    mw help                                This help

  ENVIRONMENT
    MW_API_URL   API base URL (default: http://localhost:8040)
    MW_MCP_PATH  Optional MCP server path (auto-detected when locally available)
    MW_FORMAT    Output format: pretty (default), json, quiet
`);
}

// ── Status ────────────────────────────────────────────────────────
async function cmdStatus(): Promise<void> {
  console.log(`${C.bold}🌿 Medicine Wheel Status${C.reset}\n`);

  const apiOk = await checkApi();
  if (apiOk) {
    console.log(`  ${C.green}✓${C.reset} API: ${MW_API_URL}`);
  } else {
    console.log(`  ${C.south}✗${C.reset} API: ${MW_API_URL} (not reachable)`);
  }

  if (MW_MCP_PATH && fs.existsSync(MW_MCP_PATH)) {
    console.log(`  ${C.green}✓${C.reset} MCP: ${MW_MCP_PATH}`);
  } else {
    console.log(`  ${C.south}✗${C.reset} MCP: not found (set MW_MCP_PATH)`);
  }

  // Locate store relative to cwd
  const storeDir = process.env.MW_DATA_DIR
    ?? path.join(process.cwd(), '.mw', 'store');
  if (fs.existsSync(storeDir)) {
    const count = (file: string): number => {
      try {
        return fs.readFileSync(path.join(storeDir, file), 'utf8')
          .split('\n').filter(Boolean).length;
      } catch { return 0; }
    };
    console.log(`  ${C.green}✓${C.reset} Store: ${storeDir}`);
    console.log(
      `    ${C.dim}${count('nodes.jsonl')} nodes · ` +
      `${count('edges.jsonl')} edges · ` +
      `${count('ceremonies.jsonl')} ceremonies · ` +
      `${count('cycles.jsonl')} cycles · ` +
      `${count('beats.jsonl')} beats · ` +
      `${count('charts.jsonl')} charts${C.reset}`,
    );
  } else {
    console.log(`  ${C.south}✗${C.reset} Store: .mw/store/ not found`);
  }

  console.log('');
}

// ── Tools ─────────────────────────────────────────────────────────
function cmdTools(): void {
  const raw = mcpRaw('tools/list', {});
  if (!raw) return;
  try {
    const data = JSON.parse(raw);
    const tools: Array<{ name: string; description: string }> = data?.result?.tools ?? [];
    console.log(`\n  ${C.bold}${tools.length} tools available:${C.reset}\n`);
    for (const t of tools) {
      const desc = t.description.length > 70
        ? t.description.slice(0, 67) + '...'
        : t.description;
      console.log(`  ${t.name.padEnd(42)} ${C.dim}${desc}${C.reset}`);
    }
    console.log('');
  } catch {
    pp(raw);
  }
}

// ── Ceremony ──────────────────────────────────────────────────────
async function cmdCeremony(
  positional: string[],
  flags: Record<string, string | boolean>,
): Promise<void> {
  const sub = positional[0] ?? 'list';

  switch (sub) {
    case 'open':
      mcpCall('mw_ceremony_open', {
        intention: positional.slice(1).join(' ') || 'Opening ceremony',
      });
      break;
    case 'close':
      mcpCall('mw_ceremony_close', {
        ceremony_id: positional[1] ?? '',
        summary: positional.slice(2).join(' ') || 'Ceremony complete',
      });
      break;
    case 'get':
      mcpCall('get_ceremony', { ceremony_id: positional[1] ?? '' });
      break;
    case 'list': {
      const dir = flags['direction'] ?? flags['d'];
      const apiAvailable = await checkApi();
      if (apiAvailable) {
        const params = dir ? `?direction=${dir}` : '';
        ppValue(await api('GET', `/api/ceremonies${params}`));
      } else {
        mcpCall('list_ceremonies', {});
      }
      break;
    }
    default:
      unknownSub('ceremony', sub, ['open', 'close', 'get', 'list']);
  }
}

// ── Direction ─────────────────────────────────────────────────────
async function cmdDirection(positional: string[]): Promise<void> {
  const dir = positional[0];
  if (!dir) { await cmdDirections(); return; }
  mcpCall('mw_get_direction', { direction: dir });
}

async function cmdDirections(): Promise<void> {
  const apiAvailable = await checkApi();
  if (apiAvailable) {
    const dirs = await api('GET', '/api/directions') as Array<{
      name: string; ojibwe: string; season: string;
      medicine?: string[]; teachings?: string[];
    }>;
    const icons: Record<string, string> = {
      east: '🌅', south: '🔥', west: '🌊', north: '❄️',
    };
    const colors: Record<string, string> = {
      east: C.east, south: C.south, west: C.west, north: C.north,
    };
    console.log('');
    for (const d of dirs) {
      const icon = icons[d.name] ?? '🌿';
      const color = colors[d.name] ?? C.reset;
      console.log(`  ${icon} ${color}${d.name.toUpperCase().padEnd(6)}${C.reset} (${d.ojibwe}) — ${d.season}`);
      if (d.medicine?.length) {
        console.log(`    ${C.dim}Medicine: ${d.medicine.join(', ')}${C.reset}`);
      }
      if (d.teachings?.length) {
        console.log(`    ${C.dim}${d.teachings.slice(0, 2).join(', ')}${C.reset}`);
      }
      console.log('');
    }
  } else {
    for (const d of ['east', 'south', 'west', 'north']) {
      mcpCall('mw_get_direction', { direction: d });
    }
  }
}

// ── Cycle ─────────────────────────────────────────────────────────
async function cmdCycle(positional: string[]): Promise<void> {
  const sub = positional[0] ?? 'list';

  switch (sub) {
    case 'create': {
      const question = positional.slice(1).join(' ');
      const apiAvailable = await checkApi();
      if (apiAvailable) {
        ppValue(await api('POST', '/api/narrative/cycles', {
          research_question: question,
          current_direction: 'east',
        }));
      } else {
        mcpCall('create_research_cycle', {
          research_question: question,
          current_direction: 'east',
        });
      }
      break;
    }
    case 'list': {
      const apiAvailable = await checkApi();
      if (apiAvailable) {
        const cycles = await api('GET', '/api/narrative/cycles') as Array<{
          id: string; research_question: string; current_direction?: string;
          wilson_alignment?: number; ocap_compliant?: boolean; archived?: boolean;
        }>;
        const icons: Record<string, string> = {
          east: '🌅', south: '🔥', west: '🌊', north: '❄️',
        };
        console.log('');
        for (const c of cycles) {
          const d = c.current_direction ?? 'east';
          const icon = icons[d] ?? '🌿';
          const archived = c.archived ? ' [archived]' : '';
          console.log(`  ${icon} ${c.id.slice(0, 30)}`);
          console.log(`    "${c.research_question}"`);
          console.log(`    Direction: ${d} · Wilson: ${c.wilson_alignment ?? 0} · OCAP: ${c.ocap_compliant ?? false}${archived}`);
          console.log('');
        }
      } else {
        mcpCall('list_cycles', {});
      }
      break;
    }
    case 'advance':
      mcpCall('update_cycle_direction', {
        cycle_id: positional[1] ?? '',
        new_direction: positional[2] ?? '',
      });
      break;
    case 'get':
      mcpCall('get_cycle', { cycle_id: positional[1] ?? '' });
      break;
    case 'arc':
      mcpCall('get_narrative_arc', { cycle_id: positional[1] ?? '' });
      break;
    default:
      unknownSub('cycle', sub, ['create', 'list', 'advance', 'get', 'arc']);
  }
}

// ── Node ──────────────────────────────────────────────────────────
async function cmdNode(
  positional: string[],
  flags: Record<string, string | boolean>,
): Promise<void> {
  const sub = positional[0] ?? 'list';

  switch (sub) {
    case 'create': {
      const [, name, type, ...descParts] = positional;
      const desc = descParts.join(' ');
      const apiAvailable = await checkApi();
      if (apiAvailable) {
        ppValue(await api('POST', '/api/nodes', { name, type, description: desc }));
      } else {
        mcpCall('create_relational_node', { name, type, description: desc });
      }
      break;
    }
    case 'list': {
      const type = flags['type'] ?? flags['t'];
      const dir = flags['direction'] ?? flags['d'];
      const params = new URLSearchParams();
      if (type && typeof type === 'string') params.set('type', type);
      if (dir && typeof dir === 'string') params.set('direction', dir);
      const query = params.toString() ? `?${params}` : '';
      const apiAvailable = await checkApi();
      if (apiAvailable) {
        const nodes = await api('GET', `/api/nodes${query}`) as Array<{
          id: string; name: string; type?: string; direction?: string;
        }>;
        const icons: Record<string, string> = {
          human: '👤', land: '🌍', spirit: '✨',
          ancestor: '👴', future: '🌱', knowledge: '📚',
        };
        for (const n of nodes) {
          const icon = icons[n.type ?? ''] ?? '•';
          const dStr = n.direction ? ` [${n.direction}]` : '';
          console.log(`  ${icon} ${n.name}${dStr}`);
          console.log(`    ${n.id}`);
        }
        console.log(`\n  ${nodes.length} nodes`);
      } else {
        mcpCall('list_relational_nodes', {});
      }
      break;
    }
    case 'get':
      mcpCall('get_relational_node', { node_id: positional[1] ?? '' });
      break;
    case 'search':
      mcpCall('search_nodes', { query: positional.slice(1).join(' ') });
      break;
    default:
      unknownSub('node', sub, ['create', 'list', 'get', 'search']);
  }
}

// ── Beat ──────────────────────────────────────────────────────────
async function cmdBeat(positional: string[], flags: Record<string, string | boolean> = {}): Promise<void> {
  const sub = positional[0] ?? 'list';

  switch (sub) {
    case 'register': {
      const dir = positional[1];
      if (!dir) {
        console.error('Usage: mw beat register <episode-dir> [--dry-run]');
        console.error('  Registers an episode\'s authored beats through the authoring door.');
        process.exit(2);
      }
      try {
        const out = await registerEpisodeBeats(dir, {
          apiUrl: MW_API_URL,
          dryRun: flags['dry-run'] === true,
        });

        if (out.rejected.length > 0) {
          console.error(`${C.south}${out.rejected.length} beat(s) rejected — nothing was written${C.reset}`);
          for (const r of out.rejected) {
            console.error(`  ${r.id}`);
            for (const v of r.violations) console.error(`    ${v}`);
          }
          process.exit(1);
        }

        if (flags['dry-run'] === true) {
          console.log(`${C.green}dry run — all beats are legal, nothing written${C.reset}`);
          break;
        }

        if (out.cycleCreated) console.log(`${C.dim}cycle created:${C.reset} ${out.cycleId}`);
        console.log(`${C.green}registered ${out.registered.length}${C.reset}${out.skipped.length ? `  ${C.dim}(${out.skipped.length} already present)${C.reset}` : ''}`);

        const all = (await api('GET', '/api/narrative/beats')) as any[];
        const scoped = out.cycleId ? all.filter(b => b.cycle_id === out.cycleId) : all;
        console.log('');
        for (const line of describeArc(scoped)) console.log(line);
      } catch (err) {
        console.error(`${C.south}${(err as Error).message}${C.reset}`);
        process.exit(1);
      }
      break;
    }
    case 'create':
      mcpCall('create_narrative_beat', {
        direction: positional[1] ?? '',
        title: positional[2] ?? '',
        description: positional.slice(3).join(' '),
        learnings: [],
      });
      break;
    case 'list': {
      const apiAvailable = await checkApi();
      if (apiAvailable) {
        ppValue(await api('GET', '/api/narrative/beats'));
      } else {
        mcpCall('list_narrative_beats', {});
      }
      break;
    }
    default:
      unknownSub('beat', sub, ['register', 'create', 'list']);
  }
}

// ── Edge ──────────────────────────────────────────────────────────
function cmdEdge(
  positional: string[],
  flags: Record<string, string | boolean>,
): void {
  const sub = positional[0] ?? 'list';

  switch (sub) {
    case 'create':
      mcpCall('create_relational_edge', {
        from_node_id: positional[1] ?? '',
        to_node_id: positional[2] ?? '',
        relationship_type: positional[3] ?? '',
      });
      break;
    case 'list': {
      const node = flags['node'] ?? flags['n'];
      mcpCall('list_edges', node ? { node_id: node } : {});
      break;
    }
    default:
      unknownSub('edge', sub, ['create', 'list']);
  }
}

// ── Web ───────────────────────────────────────────────────────────
function cmdWeb(positional: string[]): void {
  const nodeId = positional[0] ?? '';
  const depth = parseInt(positional[1] ?? '2', 10);
  mcpCall('get_relational_web', { node_id: nodeId, depth });
}

// ── Chart / STC ───────────────────────────────────────────────────
function chartUsage(line: string): void {
  console.error(`${C.south}Usage: ${line}${C.reset}`);
  process.exitCode = EXIT_USAGE;
}

function flagText(flags: Record<string, string | boolean>, ...keys: string[]): string | undefined {
  for (const key of keys) {
    const v = flags[key];
    if (typeof v === 'string' && v.trim() !== '') return v;
  }
  return undefined;
}

function cmdChart(positional: string[], flags: Record<string, string | boolean> = {}): void {
  const sub = positional[0] ?? 'list';

  switch (sub) {
    case 'create':
      mcpCall('create_structural_tension_chart', {
        desired_outcome: positional[1] ?? '',
        current_reality: positional[2] ?? '',
        direction: positional[3] ?? 'east',
      });
      break;
    case 'list':
      mcpCall('list_structural_tension_charts', {});
      break;
    case 'progress':
      mcpCall('get_chart_progress', { chart_id: positional[1] ?? '' });
      break;
    case 'get':
      mcpCall('get_chart', { chart_id: positional[1] ?? '' });
      break;
    case 'delay': {
      const [, chartId, stepId, resolveBy, reason] = positional;
      const by = flagText(flags, 'by');
      const sessionId = flagText(flags, 'session');
      const trace = flagText(flags, 'trace');
      const rehydrateWith = flagText(flags, 'rehydrate-with');
      const followUpPrompt = flagText(flags, 'follow-up-prompt');
      const followUpText = flagText(flags, 'follow-up-text');
      const followUpBy = flagText(flags, 'follow-up-by');
      if (
        !chartId || !stepId || !resolveBy || !reason || !by
        || ((trace || rehydrateWith) && !sessionId)
        || ((followUpText || followUpBy) && !followUpPrompt)
      ) {
        chartUsage('mw chart delay <chart_id> <step_id> <resolve_by> <reason> --by <who> [--primary <text>] [--wake-on <cue>] [--session <id>] [--cwd <dir>] [--resume <command>] [--host <host>] [--trace <miadi-...>] [--rehydrate-with <miadi-...>] [--follow-up-prompt <miadi-...>] [--follow-up-text <text>] [--follow-up-by <who>]  (--trace and --rehydrate-with need --session; --follow-up-text and --follow-up-by need --follow-up-prompt)');
        return;
      }
      const wakeOn = flagText(flags, 'wake-on');
      mcpCall('delay_resolution', {
        chart_id: chartId,
        step_id: stepId,
        resolve_by: resolveBy,
        reason,
        chosen_by: by,
        ...(flagText(flags, 'primary') ? { primary_choice: flagText(flags, 'primary') } : {}),
        ...(wakeOn ? { wake_on: [wakeOn] } : {}),
        ...(sessionId
          ? {
              session: {
                session_id: sessionId,
                ...(flagText(flags, 'cwd') ? { cwd: flagText(flags, 'cwd') } : {}),
                ...(flagText(flags, 'resume') ? { resume_command: flagText(flags, 'resume') } : {}),
                ...(flagText(flags, 'host') ? { host: flagText(flags, 'host') } : {}),
                ...(trace ? { trace } : {}),
                ...(rehydrateWith ? { rehydrate_with: rehydrateWith } : {}),
              },
            }
          : {}),
        ...(followUpPrompt
          ? {
              follow_up_prompt: {
                address: followUpPrompt,
                ...(followUpText ? { text: followUpText } : {}),
                ...(followUpBy ? { composed_by: followUpBy } : {}),
              },
            }
          : {}),
      });
      break;
    }
    case 'delayed': {
      const within = flagText(flags, 'within');
      mcpCall('list_delayed_resolutions', {
        ...(within !== undefined ? { due_within_days: Number(within) } : {}),
        ...(flags['all'] === true ? { include_ended: true } : {}),
      });
      break;
    }
    case 'end-delay': {
      const [, chartId, stepId, outcome] = positional;
      const by = flagText(flags, 'by');
      if (!chartId || !stepId || (outcome !== 'rehydrated' && outcome !== 'released') || !by) {
        chartUsage('mw chart end-delay <chart_id> <step_id> <rehydrated|released> --by <who> [--note <text>]');
        return;
      }
      mcpCall('end_delayed_resolution', {
        chart_id: chartId,
        step_id: stepId,
        outcome,
        ended_by: by,
        ...(flagText(flags, 'note') ? { end_note: flagText(flags, 'note') } : {}),
      });
      break;
    }
    default:
      unknownSub('chart', sub, ['create', 'list', 'progress', 'get', 'delay', 'delayed', 'end-delay']);
  }
}

// ── MMOT ──────────────────────────────────────────────────────────
function cmdMmot(positional: string[]): void {
  mcpCall('creator_moment_of_truth', {
    chart_id: positional[0] ?? '',
    expected_outcome: positional[1] ?? '',
    actual_outcome: positional[2] ?? '',
    analysis: positional[3] ?? '',
    adjustments: [],
    feedback_system: '',
  });
}

// ── Validate ──────────────────────────────────────────────────────
function cmdValidate(positional: string[]): void {
  const sub = positional[0] ?? 'wilson';

  switch (sub) {
    case 'wilson':
      mcpCall('wilson_paradigm_checker', {
        research_description: positional.slice(1).join(' '),
      });
      break;
    case 'ocap':
      mcpCall('ocap_compliance_checker', {
        data_plan: JSON.parse(positional[1] ?? '{}'),
      });
      break;
    case 'accountability':
      mcpCall('accountability_validator', {
        research_plan: JSON.parse(positional[1] ?? '{}'),
      });
      break;
    case 'bridge':
      mcpCall('two_eyed_seeing_bridge', {
        concept: positional[1] ?? '',
        direction: positional[2] ?? 'integrate_both',
      });
      break;
    default:
      unknownSub('validate', sub, ['wilson', 'ocap', 'accountability', 'bridge']);
  }
}

// ── Skill ─────────────────────────────────────────────────────────
function cmdSkill(positional: string[]): void {
  const sub = positional[0] ?? 'view';

  switch (sub) {
    case 'view':
    case 'list':
      viewSkills('cli', C);
      break;
    case 'install': {
      const name = positional[1]; // undefined means install all
      // installSkill returns -1 when `name` matched no skill for this target.
      if (installSkill('cli', name, C) < 0) process.exitCode = EXIT_USAGE;
      break;
    }
    case 'run':
      // Recognised, deliberately unimplemented. See explainSkillRunUnavailable.
      explainSkillRunUnavailable('mw', C);
      process.exitCode = EXIT_UNIMPLEMENTED;
      break;
    default:
      unknownSub('skill', sub, ['view', 'list', 'install']);
  }
}

// ── Memory ────────────────────────────────────────────────────────
function cmdMemory(positional: string[]): void {
  const sub = positional[0] ?? 'store';

  switch (sub) {
    case 'store': {
      const args: Record<string, unknown> = {
        key: positional[1] ?? '',
        value: positional[2] ?? '',
      };
      if (positional[3]) args.direction = positional[3];
      mcpCall('mw_store_memory', args);
      break;
    }
    default:
      unknownSub('memory', sub, ['store']);
  }
}

// ── Events ────────────────────────────────────────────────────────
interface EventsAnswer {
  error?: string;
  hint?: string;
  events?: WheelEvent[];
  total?: number;
  stopped?: boolean;
  [key: string]: unknown;
}

async function eventsApi(method: string, urlPath: string, body?: unknown): Promise<{ status: number; data: EventsAnswer }> {
  const res = await fetch(`${MW_API_URL}${urlPath}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  return { status: res.status, data: (await res.json().catch(() => ({}))) as EventsAnswer };
}

function printEvent(e: WheelEvent): void {
  const when = e.observed_at.replace('T', ' ').slice(0, 19);
  const payload = e.payload as Record<string, unknown>;
  const changed = Array.isArray(payload.changed) ? ` ${C.dim}changed ${payload.changed.join(', ')}${C.reset}` : '';
  const corr = e.correlation_id && e.correlation_id !== e.subject.id ? ` ${C.dim}↳ ${e.correlation_id}${C.reset}` : '';
  console.log(`  ${C.dim}${when}${C.reset}  ${C.bold}${shortName(e.event_type)}${C.reset}  ${e.subject.kind} ${e.subject.id}${changed}${corr}`);
}

async function cmdEvents(positional: string[], flags: Record<string, string | boolean>): Promise<void> {
  const sub = positional[0] ?? 'list';
  const failed = (status: number, data: EventsAnswer) => {
    console.error(`${C.south}${data?.error ?? `HTTP ${status}`}${C.reset}`);
    if (data?.hint) console.error(`  ${data.hint}`);
    process.exitCode = 1;
  };
  switch (sub) {
    case 'list': {
      const params = new URLSearchParams();
      for (const key of ['type', 'subject', 'correlation', 'since', 'limit']) {
        const value = flags[key];
        if (typeof value === 'string') params.set(key, value);
      }
      if (!params.has('limit')) params.set('limit', '20');
      const { status, data } = await eventsApi('GET', `/api/events?${params}`);
      if (status !== 200) return failed(status, data);
      if (MW_FORMAT !== 'pretty') return ppValue(data);
      const events = data.events ?? [];
      console.log(`${C.bold}${events.length} of ${data.total ?? events.length} event(s)${C.reset}`);
      for (const e of events) printEvent(e);
      break;
    }
    case 'status': {
      const { status, data } = await eventsApi('GET', '/api/events/publish');
      if (status !== 200) return failed(status, data);
      ppValue(data);
      break;
    }
    case 'publish': {
      const { status, data } = await eventsApi('POST', '/api/events/publish', {});
      if (status !== 200) return failed(status, data);
      ppValue(data);
      if ((data.results as { stopped?: boolean }[] | undefined)?.some((r) => r.stopped)) process.exitCode = 1;
      break;
    }
    case 'replay': {
      const from = positional[1];
      if (!from) {
        console.error(`${C.south}mw events replay needs an event id, or "all"${C.reset}`);
        process.exitCode = EXIT_USAGE;
        return;
      }
      const publisher = typeof flags['publisher'] === 'string' ? flags['publisher'] : undefined;
      const { status, data } = await eventsApi('POST', '/api/events/publish', { replay_from: from, ...(publisher ? { publisher } : {}) });
      if (status !== 200) return failed(status, data);
      ppValue(data);
      if ((data.results as { stopped?: boolean }[] | undefined)?.some((r) => r.stopped)) process.exitCode = 1;
      break;
    }
    case 'sync': {
      const { status, data } = await eventsApi('POST', '/api/events/git');
      if (status !== 200) return failed(status, data);
      ppValue(data);
      break;
    }
    case 'schema':
      console.log(JSON.stringify(flags['asyncapi'] ? asyncApiDocument() : wheelEventsJsonSchema(), null, 2));
      break;
    default:
      unknownSub('events', sub, ['list', 'status', 'publish', 'replay', 'sync', 'schema']);
  }
}

// ── Main dispatch ─────────────────────────────────────────────────
async function main(): Promise<void> {
  const { flags, positional } = parseArgs(process.argv);

  if (flags['help'] || flags['h']) { cmdHelp(); return; }

  const cmd = positional[0] ?? 'help';
  const rest = positional.slice(1);

  switch (cmd) {
    case 'help':                          cmdHelp(); break;
    case 'status':                  await cmdStatus(); break;
    case 'tools':                         cmdTools(); break;
    case 'ceremony': case 'c':      await cmdCeremony(rest, flags); break;
    case 'direction': case 'dir':   await cmdDirection(rest); break;
    case 'directions': case 'dirs': await cmdDirections(); break;
    case 'cycle': case 'cy':        await cmdCycle(rest); break;
    case 'node': case 'n':          await cmdNode(rest, flags); break;
    case 'beat': case 'b':          await cmdBeat(rest, flags); break;
    case 'edge': case 'e':                cmdEdge(rest, flags); break;
    case 'web': case 'w':                 cmdWeb(rest); break;
    case 'chart': case 'stc':             cmdChart(rest, flags); break;
    case 'mmot':                          cmdMmot(rest); break;
    case 'validate': case 'v':            cmdValidate(rest); break;
    case 'memory': case 'mem':            cmdMemory(rest); break;
    case 'events': case 'ev':       await cmdEvents(rest, flags); break;
    case 'skill': case 'sk':            cmdSkill(rest); break;
    case 'arc':
      mcpCall('get_narrative_arc', { cycle_id: rest[0] ?? '' });
      break;
    case 'orient': case 'orientation':
      cmdOrient(rest, flags);
      break;
    default:
      console.error(`${C.south}Unknown command: ${cmd}${C.reset}`);
      console.error("Run 'mw help' for usage.");
      process.exitCode = EXIT_USAGE;
  }
}

main().catch((err) => {
  console.error('❌ Fatal error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
