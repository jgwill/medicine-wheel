/**
 * Runtime schemas for the shared structural tension chart contract (./stc-records).
 * jgwill/medicine-wheel#199, Phase 1.
 *
 * Every object schema passes unknown keys through: a record written by a newer writer,
 * or carrying COAIA's narrative and MMOT metadata, parses to itself. Parsing is a check,
 * never a filter.
 */

import { z } from 'zod';
import {
  CREATING_PHASES,
  DELAY_OUTCOMES,
  ENTITY_TYPES,
  MISSION_ENDINGS,
  chartIdOf,
  getCurrentReality,
  getDesiredOutcome,
  missionProblems,
  missionsOfChart,
} from './stc-records';
import type { ParsedStore, StoreEntity } from './stc-records';

const miadiAddress = z.string().startsWith('miadi-');

export const SessionRecordSchema = z.object({
  sessionId: z.string().min(1),
  agent: z.string().optional(),
  host: z.string().optional(),
  cwd: z.string().optional(),
  tmux: z.string().optional(),
  resumeCommand: z.string().optional(),
  inventoryRecord: z.string().optional(),
  trace: miadiAddress.optional(),
  rehydrateWith: miadiAddress.optional(),
}).passthrough();

export const FollowUpPromptRecordSchema = z.object({
  address: miadiAddress,
  text: z.string().optional(),
  composedAt: z.string(),
  composedBy: z.string().optional(),
}).passthrough();

export const DelayedResolutionRecordSchema = z.object({
  chosenAt: z.string(),
  chosenBy: z.string().min(1),
  resolveBy: z.string(),
  reason: z.string().min(1),
  primaryChoice: z.string().optional(),
  wakeOn: z.array(z.string()).optional(),
  session: SessionRecordSchema.optional(),
  followUpPrompt: FollowUpPromptRecordSchema.optional(),
  endedAt: z.string().optional(),
  endedBy: z.string().optional(),
  outcome: z.enum(DELAY_OUTCOMES).optional(),
  endNote: z.string().optional(),
}).passthrough();

export const StewardRecordSchema = z.object({
  personId: z.string().min(1),
  name: z.string().optional(),
  since: z.string().optional(),
}).passthrough();

export const MissionRecordSchema = z.object({
  missionId: z.string().min(1),
  startedAt: z.string(),
  startedBy: z.string().optional(),
  run: z.string().optional(),
  session: SessionRecordSchema.optional(),
  endedAt: z.string().optional(),
  endedBy: z.string().optional(),
  ending: z.enum(MISSION_ENDINGS).optional(),
  endNote: z.string().optional(),
}).passthrough();

export const GithubIssueRecordSchema = z.object({
  owner: z.string().min(1),
  repo: z.string().min(1),
  number: z.number().int().positive(),
  nodeId: z.string().optional(),
  url: z.string().optional(),
}).passthrough();

export const ProvenanceRecordSchema = z.object({
  system: z.string().min(1),
  version: z.string().optional(),
  toolName: z.string().optional(),
  sessionId: z.string().optional(),
  createdAt: z.string().optional(),
}).passthrough();

export const MmotEvaluationSchema = z.object({
  phase: z.string(),
  assessment: z.string(),
  direction: z.string().optional(),
  timestamp: z.string().optional(),
}).passthrough();

const GithubMetadataSchema = z.object({ issue: GithubIssueRecordSchema.optional() }).passthrough();
const WheelExtensionSchema = z.record(z.string(), z.unknown());

export const ChartMetadataSchema = z.object({
  chartId: z.string().min(1),
  dueDate: z.string().optional(),
  level: z.number().int().min(0).optional(),
  parentChart: z.string().optional(),
  parentActionStep: z.string().optional(),
  phase: z.enum(CREATING_PHASES).optional(),
  completionStatus: z.boolean().optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  github: GithubMetadataSchema.optional(),
  source: ProvenanceRecordSchema.optional(),
  mmotEvaluations: z.array(MmotEvaluationSchema).optional(),
  steward: StewardRecordSchema.optional(),
  coStewards: z.array(StewardRecordSchema).optional(),
  mission: MissionRecordSchema.optional(),
  missionHistory: z.array(MissionRecordSchema).optional(),
  medicineWheel: WheelExtensionSchema.optional(),
}).passthrough();

export const StepMetadataSchema = z.object({
  chartId: z.string().min(1),
  dueDate: z.string().optional(),
  completionStatus: z.boolean().optional(),
  telescopedChartId: z.string().optional(),
  telescopedToChartId: z.string().optional(),
  delayedResolution: DelayedResolutionRecordSchema.optional(),
  delayedResolutionHistory: z.array(DelayedResolutionRecordSchema).optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
  github: GithubMetadataSchema.optional(),
  source: ProvenanceRecordSchema.optional(),
  medicineWheel: WheelExtensionSchema.optional(),
}).passthrough();

/** Metadata of a desired outcome or current reality: the chart it belongs to, plus anything. */
export const ChartPartMetadataSchema = z.object({
  chartId: z.string().min(1),
  dueDate: z.string().optional(),
  completionStatus: z.boolean().optional(),
  delayedResolution: DelayedResolutionRecordSchema.optional(),
  delayedResolutionHistory: z.array(DelayedResolutionRecordSchema).optional(),
  createdAt: z.string().optional(),
  updatedAt: z.string().optional(),
}).passthrough();

export const EntityRecordSchema = z.object({
  type: z.literal('entity'),
  name: z.string().min(1),
  entityType: z.string().min(1),
  observations: z.array(z.string()).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
}).passthrough();

export const RelationRecordSchema = z.object({
  type: z.literal('relation'),
  from: z.string().min(1),
  to: z.string().min(1),
  relationType: z.string().min(1),
  metadata: z.record(z.string(), z.unknown()).optional(),
}).passthrough();

/** The older top-level `type:"narrative_beat"` dialect. */
export const LegacyNarrativeBeatRecordSchema = z.object({
  type: z.literal('narrative_beat'),
  name: z.string().min(1),
}).passthrough();

export const ChartEntityRecordSchema = EntityRecordSchema.extend({
  entityType: z.literal(ENTITY_TYPES.chart),
  metadata: ChartMetadataSchema,
}).passthrough();

export const DesiredOutcomeEntityRecordSchema = EntityRecordSchema.extend({
  entityType: z.literal(ENTITY_TYPES.desiredOutcome),
  observations: z.array(z.string()).min(1),
  metadata: ChartPartMetadataSchema,
}).passthrough();

export const CurrentRealityEntityRecordSchema = EntityRecordSchema.extend({
  entityType: z.literal(ENTITY_TYPES.currentReality),
  observations: z.array(z.string()),
  metadata: ChartPartMetadataSchema,
}).passthrough();

export const ActionStepEntityRecordSchema = EntityRecordSchema.extend({
  entityType: z.literal(ENTITY_TYPES.actionStep),
  observations: z.array(z.string()).min(1),
  metadata: StepMetadataSchema,
}).passthrough();

/** The schema each chart entity kind is checked against. Other kinds (beats, belts) are open records. */
export const CHART_ENTITY_SCHEMAS = {
  [ENTITY_TYPES.chart]: ChartEntityRecordSchema,
  [ENTITY_TYPES.desiredOutcome]: DesiredOutcomeEntityRecordSchema,
  [ENTITY_TYPES.currentReality]: CurrentRealityEntityRecordSchema,
  [ENTITY_TYPES.actionStep]: ActionStepEntityRecordSchema,
} as const;

/** Check one entity against the schema of its kind. Kinds outside the chart's four pass when they are entity records. */
export function checkEntity(entity: StoreEntity): { ok: true } | { ok: false; problems: string[] } {
  const kind = entity.entityType as keyof typeof CHART_ENTITY_SCHEMAS;
  const schema = CHART_ENTITY_SCHEMAS[kind];
  if (!schema) {
    const base = entity.type === 'narrative_beat' ? LegacyNarrativeBeatRecordSchema : EntityRecordSchema;
    const r = base.safeParse(entity);
    return r.success ? { ok: true } : { ok: false, problems: r.error.issues.map(i => `${i.path.join('.')}: ${i.message}`) };
  }
  const r = schema.safeParse(entity);
  return r.success ? { ok: true } : { ok: false, problems: r.error.issues.map(i => `${i.path.join('.')}: ${i.message}`) };
}

export interface ChartStoreCheck {
  /** Every chart entity, its parts and its relations follow the contract, and nothing was skipped. */
  conforms: boolean;
  charts: number;
  skipped: number;
  /** `<entity or relation>: <path>: <message>`, first 50. */
  problems: string[];
}

/**
 * Check a parsed store against the contract: each chart has its desired outcome and
 * current reality, each chart-kind entity passes its schema, each relation is a relation
 * record. Relation types outside RELATION_TYPES are allowed (COAIA writes wampum ones) and
 * not reported. A chart has at most one live Mission, its ended Missions carry their ending,
 * oldest first, and no Mission sits on two charts (contract version 2). Pure.
 */
export function checkChartStore(store: ParsedStore): ChartStoreCheck {
  const problems: string[] = [];
  if (store.skipped) problems.push(`${store.skipped} line(s) are not records of this contract`);
  let charts = 0;
  const missionCharts = new Map<string, string>();
  for (const e of store.entities.values()) {
    const r = checkEntity(e);
    if (!r.ok) for (const p of r.problems) problems.push(`${e.name}: ${p}`);
    if (e.entityType === ENTITY_TYPES.chart) {
      charts++;
      const id = chartIdOf(e);
      if (!getDesiredOutcome(store, id)) problems.push(`${id}: no desired outcome`);
      if (!getCurrentReality(store, id)) problems.push(`${id}: no current reality`);
      for (const p of missionProblems(e)) problems.push(`${id}: ${p}`);
      for (const m of missionsOfChart(e)) {
        const first = missionCharts.get(m.missionId);
        if (first && first !== id) problems.push(`mission ${m.missionId} sits on ${first} and ${id}: a Mission never moves to another chart`);
        else missionCharts.set(m.missionId, id);
      }
    }
  }
  for (const rel of store.relations) {
    const r = RelationRecordSchema.safeParse(rel);
    if (!r.success) problems.push(`${rel.from}->${rel.to}: ${r.error.issues[0]?.message}`);
  }
  return { conforms: problems.length === 0, charts, skipped: store.skipped, problems: problems.slice(0, 50) };
}

export type ChartEntityRecord = z.infer<typeof ChartEntityRecordSchema>;
export type ActionStepEntityRecord = z.infer<typeof ActionStepEntityRecordSchema>;
export type ValidatedDelayedResolutionRecord = z.infer<typeof DelayedResolutionRecordSchema>;
export type ValidatedMissionRecord = z.infer<typeof MissionRecordSchema>;
export type ValidatedStewardRecord = z.infer<typeof StewardRecordSchema>;
