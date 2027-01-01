/**
 * @medicine-wheel/prompt-decomposition — the wheel's own form beside the four others
 *
 * The form of `./types` as a schema, and the translations between it and the forms that
 * `@medicine-wheel/ontology-core/decomposition-forms` holds (jgwill/medicine-wheel#221).
 * The form is not changed here. It stays where it is, and this is why its schema and its
 * translations are in this package: `ontology-core` is built before it and imports nothing.
 *
 * What the wheel requires and another form does not say is filled, and each place is named
 * in `filled`. Obligations, ceremony guidance and narrative beats are left empty: writing the
 * program's own sentences there would say that someone had thought about them.
 *
 * Pure: no file, no clock, no network.
 */
import { z } from 'zod';
import {
  CeremonyGuidanceSchema,
  NarrativeBeatSchema,
  RelationalObligationSchema,
} from '@medicine-wheel/ontology-core/schemas';
import { DIRECTION_ACTS, DIRECTION_SEASONS, OJIBWE_NAMES } from '@medicine-wheel/ontology-core/constants';
import {
  Cursor,
  DEFAULT_OPTIONS,
  LOSS_GROUPS,
  Ledger,
  NO_ENGINE,
  NOT_WRITTEN,
  fromEpisode,
  optional,
  readDirections,
  requireDate,
  requirePrompt,
  requireUuid,
  siteRecord,
  stampOf,
  urgencyOfThree,
} from '@medicine-wheel/ontology-core/decomposition-forms';
import type {
  EpisodeDecomposition,
  FactoryDecomposition,
  Given,
  Known,
  MiacoDecomposition,
  PossibleLoss,
  SiteDecomposition,
  Translation,
} from '@medicine-wheel/ontology-core/decomposition-forms';
import type { DirectionName } from '@medicine-wheel/ontology-core';
import type { ActionItem, OntologicalDecomposition, OntologicalDirection, RelationalIntent, StoredDecomposition, Urgency } from './types.js';

// ── The schema of the wheel's own form ──────────────────────────────────────

const open = <S extends z.ZodRawShape>(shape: S) => z.object(shape).passthrough();
const direction = z.enum(['east', 'south', 'west', 'north']);
const strings = z.array(z.string());
const obligations = z.array(RelationalObligationSchema);

const ontologicalDirection = open({
  name: direction,
  ojibwe: z.string(),
  season: z.string(),
  act: z.number(),
  insights: z.array(open({ text: z.string(), confidence: z.number(), implicit: z.boolean() })),
  obligations,
  ceremonyRecommended: z.boolean(),
});

const record = open({
  id: z.string(),
  timestamp: z.string(),
  prompt: z.string(),
  result: open({
    id: z.string(),
    timestamp: z.string(),
    prompt: z.string(),
    primary: open({
      action: z.string(), target: z.string(), urgency: z.enum(['immediate', 'session', 'sprint', 'ongoing']), confidence: z.number(),
    }),
    secondary: z.array(open({
      id: z.string(), action: z.string(), target: z.string(), implicit: z.boolean(), dependency: z.string().nullable(), confidence: z.number(),
      direction, obligations, wilsonAlignment: z.number(),
    })),
    context: open({ filesNeeded: strings, toolsRequired: strings, assumptions: strings }),
    outputs: open({ artifacts: strings, updates: strings, communications: strings }),
    directions: open({ east: ontologicalDirection, south: ontologicalDirection, west: ontologicalDirection, north: ontologicalDirection }),
    actionStack: z.array(open({
      id: z.string(), text: z.string(), direction, dependency: z.string().nullable(), completed: z.boolean(), confidence: z.number(), implicit: z.boolean(),
      epistemicSource: z.enum(['land', 'dream', 'code', 'vision', 'unknown']).optional(),
      epistemicWeight: z.number().optional(),
    })),
    ambiguities: z.array(open({ text: z.string(), suggestion: z.string() })),
    balance: z.number(),
    leadDirection: direction,
    neglectedDirections: z.array(direction),
    ceremonyGuidance: CeremonyGuidanceSchema.nullable(),
    ceremonyRequired: z.boolean(),
    wilsonAlignment: z.number(),
    narrativeBeats: z.array(NarrativeBeatSchema),
  }),
  markdownPath: z.string().optional(),
});
export type WheelDecomposition = StoredDecomposition;

/** The build stops here when the schema and `./types` no longer say the same thing. */
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const sameAsTheTypes: Same<Known<z.infer<typeof record>>, Known<StoredDecomposition>> = true;
void sameAsTheTypes;

/** A record as this package saves it in `.pde/<id>.json`. */
export const WheelDecompositionSchema: z.ZodType<WheelDecomposition, z.ZodTypeDef, unknown> = record;

// ── What each translation can lose ──────────────────────────────────────────

const NOT_A_RELATION = 'This form has no place for it.';
const RELATIONS: PossibleLoss[] = [
  { path: 'result.secondary[].direction', why: 'This form gives no direction to an intention.' },
  { path: 'result.secondary[].obligations', why: 'This form does not say what an intention owes, and to whom.' },
  { path: 'result.secondary[].wilsonAlignment', why: NOT_A_RELATION },
  ...(['east', 'south', 'west', 'north'] as const).flatMap(d => [
    { path: `result.directions.${d}.obligations`, why: 'This form does not say what is owed in a direction, and to whom.' },
    { path: `result.directions.${d}.ceremonyRecommended`, why: 'This form does not say where ceremony would help.' },
    { path: `result.directions.${d}.name`, why: 'The place of the list says it.', copy: true as const },
    { path: `result.directions.${d}.ojibwe`, why: 'The wheel\'s ontology holds it for every record.', copy: true as const },
    { path: `result.directions.${d}.season`, why: 'The wheel\'s ontology holds it for every record.', copy: true as const },
    { path: `result.directions.${d}.act`, why: 'The wheel\'s ontology holds it for every record.', copy: true as const },
  ]),
  { path: 'result.actionStack[].confidence', why: 'This form says how sure it is of an intention, not of an action.' },
  { path: 'result.actionStack[].implicit', why: 'This form says what was guessed for an intention, not for an action.' },
  { path: 'result.actionStack[].epistemicSource', why: 'This form does not say what kind of knowing an action comes from.' },
  { path: 'result.actionStack[].epistemicWeight', why: 'This form does not say what kind of knowing an action comes from.' },
  { path: 'result.ceremonyRequired', why: 'This form does not say whether ceremony comes first.' },
  { path: 'result.ceremonyGuidance', why: 'This form has no place for how to open the ceremony.' },
  { path: 'result.wilsonAlignment', why: NOT_A_RELATION },
  { path: 'result.narrativeBeats', why: 'This form does not tell the actions as moments of a story.' },
  { path: 'result.balance', why: 'Counted from the directions.', copy: true },
  { path: 'result.leadDirection', why: 'Counted from the directions.', copy: true },
  { path: 'result.neglectedDirections', why: 'Counted from the directions.', copy: true },
];
const NAMES: PossibleLoss[] = [
  { path: 'result.id', why: 'The record\'s own `id` says it.', copy: true },
  { path: 'result.timestamp', why: 'The record\'s own `timestamp` says it.', copy: true },
  { path: 'result.prompt', why: 'The record\'s own `prompt` says it.', copy: true },
  { path: 'result.secondary[].id', why: 'This form names an intention by its words.' },
  { path: 'result.actionStack[].id', why: 'This form names an action by its words.' },
  { path: 'markdownPath', why: 'A path on the machine that made it. It means nothing elsewhere.' },
];
const DEPENDENCIES: PossibleLoss[] = [
  { path: 'result.secondary[].dependency', why: 'The wheel names what an intention depends on by its id, and these words are no intention of this record.' },
  { path: 'result.actionStack[].dependency', why: 'The wheel names what an action depends on by its id, and these words are no action of this record.' },
];
const FOLDER: PossibleLoss[] = [{ path: 'folder_name', why: 'The record\'s own id and date say it.', copy: true }];
const MIACO_TO_WHEEL = [...DEPENDENCIES, ...FOLDER, ...LOSS_GROUPS.miacoOwn, ...LOSS_GROUPS.engine, ...LOSS_GROUPS.tree, ...LOSS_GROUPS.settled];

/** The eight translations of the wheel's own form. The twelve others are in `TRANSLATION_LOSSES`. */
export const WHEEL_TRANSLATION_LOSSES = {
  'wheel>site': [...RELATIONS, ...NAMES],
  'wheel>factory': [...RELATIONS, ...NAMES],
  'wheel>miaco': [...RELATIONS, ...NAMES],
  'wheel>episode': [
    ...LOSS_GROUPS.inTheFile([
      'prompt', ...LOSS_GROUPS.resultButTheTitle, 'result.wilsonAlignment', 'result.narrativeBeats', 'result.ceremonyGuidance', 'result.ceremonyRequired',
      'result.balance', 'result.leadDirection', 'result.neglectedDirections',
    ]).map(l => ({ ...l, why: 'The episode\'s form says where the decomposition is. The file it reads there has mia-co\'s form: see the list from the wheel to mia-co.' })),
    ...NAMES,
  ],
  'site>wheel': [...DEPENDENCIES, ...LOSS_GROUPS.siteOwn, ...LOSS_GROUPS.siteCopies],
  'factory>wheel': [...DEPENDENCIES, ...FOLDER, ...LOSS_GROUPS.engine, ...LOSS_GROUPS.tree, ...LOSS_GROUPS.settled],
  'miaco>wheel': MIACO_TO_WHEEL,
  'episode>wheel': [
    ...LOSS_GROUPS.episodeOwn,
    { path: 'parent', why: 'This form does not know that a decomposition comes from another.' },
    ...LOSS_GROUPS.underFile(MIACO_TO_WHEEL),
  ],
} as const satisfies Record<string, readonly PossibleLoss[]>;

// ── From the wheel ──────────────────────────────────────────────────────────

type FromWheel = 'factory' | 'miaco' | 'site';

/** The seven parts, where a dependency is the words of what comes first and not its id. */
function plainResult(source: Cursor, ledger: Ledger, to: FromWheel): MiacoDecomposition['result'] {
  const stored = source.peek('result') as OntologicalDecomposition;
  const said = new Map<string, string>([
    ...stored.secondary.map(s => [s.id, `${s.action} ${s.target}`] as const),
    ...stored.actionStack.map(a => [a.id, a.text] as const),
  ]);
  const inWords = (c: Cursor): string | null => {
    const id = c.get<string | null>('dependency');
    if (!id) return null;
    const words = said.get(id) ?? id;
    ledger.change(`${c.path}.dependency`, `${c.path}.dependency`, id, words, 'The wheel names what comes first by its id. This form names it by its words.');
    return words;
  };
  const r = source.at('result');
  const primary = r.at('primary');
  const urgency = primary.get<string>('urgency');
  const context = r.at('context');
  const outputs = r.at('outputs');
  const directions = r.at('directions');
  const insights = (d: DirectionName) => directions.at(d).each('insights').map(i => ({ text: i.get<string>('text'), confidence: i.get<number>('confidence'), implicit: i.get<boolean>('implicit') }));
  return {
    primary: {
      action: primary.get('action'), target: primary.get('target'),
      urgency: (to === 'factory' ? urgency : urgencyOfThree(ledger, urgency)) as MiacoDecomposition['result']['primary']['urgency'],
      confidence: primary.get('confidence'),
    },
    secondary: r.each('secondary').map(s => ({
      action: s.get('action'), target: s.get('target'), implicit: s.get('implicit'), dependency: inWords(s), confidence: s.get('confidence'),
    })),
    context: { files_needed: context.get('filesNeeded'), tools_required: context.get('toolsRequired'), assumptions: context.get('assumptions') },
    outputs: { artifacts: outputs.get('artifacts'), updates: outputs.get('updates'), communications: outputs.get('communications') },
    directions: { east: insights('east'), south: insights('south'), west: insights('west'), north: insights('north') },
    actionStack: r.each('actionStack').map(a => ({ text: a.get('text'), direction: a.get('direction'), dependency: inWords(a), completed: a.get('completed') })),
    ambiguities: r.each('ambiguities').map(a => ({ text: a.get('text'), suggestion: a.get('suggestion') })),
  };
}

export function wheelToMiaco(record: WheelDecomposition, given?: Given): Translation<MiacoDecomposition> {
  const source = new Cursor(record);
  const ledger = new Ledger('wheel', 'miaco', WHEEL_TRANSLATION_LOSSES['wheel>miaco']);
  return ledger.done(source, {
    id: requireUuid(ledger, source.get('id'), 'id', given),
    timestamp: source.get<string>('timestamp'),
    engine: ledger.fill('engine', 'unknown', NO_ENGINE),
    prompt: source.get<string>('prompt'),
    result: plainResult(source, ledger, 'miaco'),
    options: ledger.fill('options', { extractImplicit: true, mapDependencies: true }, DEFAULT_OPTIONS),
  });
}

export function wheelToFactory(record: WheelDecomposition): Translation<FactoryDecomposition> {
  const source = new Cursor(record);
  const ledger = new Ledger('wheel', 'factory', WHEEL_TRANSLATION_LOSSES['wheel>factory']);
  return ledger.done(source, {
    id: source.get<string>('id'),
    timestamp: source.get<string>('timestamp'),
    prompt: source.get<string>('prompt'),
    result: plainResult(source, ledger, 'factory'),
  });
}

export function wheelToSite(record: WheelDecomposition, given?: Given): Translation<SiteDecomposition> {
  const source = new Cursor(record);
  const ledger = new Ledger('wheel', 'site', WHEEL_TRANSLATION_LOSSES['wheel>site']);
  const id = requireUuid(ledger, source.get('id'), 'id', given);
  const createdAt = source.get<string>('timestamp');
  const prompt = requirePrompt(ledger, source.get('prompt'), given);
  const namespace = `${stampOf(createdAt, 12) ?? ledger.refuse(`"${createdAt}" is not a date.`)}--${id}`;
  ledger.change('id', 'meta.namespace', record.id, namespace, 'The site puts the date and the uuid in one name.');
  return ledger.done(source, siteRecord(ledger, { namespace, createdAt, prompt, parts: plainResult(source, ledger, 'site') }));
}

export function wheelToEpisode(record: WheelDecomposition, given?: Given): Translation<EpisodeDecomposition> {
  const source = new Cursor(record);
  const ledger = new Ledger('wheel', 'episode', WHEEL_TRANSLATION_LOSSES['wheel>episode']);
  const uuid = requireUuid(ledger, source.get('id'), 'id', given);
  const made = source.get<string>('timestamp');
  const stamp = stampOf(made, 10) ?? ledger.refuse(`"${made}" is not a date.`);
  const primary = source.at('result').at('primary');
  return ledger.done(source, {
    uuid,
    stamp,
    path: ledger.fill('path', `.pde/${stamp}--${uuid}`, NOT_WRITTEN),
    ...optional('title', [primary.get<string>('action'), primary.get<string>('target')].filter(Boolean).join(' ') || undefined),
    made,
  });
}

// ── To the wheel ────────────────────────────────────────────────────────────

const WHEEL_URGENCY: Record<string, Urgency> = { immediate: 'immediate', session: 'session', sprint: 'sprint', ongoing: 'ongoing', persistent: 'ongoing' };
const COUNTED = 'Counted from the directions, as the wheel\'s own program counts it.';
const ALL: readonly DirectionName[] = ['east', 'south', 'west', 'north'];

type Plain = Pick<MiacoDecomposition['result'], 'secondary' | 'actionStack'>;

/** The wheel's result from the seven parts of another form. */
function wheelResult(source: Cursor, ledger: Ledger, id: string, timestamp: string, prompt: string, done: (i: number, own: boolean | undefined) => boolean): OntologicalDecomposition {
  const plain = source.peek('result') as Plain;
  const r = source.at('result');
  const primary = r.at('primary');
  const said = primary.get<string>('urgency');
  const urgency = WHEEL_URGENCY[said] ?? 'session';
  if (urgency !== said) ledger.change('result.primary.urgency', 'result.primary.urgency', said, urgency, said === 'persistent' ? 'The wheel\'s word for it.' : 'The wheel does not have this word. `session` is what its own program writes when nothing is said.');
  const context = r.at('context');
  const outputs = r.at('outputs');

  const intentIds = plain.secondary.map((_, i) => `${id}-intent-${i}`);
  const actionIds = plain.actionStack.map((_, i) => `${id}-action-${i}`);
  const byId = (c: Cursor, find: (words: string) => number, ids: string[]): string | null => {
    const words = c.get<string | null>('dependency');
    if (!words) return null;
    const i = find(words);
    if (i < 0) {
      ledger.lose(`${c.path}.dependency`, words);
      return null;
    }
    ledger.change(`${c.path}.dependency`, `${c.path}.dependency`, words, ids[i], 'This form names what comes first by its words. The wheel names it by its id.');
    return ids[i]!;
  };

  const secondary: RelationalIntent[] = r.each('secondary').map((s, i) => ({
    id: intentIds[i]!,
    action: s.get('action'),
    target: s.get('target'),
    implicit: s.get('implicit'),
    dependency: byId(s, words => plain.secondary.findIndex(p => p.target === words || `${p.action} ${p.target}` === words), intentIds),
    confidence: s.get('confidence'),
    direction: 'north' as const,
    obligations: [],
    wilsonAlignment: 0.5,
  }));
  const actionStack: ActionItem[] = r.each('actionStack').map((a, i) => ({
    id: actionIds[i]!,
    text: a.get('text'),
    direction: a.get('direction'),
    dependency: byId(a, words => plain.actionStack.findIndex(p => p.text === words), actionIds),
    completed: done(i, a.get<boolean | undefined>('completed')),
    confidence: 0,
    implicit: false,
  }));
  if (secondary.length) {
    ledger.fill('result.secondary[].id', intentIds, 'Made from the record\'s own id.');
    ledger.fill('result.secondary[].direction', 'north', 'The record gives no direction to an intention. This is what the wheel\'s own program writes for a word it does not know. It says nothing about the intention.');
    ledger.fill('result.secondary[].obligations', [], 'The record does not say what an intention owes. Left empty for a person to say.');
    ledger.fill('result.secondary[].wilsonAlignment', 0.5, 'Not measured. This is the value the wheel\'s own program starts from.');
  }
  if (actionStack.length) {
    ledger.fill('result.actionStack[].id', actionIds, 'Made from the record\'s own id.');
    ledger.fill('result.actionStack[].confidence', 0, 'The record does not say how sure it is of an action.');
    ledger.fill('result.actionStack[].implicit', false, 'The record does not say whether an action was guessed.');
  }

  const insights = readDirections(r, i => ({ text: i.get<string>('text'), confidence: i.get<number>('confidence'), implicit: i.get<boolean>('implicit') }));
  const directions = Object.fromEntries(ALL.map(d => [d, {
    name: d, ojibwe: OJIBWE_NAMES[d], season: DIRECTION_SEASONS[d], act: DIRECTION_ACTS[d],
    insights: insights[d], obligations: [], ceremonyRecommended: insights[d].length === 0,
  } satisfies OntologicalDirection])) as unknown as Record<DirectionName, OntologicalDirection>;
  ledger.fill('result.directions.*.ojibwe, season, act', null, 'From the wheel\'s ontology, the same for every record.');
  ledger.fill('result.directions.*.obligations', [], 'The record does not say what is owed in a direction. Left empty for a person to say.');

  // The counts of `MedicineWheelDecomposer` (assessBalance, checkCeremonyRequired, threshold 0.3).
  const counts = ALL.map(d => insights[d].length);
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const deviation = counts.reduce((sum, c) => sum + Math.abs(c / total - 0.25), 0) / 4;
  const wilsonAlignment = 0.5;
  return {
    id, timestamp, prompt,
    primary: { action: primary.get('action'), target: primary.get('target'), urgency, confidence: primary.get('confidence') },
    secondary,
    context: { filesNeeded: context.get('files_needed'), toolsRequired: context.get('tools_required'), assumptions: context.get('assumptions') },
    outputs: { artifacts: outputs.get('artifacts'), updates: outputs.get('updates'), communications: outputs.get('communications') },
    directions,
    actionStack,
    ambiguities: r.each('ambiguities').map(a => ({ text: a.get('text'), suggestion: a.get('suggestion') })),
    balance: ledger.fill('result.balance', Math.max(0, Math.min(1, 1 - deviation * 4)), COUNTED),
    leadDirection: ledger.fill('result.leadDirection', ALL[counts.indexOf(Math.max(...counts))]!, COUNTED),
    neglectedDirections: ledger.fill('result.neglectedDirections', ALL.filter((_, i) => counts[i]! / total < 0.1), COUNTED),
    ceremonyGuidance: ledger.fill('result.ceremonyGuidance', null, 'The record does not say how to open a ceremony.'),
    ceremonyRequired: ledger.fill('result.ceremonyRequired', (counts[0]! + counts[2]!) / total < 0.3, `${COUNTED} Nobody was asked.`),
    wilsonAlignment: ledger.fill('result.wilsonAlignment', wilsonAlignment, 'Not measured. This is the value the wheel\'s own program starts from.'),
    narrativeBeats: ledger.fill('result.narrativeBeats', [], 'The record does not tell its actions as a story.'),
  };
}

function wheelRecord(source: Cursor, ledger: Ledger, uuid: string, name: { path: string; value: string }, timestamp: string, prompt: string, done: (i: number, own: boolean | undefined) => boolean): WheelDecomposition {
  const id = `mw-pde-${uuid}`;
  ledger.change(name.path, 'id', name.value, id, 'The wheel writes `mw-pde-` before the uuid, and nothing else.');
  return { id, timestamp, prompt, result: wheelResult(source, ledger, id, timestamp, prompt, done) };
}

export function siteToWheel(record: SiteDecomposition): Translation<WheelDecomposition> {
  const source = new Cursor(record);
  const ledger = new Ledger('site', 'wheel', WHEEL_TRANSLATION_LOSSES['site>wheel']);
  const meta = source.at('meta');
  const namespace = meta.get<string>('namespace');
  const uuid = namespace.split('--')[1]!;
  const finished = source.get<number[]>('completedActions');
  const out = wheelRecord(source, ledger, uuid, { path: 'meta.namespace', value: namespace }, meta.get('createdAt'), source.get('prompt'), i => finished.includes(i));
  ledger.change('completedActions', 'result.actionStack[].completed', finished, out.result.actionStack.map(a => a.completed), 'The site keeps a list of the finished actions. This form says it on each action.');
  return ledger.done(source, out);
}

function familyToWheel(record: FactoryDecomposition | MiacoDecomposition, from: 'factory' | 'miaco', given?: Given): Translation<WheelDecomposition> {
  const source = new Cursor(record);
  const ledger = new Ledger(from, 'wheel', WHEEL_TRANSLATION_LOSSES[`${from}>wheel`]);
  const uuid = requireUuid(ledger, source.get('id'), 'id', given);
  const timestamp = requireDate(ledger, source.get('timestamp'), 'timestamp', given);
  const prompt = requirePrompt(ledger, source.get('prompt'), given);
  return ledger.done(source, wheelRecord(source, ledger, uuid, { path: 'id', value: uuid }, timestamp, prompt, (i, own) => own ?? ledger.fill(`result.actionStack[${i}].completed`, false, 'The record does not say whether this action is finished.')));
}

export const factoryToWheel = (record: FactoryDecomposition, given?: Given): Translation<WheelDecomposition> => familyToWheel(record, 'factory', given);
export const miacoToWheel = (record: MiacoDecomposition): Translation<WheelDecomposition> => familyToWheel(record, 'miaco');
/** The reading alone says where a decomposition is, so the file of its folder is required beside it. */
export const episodeToWheel = (reading: EpisodeDecomposition, file: MiacoDecomposition): Translation<WheelDecomposition> =>
  fromEpisode(reading, file, 'wheel', WHEEL_TRANSLATION_LOSSES['episode>wheel'], miacoToWheel, false);
