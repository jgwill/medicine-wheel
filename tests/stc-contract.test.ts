/**
 * The shared structural tension chart contract (jgwill/medicine-wheel#199, Phase 1).
 *
 * Everything here runs on records and strings: no MCP server, no network, no store. That
 * is the demonstration the issue asks for: COAIA's records are read by the contract as
 * they are, and the wheel's chart documents map onto them and back.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import * as C from '../src/ontology-core/src/stc-contract';
import { stc } from '../src/ontology-core/src/index';
import { StructuralTensionChartSchema } from '../src/ontology-core/src/schemas';

const FIX = resolve(process.cwd(), 'src/ontology-core/fixtures/stc');
const coaiaRaw = readFileSync(`${FIX}/coaia-store.jsonl`, 'utf8');
const wheelCharts: C.WheelChart[] = JSON.parse(readFileSync(`${FIX}/wheel-charts.json`, 'utf8'));
const missionsRaw = readFileSync(`${FIX}/missions.jsonl`, 'utf8');

const A = 'chart_1767399970220';
const B = 'chart_1767400242366';
const Cc = 'chart_1767400272748';
const W1 = 'stc:east:1795280335134';
const W2 = 'stc:east:1795282080979:sub';

/** What a chart means, independent of dialect: what the round trips must keep. */
function semantics(s: C.ParsedStore, id: string) {
  const chart = C.getChartEntity(s, id);
  const m = (chart?.metadata ?? {}) as Record<string, any>;
  return {
    desired: C.getDesiredOutcome(s, id)?.observations?.[0],
    reality: C.getCurrentReality(s, id)?.observations,
    dueDate: m.dueDate,
    parentChart: m.parentChart,
    parentActionStep: m.parentActionStep,
    level: m.level ?? 0,
    issue: m.github?.issue ? { owner: m.github.issue.owner, repo: m.github.issue.repo, number: m.github.issue.number } : undefined,
    complete: C.isChartComplete(s, id),
    work: C.getWork(s, id).map(w => ({
      id: w.id, title: w.title, completed: w.completed, dueDate: w.dueDate, telescoped: w.telescoped, childChartId: w.childChartId,
      status: w.telescoped ? undefined : C.stepStatusOf(w.entity),
      delay: (w.entity.metadata as any)?.delayedResolution,
      delayHistory: (w.entity.metadata as any)?.delayedResolutionHistory,
    })),
  };
}

describe('the contract', () => {
  it('is versioned and names the COAIA revision it was taken from', () => {
    expect(C.STC_CONTRACT_VERSION).toBe(2);
    expect(C.STC_CONTRACT_BASELINE).toMatchObject({ repository: 'avadisabelle/coaia-narrative', commit: '618016b', contractVersion: 2 });
  });

  it('is the same module from the package root (stc namespace) and from its subpath', () => {
    expect(stc.parseStore).toBe(C.parseStore);
    expect(stc.wheelChartToRecords).toBe(C.wheelChartToRecords);
    expect(stc.ENTITY_TYPES).toBe(C.ENTITY_TYPES);
  });

  it('uses the strings COAIA writes', () => {
    expect(C.ENTITY_TYPES).toEqual({
      chart: 'structural_tension_chart', desiredOutcome: 'desired_outcome', currentReality: 'current_reality',
      actionStep: 'action_step', narrativeBeat: 'narrative_beat', wampumBelt: 'wampum_belt',
    });
    expect(C.chartEntityName('chart_1')).toBe('chart_1_chart');
    expect(C.desiredOutcomeName('chart_1')).toBe('chart_1_desired_outcome');
    expect(C.currentRealityName('chart_1')).toBe('chart_1_current_reality');
    expect(C.CREATING_PHASES).toEqual(['germination', 'assimilation', 'completion']);
    expect(C.MMOT_PHASES).toContain('full');
  });
});

describe('COAIA records, read with no server, network or store', () => {
  const s = C.parseStore(coaiaRaw);

  it('classifies every line, the legacy narrative beat included', () => {
    expect(s.skipped).toBe(0);
    expect(s.entities.size).toBe(16);
    expect(s.relations.length).toBe(23);
    const legacy = s.entities.get(`${A}_beat_1767400137519`)!;
    expect(legacy.entityType).toBe('narrative_beat');
    expect((legacy.metadata as any).narrative.lessons).toHaveLength(1);
    expect((legacy.metadata as any).fourDirections.east_intention).toBe('Sessions speak to each other.');
    expect((legacy.metadata as any).universes).toEqual(['engineer-world', 'ceremony-world', 'story-engine-world']);
  });

  it('skips and counts a damaged line and a foreign record, and reads the rest', () => {
    const damaged = C.parseStore(coaiaRaw + '{not json\n{"type":"note","text":"x"}\n[1,2]\n');
    expect(damaged.skipped).toBe(3);
    expect(damaged.entities.size).toBe(16);
  });

  it('keeps every record whole: each one parses to itself through its schema, unknown metadata included', () => {
    for (const line of coaiaRaw.trim().split('\n')) {
      const record = JSON.parse(line);
      if (record.type === 'relation') {
        expect(C.RelationRecordSchema.parse(record)).toEqual(record);
        continue;
      }
      if (record.type === 'narrative_beat') {
        expect(C.LegacyNarrativeBeatRecordSchema.parse(record)).toEqual(record);
        continue;
      }
      const schema = (C.CHART_ENTITY_SCHEMAS as Record<string, { parse(v: unknown): unknown }>)[record.entityType] ?? C.EntityRecordSchema;
      expect(schema.parse(record)).toEqual(record);
    }
    const chart = C.getChartEntity(s, A)!;
    expect((chart.metadata as any)['x-future-key']).toEqual({ kept: true });
    expect((chart.metadata as any).foundation.packetRoot).toBe('foundations/session-coordination');
    expect((C.ChartEntityRecordSchema.parse(chart).metadata as any).github.syncState).toBe('synced');
  });

  it('writes back what it read: every non-legacy line survives store → JSONL unchanged', () => {
    const out = new Set(C.storeToJsonl(s).trim().split('\n'));
    for (const line of coaiaRaw.trim().split('\n')) {
      if (JSON.parse(line).type === 'narrative_beat') continue; // normalized, as COAIA's own reader does
      expect(out.has(line)).toBe(true);
    }
  });

  it('conforms, and says why when a chart loses its current reality', () => {
    expect(C.checkChartStore(s)).toMatchObject({ conforms: true, charts: 3, skipped: 0, problems: [] });
    const broken = C.parseStore(coaiaRaw.split('\n').filter(l => !l.includes(`"name":"${B}_current_reality"`)).join('\n'));
    const check = C.checkChartStore(broken);
    expect(check.conforms).toBe(false);
    expect(check.problems).toContain(`${B}: no current reality`);
  });

  it('flat steps: only the action_step entities of that chart', () => {
    expect(C.getFlatActionSteps(s, A).map(e => e.name)).toEqual([1, 2, 3, 4].map(n => `${A}_action_${n}`));
    expect(C.getFlatActionSteps(s, B).map(e => e.name)).toEqual([`${B}_action_1`]);
  });

  it('nested charts: a telescoped step counts once, a child made without a step counts as its own work', () => {
    expect(C.getChildCharts(s, A).map(C.chartIdOf)).toEqual([B, Cc]);
    expect(C.getTelescopedSteps(s, A)).toEqual(new Map([[`${A}_action_2`, B]]));
    const work = C.getWork(s, A);
    expect(work.map(w => [w.id, w.telescoped, w.childChartId ?? null])).toEqual([
      [`${A}_action_1`, false, null],
      [`${A}_action_2`, false, B],
      [`${A}_action_3`, false, null],
      [`${A}_action_4`, false, null],
      [Cc, true, null],
    ]);
    expect(work[4]).toMatchObject({ title: "A searchable registry of sessions exists, with each session's topics and lineage.", completed: true, dueDate: '2026-01-31T12:15:36.374Z' });
  });

  it('status and lifecycle: complete, delayed, in progress and pending, and the phase they make', () => {
    const steps = C.getFlatActionSteps(s, A);
    expect(steps.map(C.stepStatusOf)).toEqual(['completed', 'pending', 'delayed', 'in_progress']);
    expect(C.isChartComplete(s, Cc)).toBe(true); // through its desired outcome
    expect(C.isChartComplete(s, B)).toBe(false);
    expect(C.derivedPhase(C.getWork(s, A))).toBe('assimilation');
    expect(C.derivedPhase([])).toBe('germination');
    expect(C.derivedPhase([{ completed: true }])).toBe('completion');
  });

  it('due dates and delays: the open delay is read, its history kept', () => {
    const step = s.entities.get(`${A}_action_3`)!;
    const open = C.openDelayOf(step)!;
    expect(open.resolveBy).toBe('2026-02-20T00:00:00.000Z');
    expect(open.session?.sessionId).toBe('0b9d4c1e-0000-4000-8000-000000000001');
    expect(C.DelayedResolutionRecordSchema.parse(open)).toEqual(open);
    expect((step.metadata as any).delayedResolutionHistory[0].outcome).toBe('released');
    expect(C.openDelayOf(s.entities.get(`${A}_action_1`))).toBeUndefined();
  });

  it('MMOT: the trail is read from the chart, the beat by its name', () => {
    const evals = C.getMmotEvaluations(C.getChartEntity(s, A));
    expect(evals.map(e => e.phase)).toEqual(['full', 'acknowledge']);
    expect(C.getMmotBeats(s, A).map(e => e.name)).toEqual([`${A}_mmot_1767600000000`]);
  });
});

describe('delay records, snake_case ↔ camelCase', () => {
  it('converts both ways exactly, unknown keys included', () => {
    const wheelDelay = (wheelCharts[0].action_steps[4] as any).delayed_resolution;
    const asRecord = C.delayedResolutionToRecord({ ...wheelDelay, extra_key: 1 });
    expect(asRecord).toMatchObject({ chosenAt: wheelDelay.chosen_at, resolveBy: wheelDelay.resolve_by, extra_key: 1 });
    expect(asRecord.session).toMatchObject({ sessionId: wheelDelay.session.session_id, rehydrateWith: wheelDelay.session.rehydrate_with });
    expect(asRecord.followUpPrompt).toMatchObject({ composedAt: wheelDelay.follow_up_prompt.composed_at, composedBy: 'guillaume' });
    expect(C.delayedResolutionFromRecord(asRecord)).toEqual({ ...wheelDelay, extra_key: 1 });
    const coaiaDelay = (C.parseStore(coaiaRaw).entities.get(`${A}_action_3`)!.metadata as any).delayedResolution;
    expect(C.delayedResolutionToRecord(C.delayedResolutionFromRecord(coaiaDelay))).toEqual(coaiaDelay);
  });
});

describe("the wheel's chart documents", () => {
  it('map onto records COAIA reads, and those records conform', () => {
    const s = C.wheelChartsToStore(wheelCharts);
    expect(s.skipped).toBe(0);
    expect(C.checkChartStore(s)).toMatchObject({ conforms: true, charts: 3, problems: [] });
    const chart = C.getChartEntity(s, W1)!;
    expect(chart.metadata).toMatchObject({
      chartId: W1, dueDate: '2026-12-20T00:00:00.000Z', phase: 'assimilation',
      github: { issue: { owner: 'example-org', repo: 'example-repo', number: 12 } },
      medicineWheel: { direction: 'east', ceremonies_linked: ['ceremony-0001'] },
    });
    // The telescoped step and its sub-chart are one unit of work, linked from both sides.
    expect(C.getTelescopedSteps(s, W1)).toEqual(new Map([[`${W1}_action_2`, W2]]));
    expect(C.getWork(s, W1)).toHaveLength(5);
    expect(C.getFlatActionSteps(s, W1).map(C.stepStatusOf)).toEqual(['pending', 'in_progress', 'pending', 'completed', 'delayed']);
    expect(C.isChartComplete(s, W2)).toBe(false);
  });

  it('come back unchanged through records and JSONL: every field, the legacy chart included', () => {
    const jsonl = C.storeToJsonl(C.wheelChartsToStore(wheelCharts));
    const back = C.wheelChartsFromStore(C.parseStore(jsonl));
    expect(back).toEqual(wheelCharts);
    // A legacy step id without the chart prefix is stored under a prefixed name and keeps its id.
    expect(C.parseStore(jsonl).entities.has('chart-legacy-1_step_step-1')).toBe(true);
    expect(back[2].phase).toBe('current_reality');
  });

  it('let the shared fields win: a step COAIA completed reads completed in the wheel shape', () => {
    const s = C.wheelChartsToStore(wheelCharts);
    const step = s.entities.get(`${W1}_action_0`)!;
    (step.metadata as any).completionStatus = true; // what COAIA's mark_action_complete writes
    const w = C.wheelChartFromStore(s, W1)!;
    expect(w.action_steps[0].status).toBe('completed');
    expect((w.action_steps[0] as any).current_reality).toBe('Not yet assessed');
  });
});

describe("COAIA charts in the wheel's shape", () => {
  const s = C.parseStore(coaiaRaw);

  it("pass the wheel's existing chart schema", () => {
    for (const chart of C.wheelChartsFromStore(s)) {
      const r = StructuralTensionChartSchema.safeParse(chart);
      expect(r.success, r.success ? '' : JSON.stringify(r.error.issues)).toBe(true);
    }
  });

  it('hold all of the chart work, with status, due dates and delays', () => {
    const w = C.wheelChartFromStore(s, A)!;
    expect(w.desired_outcome).toBe('Sessions coordinate through direct agent-to-agent messages and fork with their context inherited.');
    expect(w.current_reality.split('\n')).toHaveLength(2);
    expect(w.github_issue).toEqual({ ref: 'example-org/example-repo#7', owner: 'example-org', repo: 'example-repo', number: 7, url: 'https://github.com/example-org/example-repo/issues/7' });
    expect(w.action_steps.map(x => [x.id, x.status, x.completed, x.sub_chart_id ?? null])).toEqual([
      [`${A}_action_1`, 'completed', true, null],
      [`${A}_action_2`, 'pending', false, B],
      [`${A}_action_3`, 'delayed', false, null],
      [`${A}_action_4`, 'in_progress', false, null],
      [`${Cc}_desired_outcome`, 'completed', true, Cc],
    ]);
    expect(w.action_steps[2].delayed_resolution).toMatchObject({ resolve_by: '2026-02-20T00:00:00.000Z', session: { session_id: '0b9d4c1e-0000-4000-8000-000000000001' } });
    expect(w.phase).toBe('assimilation');
    expect(C.wheelChartFromStore(s, Cc)!.status).toBe('resolved');
    expect(C.wheelChartFromStore(s, B)!).toMatchObject({ parent_chart_id: A, parent_action_step_id: `${A}_action_2`, level: 1 });
  });

  it('keep the chart semantics through wheel shape and back to records', () => {
    const back = C.wheelChartsToStore(C.wheelChartsFromStore(s));
    for (const id of C.listChartIds(s)) {
      expect(semantics(back, id)).toEqual(semantics(s, id));
    }
  });
});

describe('the steward and the Mission (contract version 2)', () => {
  const P = 'chart_1797199000000';
  const MA = 'chart_1797199000001';
  const MB = 'chart_1797199000002';
  const s = C.parseStore(missionsRaw);
  const chart = (id: string) => C.getChartEntity(s, id)!;

  it('conforms, and every record parses to itself, unknown keys on a Mission included', () => {
    expect(C.checkChartStore(s)).toMatchObject({ conforms: true, charts: 3, skipped: 0, problems: [] });
    for (const line of missionsRaw.trim().split('\n')) {
      const record = JSON.parse(line);
      if (record.type === 'relation') continue;
      const schema = (C.CHART_ENTITY_SCHEMAS as Record<string, { parse(v: unknown): unknown }>)[record.entityType] ?? C.EntityRecordSchema;
      expect(schema.parse(record)).toEqual(record);
    }
    expect((C.liveMissionOf(chart(MA)) as any)['x-future-key']).toEqual({ kept: true });
  });

  it('reads who holds a chart: its steward and co-stewards', () => {
    expect(C.stewardsOf(chart(P))).toEqual({
      steward: { personId: 'person-steward-0001', name: 'The steward', since: '2026-12-13T15:00:00.000Z' },
      coStewards: [{ personId: 'person-costeward-0002', name: 'A co-steward', since: '2026-12-13T15:05:00.000Z' }],
    });
    expect(C.stewardsOf(chart(MB)).steward?.personId).toBe('person-costeward-0002');
    expect(C.stewardsOf(undefined)).toEqual({ coStewards: [] });
  });

  it('reads the live Mission, with its session and run, and the ended ones oldest first', () => {
    const live = C.liveMissionOf(chart(MA))!;
    expect(live.missionId).toBe('run_request:00000000-0000-4000-8000-000000000004');
    expect(live.session?.sessionId).toBe('00000000-0000-4000-8000-00000000000a');
    expect(live.run).toBe('run_request:00000000-0000-4000-8000-000000000004');
    expect(C.missionHistoryOf(chart(MA)).map(m => m.ending)).toEqual(['declined', 'closed']);
    expect(C.missionsOfChart(chart(MA)).map(m => m.missionId.split(':')[0])).toEqual(['run_request', 'work_proposal', 'run_request']);
    expect(C.liveMissionOf(chart(MB))).toBeUndefined();
    expect(C.missionHistoryOf(chart(MB))).toHaveLength(1);
  });

  it('lets a parent complete only through its children: the steward fulfilled one, not the other', () => {
    expect(C.isComplete(chart(MB))).toBe(true);
    expect(C.isComplete(chart(MA))).toBe(false);
    const work = C.getWork(s, P);
    expect(work.map(w => [w.childChartId, w.completed])).toEqual([[MA, false], [MB, true]]);
    expect(C.isChartComplete(s, P)).toBe(false);
    expect(C.derivedPhase(work)).toBe('assimilation');
  });

  it('begins a Mission only when none is live, and ends it into the history, never overwriting', () => {
    const m = chart(MA).metadata as Record<string, unknown>;
    const next = { missionId: 'run_request:00000000-0000-4000-8000-000000000006', startedAt: '2026-12-13T19:00:00.000Z' };
    expect(C.beginMission(m, next)).toEqual({ refused: expect.stringContaining('run_request:00000000-0000-4000-8000-000000000004 is live') });

    const ended = C.endMission(m, { ending: 'declined', endedAt: '2026-12-13T18:30:00.000Z', endedBy: 'person-steward-0001' });
    if (!('metadata' in ended)) throw new Error(ended.refused);
    expect('mission' in ended.metadata).toBe(false);
    expect(ended.metadata.missionHistory.map(x => x.ending)).toEqual(['declined', 'closed', 'declined']);
    expect(ended.metadata.missionHistory[2].session?.sessionId).toBe('00000000-0000-4000-8000-00000000000a');
    expect(m.mission).toBeDefined(); // pure: the input is unchanged

    const begun = C.beginMission(ended.metadata, next);
    if (!('metadata' in begun)) throw new Error(begun.refused);
    expect(C.liveMissionOf({ name: `${MA}_chart`, entityType: 'structural_tension_chart', metadata: begun.metadata })?.missionId).toBe(next.missionId);
    expect(C.beginMission(ended.metadata, { ...next, missionId: 'work_proposal:00000000-0000-4000-8000-000000000002' })).toEqual({ refused: expect.stringContaining('already ended') });
    expect(C.endMission(ended.metadata, { ending: 'closed', endedAt: '2026-12-13T20:00:00.000Z' })).toEqual({ refused: 'No Mission is live on this chart.' });
  });

  it('says why a store breaks the Mission rules', () => {
    const edit = (id: string, f: (m: Record<string, any>) => void) => {
      const t = C.parseStore(missionsRaw);
      f(C.getChartEntity(t, id)!.metadata as Record<string, any>);
      return C.checkChartStore(t);
    };
    const endedLive = edit(MA, m => { m.mission.ending = 'closed'; });
    expect(endedLive.conforms).toBe(false);
    expect(endedLive.problems).toContain(`${MA}: mission: run_request:00000000-0000-4000-8000-000000000004 has ended, so it belongs in missionHistory`);
    expect(edit(MA, m => { delete m.missionHistory[0].ending; }).problems)
      .toContain(`${MA}: missionHistory.0: run_request:00000000-0000-4000-8000-000000000001 has no ending (closed or declined)`);
    expect(edit(MA, m => { m.missionHistory.reverse(); }).problems).toContain(`${MA}: missionHistory: not oldest first`);
    expect(edit(MB, m => { m.mission = { missionId: 'run_request:00000000-0000-4000-8000-000000000004', startedAt: '2026-12-13T17:30:00.000Z' }; }).problems)
      .toContain(`mission run_request:00000000-0000-4000-8000-000000000004 sits on ${MA} and ${MB}: a Mission never moves to another chart`);
    expect(edit(MA, m => { m.mission.ending = 'revised'; }).problems.some(p => p.includes('ending'))).toBe(true);
  });

  it('leaves a version 1 store as it was: the COAIA fixture has no steward or Mission and still conforms', () => {
    const v1 = C.parseStore(coaiaRaw);
    expect(C.checkChartStore(v1).conforms).toBe(true);
    for (const id of C.listChartIds(v1)) {
      expect(C.liveMissionOf(C.getChartEntity(v1, id))).toBeUndefined();
      expect(C.missionHistoryOf(C.getChartEntity(v1, id))).toEqual([]);
    }
  });
});

describe("the steward and the Missions on the wheel's document (#206)", () => {
  const s = C.parseStore(missionsRaw);
  const KEYS = ['steward', 'coStewards', 'mission', 'missionHistory'] as const;
  const held = (store: C.ParsedStore, id: string) => {
    const m = (C.getChartEntity(store, id)?.metadata ?? {}) as Record<string, unknown>;
    return Object.fromEntries(KEYS.filter(k => k in m).map(k => [k, m[k]]));
  };

  it('go through the wheel shape and back without change, for every chart of the Mission fixture', () => {
    const wheel = C.wheelChartsFromStore(s);
    expect(wheel.length).toBeGreaterThan(2);
    const back = C.parseStore(C.storeToJsonl(C.wheelChartsToStore(wheel)));
    for (const id of C.listChartIds(s)) expect(held(back, id)).toEqual(held(s, id));
    expect(C.checkChartStore(back).problems).toEqual([]);
  });

  it('are in snake_case on the document, pass its schema, and never land under medicineWheel', () => {
    const wheel = C.wheelChartsFromStore(s);
    const live = wheel.find(c => c.mission)!;
    expect(live.mission).toHaveProperty('mission_id');
    expect(live.mission).toHaveProperty('started_at');
    expect(live.steward ?? live.mission_history).toBeDefined();
    for (const c of wheel) expect(StructuralTensionChartSchema.safeParse({ ...c, direction: undefined }).success).toBe(true);
    const ext = C.wheelChartToRecords(live).entities[0].metadata?.medicineWheel as Record<string, unknown> | undefined;
    for (const k of ['steward', 'co_stewards', 'mission', 'mission_history']) expect(ext ?? {}).not.toHaveProperty(k);
  });

  const at = (n: number) => `2026-12-19T1${n}:00:00.000Z`;
  const M = (n: number, more = {}) => ({ mission_id: `run_request:${n}`, started_at: at(n), ...more });
  const ended = (n: number) => M(n, { ending: 'closed' as const, ended_at: at(n + 1) });
  const base = { id: 'c1', steward: { person_id: 'p1' }, mission: M(2), mission_history: [ended(1)] };

  it('a field that was not sent keeps its stored value; null removes a steward', () => {
    expect(C.settleStewardship(base, {})).toEqual({ fields: { steward: base.steward, mission: base.mission, mission_history: base.mission_history } });
    expect(C.settleStewardship(base, { steward: null })).toEqual({ fields: { mission: base.mission, mission_history: base.mission_history } });
  });

  it('a second live Mission is refused with the contract\'s words, and the live one can be ended and replaced in one save', () => {
    expect(C.settleStewardship(base, { mission: M(3) })).toMatchObject({ kind: 'conflict', live_mission: 'run_request:2', refused: expect.stringContaining('run_request:2 is live on this chart') });
    expect(C.settleStewardship(base, { mission: M(3), mission_history: [ended(1), ended(2)] })).toMatchObject({ fields: { mission: M(3), mission_history: [ended(1), ended(2)] } });
    expect(C.settleStewardship(base, { mission_history: [ended(1), ended(2)] })).toEqual({ fields: { steward: base.steward, mission_history: [ended(1), ended(2)] } });
  });

  it('refuses an end with none live, a Mission dropped while live, and a changed or shortened history', () => {
    const idle = { id: 'c1', mission_history: [ended(1)] };
    expect(C.settleStewardship(idle, { mission_history: [ended(1), ended(2)] })).toEqual({ kind: 'conflict', refused: 'No Mission is live on this chart.' });
    expect(C.settleStewardship(base, { mission: null })).toMatchObject({ kind: 'conflict', live_mission: 'run_request:2' });
    expect(C.settleStewardship(base, { mission_history: [] })).toMatchObject({ kind: 'conflict' });
    expect(C.settleStewardship(base, { mission_history: [{ ...ended(1), ending: 'declined' }] })).toMatchObject({ kind: 'conflict' });
    expect(C.settleStewardship(base, { mission_history: [{ ...ended(1), end_note: 'rewritten' }] })).toMatchObject({ kind: 'conflict' });
    const { mission_id, ...rest } = ended(1);
    expect(C.settleStewardship(base, { mission_history: [{ ...rest, mission_id }] })).toHaveProperty('fields');
    expect(C.settleStewardship(idle, { mission: M(2, { ending: 'closed' }) })).toMatchObject({ kind: 'conflict' });
  });

  it('refuses a Mission that sits on another chart, and a field of the wrong shape', () => {
    expect(C.settleStewardship(undefined, { mission: M(2) }, [base])).toMatchObject({ kind: 'conflict', refused: expect.stringContaining('sits on c1') });
    expect(C.settleStewardship(undefined, { mission: 'run_request:2' })).toMatchObject({ kind: 'invalid' });
    expect(C.settleStewardship(undefined, { steward: { name: 'no id' } })).toMatchObject({ kind: 'invalid' });
  });
});
