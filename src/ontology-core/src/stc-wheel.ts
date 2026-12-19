/**
 * The wheel's chart document mapped onto the shared chart records, and back.
 * jgwill/medicine-wheel#199, Phase 1.
 *
 * The wheel persists a chart as one document (`/api/charts`, the MCP's structural
 * tension tools): snake_case fields, steps embedded in `action_steps`. The shared
 * contract (./stc-records, COAIA's dialect) holds a chart as entity records joined by a
 * naming scheme. This module maps one onto the other, so the wheel's records can be read
 * by anything that reads COAIA's, and COAIA's charts can be shown in the wheel's shape.
 *
 * Nothing here changes what the wheel stores or serves. It is a pure adapter.
 *
 * WHAT GOES WHERE (wheel → shared)
 *
 *   chart.id                       metadata.chartId; entity names `<id>_chart`, `<id>_desired_outcome`, `<id>_current_reality`
 *   desired_outcome                the desired_outcome entity's observations[0]
 *   current_reality                the current_reality entity's observations, one per line
 *   due_date                       metadata.dueDate (chart and desired outcome)
 *   phase (germination…)           metadata.phase; any other word: metadata.medicineWheel.phase
 *   parent_chart_id                metadata.parentChart
 *   parent_action_step_id          metadata.parentActionStep
 *   level                          metadata.level
 *   created_at / updated_at        metadata.createdAt / metadata.updatedAt
 *   github_issue                   metadata.github.issue {owner, repo, number, url}; ref is derived
 *   steward / co_stewards          metadata.steward / metadata.coStewards, keys in camelCase
 *   mission / mission_history      metadata.mission / metadata.missionHistory, keys in camelCase
 *   status 'resolved'              metadata.completionStatus true (status itself stays in medicineWheel)
 *   every other chart field        metadata.medicineWheel (direction, status, due_date_history,
 *                                  ceremonies_linked, cycle_id, wilson_alignment, …)
 *   action_steps[i]                an action_step entity named by the step id
 *     title                        observations[0]
 *     due_date                     metadata.dueDate
 *     completed / status           metadata.completionStatus (true when completed or status 'completed')
 *     sub_chart_id                 metadata.telescopedChartId
 *     delayed_resolution(_history) metadata.delayedResolution(History), keys in camelCase
 *     every other step field       metadata.medicineWheel (status, progress, current_reality,
 *                                  ceremonies_honored, relations_honored, completed_at, …)
 *
 * Back (shared → wheel), the shared fields win where both speak: a step completed by
 * COAIA reads `completed` even when the wheel's last word was `pending`.
 *
 * WHAT THE WHEEL SHAPE CANNOT HOLD from a COAIA chart: narrative beats, the MMOT trail,
 * elementsOfPerformance, a step's progress observations after its title, provenance.
 * They stay in the records; `wheelChartFromStore` does not carry them.
 */

import type { ActionStep, ChartMission, ChartSteward, StructuralTensionChart } from './types';
import {
  ENTITY_TYPES,
  RELATION_TYPES,
  beginMission,
  chartEntityName,
  currentRealityName,
  delayedResolutionFromRecord,
  delayedResolutionToRecord,
  derivedPhase,
  desiredOutcomeName,
  endMission,
  getChartEntity,
  getCurrentReality,
  getDesiredOutcome,
  getWork,
  isChartComplete,
  isComplete,
  isCreatingPhase,
  isObject,
  listChartIds,
  metaString,
  missionFromRecord,
  missionProblems,
  missionToRecord,
  stepStatusOf,
  stewardFromRecord,
  stewardToRecord,
  storeFromRecords,
} from './stc-records';
import type { MissionEnding, ParsedStore, StoreEntity, StoreRelation, WorkItem } from './stc-records';

/** A step as the wheel persists it. The MCP writes status and progress and no `completed`; older records the reverse. */
export type WheelActionStep = Omit<Partial<ActionStep>, 'id' | 'title' | 'direction'> & {
  id: string;
  title: string;
  direction?: string;
  [key: string]: unknown;
};

/** A chart as the wheel persists it (`/api/charts`, the MCP's structural tension tools). */
export type WheelChart = Omit<StructuralTensionChart, 'action_steps' | 'phase' | 'direction'> & {
  phase: string;
  direction?: string;
  action_steps: WheelActionStep[];
  [key: string]: unknown;
};

export interface ChartRecords {
  entities: StoreEntity[];
  relations: StoreRelation[];
}

const CHART_SHARED = new Set([
  'id', 'desired_outcome', 'current_reality', 'action_steps', 'due_date', 'phase',
  'parent_chart_id', 'parent_action_step_id', 'level', 'created_at', 'updated_at', 'github_issue',
  'steward', 'co_stewards', 'mission', 'mission_history',
]);
const STEP_SHARED = new Set(['id', 'title', 'due_date', 'sub_chart_id', 'delayed_resolution', 'delayed_resolution_history']);

function defined<T extends Record<string, unknown>>(record: T): T {
  for (const key of Object.keys(record)) if (record[key] === undefined) delete record[key];
  return record;
}

/**
 * A step that stands for a telescoped child chart no flat step stands for: its id is the
 * child's desired-outcome entity name, which is how COAIA names such a step. It has no
 * entity of its own; the child chart's records carry it.
 */
export function isChildChartStep(step: { id: string; sub_chart_id?: string }): boolean {
  return !!step.sub_chart_id && step.id === desiredOutcomeName(step.sub_chart_id);
}

/** The entity name a wheel step is stored under: its id when the id carries the chart's prefix, else `<chartId>_step_<id>`. */
export function stepEntityName(chartId: string, stepId: string): string {
  return stepId.startsWith(`${chartId}_`) ? stepId : `${chartId}_step_${stepId}`;
}

/** The chart metadata that says who holds a wheel chart and which Missions work or worked on it. */
function stewardshipMetadata(chart: Partial<WheelChart>): Record<string, unknown> {
  return defined({
    steward: chart.steward ? stewardToRecord(chart.steward) : undefined,
    coStewards: Array.isArray(chart.co_stewards) ? chart.co_stewards.map(stewardToRecord) : undefined,
    mission: chart.mission ? missionToRecord(chart.mission) : undefined,
    missionHistory: Array.isArray(chart.mission_history) ? chart.mission_history.map(missionToRecord) : undefined,
  });
}

/** One wheel chart as shared records. Pure. */
export function wheelChartToRecords(chart: WheelChart): ChartRecords {
  const id = chart.id;
  const at = chart.created_at;

  const ext: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(chart)) if (!CHART_SHARED.has(k) && v !== undefined) ext[k] = v;
  if (chart.phase !== undefined && !isCreatingPhase(chart.phase)) ext.phase = chart.phase;

  let github: Record<string, unknown> | undefined;
  if (isObject(chart.github_issue)) {
    const { ref, ...issue } = chart.github_issue as unknown as Record<string, unknown>;
    const derivedRef = `${issue.owner}/${issue.repo}#${issue.number}`;
    github = { issue: ref !== undefined && ref !== derivedRef ? { ...issue, ref } : issue };
  }

  const chartEntity: StoreEntity = {
    type: 'entity',
    name: chartEntityName(id),
    entityType: ENTITY_TYPES.chart,
    observations: [`Chart created on ${at}`],
    metadata: defined({
      chartId: id,
      dueDate: chart.due_date,
      level: chart.level,
      parentChart: chart.parent_chart_id,
      parentActionStep: chart.parent_action_step_id,
      phase: isCreatingPhase(chart.phase) ? chart.phase : undefined,
      completionStatus: chart.status === 'resolved' ? true : undefined,
      createdAt: chart.created_at,
      updatedAt: chart.updated_at,
      github,
      ...stewardshipMetadata(chart),
      medicineWheel: Object.keys(ext).length ? ext : undefined,
    }),
  };
  const desired: StoreEntity = {
    type: 'entity',
    name: desiredOutcomeName(id),
    entityType: ENTITY_TYPES.desiredOutcome,
    observations: [chart.desired_outcome],
    metadata: defined({ chartId: id, dueDate: chart.due_date, createdAt: chart.created_at, updatedAt: chart.updated_at }),
  };
  const reality: StoreEntity = {
    type: 'entity',
    name: currentRealityName(id),
    entityType: ENTITY_TYPES.currentReality,
    observations: String(chart.current_reality ?? '').split('\n'),
    metadata: defined({ chartId: id, createdAt: chart.created_at, updatedAt: chart.updated_at }),
  };

  const rel = (from: string, to: string, relationType: string): StoreRelation =>
    ({ type: 'relation', from, to, relationType, metadata: { createdAt: at } });

  const entities: StoreEntity[] = [chartEntity, desired, reality];
  const relations: StoreRelation[] = [
    rel(chartEntity.name, desired.name, RELATION_TYPES.contains),
    rel(chartEntity.name, reality.name, RELATION_TYPES.contains),
    rel(reality.name, desired.name, RELATION_TYPES.createsTensionWith),
  ];

  for (const step of chart.action_steps ?? []) {
    if (isChildChartStep(step)) continue;
    const name = stepEntityName(id, step.id);
    const stepExt: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(step)) if (!STEP_SHARED.has(k) && v !== undefined) stepExt[k] = v;
    if (name !== step.id) stepExt.id = step.id;
    entities.push({
      type: 'entity',
      name,
      entityType: ENTITY_TYPES.actionStep,
      observations: [step.title],
      metadata: defined({
        chartId: id,
        dueDate: step.due_date,
        completionStatus: step.completed === true || step.status === 'completed',
        telescopedChartId: step.sub_chart_id,
        delayedResolution: step.delayed_resolution ? delayedResolutionToRecord(step.delayed_resolution) : undefined,
        delayedResolutionHistory: Array.isArray(step.delayed_resolution_history)
          ? step.delayed_resolution_history.map(delayedResolutionToRecord)
          : undefined,
        medicineWheel: Object.keys(stepExt).length ? stepExt : undefined,
      }),
    });
    relations.push(rel(chartEntity.name, name, RELATION_TYPES.contains));
    relations.push(rel(name, desired.name, RELATION_TYPES.advancesToward));
  }

  // A child chart made without a flat step (COAIA's add_action_step) advances toward its
  // parent's outcome; one telescoped from a step is joined through that step instead.
  if (chart.parent_chart_id && !chart.parent_action_step_id) {
    relations.push(rel(desired.name, desiredOutcomeName(chart.parent_chart_id), RELATION_TYPES.advancesToward));
  }
  return { entities, relations };
}

/** Many wheel charts (a whole `/api/charts` answer, newest copy per id) as one store. */
export function wheelChartsToStore(charts: WheelChart[]): ParsedStore {
  const records: unknown[] = [];
  const relations: unknown[] = [];
  for (const c of charts) {
    const r = wheelChartToRecords(c);
    records.push(...r.entities);
    relations.push(...r.relations);
  }
  return storeFromRecords([...records, ...relations]);
}

function flatStep(w: WorkItem): WheelActionStep {
  const e = w.entity;
  const m = isObject(e.metadata) ? e.metadata : {};
  const ext = isObject(m.medicineWheel) ? m.medicineWheel : undefined;
  const { id: originalId, ...rest } = ext ?? {};
  const step: WheelActionStep = {
    ...rest,
    id: typeof originalId === 'string' ? originalId : e.name,
    title: w.title,
  };
  if (ext) {
    if ('status' in ext) step.status = stepStatusOf(e);
    if ('completed' in ext) step.completed = isComplete(e);
  } else {
    step.completed = isComplete(e);
    step.status = stepStatusOf(e);
  }
  const due = metaString(e, 'dueDate');
  if (due !== undefined) step.due_date = due;
  const child = metaString(e, 'telescopedChartId') ?? metaString(e, 'telescopedToChartId') ?? w.childChartId;
  if (child !== undefined) step.sub_chart_id = child;
  if (isObject(m.delayedResolution)) step.delayed_resolution = delayedResolutionFromRecord(m.delayedResolution) as unknown as ActionStep['delayed_resolution'];
  if (Array.isArray(m.delayedResolutionHistory)) {
    step.delayed_resolution_history = m.delayedResolutionHistory.map(delayedResolutionFromRecord) as unknown as ActionStep['delayed_resolution_history'];
  }
  return step;
}

function childChartStep(s: ParsedStore, w: WorkItem): WheelActionStep {
  const outcome = getDesiredOutcome(s, w.id);
  const step: WheelActionStep = {
    id: desiredOutcomeName(w.id),
    title: w.title,
    completed: w.completed,
    status: w.completed ? 'completed' : outcome ? stepStatusOf(outcome) : 'pending',
    sub_chart_id: w.id,
  };
  if (w.dueDate !== undefined) step.due_date = w.dueDate;
  const om = outcome && isObject(outcome.metadata) ? outcome.metadata : {};
  if (isObject(om.delayedResolution)) step.delayed_resolution = delayedResolutionFromRecord(om.delayedResolution) as unknown as ActionStep['delayed_resolution'];
  if (Array.isArray(om.delayedResolutionHistory)) {
    step.delayed_resolution_history = om.delayedResolutionHistory.map(delayedResolutionFromRecord) as unknown as ActionStep['delayed_resolution_history'];
  }
  return step;
}

/**
 * One chart of a store in the wheel's shape, or undefined when the store has no such
 * chart. Its steps are everything the chart holds (`getWork`): flat steps, then
 * telescoped children no flat step stands for. Pure.
 */
export function wheelChartFromStore(s: ParsedStore, chartId: string): WheelChart | undefined {
  const chart = getChartEntity(s, chartId);
  if (!chart) return undefined;
  const m = isObject(chart.metadata) ? chart.metadata : {};
  const ext = isObject(m.medicineWheel) ? m.medicineWheel : {};
  const { phase: extPhase, ...extRest } = ext;
  const outcome = getDesiredOutcome(s, chartId);
  const reality = getCurrentReality(s, chartId);
  const work = getWork(s, chartId);

  const created = metaString(chart, 'createdAt') ?? metaString(outcome, 'createdAt') ?? '';
  const out: WheelChart = {
    ...extRest,
    id: chartId,
    desired_outcome: outcome?.observations?.[0] ?? '',
    current_reality: (reality?.observations ?? []).join('\n'),
    action_steps: work.map(w => (w.telescoped ? childChartStep(s, w) : flatStep(w))),
    phase: isCreatingPhase(m.phase) ? m.phase : typeof extPhase === 'string' ? extPhase : derivedPhase(work),
    created_at: created,
    updated_at: metaString(chart, 'updatedAt') ?? created,
  };
  const due = metaString(chart, 'dueDate');
  if (due !== undefined) out.due_date = due;
  // A chart COAIA completed (the chart or its desired outcome) reads 'resolved' unless the
  // wheel already said resolved or archived.
  if (isChartComplete(s, chartId) && extRest.status !== 'resolved' && extRest.status !== 'archived') out.status = 'resolved';
  const parent = metaString(chart, 'parentChart');
  if (parent !== undefined) out.parent_chart_id = parent;
  const parentStep = metaString(chart, 'parentActionStep');
  if (parentStep !== undefined) out.parent_action_step_id = parentStep;
  if (typeof m.level === 'number') out.level = m.level;
  if (isObject(m.steward)) out.steward = stewardFromRecord(m.steward) as ChartSteward;
  if (Array.isArray(m.coStewards)) out.co_stewards = m.coStewards.map(stewardFromRecord) as ChartSteward[];
  if (isObject(m.mission)) out.mission = missionFromRecord(m.mission) as ChartMission;
  if (Array.isArray(m.missionHistory)) out.mission_history = m.missionHistory.map(missionFromRecord) as ChartMission[];
  const issue = isObject(m.github) && isObject(m.github.issue) ? m.github.issue : undefined;
  if (issue) {
    const { ref, ...rest } = issue;
    out.github_issue = {
      ...rest,
      ref: typeof ref === 'string' ? ref : `${issue.owner}/${issue.repo}#${issue.number}`,
      owner: String(issue.owner),
      repo: String(issue.repo),
      number: Number(issue.number),
      url: typeof issue.url === 'string' ? issue.url : `https://github.com/${issue.owner}/${issue.repo}/issues/${issue.number}`,
    };
  }
  return out;
}

/** Every chart of a store in the wheel's shape, in store order. */
export function wheelChartsFromStore(s: ParsedStore): WheelChart[] {
  const out: WheelChart[] = [];
  for (const id of listChartIds(s)) {
    const c = wheelChartFromStore(s, id);
    if (c) out.push(c);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Stewardship and Missions on the wheel's document (jgwill/medicine-wheel#206)
// ---------------------------------------------------------------------------

/** The four fields of a wheel chart that say who holds it and which Missions work or worked on it. */
export type WheelStewardship = Pick<WheelChart, 'steward' | 'co_stewards' | 'mission' | 'mission_history'>;

/**
 * Why a change is refused. `invalid`: a field has the wrong shape. `conflict`: it breaks a
 * Mission rule against what is stored; `live_mission` names the Mission live on the stored chart.
 */
export interface StewardshipRefusal {
  refused: string;
  kind: 'invalid' | 'conflict';
  live_mission?: string;
}

const text = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** Whether two JSON values say the same thing, whatever the order of their keys. */
function sameJson(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => sameJson(v, b[i]));
  }
  if (!isObject(a) || !isObject(b)) return a === b;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(k => sameJson(a[k], b[k]));
}

function shapeProblem(c: Partial<Record<keyof WheelStewardship, unknown>>): string | undefined {
  const steward = (v: unknown) => isObject(v) && text(v.person_id);
  const mission = (v: unknown) => isObject(v) && text(v.mission_id) && text(v.started_at);
  if (c.steward != null && !steward(c.steward)) return 'steward must be an object with a person_id';
  if (c.co_stewards != null && !(Array.isArray(c.co_stewards) && c.co_stewards.every(steward))) return 'co_stewards must be a list of objects, each with a person_id';
  if (c.mission != null && !mission(c.mission)) return 'mission must be an object with a mission_id and a started_at';
  if (c.mission_history != null && !(Array.isArray(c.mission_history) && c.mission_history.every(mission))) return 'mission_history must be a list of Missions, each with a mission_id and a started_at';
  return undefined;
}

/** The chart, other than `chartId`, that a Mission already sits on. A Mission never moves to another chart. */
export function chartOfMission(charts: Array<Partial<WheelChart>>, missionId: string, exceptChartId?: string): string | undefined {
  return charts.find(c => c.id !== exceptChartId
    && (c.mission?.mission_id === missionId || (c.mission_history ?? []).some(m => m.mission_id === missionId)))?.id;
}

/**
 * What a saved chart keeps of its steward and its Missions, or why the save is refused.
 *
 * The wheel stores a chart by saving a whole copy of it, so a Mission begins and ends inside a
 * save. This compares the copy sent with the one stored and applies the contract's rules:
 *
 * - A field that was not sent keeps its stored value: a writer that does not know these fields
 *   cannot drop them. `steward: null` and `co_stewards: null` remove them.
 * - A second live Mission is refused while one is live, with `beginMission`'s refusal.
 * - A Mission ends by moving from `mission` to `mission_history` with its ending. Ending one when
 *   none is live is refused with `endMission`'s refusal.
 * - An ended Mission is never overwritten or removed.
 * - A Mission that sits on another chart of `others` cannot begin here.
 *
 * `stored` is undefined for a new chart, which may arrive with its history. Pure.
 */
export function settleStewardship(
  stored: Partial<WheelChart> | undefined,
  sent: Partial<Record<keyof WheelStewardship, unknown>>,
  others: Array<Partial<WheelChart>> = [],
): { fields: WheelStewardship } | StewardshipRefusal {
  const problem = shapeProblem(sent);
  if (problem) return { refused: problem, kind: 'invalid' };

  const live = stored?.mission;
  const conflict = (refused: string): StewardshipRefusal =>
    ({ refused, kind: 'conflict', ...(live ? { live_mission: live.mission_id } : {}) });

  const before = stored?.mission_history ?? [];
  const history = (sent.mission_history as ChartMission[] | null | undefined) ?? before;
  const liveEnded = !!live && history.some(m => m.mission_id === live.mission_id);
  if (live && sent.mission === null && !liveEnded) {
    return conflict(`${live.mission_id} is live on this chart. It ends closed or declined in mission_history; it is not removed.`);
  }
  const mission = (sent.mission as ChartMission | null | undefined) ?? (liveEnded ? undefined : live);

  if (stored) {
    const changed = before.find((m, i) => !sameJson(m, history[i]));
    if (changed) return conflict(`${changed.mission_id} ended on this chart. An ended Mission is never overwritten or removed; read the chart again before saving it.`);
    for (const added of history.slice(before.length)) {
      if (added.mission_id === live?.mission_id) continue;
      return conflict(live
        ? `${added.mission_id} is not live on this chart, so it cannot end here. ${live.mission_id} is.`
        : 'No Mission is live on this chart.');
    }
  }
  if (live && mission && mission.mission_id !== live.mission_id && !liveEnded) {
    const begun = beginMission({ mission: missionToRecord(live) }, missionToRecord(mission));
    if ('refused' in begun) return conflict(begun.refused);
  }

  const fields = defined({
    steward: sent.steward === undefined ? stored?.steward : sent.steward ?? undefined,
    co_stewards: sent.co_stewards === undefined ? stored?.co_stewards : sent.co_stewards ?? undefined,
    mission,
    mission_history: history.length ? history : undefined,
  }) as WheelStewardship;

  const problems = missionProblems({ type: 'entity', name: 'chart', entityType: ENTITY_TYPES.chart, observations: [], metadata: stewardshipMetadata(fields) });
  if (problems.length) return conflict(problems.join('; '));

  const known = new Set([...before.map(m => m.mission_id), ...(live ? [live.mission_id] : [])]);
  for (const m of [...history, ...(mission ? [mission] : [])]) {
    if (known.has(m.mission_id)) continue;
    const elsewhere = chartOfMission(others, m.mission_id, stored?.id);
    if (elsewhere) return conflict(`${m.mission_id} sits on ${elsewhere}. A Mission never moves to another chart.`);
  }
  return { fields };
}

/** A wheel chart with a Mission begun on it, or why it cannot begin. Pure. */
export function beginChartMission<C extends Partial<WheelChart>>(
  chart: C,
  mission: ChartMission,
  others: Array<Partial<WheelChart>> = [],
): { chart: C } | StewardshipRefusal {
  const begun = beginMission(stewardshipMetadata(chart), missionToRecord(mission));
  if ('refused' in begun) {
    return { refused: begun.refused, kind: 'conflict', ...(chart.mission ? { live_mission: chart.mission.mission_id } : {}) };
  }
  const settled = settleStewardship(chart, { mission }, others);
  return 'refused' in settled ? settled : { chart: { ...chart, ...settled.fields } };
}

/** A wheel chart with its live Mission ended and moved to `mission_history`, or why none can end. Pure. */
export function endChartMission<C extends Partial<WheelChart>>(
  chart: C,
  end: { ending: MissionEnding; ended_at: string; ended_by?: string; end_note?: string },
): { chart: C } | StewardshipRefusal {
  const ended = endMission(stewardshipMetadata(chart), defined({
    ending: end.ending, endedAt: end.ended_at, endedBy: end.ended_by, endNote: end.end_note,
  }) as { ending: MissionEnding; endedAt: string });
  if ('refused' in ended) return { refused: ended.refused, kind: 'conflict' };
  const { mission: _ended, ...rest } = chart;
  return { chart: { ...rest, mission_history: ended.metadata.missionHistory.map(missionFromRecord) as ChartMission[] } as unknown as C };
}
