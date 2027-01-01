/**
 * From one form of a decomposition to another (jgwill/medicine-wheel#221).
 *
 * A translation gives the record in the other form, and says three things about it:
 *
 * - `lost`: what the other form has no place for, with its value, so a caller can keep it;
 * - `changed`: what is carried under another shape or another word;
 * - `filled`: what the other form requires and this record does not say.
 *
 * Nothing is dropped silently, and this does not rest on a list someone keeps up to date: a
 * record is read through a `Cursor`, and whatever was not read is reported as lost, a key no
 * form knows included. `TRANSLATION_LOSSES` says beforehand what each translation can lose,
 * and why.
 *
 * There is no form in the middle: each translation goes from one form straight to another.
 * Those of the wheel's own form are in `@medicine-wheel/prompt-decomposition/forms`, beside it.
 *
 * Pure: no file, no clock, no network.
 */
import type {
  DecompositionFormId,
  EpisodeDecomposition,
  FactoryDecomposition,
  MiacoDecomposition,
  SiteDecomposition,
} from './decomposition-form-schemas';
import { MIACO_CHILD_KINDS } from './decomposition-form-schemas';

// ---------------------------------------------------------------------------
// What a translation says
// ---------------------------------------------------------------------------

export interface Lost {
  /** Where it was: `result.secondary[2].refuted`. */
  path: string;
  value: unknown;
  why: string;
  /** The record says the same thing elsewhere, so nothing is gone. */
  copy?: true;
}

export interface Changed {
  from: string;
  to: string;
  was: unknown;
  now: unknown;
  why: string;
}

export interface Filled {
  path: string;
  value: unknown;
  why: string;
}

export interface Translation<T> {
  from: DecompositionFormId;
  to: DecompositionFormId;
  record: T;
  lost: Lost[];
  changed: Changed[];
  filled: Filled[];
}

/** What the caller knows and the record does not say. */
export interface Given {
  /** A uuid, when the record has none. */
  id?: string;
  /** When the decomposition was made, ISO. */
  at?: string;
  prompt?: string;
}

/** The other form cannot hold this record, and no honest value would make it fit. */
export class TranslationRefused extends Error {
  constructor(public readonly from: DecompositionFormId, public readonly to: DecompositionFormId, reason: string) {
    super(`${from} to ${to}: ${reason}`);
    this.name = 'TranslationRefused';
  }
}

/** A loss a translation can have. `path` is written with `[]` for any item of a list. */
export interface PossibleLoss {
  path: string;
  why: string;
  copy?: true;
}

// ---------------------------------------------------------------------------
// Reading a record so that nothing is dropped silently
// ---------------------------------------------------------------------------

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One place in a record. `get` takes a value whole; `at` and `each` go inside it. */
export class Cursor {
  private readonly read = new Map<string, Cursor | Cursor[] | true>();

  constructor(private readonly value: unknown, public readonly path = '') {}

  private where(key: string): string {
    return this.path ? `${this.path}.${key}` : key;
  }

  /** Look without taking. */
  peek(key: string): unknown {
    return isObject(this.value) ? this.value[key] : undefined;
  }

  /** Take a value whole: it is carried, or accounted for by the caller. */
  get<T = unknown>(key: string): T {
    this.read.set(key, true);
    return this.peek(key) as T;
  }

  at(key: string): Cursor {
    const c = new Cursor(this.peek(key), this.where(key));
    this.read.set(key, c);
    return c;
  }

  each(key: string): Cursor[] {
    const v = this.peek(key);
    const items = (Array.isArray(v) ? v : []).map((item, i) => new Cursor(item, `${this.where(key)}[${i}]`));
    this.read.set(key, items);
    return items;
  }

  /** What was not read, at the highest place where nothing was. */
  rest(): Array<{ path: string; value: unknown }> {
    if (!isObject(this.value)) return [];
    return Object.entries(this.value).flatMap(([key, value]) => {
      if (value === undefined) return [];
      const taken = this.read.get(key);
      if (taken === true) return [];
      if (taken instanceof Cursor) return taken.rest();
      if (taken) return taken.flatMap(c => c.rest());
      return [{ path: this.where(key), value }];
    });
  }
}

const anyItem = (path: string) => path.replace(/\[\d+\]/g, '[]');

/** Gathers what a translation says while the new record is made. */
export class Ledger {
  readonly lost: Lost[] = [];
  readonly changed: Changed[] = [];
  readonly filled: Filled[] = [];

  constructor(
    readonly from: DecompositionFormId,
    readonly to: DecompositionFormId,
    private readonly possible: readonly PossibleLoss[],
  ) {}

  change(from: string, to: string, was: unknown, now: unknown, why: string): void {
    this.changed.push({ from, to, was, now, why });
  }

  fill<V>(path: string, value: V, why: string): V {
    this.filled.push({ path, value, why });
    return value;
  }

  lose(path: string, value: unknown): void {
    const known = this.possible.find(p => p.path === anyItem(path));
    this.lost.push({
      path,
      value,
      why: known?.why ?? 'No form names this key. Someone added it to this record.',
      ...(known?.copy ? { copy: true as const } : {}),
    });
  }

  refuse(reason: string): never {
    throw new TranslationRefused(this.from, this.to, reason);
  }

  done<T>(source: Cursor, record: T): Translation<T> {
    for (const { path, value } of source.rest()) this.lose(path, value);
    return { from: this.from, to: this.to, record, lost: this.lost, changed: this.changed, filled: this.filled };
  }
}

// ---------------------------------------------------------------------------
// Names and dates
// ---------------------------------------------------------------------------

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The uuid at the end of a name, or null. */
export const uuidIn = (name: unknown): string | null => (typeof name === 'string' ? UUID.exec(name)?.[0] ?? null : null);

/** `2027-01-02T15:04:05Z` as `270102150405` (12 digits) or `2701021504` (10), in UTC. Null when it is not a date. */
export function stampOf(iso: unknown, digits: 10 | 12): string | null {
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  return Number.isNaN(t) ? null : new Date(t).toISOString().replace(/\D/g, '').slice(2, 2 + digits);
}

/** A uuid for a form that requires one: the record's, or the one the caller gives. */
export function requireUuid(ledger: Ledger, name: string, path: string, given?: Given): string {
  const own = uuidIn(name);
  if (own) {
    if (own !== name) ledger.change(path, 'id', name, own, 'This form names a record by its uuid alone.');
    return own;
  }
  if (given?.id && uuidIn(given.id) === given.id) {
    ledger.change(path, 'id', name, given.id, 'This form names a record by a uuid. The caller gave one.');
    return given.id;
  }
  return ledger.refuse(`the name "${name}" holds no uuid. Give one as \`id\`.`);
}

/** The prompt, for a form that does not keep a decomposition without it. */
export function requirePrompt(ledger: Ledger, prompt: unknown, given?: Given): string {
  if (typeof prompt === 'string' && prompt) return prompt;
  if (given?.prompt) return ledger.fill('prompt', given.prompt, 'Given by the caller.');
  return ledger.refuse('this record does not hold its prompt. Give it as `prompt`.');
}

/** The date, for a form that requires it. */
export function requireDate(ledger: Ledger, at: unknown, path: string, given?: Given): string {
  if (typeof at === 'string' && at) return at;
  if (given?.at) return ledger.fill(path, given.at, 'Given by the caller.');
  return ledger.refuse('this record does not say when it was made. Give the date as `at`.');
}

// ---------------------------------------------------------------------------
// The seven parts, for the three forms that came from the same decomposer
// ---------------------------------------------------------------------------

type Family = 'factory' | 'miaco' | 'site';

const URGENCIES = ['immediate', 'session', 'persistent'];

interface SharedResult {
  primary: { action: string; target: string; urgency: string; confidence: number };
  secondary: Array<{ action: string; target: string; implicit: boolean; dependency: string | null; confidence: number }>;
  context: MiacoDecomposition['result']['context'];
  outputs: MiacoDecomposition['result']['outputs'];
  directions: MiacoDecomposition['result']['directions'];
  actionStack: MiacoDecomposition['result']['actionStack'];
  ambiguities: MiacoDecomposition['result']['ambiguities'];
}

/** A word for urgency, in a form that has three. */
export function urgencyOfThree(ledger: Ledger, was: string): string {
  if (URGENCIES.includes(was)) return was;
  const now = was === 'sprint' || was === 'ongoing' ? 'persistent' : 'session';
  ledger.change('result.primary.urgency', 'result.primary.urgency', was, now,
    now === 'persistent'
      ? 'This form has three words. `persistent` is the one that goes past a session.'
      : 'This form has three words. `session` is the one mia-co writes when nothing is said.');
  return now;
}

/** Four lists, one for each direction. */
export function readDirections<T>(result: Cursor, item: (c: Cursor) => T): Record<'east' | 'south' | 'west' | 'north', T[]> {
  const d = result.at('directions');
  return { east: d.each('east').map(item), south: d.each('south').map(item), west: d.each('west').map(item), north: d.each('north').map(item) };
}

export const optional = <K extends string, V>(key: K, value: V | undefined): { [k in K]?: V } =>
  (value === undefined ? {} : { [key]: value }) as { [k in K]?: V };

/**
 * The seven parts as `site`, `factory` and `mia-co` share them, with what `to` has a place for.
 * `completed` is always carried: each of the three says it, in its own way.
 */
function carryResult(result: Cursor, ledger: Ledger, to: Family): SharedResult {
  const settles = to !== 'site';
  const primary = result.at('primary');
  const urgency = primary.get<string>('urgency');
  const context = result.at('context');
  const outputs = result.at('outputs');
  return {
    primary: {
      action: primary.get('action'),
      target: primary.get('target'),
      urgency: to === 'factory' ? urgency : urgencyOfThree(ledger, urgency),
      confidence: primary.get('confidence'),
    },
    secondary: result.each('secondary').map(s => ({
      action: s.get('action'), target: s.get('target'), implicit: s.get('implicit'), dependency: s.get('dependency'), confidence: s.get('confidence'),
    })),
    context: { files_needed: context.get('files_needed'), tools_required: context.get('tools_required'), assumptions: context.get('assumptions') },
    outputs: { artifacts: outputs.get('artifacts'), updates: outputs.get('updates'), communications: outputs.get('communications') },
    directions: readDirections(result, i => ({ text: i.get<string>('text'), confidence: i.get<number>('confidence'), implicit: i.get<boolean>('implicit') })),
    actionStack: result.each('actionStack').map(a => ({
      text: a.get('text'), direction: a.get('direction'), dependency: a.get('dependency'),
      ...optional('completed', a.get<boolean | undefined>('completed')),
      ...(settles ? optional('evidence', a.get<string[] | undefined>('evidence')) : {}),
    })),
    ambiguities: result.each('ambiguities').map(a => ({
      text: a.get('text'), suggestion: a.get('suggestion'),
      ...(settles ? { ...optional('owner', a.get<'author' | undefined>('owner')), ...optional('question', a.get<string | undefined>('question')) } : {}),
    })),
  };
}

// ---------------------------------------------------------------------------
// What each translation can lose
// ---------------------------------------------------------------------------

const SITE_COPIES: PossibleLoss[] = [
  { path: 'meta.promptSnippet', why: 'The first 100 characters of the prompt.', copy: true },
  { path: 'meta.primaryAction', why: 'The first intention says it.', copy: true },
  { path: 'meta.primaryTarget', why: 'The first intention says it.', copy: true },
  { path: 'meta.completedActions', why: 'A count of the finished actions.', copy: true },
  { path: 'meta.totalActions', why: 'A count of the actions.', copy: true },
  { path: 'result.completedActions', why: 'The record\'s own `completedActions` says it.', copy: true },
  { path: 'markdown', why: 'A page made from the result.', copy: true },
];
const SITE_OWN: PossibleLoss[] = [
  { path: 'meta.title', why: 'This form has no place for a title a person gave.' },
  { path: 'meta.updatedAt', why: 'This form says when the decomposition was made, not when it was last changed.' },
];
const SETTLED: PossibleLoss[] = [
  { path: 'result.actionStack[].evidence', why: 'This form does not say what shows that an action is finished.' },
  { path: 'result.ambiguities[].owner', why: 'This form does not say that only a person can answer.' },
  { path: 'result.ambiguities[].question', why: 'This form has no place for the question to ask the person.' },
  { path: 'settlement', why: 'This form has no place for the answers that were found, nor for what they rest on.' },
  { path: 'memory', why: 'This form has no place for what the wheel\'s memory answered.' },
];
const TREE: PossibleLoss[] = [
  { path: 'parent_pde_id', why: 'This form does not know that a decomposition comes from another.' },
  { path: 'child_kind', why: 'This form does not know that a decomposition comes from another.' },
];
const ENGINE: PossibleLoss[] = [
  { path: 'engine', why: 'This form does not say what made the decomposition.' },
  { path: 'model', why: 'This form does not say what made the decomposition.' },
];
const MIACO_OWN: PossibleLoss[] = [
  { path: 'options', why: 'This form does not say whether guessed intentions and dependencies were asked for.' },
  { path: 'pde_dir', why: 'A path on the machine that made it. It means nothing elsewhere.' },
  { path: 'markdownPath', why: 'A path on the machine that made it. It means nothing elsewhere.' },
  { path: 'fallback', why: 'This form does not say that another engine failed first.' },
  { path: 'source_spans', why: 'This form does not count the quotes that were checked.' },
  { path: 'result.primary.source', why: 'This form does not keep the words of the prompt a part comes from.' },
  { path: 'result.secondary[].source', why: 'This form does not keep the words of the prompt a part comes from.' },
  { path: 'result.actionStack[].source', why: 'This form does not keep the words of the prompt a part comes from.' },
  { path: 'result.secondary[].refuted', why: 'This form cannot say that a guessed intention was contradicted. Here it reads as if it still stood.' },
];
/** Names that are written in a way the other form cannot use. */
const ODD_FOLDER: PossibleLoss = { path: 'folder_name', why: 'This form makes the name from the date and the uuid, and this folder is named another way.' };
const ODD_PARENT: PossibleLoss = { path: 'parent_pde_id', why: 'This form names a parent by its uuid, and this is not one.' };
const ODD_PLACE: PossibleLoss = { path: 'pde_dir', why: 'A path on the machine that made it, with no `.pde/` folder in it.' };
const OTHER_PARENT: PossibleLoss = { path: 'parent', why: 'The file names another parent than the folder it is in. The file\'s own word is kept.' };
const IN_THE_FILE = 'The episode\'s form says where the decomposition is. This stays in the file, `pde-<uuid>.json`, which has to be in that folder.';
const inTheFile = (paths: string[]): PossibleLoss[] => paths.map(path => ({ path, why: IN_THE_FILE }));
const RESULT_BUT_THE_TITLE = [
  'result.primary.urgency', 'result.primary.confidence', 'result.secondary', 'result.context', 'result.outputs',
  'result.directions', 'result.actionStack', 'result.ambiguities',
];
/** What the episode's reading adds to a file, and the other form has no place for. */
const EPISODE_OWN: PossibleLoss[] = [
  { path: 'path', why: 'This form does not say where the folder is in the episode.' },
  { path: 'title', why: 'The first intention says it.', copy: true },
  { path: 'engine', why: 'The file says it.', copy: true },
  { path: 'model', why: 'The file says it.', copy: true },
  { path: 'made', why: 'The file says it.', copy: true },
  { path: 'stamp', why: 'The folder\'s name says it.', copy: true },
];
const underFile = (losses: readonly PossibleLoss[]): PossibleLoss[] => losses.map(l => ({ ...l, path: `file.${l.path}` }));

const MIACO_TO_FACTORY = MIACO_OWN;
const MIACO_TO_SITE = [...MIACO_OWN, ...ENGINE, ...TREE, ...SETTLED, ODD_FOLDER];

/** The lists above, for a package that keeps its own form and writes its translations beside it. */
export const LOSS_GROUPS = {
  engine: ENGINE,
  episodeOwn: EPISODE_OWN,
  inTheFile,
  miacoOwn: MIACO_OWN,
  resultButTheTitle: RESULT_BUT_THE_TITLE,
  settled: SETTLED,
  siteCopies: SITE_COPIES,
  siteOwn: SITE_OWN,
  tree: TREE,
  underFile,
} as const;

/** What each translation can lose, and why. The five forms make 20 pairs; the 8 of the wheel's own form are beside it. */
export const TRANSLATION_LOSSES = {
  'site>factory': [...SITE_OWN, ...SITE_COPIES],
  'site>miaco': [...SITE_OWN, ...SITE_COPIES],
  'site>episode': [
    { path: 'meta.title', why: 'The episode makes its own title from the first intention. A title a person gave can be written in the `pdes:` list.' },
    { path: 'meta.updatedAt', why: 'This form says when the decomposition was made, not when it was last changed.' },
    ...SITE_COPIES,
    ...inTheFile(['prompt', 'completedActions', ...RESULT_BUT_THE_TITLE]),
  ],
  'factory>site': [...ENGINE, ...TREE, ...SETTLED, ODD_FOLDER],
  'factory>miaco': [{ path: 'child_kind', why: 'mia-co names nine kinds of child, and this is not one of them.' }],
  'factory>episode': [...inTheFile(['prompt', 'child_kind', 'settlement', 'memory', ...RESULT_BUT_THE_TITLE]), ODD_FOLDER, ODD_PARENT],
  'miaco>site': MIACO_TO_SITE,
  'miaco>factory': MIACO_TO_FACTORY,
  'miaco>episode': [
    ...inTheFile(['prompt', 'child_kind', 'settlement', 'memory', 'options', 'fallback', 'source_spans', 'result.primary.source', ...RESULT_BUT_THE_TITLE]),
    { path: 'markdownPath', why: 'A path on the machine that made it. It means nothing elsewhere.' },
    ODD_FOLDER, ODD_PARENT, ODD_PLACE,
  ],
  'episode>site': [...EPISODE_OWN, { path: 'parent', why: 'This form does not know that a decomposition comes from another.' }, ...underFile(MIACO_TO_SITE)],
  'episode>factory': [...EPISODE_OWN, OTHER_PARENT, ...underFile(MIACO_TO_FACTORY)],
  'episode>miaco': [...EPISODE_OWN, OTHER_PARENT],
} as const satisfies Record<string, readonly PossibleLoss[]>;

// ---------------------------------------------------------------------------
// From the site
// ---------------------------------------------------------------------------

function siteNames(source: Cursor, ledger: Ledger): { id: string; folder_name: string; timestamp: string } {
  const meta = source.at('meta');
  const namespace = meta.get<string>('namespace');
  const [stamp = '', id = ''] = namespace.split('--');
  const folder_name = `${stamp.slice(0, 10)}--${id}`;
  ledger.change('meta.namespace', 'id', namespace, id, 'The site puts the date and the uuid in one name.');
  if (stamp.length === 12) ledger.change('meta.namespace', 'folder_name', namespace, folder_name, 'The site writes the date with its seconds, and mia-co without them.');
  return { id, folder_name, timestamp: meta.get<string>('createdAt') };
}

/** The result with `completed` on each action, where the site keeps a list of numbers. */
function siteResult(source: Cursor, ledger: Ledger, to: 'factory' | 'miaco'): SharedResult {
  const done = source.get<number[]>('completedActions');
  const result = carryResult(source.at('result'), ledger, to);
  result.actionStack = result.actionStack.map((a, i) => ({ ...a, completed: done.includes(i) }));
  ledger.change('completedActions', 'result.actionStack[].completed', done, result.actionStack.map(a => a.completed), 'The site keeps a list of the finished actions. This form says it on each action.');
  return result;
}

export function siteToFactory(record: SiteDecomposition): Translation<FactoryDecomposition> {
  const source = new Cursor(record);
  const ledger = new Ledger('site', 'factory', TRANSLATION_LOSSES['site>factory']);
  const { id, folder_name, timestamp } = siteNames(source, ledger);
  return ledger.done(source, { id, timestamp, prompt: source.get<string>('prompt'), result: siteResult(source, ledger, 'factory'), folder_name });
}

export const NO_ENGINE = 'The record does not say what made it. mia-co reads this word as its default engine when it continues a decomposition.';
export const DEFAULT_OPTIONS = 'The record does not say what was asked for. These are mia-co\'s own default values.';

export function siteToMiaco(record: SiteDecomposition): Translation<MiacoDecomposition> {
  const source = new Cursor(record);
  const ledger = new Ledger('site', 'miaco', TRANSLATION_LOSSES['site>miaco']);
  const { id, folder_name, timestamp } = siteNames(source, ledger);
  return ledger.done(source, {
    id,
    timestamp,
    engine: ledger.fill('engine', 'unknown', NO_ENGINE),
    prompt: source.get<string>('prompt'),
    result: siteResult(source, ledger, 'miaco') as MiacoDecomposition['result'],
    options: ledger.fill('options', { extractImplicit: true, mapDependencies: true }, DEFAULT_OPTIONS),
    folder_name,
  });
}

/** The title an episode computes: the first intention's action and target. */
function episodeTitle(source: Cursor): { title?: string } {
  const primary = source.at('result').at('primary');
  return optional('title', [primary.get<string>('action'), primary.get<string>('target')].filter(Boolean).join(' ') || undefined);
}

export const NOT_WRITTEN = 'Where an episode looks for it. This function writes no folder and no file.';

export function siteToEpisode(record: SiteDecomposition): Translation<EpisodeDecomposition> {
  const source = new Cursor(record);
  const ledger = new Ledger('site', 'episode', TRANSLATION_LOSSES['site>episode']);
  const { id, folder_name, timestamp } = siteNames(source, ledger);
  const title = episodeTitle(source);
  return ledger.done(source, {
    uuid: id,
    stamp: folder_name.slice(0, 10),
    path: ledger.fill('path', `.pde/${folder_name}`, NOT_WRITTEN),
    ...title,
    made: timestamp,
  });
}

// ---------------------------------------------------------------------------
// From the factory and from mia-co
// ---------------------------------------------------------------------------

/** A record of the site, from its name, its date, its prompt and the seven parts. */
export function siteRecord(
  ledger: Ledger,
  { namespace, createdAt, prompt, parts }: { namespace: string; createdAt: string; prompt: string; parts: MiacoDecomposition['result'] },
): SiteDecomposition {
  const marks = parts.actionStack.map(a => a.completed);
  const completedActions = marks.flatMap((done, i) => (done ? [i] : []));
  if (marks.includes(undefined)) ledger.fill('completedActions', completedActions, 'The record does not say of every action whether it is finished. An action it does not speak of reads as not finished.');
  ledger.change('result.actionStack[].completed', 'completedActions', marks, completedActions, 'This form says it on each action. The site keeps a list of the finished ones.');
  const actionStack = parts.actionStack.map(({ text, direction, dependency }) => ({ text, direction, dependency }));
  const { action, target } = parts.primary;
  return {
    meta: {
      namespace,
      title: ledger.fill('meta.title', `${namespace.slice(0, 12)} — ${action || 'Prompt decomposition'}`, 'Nobody gave it a title. The site writes this one in that case.'),
      createdAt,
      updatedAt: ledger.fill('meta.updatedAt', createdAt, 'The record does not say when it was last changed.'),
      promptSnippet: prompt.slice(0, 100) + (prompt.length > 100 ? '...' : ''),
      primaryAction: action,
      primaryTarget: target,
      completedActions: completedActions.length,
      totalActions: actionStack.length,
    },
    prompt,
    result: { ...parts, actionStack, completedActions },
    completedActions,
    markdown: ledger.fill('markdown', '', 'The site makes this page from the result when it saves.'),
  };
}

function toSite(record: FactoryDecomposition | MiacoDecomposition, from: 'factory' | 'miaco', given?: Given): Translation<SiteDecomposition> {
  const source = new Cursor(record);
  const ledger = new Ledger(from, 'site', TRANSLATION_LOSSES[`${from}>site`]);
  const id = requireUuid(ledger, source.get('id'), 'id', given);
  const createdAt = requireDate(ledger, source.get('timestamp'), 'meta.createdAt', given);
  const prompt = requirePrompt(ledger, source.get('prompt'), given);
  const folder = source.get<string | undefined>('folder_name');
  const namespace = folder && /^\d{10}--/.test(folder) && uuidIn(folder) === id ? folder : `${stampOf(createdAt, 12) ?? ledger.refuse(`"${createdAt}" is not a date.`)}--${id}`;
  if (folder && folder !== namespace) ledger.lose('folder_name', folder);
  ledger.change(folder === namespace ? 'folder_name' : 'id', 'meta.namespace', folder === namespace ? folder : record.id, namespace, 'The site puts the date and the uuid in one name.');

  const parts = carryResult(source.at('result'), ledger, 'site') as MiacoDecomposition['result'];
  return ledger.done(source, siteRecord(ledger, { namespace, createdAt, prompt, parts }));
}

export const factoryToSite = (record: FactoryDecomposition, given?: Given): Translation<SiteDecomposition> => toSite(record, 'factory', given);
export const miacoToSite = (record: MiacoDecomposition, given?: Given): Translation<SiteDecomposition> => toSite(record, 'miaco', given);

export function factoryToMiaco(record: FactoryDecomposition, given?: Given): Translation<MiacoDecomposition> {
  const source = new Cursor(record);
  const ledger = new Ledger('factory', 'miaco', TRANSLATION_LOSSES['factory>miaco']);
  const named = source.get<string | undefined>('child_kind');
  const kind = MIACO_CHILD_KINDS.find(k => k === named);
  if (named !== undefined && !kind) ledger.lose('child_kind', named);
  const id = requireUuid(ledger, source.get('id'), 'id', given);
  const out: MiacoDecomposition = {
    id,
    timestamp: requireDate(ledger, source.get('timestamp'), 'timestamp', given),
    engine: source.get<string | undefined>('engine') ?? ledger.fill('engine', 'unknown', NO_ENGINE),
    ...optional('model', source.get<string | undefined>('model')),
    prompt: requirePrompt(ledger, source.get('prompt'), given),
    result: carryResult(source.at('result'), ledger, 'miaco') as MiacoDecomposition['result'],
    options: ledger.fill('options', { extractImplicit: true, mapDependencies: true }, DEFAULT_OPTIONS),
    ...optional('folder_name', source.get<string | undefined>('folder_name')),
    ...optional('parent_pde_id', source.get<string | undefined>('parent_pde_id')),
    ...optional('child_kind', kind),
    ...optional('settlement', source.get<MiacoDecomposition['settlement']>('settlement')),
    ...optional('memory', source.get<MiacoDecomposition['memory']>('memory')),
  };
  return ledger.done(source, out);
}

export function miacoToFactory(record: MiacoDecomposition): Translation<FactoryDecomposition> {
  const source = new Cursor(record);
  const ledger = new Ledger('miaco', 'factory', TRANSLATION_LOSSES['miaco>factory']);
  return ledger.done(source, {
    id: source.get<string>('id'),
    timestamp: source.get<string>('timestamp'),
    engine: source.get<string>('engine'),
    ...optional('model', source.get<string | undefined>('model')),
    prompt: source.get<string>('prompt'),
    result: carryResult(source.at('result'), ledger, 'factory'),
    ...optional('parent_pde_id', source.get<string | undefined>('parent_pde_id')),
    ...optional('child_kind', source.get<string | undefined>('child_kind')),
    ...optional('folder_name', source.get<string | undefined>('folder_name')),
    ...optional('settlement', source.get<FactoryDecomposition['settlement']>('settlement')),
    ...optional('memory', source.get<unknown>('memory')),
  });
}

function toEpisode(record: FactoryDecomposition | MiacoDecomposition, from: 'factory' | 'miaco', given?: Given): Translation<EpisodeDecomposition> {
  const source = new Cursor(record);
  const ledger = new Ledger(from, 'episode', TRANSLATION_LOSSES[`${from}>episode`]);
  const uuid = requireUuid(ledger, source.get('id'), 'id', given);
  const made = requireDate(ledger, source.get('timestamp'), 'made', given);
  const folder = source.get<string | undefined>('folder_name');
  const dir = from === 'miaco' ? source.get<string | undefined>('pde_dir') : undefined;
  const name = folder && /^\d{10}--/.test(folder) ? folder : `${stampOf(made, 10) ?? ledger.refuse(`"${made}" is not a date.`)}--${uuid}`;
  if (folder && folder !== name) ledger.lose('folder_name', folder);
  // mia-co writes the folder's whole path, or `.pde/…` when it was given a relative place.
  const inside = dir?.startsWith('.pde/') ? dir : dir?.includes('/.pde/') ? dir.slice(dir.indexOf('/.pde/') + 1) : null;
  const path = inside ?? ledger.fill('path', `.pde/${name}`, NOT_WRITTEN);
  if (dir && !inside) ledger.lose('pde_dir', dir);
  if (inside && inside !== dir) ledger.change('pde_dir', 'path', dir, inside, 'A path on one machine becomes a path inside the episode.');
  const named = source.get<string | undefined>('parent_pde_id');
  const parent = uuidIn(named);
  if (named && !parent) ledger.lose('parent_pde_id', named);
  if (parent && parent !== named) ledger.change('parent_pde_id', 'parent', named, parent, 'This form names a parent by its uuid alone.');
  return ledger.done(source, {
    uuid,
    stamp: name.slice(0, 10),
    path,
    ...(parent ? { parent } : {}),
    ...episodeTitle(source),
    ...optional('engine', source.get<string | undefined>('engine')),
    ...optional('model', source.get<string | undefined>('model')),
    made,
  });
}

export const factoryToEpisode = (record: FactoryDecomposition, given?: Given): Translation<EpisodeDecomposition> => toEpisode(record, 'factory', given);
export const miacoToEpisode = (record: MiacoDecomposition, given?: Given): Translation<EpisodeDecomposition> => toEpisode(record, 'miaco', given);

// ---------------------------------------------------------------------------
// From an episode: its reading, and the file the folder holds
// ---------------------------------------------------------------------------

/**
 * From an episode to another form. The reading alone says where a decomposition is and not
 * what it says, so the file `pde-<uuid>.json` of that folder is required beside it.
 */
export function fromEpisode<T>(
  reading: EpisodeDecomposition,
  file: MiacoDecomposition | null | undefined,
  to: DecompositionFormId,
  possible: readonly PossibleLoss[],
  translate: (file: MiacoDecomposition) => Translation<T>,
  holdsParent: boolean,
): Translation<T> {
  const ledger = new Ledger('episode', to, possible);
  if (!file) ledger.refuse('an episode says where a decomposition is, not what it says. Give the file `pde-<uuid>.json` of its folder.');
  const own = file as MiacoDecomposition;
  if (own.id !== reading.uuid) ledger.refuse(`the file is ${own.id} and the episode names ${reading.uuid}.`);
  const source = new Cursor(reading);
  source.get('uuid');
  let whole = own;
  if (holdsParent) {
    const parent = source.get<string | undefined>('parent');
    if (parent && !own.parent_pde_id) {
      whole = { ...own, parent_pde_id: parent };
      ledger.change('parent', 'parent_pde_id', parent, parent, 'The file does not name the decomposition it comes from. The folder it is in does.');
    } else if (parent && parent !== own.parent_pde_id) ledger.lose('parent', parent);
  }
  const inner = translate(whole);
  const mine = ledger.done(source, inner.record);
  return {
    ...mine,
    lost: [...mine.lost, ...inner.lost.map(l => ({ ...l, path: `file.${l.path}` }))],
    changed: [...mine.changed, ...inner.changed.map(c => ({ ...c, from: `file.${c.from}` }))],
    filled: [...mine.filled, ...inner.filled],
  };
}

export const episodeToSite = (reading: EpisodeDecomposition, file: MiacoDecomposition): Translation<SiteDecomposition> =>
  fromEpisode(reading, file, 'site', TRANSLATION_LOSSES['episode>site'], f => miacoToSite(f), false);
export const episodeToFactory = (reading: EpisodeDecomposition, file: MiacoDecomposition): Translation<FactoryDecomposition> =>
  fromEpisode(reading, file, 'factory', TRANSLATION_LOSSES['episode>factory'], miacoToFactory, true);
/** The file is already in mia-co's form, and is given back whole. */
export const episodeToMiaco = (reading: EpisodeDecomposition, file: MiacoDecomposition): Translation<MiacoDecomposition> =>
  fromEpisode(reading, file, 'miaco', TRANSLATION_LOSSES['episode>miaco'],
    f => ({ from: 'miaco', to: 'miaco', record: f, lost: [], changed: [], filled: [] }), true);
