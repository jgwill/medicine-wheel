/**
 * The shared structural tension chart contract — records, naming, classification,
 * reading and lifecycle. jgwill/medicine-wheel#199, Phase 1.
 *
 * WHERE IT COMES FROM
 *
 * COAIA Narrative's working schema is the baseline (avadisabelle/coaia-narrative at
 * 618016b: src/types.ts, src/contract.ts, src/jsonl-records.ts, contract version 2).
 * Its store is JSONL: a chart is a set of entity records joined by a naming scheme and
 * by metadata, plus relation records. This module publishes that dialect as it is. It
 * does not define a third one: the wheel's own chart document (`StructuralTensionChart`,
 * what `/api/charts` and the MCP's structural tension tools persist) is mapped onto
 * these records by `./stc-wheel`, field by field, and back.
 *
 * THREE RULES IT KEEPS (COAIA's, carried over)
 *
 * 1. Zero I/O. No fs, no process, no network. Callers own reading; this owns shape.
 * 2. Nothing here imports a runtime: no MCP server, no store, no COAIA package.
 *    The dependency runs COAIA → ontology-core, never the reverse.
 * 3. Tolerant by construction, honest about what it skipped. Unknown metadata keys are
 *    kept as they are, so a record a newer writer wrote survives a read by an older one.
 *
 * EXTENSION POINTS
 *
 * Metadata is open (`[key: string]: unknown`). Three namespaces are named:
 * - narrative beat metadata (`NarrativeBeatExtension`), owned by coaia-narrative;
 * - the MMOT trail (`mmotEvaluations` on a chart, `MmotEvaluation`), owned by coaia-narrative;
 * - `medicineWheel`, the wheel's fields that have no COAIA counterpart (direction,
 *   ceremonies_linked, progress, a step's own current reality…), owned by this repository.
 *
 * Bump `STC_CONTRACT_VERSION` when a shape changes in a way a reader must notice.
 *
 * VERSION 2 (2026-12-13): THE STEWARD AND THE MISSION
 *
 * Settled by Guillaume on 2026-12-13 (Miadi Episode 548): the intention is the chart, held by a
 * steward, and only the steward says it is fulfilled (`completionStatus`). A Mission is one attempt
 * at the chart's action steps. A chart has at most one live Mission (`metadata.mission`); an ended
 * one (closed or declined) moves to `metadata.missionHistory`, oldest first, never overwritten, and
 * the chart is free for a new Mission. Sent back for revision, a Mission stays the same live Mission.
 * A Mission never moves to another chart. Two charts carried together are children of a parent
 * chart (telescoping, above), and the parent completes through them (`getWork`, `derivedPhase`).
 * The shape follows the delay's: a live record and its history on the same entity.
 */

// ---------------------------------------------------------------------------
// Version
// ---------------------------------------------------------------------------

/** Bumped when a shape changes in a way a reader must notice. */
export const STC_CONTRACT_VERSION = 2;

/** The COAIA Narrative revision and read-contract version this contract was taken from. */
export const STC_CONTRACT_BASELINE = {
  repository: 'avadisabelle/coaia-narrative',
  commit: '618016b',
  packageVersion: '0.26.1',
  contractVersion: 2,
} as const;

// ---------------------------------------------------------------------------
// Entity kinds and relation types
// ---------------------------------------------------------------------------

/** Every entityType a chart store holds. Same strings COAIA writes. */
export const ENTITY_TYPES = {
  chart: 'structural_tension_chart',
  desiredOutcome: 'desired_outcome',
  currentReality: 'current_reality',
  actionStep: 'action_step',
  narrativeBeat: 'narrative_beat',
  wampumBelt: 'wampum_belt',
} as const;

export type EntityType = (typeof ENTITY_TYPES)[keyof typeof ENTITY_TYPES];

/**
 * `EntityType | (string & {})` keeps autocomplete and keeps a comparison against a
 * misspelled literal checked, while still accepting kinds written by a newer writer.
 */
export type EntityTypeLike = EntityType | (string & {});

/**
 * The relation types a chart's records are joined by, as COAIA writes them:
 * a chart `contains` its desired outcome, current reality and flat steps; current
 * reality `creates_tension_with` the desired outcome; a step, or a telescoped child's
 * desired outcome, `advances_toward` the outcome it serves. `documents` and
 * `evaluates` join narrative beats and MMOT beats to their chart.
 */
export const RELATION_TYPES = {
  contains: 'contains',
  createsTensionWith: 'creates_tension_with',
  advancesToward: 'advances_toward',
  documents: 'documents',
  evaluates: 'evaluates',
} as const;

export type RelationType = (typeof RELATION_TYPES)[keyof typeof RELATION_TYPES];
export type RelationTypeLike = RelationType | (string & {});

// ---------------------------------------------------------------------------
// Lifecycle vocabularies
// ---------------------------------------------------------------------------

/**
 * Fritz's creating phases, carried on a chart as `metadata.phase` (COAIA) and as
 * `phase` on the wheel's chart document (`TensionPhase`). The same three words.
 */
export const CREATING_PHASES = ['germination', 'assimilation', 'completion'] as const;
export type CreatingPhase = (typeof CREATING_PHASES)[number];
export const isCreatingPhase = (v: unknown): v is CreatingPhase =>
  typeof v === 'string' && (CREATING_PHASES as readonly string[]).includes(v);

/**
 * MMOT phases, as COAIA's writer accepts them. `'full'` is the tool's default and
 * appears in live stores. Both this and CREATING_PHASES occupy a key named `phase`
 * in different records: read the record kind before reading the word.
 */
export const MMOT_PHASES = ['full', 'acknowledge', 'analyze', 'update', 'recommit'] as const;
export type MmotPhase = (typeof MMOT_PHASES)[number];
export const isMmotPhase = (v: unknown): v is MmotPhase =>
  typeof v === 'string' && (MMOT_PHASES as readonly string[]).includes(v);

/** A step's status as the wheel's MCP writes it. Derived from the shared fields by `stepStatusOf`. */
export const STEP_STATUSES = ['pending', 'in_progress', 'completed', 'delayed'] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

/** How a chosen delay ended. Same three words on both sides. */
export const DELAY_OUTCOMES = ['rehydrated', 'released', 'resolved'] as const;
export type DelayOutcome = (typeof DELAY_OUTCOMES)[number];

/** How a Mission ends. Sent back for revision is not an ending: the same Mission stays live. */
export const MISSION_ENDINGS = ['closed', 'declined'] as const;
export type MissionEnding = (typeof MISSION_ENDINGS)[number];

// ---------------------------------------------------------------------------
// Naming scheme
// ---------------------------------------------------------------------------

export const chartEntityName = (chartId: string) => `${chartId}_chart`;
export const desiredOutcomeName = (chartId: string) => `${chartId}_desired_outcome`;
export const currentRealityName = (chartId: string) => `${chartId}_current_reality`;
/** A flat step written with its chart is `${chartId}_action_${n}` (COAIA counts from 1, the wheel from 0). */
export const actionStepName = (chartId: string, n: number) => `${chartId}_action_${n}`;

/** MMOT narrative beats are named `${chartId}_mmot_${epochMs}`. */
export const mmotBeatPrefix = (chartId: string) => `${chartId}_mmot_`;
export const isMmotBeatName = (name: string, chartId: string) => name.startsWith(mmotBeatPrefix(chartId));

// ---------------------------------------------------------------------------
// Shared value records (camelCase, as COAIA stores them)
// ---------------------------------------------------------------------------

/** The agent session a delayed step brings back when its delay ends. The wheel spells it `AgentSessionRef` in snake_case. */
export interface SessionRecord {
  sessionId: string;
  /** Which agent the session belongs to. Writers default it to "claude". */
  agent?: string;
  host?: string;
  cwd?: string;
  tmux?: string;
  resumeCommand?: string;
  inventoryRecord?: string;
  /** LLMOps record, begins with `miadi-`, stored as given. */
  trace?: string;
  /** Pinned prompt version that rehydrates the session, begins with `miadi-`, stored as given. */
  rehydrateWith?: string;
  [key: string]: unknown;
}

/** The follow-up prompt composed when a delay was chosen. */
export interface FollowUpPromptRecord {
  /** Begins with `miadi-`. */
  address: string;
  text?: string;
  composedAt: string;
  composedBy?: string;
  [key: string]: unknown;
}

/**
 * A strategic choice to delay a step's resolution in favour of a longer-term goal. Lives
 * on a step's metadata as `delayedResolution`; earlier ones move to
 * `delayedResolutionHistory`, oldest first, never overwritten.
 */
export interface DelayedResolutionRecord {
  chosenAt: string;
  chosenBy: string;
  /** When resolution is wanted. Also the step's due date while the delay stands. */
  resolveBy: string;
  reason: string;
  primaryChoice?: string;
  wakeOn?: string[];
  session?: SessionRecord;
  followUpPrompt?: FollowUpPromptRecord;
  endedAt?: string;
  endedBy?: string;
  outcome?: DelayOutcome | (string & {});
  endNote?: string;
  [key: string]: unknown;
}

/**
 * A person who holds a chart: `metadata.steward` on the chart entity, and those who hold it
 * with them in `metadata.coStewards`. The steward says when the chart is fulfilled. A Mission
 * does the work; it does not hold the chart.
 */
export interface StewardRecord {
  /** The person's id where they are named (a Miadi person id, a login…), stored as given. */
  personId: string;
  name?: string;
  /** When they took the chart up. */
  since?: string;
  [key: string]: unknown;
}

/**
 * One attempt at a chart's action steps. The live one is `metadata.mission` on the chart entity.
 * When it ends it moves to `metadata.missionHistory`, oldest first, never overwritten, and the
 * chart is free for a new Mission. A Mission belongs to the chart it began on.
 */
export interface MissionRecord {
  /** The Mission's id where it was requested (e.g. `run_request:<uuid>`), stored as given. */
  missionId: string;
  startedAt: string;
  /** Who asked for it. */
  startedBy?: string;
  /** The run it came from, as the system that runs it names it (a factory run request, a brief), stored as given. */
  run?: string;
  /** The session doing the work. */
  session?: SessionRecord;
  endedAt?: string;
  endedBy?: string;
  /** How it ended. Absent while it is live. */
  ending?: MissionEnding | (string & {});
  endNote?: string;
  [key: string]: unknown;
}

/** A GitHub issue a chart or step is linked to (`metadata.github.issue`). */
export interface GithubIssueRecord {
  owner: string;
  repo: string;
  number: number;
  nodeId?: string;
  url?: string;
  [key: string]: unknown;
}

/** Where a record came from (`metadata.source`). */
export interface ProvenanceRecord {
  system: string;
  version?: string;
  toolName?: string;
  sessionId?: string;
  createdAt?: string;
  [key: string]: unknown;
}

/** One entry of a chart's MMOT trail (`chart.metadata.mmotEvaluations`). Extension point owned by coaia-narrative. */
export interface MmotEvaluation {
  phase: MmotPhase | (string & {});
  assessment: string;
  direction?: string;
  timestamp?: string;
  [key: string]: unknown;
}

/** Narrative beat metadata. Extension point owned by coaia-narrative; read, kept, never interpreted here. */
export interface NarrativeBeatExtension {
  act?: number;
  type_dramatic?: string;
  perspective_types?: string[];
  /** @deprecated Written before coaia-narrative 0.17 for the same list, with `-world` values. */
  universes?: string[];
  timestamp?: string;
  narrative?: { description?: string; prose?: string; lessons?: string[]; [key: string]: unknown };
  relationalAlignment?: { assessed?: boolean; score?: number | null; principles?: string[]; [key: string]: unknown };
  fourDirections?: Record<string, string | null>;
}

/** The wheel's chart fields that have no COAIA counterpart, kept under `metadata.medicineWheel` on the chart entity. */
export interface WheelChartExtension {
  direction?: string;
  status?: string;
  /** Only when the wheel's phase is not one of CREATING_PHASES (the chart API has written 'current_reality'). */
  phase?: string;
  due_date_history?: Array<{ from: string | null; to: string; at: string }>;
  ceremonies_linked?: string[];
  cycle_id?: string;
  wilson_alignment?: number;
  [key: string]: unknown;
}

/** The wheel's step fields that have no COAIA counterpart, kept under `metadata.medicineWheel` on the step entity. */
export interface WheelStepExtension {
  /** As the wheel wrote it. Read the status through `stepStatusOf`, where the shared fields win. */
  status?: string;
  /** As the wheel wrote it, when it did. Read completion through `isComplete`. */
  completed?: boolean;
  progress?: number;
  current_reality?: string;
  description?: string;
  direction?: string;
  completed_at?: string;
  ceremonies_honored?: string[];
  relations_honored?: string[];
  [key: string]: unknown;
}

/** Metadata of a `structural_tension_chart` entity. */
export interface ChartMetadata extends NarrativeBeatExtension {
  chartId: string;
  dueDate?: string;
  /** Depth in the telescope; a top-level chart is 0 (absent reads as 0). */
  level?: number;
  /** On a telescoped child: the chart it telescopes from. */
  parentChart?: string;
  /** On a telescoped child made from a flat step: that step's entity name. */
  parentActionStep?: string;
  phase?: CreatingPhase;
  completionStatus?: boolean;
  createdAt?: string;
  updatedAt?: string;
  github?: { issue?: GithubIssueRecord; [key: string]: unknown };
  source?: ProvenanceRecord;
  mmotEvaluations?: MmotEvaluation[];
  elementsOfPerformance?: Array<{ description: string; type: 'DESIGN' | 'EXECUTION' | (string & {}) }>;
  /** Who holds the chart and says it is fulfilled. */
  steward?: StewardRecord;
  /** Those who hold it with the steward. */
  coStewards?: StewardRecord[];
  /** The live Mission. At most one. */
  mission?: MissionRecord;
  /** The Missions that ended, oldest first. */
  missionHistory?: MissionRecord[];
  medicineWheel?: WheelChartExtension;
  [key: string]: unknown;
}

/** Metadata of an `action_step` entity (a flat step). */
export interface StepMetadata {
  chartId: string;
  dueDate?: string;
  completionStatus?: boolean;
  /** The child chart this step was telescoped into, when the step names it. */
  telescopedChartId?: string;
  /** Older spelling of `telescopedChartId`; read, never written. */
  telescopedToChartId?: string;
  delayedResolution?: DelayedResolutionRecord;
  delayedResolutionHistory?: DelayedResolutionRecord[];
  createdAt?: string;
  updatedAt?: string;
  github?: { issue?: GithubIssueRecord; [key: string]: unknown };
  source?: ProvenanceRecord;
  medicineWheel?: WheelStepExtension;
  [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// Record shapes
// ---------------------------------------------------------------------------

/** One line of a store, before classification. */
export type StcRecord = Record<string, unknown>;

export interface StoreEntity {
  /** `'entity'`, or `'narrative_beat'` for a normalized legacy beat. */
  type: string;
  name: string;
  entityType: EntityTypeLike;
  observations?: string[];
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface StoreRelation {
  type: 'relation';
  from: string;
  to: string;
  relationType: RelationTypeLike;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ParsedStore {
  /** Keyed by entity name; a later record for the same name supersedes an earlier one. */
  entities: Map<string, StoreEntity>;
  relations: StoreRelation[];
  /**
   * Lines that were not valid JSON, or valid JSON that is no known record. Not a
   * corruption count on its own: a store truncated at a line boundary parses clean.
   */
  skipped: number;
}

// ---------------------------------------------------------------------------
// Classification (COAIA's src/jsonl-records.ts, the single definition)
// ---------------------------------------------------------------------------

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function withoutUndefined<T extends Record<string, unknown>>(record: T): T {
  for (const key of Object.keys(record)) {
    if (record[key] === undefined) delete record[key];
  }
  return record;
}

export function isEntityRecord(record: StcRecord): boolean {
  return record.type === 'entity' && typeof record.name === 'string';
}

/**
 * The older on-disk dialect: a beat written with `type:"narrative_beat"` at the top
 * level instead of `type:"entity"` + `entityType:"narrative_beat"`. Still present in
 * live stores. A reader that does not know it renders fewer beats than exist.
 */
export function isLegacyNarrativeBeatRecord(record: StcRecord): boolean {
  return record.type === 'narrative_beat' && typeof record.name === 'string';
}

export function isRelationRecord(record: StcRecord): boolean {
  return record.type === 'relation' &&
    typeof record.from === 'string' &&
    typeof record.to === 'string' &&
    typeof record.relationType === 'string';
}

/** A legacy beat as an entity: its top-level narrative fields move under metadata, top-level keys stay. */
export function normalizeLegacyNarrativeBeat(record: StcRecord): StoreEntity {
  const m = isObject(record.metadata) ? record.metadata : {};
  const metadata = {
    ...m,
    narrative: m.narrative !== undefined ? m.narrative : record.narrative,
    relationalAlignment: m.relationalAlignment !== undefined ? m.relationalAlignment : record.relational_alignment,
    fourDirections: m.fourDirections !== undefined ? m.fourDirections : record.four_directions,
  };
  return withoutUndefined({
    ...record,
    type: 'narrative_beat',
    name: record.name as string,
    entityType: ENTITY_TYPES.narrativeBeat,
    observations: Array.isArray(record.observations) ? (record.observations as string[]) : [],
    metadata: withoutUndefined(metadata),
  }) as StoreEntity;
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/** Classify parsed records into a store. Same rules as `parseStore`, for callers that already hold objects. */
export function storeFromRecords(records: Iterable<unknown>): ParsedStore {
  const entities = new Map<string, StoreEntity>();
  const relations: StoreRelation[] = [];
  let skipped = 0;
  for (const value of records) {
    if (!isObject(value)) { skipped++; continue; }
    if (isEntityRecord(value)) {
      entities.set(value.name as string, value as unknown as StoreEntity);
    } else if (isRelationRecord(value)) {
      relations.push(value as unknown as StoreRelation);
    } else if (isLegacyNarrativeBeatRecord(value)) {
      const normalized = normalizeLegacyNarrativeBeat(value);
      entities.set(normalized.name, normalized);
    } else {
      skipped++;
    }
  }
  return { entities, relations, skipped };
}

/**
 * Parse raw JSONL store content. Pure: give it a string, get records back. One
 * unparseable line is skipped and counted, never fatal.
 */
export function parseStore(raw: string): ParsedStore {
  const values: unknown[] = [];
  let unparsed = 0;
  for (const line of raw.split('\n')) {
    if (line.trim() === '') continue;
    try {
      values.push(JSON.parse(line));
    } catch {
      unparsed++;
    }
  }
  const store = storeFromRecords(values);
  store.skipped += unparsed;
  return store;
}

/** The records of a store as JSONL lines, entities first, in store order. Pure; writing the file is the caller's. */
export function storeToJsonl(store: ParsedStore): string {
  const lines: string[] = [];
  for (const e of store.entities.values()) lines.push(JSON.stringify(e));
  for (const r of store.relations) lines.push(JSON.stringify(r));
  return lines.length ? lines.join('\n') + '\n' : '';
}

// ---------------------------------------------------------------------------
// Selectors
// ---------------------------------------------------------------------------

const meta = (e?: StoreEntity): Record<string, unknown> => (e && isObject(e.metadata) ? e.metadata : {});

/** A string-valued metadata key, or undefined when absent or not a string. */
export function metaString(e: StoreEntity | undefined, key: string): string | undefined {
  const v = meta(e)[key];
  return typeof v === 'string' ? v : undefined;
}

/** A step or chart is complete when `metadata.completionStatus` is exactly true. */
export const isComplete = (e: StoreEntity | undefined): boolean => meta(e)['completionStatus'] === true;

/** A chart entity's id: `metadata.chartId`, or its name without the `_chart` suffix. */
export const chartIdOf = (e: StoreEntity): string => metaString(e, 'chartId') ?? e.name.replace(/_chart$/, '');

export const getChartEntity = (s: ParsedStore, chartId: string) => s.entities.get(chartEntityName(chartId));
export const getDesiredOutcome = (s: ParsedStore, chartId: string) => s.entities.get(desiredOutcomeName(chartId));
export const getCurrentReality = (s: ParsedStore, chartId: string) => s.entities.get(currentRealityName(chartId));

/** Every chart's id, in store order. */
export function listChartIds(s: ParsedStore): string[] {
  const out: string[] = [];
  for (const e of s.entities.values()) if (e.entityType === ENTITY_TYPES.chart) out.push(chartIdOf(e));
  return out;
}

/**
 * FLAT action steps only: `action_step` entities carrying this chart's id. Not "the
 * chart's work": COAIA's add_action_step makes a telescoped child chart instead, whose
 * step is that child's desired outcome. Use `getWork` for everything a chart holds.
 */
export function getFlatActionSteps(s: ParsedStore, chartId: string): StoreEntity[] {
  const out: StoreEntity[] = [];
  for (const e of s.entities.values()) {
    if (e.entityType === ENTITY_TYPES.actionStep && meta(e)['chartId'] === chartId) out.push(e);
  }
  return out;
}

/** Charts telescoped beneath this one: full charts whose `parentChart` points back here. */
export function getChildCharts(s: ParsedStore, chartId: string): StoreEntity[] {
  const out: StoreEntity[] = [];
  for (const e of s.entities.values()) {
    if (e.entityType === ENTITY_TYPES.chart && meta(e)['parentChart'] === chartId) out.push(e);
  }
  return out;
}

/**
 * A child chart is complete when the chart itself is, or when its desired outcome is:
 * completing a telescoped step writes to the outcome.
 */
export function isChartComplete(s: ParsedStore, chartId: string): boolean {
  return isComplete(getChartEntity(s, chartId)) || isComplete(getDesiredOutcome(s, chartId));
}

/**
 * The child chart each flat step of this chart was telescoped into, keyed by step name.
 * The link is recorded from either side: the step names its child (`telescopedChartId`,
 * or `telescopedToChartId`), or the child names its step (`parentActionStep`). A step and
 * the chart it opened into are one unit of work, counted once, through the step.
 */
export function getTelescopedSteps(s: ParsedStore, chartId: string): Map<string, string> {
  const out = new Map<string, string>();
  const steps = new Set(getFlatActionSteps(s, chartId).map(e => e.name));
  for (const name of steps) {
    const e = s.entities.get(name);
    const child = metaString(e, 'telescopedChartId') ?? metaString(e, 'telescopedToChartId');
    if (child && getChartEntity(s, child)) out.set(name, child);
  }
  for (const c of getChildCharts(s, chartId)) {
    const step = metaString(c, 'parentActionStep');
    if (step && steps.has(step) && !out.has(step)) out.set(step, chartIdOf(c));
  }
  return out;
}

/** One unit of work on a chart, whether it is a flat step or a telescoped child. */
export interface WorkItem {
  /** Entity name for a flat step; the CHILD CHART's id for a telescoped one. */
  id: string;
  title: string;
  completed: boolean;
  dueDate?: string;
  updatedAt?: string;
  /** True when `id` is a child chart that no flat step stands for. */
  telescoped: boolean;
  /** For a flat step that was telescoped: the child chart it opened into. */
  childChartId?: string;
  /** The underlying record. */
  entity: StoreEntity;
}

/**
 * Everything a chart holds: flat steps plus telescoped children no step stands for, in
 * one list. Counting only flat steps is what made progress read 0/0 on charts full of
 * telescoped work.
 */
export function getWork(s: ParsedStore, chartId: string): WorkItem[] {
  const out: WorkItem[] = [];
  const telescoped = getTelescopedSteps(s, chartId);
  const claimed = new Set(telescoped.values());

  for (const e of getFlatActionSteps(s, chartId)) {
    const childChartId = telescoped.get(e.name);
    out.push({
      id: e.name,
      title: e.observations?.[0] ?? e.name,
      completed: isComplete(e),
      dueDate: metaString(e, 'dueDate'),
      updatedAt: metaString(e, 'updatedAt'),
      telescoped: false,
      ...(childChartId ? { childChartId } : {}),
      entity: e,
    });
  }

  for (const e of getChildCharts(s, chartId)) {
    const childId = chartIdOf(e);
    if (claimed.has(childId)) continue;
    const childOutcome = getDesiredOutcome(s, childId);
    out.push({
      id: childId,
      title: childOutcome?.observations?.[0] ?? childId,
      completed: isChartComplete(s, childId),
      dueDate: metaString(e, 'dueDate'),
      updatedAt: metaString(e, 'updatedAt'),
      telescoped: true,
      entity: e,
    });
  }
  return out;
}

export function getMmotBeats(s: ParsedStore, chartId: string): StoreEntity[] {
  const out: StoreEntity[] = [];
  for (const e of s.entities.values()) {
    if (e.entityType === ENTITY_TYPES.narrativeBeat && isMmotBeatName(e.name, chartId)) out.push(e);
  }
  return out;
}

/** The chart's MMOT trail, normalized. It lives on the CHART entity's metadata, not on current reality. */
export function getMmotEvaluations(chart: StoreEntity | undefined): MmotEvaluation[] {
  const raw = meta(chart)['mmotEvaluations'];
  if (!Array.isArray(raw)) return [];
  return raw.map((ev) => {
    const r = isObject(ev) ? ev : {};
    return {
      phase: String(r['phase'] ?? ''),
      assessment: String(r['assessment'] ?? ''),
      direction: typeof r['direction'] === 'string' ? r['direction'] : undefined,
      timestamp: typeof r['timestamp'] === 'string' ? r['timestamp'] : undefined,
    };
  });
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

/** The delay standing on a step: `delayedResolution` when it has not ended. */
export function openDelayOf(step: StoreEntity | undefined): DelayedResolutionRecord | undefined {
  const d = meta(step)['delayedResolution'];
  return isObject(d) && !d['endedAt'] ? (d as DelayedResolutionRecord) : undefined;
}

// ---------------------------------------------------------------------------
// Stewardship and Missions (contract version 2)
// ---------------------------------------------------------------------------

const records = <T>(v: unknown): T[] => (Array.isArray(v) ? (v.filter(isObject) as T[]) : []);

/** A chart's steward and co-stewards. */
export function stewardsOf(chart: StoreEntity | undefined): { steward?: StewardRecord; coStewards: StewardRecord[] } {
  const m = meta(chart);
  return {
    ...(isObject(m['steward']) ? { steward: m['steward'] as StewardRecord } : {}),
    coStewards: records<StewardRecord>(m['coStewards']),
  };
}

/** Whether a Mission record says it ended. */
export const missionEnded = (m: MissionRecord): boolean => Boolean(m.ending || m.endedAt);

/** The Mission live on a chart: `metadata.mission` while it has not ended. */
export function liveMissionOf(chart: StoreEntity | undefined): MissionRecord | undefined {
  const m = meta(chart)['mission'];
  return isObject(m) && !missionEnded(m as MissionRecord) ? (m as MissionRecord) : undefined;
}

/** The Missions of a chart that ended, oldest first. */
export function missionHistoryOf(chart: StoreEntity | undefined): MissionRecord[] {
  return records<MissionRecord>(meta(chart)['missionHistory']);
}

/** Every Mission of a chart, oldest first: those that ended, then the live one. */
export function missionsOfChart(chart: StoreEntity | undefined): MissionRecord[] {
  const live = liveMissionOf(chart);
  return live ? [...missionHistoryOf(chart), live] : missionHistoryOf(chart);
}

/** What breaks the Mission rules on one chart entity: empty when they hold. */
export function missionProblems(chart: StoreEntity): string[] {
  const m = meta(chart);
  const problems: string[] = [];
  const live = m['mission'];
  if (live !== undefined) {
    if (!isObject(live)) problems.push('mission: not a Mission record');
    else if (missionEnded(live as MissionRecord)) problems.push(`mission: ${String(live['missionId'])} has ended, so it belongs in missionHistory`);
  }
  const history = Array.isArray(m['missionHistory']) ? (m['missionHistory'] as unknown[]) : [];
  history.forEach((h, i) => {
    if (isObject(h) && !(h as MissionRecord).ending) problems.push(`missionHistory.${i}: ${String(h['missionId'])} has no ending (closed or declined)`);
  });
  const ids = missionsOfChart(chart).map(x => x.missionId);
  for (const id of new Set(ids)) if (ids.filter(x => x === id).length > 1) problems.push(`mission ${id} appears more than once`);
  const starts = missionHistoryOf(chart).map(x => x.startedAt);
  if (starts.some((t, i) => i > 0 && typeof t === 'string' && typeof starts[i - 1] === 'string' && t < starts[i - 1])) {
    problems.push('missionHistory: not oldest first');
  }
  return problems;
}

/** A chart's metadata with a Mission begun on it, or why it cannot begin: another Mission is live. Pure. */
export function beginMission<M extends Record<string, unknown>>(
  metadata: M,
  mission: MissionRecord,
): { metadata: M & { mission: MissionRecord } } | { refused: string } {
  const live = metadata['mission'];
  if (isObject(live) && !missionEnded(live as MissionRecord)) {
    return { refused: `${String(live['missionId'])} is live on this chart. A chart has one live Mission; it ends closed or declined before another begins.` };
  }
  if (missionEnded(mission)) return { refused: `${mission.missionId} has already ended; a Mission begins live.` };
  const history = records<MissionRecord>(metadata['missionHistory']);
  if (history.some(h => h.missionId === mission.missionId)) return { refused: `${mission.missionId} already ended on this chart.` };
  return { metadata: { ...metadata, mission } };
}

/**
 * A chart's metadata with its live Mission ended: it moves to `missionHistory` with how it ended,
 * and `mission` is removed. Sent back for revision is not an ending; leave the Mission live. Pure.
 */
export function endMission<M extends Record<string, unknown>>(
  metadata: M,
  end: { ending: MissionEnding; endedAt: string; endedBy?: string; endNote?: string },
): { metadata: Omit<M, 'mission'> & { missionHistory: MissionRecord[] } } | { refused: string } {
  const live = metadata['mission'];
  if (!isObject(live) || missionEnded(live as MissionRecord)) return { refused: 'No Mission is live on this chart.' };
  const { mission: _ended, ...rest } = metadata;
  const ended: MissionRecord = { ...(live as MissionRecord), ...end };
  return { metadata: { ...rest, missionHistory: [...records<MissionRecord>(metadata['missionHistory']), ended] } };
}

/**
 * A step's status in the wheel's four words, from the shared fields first:
 * complete → `completed`; an open delay → `delayed`; then the wheel's own
 * `pending` or `in_progress` when it wrote one; otherwise `in_progress` when the step
 * holds progress observations after its title (COAIA's update_action_progress appends
 * them), else `pending`. Where the shared fields and the wheel's word disagree, the
 * shared fields win: a COAIA completion is not undone by a stale wheel status.
 */
export function stepStatusOf(step: StoreEntity): StepStatus {
  if (isComplete(step)) return 'completed';
  if (openDelayOf(step)) return 'delayed';
  const ext = meta(step)['medicineWheel'];
  const own = isObject(ext) ? ext['status'] : undefined;
  if (own === 'pending' || own === 'in_progress') return own;
  return (step.observations?.length ?? 0) > 1 ? 'in_progress' : 'pending';
}

/**
 * The creating phase a chart's work puts it in, by the wheel's rule: every unit of work
 * complete → completion; some → assimilation; none, or no work → germination.
 */
export function derivedPhase(work: Array<{ completed: boolean }>): CreatingPhase {
  const done = work.filter(w => w.completed).length;
  if (work.length > 0 && done === work.length) return 'completion';
  return done > 0 ? 'assimilation' : 'germination';
}

// ---------------------------------------------------------------------------
// snake_case ↔ camelCase for the delay records
// ---------------------------------------------------------------------------

const SESSION_KEYS: Record<string, string> = {
  session_id: 'sessionId',
  resume_command: 'resumeCommand',
  inventory_record: 'inventoryRecord',
  rehydrate_with: 'rehydrateWith',
};
const FOLLOW_UP_KEYS: Record<string, string> = { composed_at: 'composedAt', composed_by: 'composedBy' };
const DELAY_KEYS: Record<string, string> = {
  chosen_at: 'chosenAt',
  chosen_by: 'chosenBy',
  resolve_by: 'resolveBy',
  primary_choice: 'primaryChoice',
  wake_on: 'wakeOn',
  follow_up_prompt: 'followUpPrompt',
  ended_at: 'endedAt',
  ended_by: 'endedBy',
  end_note: 'endNote',
};

function invert(map: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(map).map(([a, b]) => [b, a]));
}

function renameKeys(value: Record<string, unknown>, map: Record<string, string>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) out[map[k] ?? k] = v;
  return out;
}

function convertDelay(value: unknown, delayMap: Record<string, string>, sessionMap: Record<string, string>, followMap: Record<string, string>, followKey: string): unknown {
  if (!isObject(value)) return value;
  const out = renameKeys(value, delayMap);
  if (isObject(out.session)) out.session = renameKeys(out.session, sessionMap);
  const follow = out[followKey];
  if (isObject(follow)) out[followKey] = renameKeys(follow, followMap);
  return out;
}

/**
 * The wheel's snake_case delay (`DelayedResolution` in ./types) as the shared record.
 * Keys are renamed only; values and unknown keys pass through, so the conversion is
 * exact both ways.
 */
export function delayedResolutionToRecord(delay: unknown): DelayedResolutionRecord {
  return convertDelay(delay, DELAY_KEYS, SESSION_KEYS, FOLLOW_UP_KEYS, 'followUpPrompt') as DelayedResolutionRecord;
}

const STEWARD_KEYS: Record<string, string> = { person_id: 'personId' };
const MISSION_KEYS: Record<string, string> = {
  mission_id: 'missionId',
  started_at: 'startedAt',
  started_by: 'startedBy',
  ended_at: 'endedAt',
  ended_by: 'endedBy',
  end_note: 'endNote',
};

function convertMission(value: unknown, missionMap: Record<string, string>, sessionMap: Record<string, string>): unknown {
  if (!isObject(value)) return value;
  const out = renameKeys(value, missionMap);
  if (isObject(out.session)) out.session = renameKeys(out.session, sessionMap);
  return out;
}

/** The wheel's snake_case steward (`ChartSteward` in ./types) as the shared record. Exact both ways. */
export function stewardToRecord(steward: unknown): StewardRecord {
  return (isObject(steward) ? renameKeys(steward, STEWARD_KEYS) : steward) as StewardRecord;
}

/** The shared steward record in the wheel's snake_case. Inverse of `stewardToRecord`. */
export function stewardFromRecord(record: unknown): Record<string, unknown> {
  return (isObject(record) ? renameKeys(record, invert(STEWARD_KEYS)) : record) as Record<string, unknown>;
}

/** The wheel's snake_case Mission (`ChartMission` in ./types) as the shared record. Exact both ways. */
export function missionToRecord(mission: unknown): MissionRecord {
  return convertMission(mission, MISSION_KEYS, SESSION_KEYS) as MissionRecord;
}

/** The shared Mission record in the wheel's snake_case. Inverse of `missionToRecord`. */
export function missionFromRecord(record: unknown): Record<string, unknown> {
  return convertMission(record, invert(MISSION_KEYS), invert(SESSION_KEYS)) as Record<string, unknown>;
}

/** The shared delay record in the wheel's snake_case. Inverse of `delayedResolutionToRecord`. */
export function delayedResolutionFromRecord(record: unknown): Record<string, unknown> {
  return convertDelay(record, invert(DELAY_KEYS), invert(SESSION_KEYS), invert(FOLLOW_UP_KEYS), 'follow_up_prompt') as Record<string, unknown>;
}
