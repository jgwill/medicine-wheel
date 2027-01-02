/**
 * @medicine-wheel/ontology-core — Zod Schemas
 *
 * Runtime validation schemas for all Medicine Wheel ontology types.
 * These enforce data integrity at ingestion boundaries (MCP tools,
 * API endpoints, Redis reads) and serve as executable documentation
 * of the data model.
 */

import { z } from 'zod';
import { KINSHIP_EDGE_TYPES } from './kinship';
import { WORK_KINDS } from './work-kinds';
import type { WorkKindName } from './work-kinds';
import { MediaMentionsSchema } from './media-mention';
import { PARTICIPATION_ORIGINS, PARTICIPATION_ROLES, parseParticipationId } from './participation';
import type { ParticipationOriginName, ParticipationRoleName } from './participation';

// ── Enums as Zod schemas ────────────────────────────────────────────────────

export const DirectionNameSchema = z.enum(['east', 'south', 'west', 'north']);

export const NodeTypeSchema = z.enum([
  'human', 'land', 'spirit', 'ancestor', 'future', 'knowledge', 'circle', 'agent',
]);

export const CeremonyTypeSchema = z.enum([
  'smudging', 'talking_circle', 'spirit_feeding', 'opening', 'closing',
]);

/** A governed kind-of-work name (`WORK_KINDS`), stored on `CeremonyLog.work_kind`. */
export const WorkKindNameSchema = z.enum(
  Object.keys(WORK_KINDS) as [WorkKindName, ...WorkKindName[]],
);

export const ParticipationRoleSchema = z.enum(
  Object.keys(PARTICIPATION_ROLES) as [ParticipationRoleName, ...ParticipationRoleName[]],
);

export const ParticipationOriginSchema = z.enum(
  Object.keys(PARTICIPATION_ORIGINS) as [ParticipationOriginName, ...ParticipationOriginName[]],
);

export const ObligationCategorySchema = z.enum([
  'human', 'land', 'spirit', 'future',
]);

export const TensionPhaseSchema = z.enum([
  'germination', 'assimilation', 'completion',
]);

export const EpistemicSourceSchema = z.enum([
  'land', 'dream', 'code', 'vision',
]);

export const AxiologicalPillarSchema = z.enum([
  'ontology', 'epistemology', 'methodology', 'axiology',
]);

export const ConsentStateSchema = z.enum([
  'active', 'withdrawn', 'expired', 'pending',
]);

export const AccessLevelSchema = z.enum([
  'community', 'researchers', 'public', 'restricted',
]);

export const PossessionLocationSchema = z.enum([
  'on-premise', 'community-server', 'cloud-sovereign', 'cloud-shared',
]);

// ── Kinship Edge Vocabulary ─────────────────────────────────────────────────

/** Validates a governed kinship-edge name against the registry. */
export const KinshipEdgeNameSchema = z.enum(
  Object.keys(KINSHIP_EDGE_TYPES) as [string, ...string[]],
);

/** Validates a full kinship-edge-type descriptor. */
export const KinshipEdgeTypeSchema = z.object({
  name: z.string(),
  symmetry: z.enum(['symmetric', 'asymmetric']),
  inverse: z.string().optional(),
  description: z.string(),
  defaultObligations: z.array(ObligationCategorySchema).optional(),
});

// ── Core Schemas ────────────────────────────────────────────────────────────

export const DirectionSchema = z.object({
  name: DirectionNameSchema,
  ojibwe: z.string(),
  season: z.string(),
  color: z.string(),
  lifeStage: z.string(),
  ages: z.string(),
  medicine: z.array(z.string()),
  teachings: z.array(z.string()),
  practices: z.array(z.string()),
});

export const RelationalNodeSchema = z.object({
  id: z.string(),
  name: z.string(),
  type: NodeTypeSchema,
  direction: DirectionNameSchema.optional(),
  metadata: z.record(z.string(), z.unknown()),
  created_at: z.string(),
  updated_at: z.string(),
});

/** The states of a relation that is proposed before it holds, and can pause or end. */
export const RelationStateSchema = z.enum(['proposed', 'active', 'paused', 'ended']);

/** One thing given along a relation: its kind and how far it reaches. */
export const RelationGrantSchema = z.object({
  kind: z.string().trim().min(1),
  scope: z.string().trim().min(1),
  granted_by: z.string().trim().min(1).optional(),
  since: z.string().trim().min(1).optional(),
});

/** Validates the context that authorizes and bounds a relation. */
export const RelationContextSchema = z.object({
  authorized_by: z.string().optional(),
  active_context: z.string().optional(),
  valid_when: z.string().optional(),
  forbidden_when: z.string().optional(),
  authorized_kin: z.array(z.string()).optional(),
  state: RelationStateSchema.optional(),
  state_set_by: z.string().optional(),
  stated_by: z.string().optional(),
  grants: z.array(RelationGrantSchema).optional(),
});

export const RelationalEdgeSchema = z.object({
  id: z.string(),
  from_id: z.string(),
  to_id: z.string(),
  relationship_type: z.string(),
  strength: z.number().min(0).max(1),
  ceremony_honored: z.boolean(),
  obligations: z.array(z.string()),
  kinship_type: KinshipEdgeNameSchema.optional(),
  context: RelationContextSchema.optional(),
  created_at: z.string(),
});

// ── Relational-First Schemas ────────────────────────────────────────────────

export const RelationalObligationSchema = z.object({
  category: ObligationCategorySchema,
  obligations: z.array(z.string()),
});

export const OcapFlagsSchema = z.object({
  ownership: z.string(),
  control: z.string(),
  access: AccessLevelSchema,
  possession: PossessionLocationSchema,
  compliant: z.boolean(),
  steward: z.string().optional(),
  consent_given: z.boolean().optional(),
  consent_scope: z.string().optional(),
  consent_state: z.enum(['active', 'withdrawn', 'expired', 'pending']).optional(),
  consent_last_affirmed: z.string().optional(),
});

export const AccountabilityTrackingSchema = z.object({
  respect: z.number().min(0).max(1),
  reciprocity: z.number().min(0).max(1),
  responsibility: z.number().min(0).max(1),
  wilson_alignment: z.number().min(0).max(1),
  relations_honored: z.array(z.string()),
  last_ceremony_id: z.string().optional(),
  notes: z.string().optional(),
});

export const CeremonyContextSchema = z.object({
  ceremony_id: z.string().optional(),
  ceremony_type: CeremonyTypeSchema.optional(),
  ceremony_honored: z.boolean(),
});

export const RelationSchema = z.object({
  id: z.string(),
  from_id: z.string(),
  to_id: z.string(),
  relationship_type: z.string(),
  kinship_type: KinshipEdgeNameSchema.optional(),
  strength: z.number().min(0).max(1),
  direction: DirectionNameSchema.optional(),
  ceremony_context: CeremonyContextSchema.optional(),
  obligations: z.array(RelationalObligationSchema),
  ocap: OcapFlagsSchema,
  accountability: AccountabilityTrackingSchema,
  context: RelationContextSchema.optional(),
  metadata: z.record(z.string(), z.unknown()),
  created_at: z.string(),
  updated_at: z.string(),
});

// ── Ceremony Schemas ────────────────────────────────────────────────────────

export const CeremonyGuidanceSchema = z.object({
  opening_practice: z.string(),
  intention: z.string(),
  protocol: z.string(),
  medicines_used: z.array(z.string()),
  timeline: z.string().optional(),
});

export const CeremonyLogSchema = z.object({
  id: z.string(),
  type: CeremonyTypeSchema,
  direction: DirectionNameSchema,
  participants: z.array(z.string()),
  medicines_used: z.array(z.string()),
  intentions: z.array(z.string()),
  timestamp: z.string(),
  research_context: z.string().optional(),
  relations_honored: z.array(z.string()).optional(),
  ocap: OcapFlagsSchema.optional(),
  episode_path: z.string().optional(),
  episode_number: z.number().int().optional(),
  source: z.string().optional(),
  closes: z.string().optional(),
  circle_id: z.string().optional(),
  subject_id: z.string().optional(),
  work_kind: WorkKindNameSchema.optional(),
});

// ── Narrative Schemas ───────────────────────────────────────────────────────

export const BeatOriginSchema = z.object({
  producer: z.string(),
  source_ref: z.string().optional(),
  method: z.string().optional(),
});

/** A participation id, `<ceremony_id>/p<n>` (0.30.0, #202). */
export const ParticipationIdSchema = z
  .string()
  .refine((id) => parseParticipationId(id) !== null, 'A participation id is <ceremony_id>/p<n>');

export const NarrativeBeatSchema = z.object({
  id: z.string(),
  direction: DirectionNameSchema,
  title: z.string(),
  description: z.string(),
  prose: z.string().optional(),
  ceremonies: z.array(z.string()),
  learnings: z.array(z.string()),
  timestamp: z.string(),
  act: z.number().int().min(1).max(4),
  relations_honored: z.array(z.string()),
  cycle_id: z.string().optional(),
  parent_beat_id: z.string().optional(),
  sub_beats: z.array(z.string()).optional(),
  origin: BeatOriginSchema.optional(),
  speaker: z.string().optional(),
  witnesses: z.array(z.string()).optional(),
  participation_id: ParticipationIdSchema.optional(),
  media: MediaMentionsSchema.optional(),
});

// ── Cycle Schemas ───────────────────────────────────────────────────────────

export const MedicineWheelCycleSchema = z.object({
  id: z.string(),
  research_question: z.string(),
  start_date: z.string(),
  current_direction: DirectionNameSchema,
  beats: z.array(z.string()),
  ceremonies_conducted: z.number().int().min(0),
  relations_mapped: z.number().int().min(0),
  wilson_alignment: z.number().min(0).max(1),
  ocap_compliant: z.boolean(),
});

// ── Structural Tension Schemas ──────────────────────────────────────────────

export const ActionStepStatusSchema = z.enum(['pending', 'in_progress', 'completed', 'delayed']);

export const AgentSessionRefSchema = z.object({
  session_id: z.string().min(1),
  agent: z.string().optional(),
  host: z.string().optional(),
  account: z.string().optional(),
  cwd: z.string().optional(),
  tmux: z.string().optional(),
  resume_command: z.string().optional(),
  inventory_record: z.string().optional(),
  /** The session's LLMOps record (`@miadi/llmops`), e.g. `miadi-tracing:ceremony/session/<id>`. */
  trace: z.string().startsWith('miadi-').optional(),
  /** The pinned prompt version that rehydrates the session, e.g. `miadi-tracing:ceremony/prompt/<name>@<N>`. */
  rehydrate_with: z.string().startsWith('miadi-').optional(),
});

/** The follow-up prompt composed when a delay was chosen (0.26.0). */
export const FollowUpPromptSchema = z.object({
  /** e.g. `miadi-prompt:ceremony/<name>@<v>`; stored as given. */
  address: z.string().startsWith('miadi-'),
  text: z.string().optional(),
  /** The delay's chosen_at, set by the tool. */
  composed_at: z.string(),
  composed_by: z.string().optional(),
});

export const DelayedResolutionSchema = z.object({
  chosen_at: z.string(),
  chosen_by: z.string().min(1),
  resolve_by: z.string(),
  reason: z.string().min(1),
  primary_choice: z.string().optional(),
  wake_on: z.array(z.string()).optional(),
  session: AgentSessionRefSchema.optional(),
  follow_up_prompt: FollowUpPromptSchema.optional(),
  ended_at: z.string().optional(),
  ended_by: z.string().optional(),
  outcome: z.enum(['rehydrated', 'released', 'resolved']).optional(),
  end_note: z.string().optional(),
});

export const ActionStepSchema = z.object({
  id: z.string(),
  title: z.string(),
  description: z.string().optional(),
  completed: z.boolean(),
  direction: DirectionNameSchema.optional(),
  due_date: z.string().optional(),
  status: ActionStepStatusSchema.optional(),
  progress: z.number().min(0).max(100).optional(),
  current_reality: z.string().optional(),
  sub_chart_id: z.string().optional(),
  completed_at: z.string().optional(),
  ceremonies_honored: z.array(z.string()).optional(),
  relations_honored: z.array(z.string()).optional(),
  delayed_resolution: DelayedResolutionSchema.optional(),
  delayed_resolution_history: z.array(DelayedResolutionSchema).optional(),
});

/** A person who holds a chart (stc contract version 2, in the wheel's snake_case). */
export const ChartStewardSchema = z.object({
  person_id: z.string().min(1),
  name: z.string().optional(),
  since: z.string().optional(),
}).passthrough();

/** One attempt at a chart's action steps (stc contract version 2, in the wheel's snake_case). */
export const ChartMissionSchema = z.object({
  mission_id: z.string().min(1),
  started_at: z.string(),
  started_by: z.string().optional(),
  run: z.string().optional(),
  session: AgentSessionRefSchema.optional(),
  ended_at: z.string().optional(),
  ended_by: z.string().optional(),
  ending: z.enum(['closed', 'declined']).optional(),
  end_note: z.string().optional(),
}).passthrough();

export const StructuralTensionChartSchema = z.object({
  id: z.string(),
  desired_outcome: z.string(),
  current_reality: z.string(),
  action_steps: z.array(ActionStepSchema),
  phase: TensionPhaseSchema,
  direction: DirectionNameSchema.optional(),
  due_date: z.string().optional(),
  due_date_history: z.array(z.object({ from: z.string().nullable(), to: z.string(), at: z.string() })).optional(),
  github_issue: z.object({
    ref: z.string().regex(/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+#\d+$/),
    owner: z.string(),
    repo: z.string(),
    number: z.number().int().positive(),
    url: z.string(),
  }).optional(),
  status: z.enum(['active', 'paused', 'resolved', 'archived']).optional(),
  parent_chart_id: z.string().optional(),
  parent_action_step_id: z.string().optional(),
  level: z.number().int().min(0).optional(),
  steward: ChartStewardSchema.optional(),
  co_stewards: z.array(ChartStewardSchema).optional(),
  mission: ChartMissionSchema.optional(),
  mission_history: z.array(ChartMissionSchema).optional(),
  created_at: z.string(),
  updated_at: z.string(),
});

// ── Direction Response Schema ───────────────────────────────────────────────

export const DirectionResponseSchema = z.object({
  direction: z.string(),
  stage: z.string(),
  ceremony_guidance: CeremonyGuidanceSchema,
  relational_obligations: z.array(RelationalObligationSchema),
  suggested_practices: z.array(z.unknown()),
  accountability_checkpoint: z.unknown().optional(),
  relational_accountability_summary: z.unknown().optional(),
});

// ── Participation Schemas (0.28.0, jgwill/medicine-wheel#198) ──────────────

const participationFields = {
  ceremony_id: z.string().min(1),
  session: AgentSessionRefSchema,
  speaks_as: z.string().min(1),
  role: ParticipationRoleSchema,
  session_type: z.string().min(1).optional(),
  origin: ParticipationOriginSchema,
  moved_from: z.string().min(1).optional(),
  routing_decision_id: z.string().min(1).optional(),
  state: z.string().min(1),
  left_at: z.string().min(1).optional(),
  resumption: z.string().min(1).optional(),
};

function participationRules(
  p: { id?: string; ceremony_id: string; origin: string; moved_from?: string },
  ctx: z.RefinementCtx,
): void {
  if (p.origin === 'moved' && !p.moved_from) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['moved_from'], message: 'A moved participation names the participation it was moved from.' });
  }
  if (p.moved_from && p.origin !== 'moved') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['origin'], message: "moved_from is set only when origin is 'moved'." });
  }
  if (p.id !== undefined && parseParticipationId(p.id)?.ceremony_id !== p.ceremony_id) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['id'], message: `A participation id is ${p.ceremony_id}/p<n>.` });
  }
}

/** A stored participation. */
export const ParticipationSchema = z
  .object({ id: z.string().min(1), ...participationFields, joined_at: z.string().min(1) })
  .superRefine(participationRules);

/** A participation as a writer sends it: the store numbers it, and `joined_at` defaults to now. */
export const NewParticipationSchema = z
  .object({ id: z.string().min(1).optional(), ...participationFields, joined_at: z.string().min(1).optional() })
  .superRefine(participationRules);

// ── Inferred Types (derive from schemas) ────────────────────────────────────

export type ValidatedDirection = z.infer<typeof DirectionSchema>;
export type ValidatedRelationalNode = z.infer<typeof RelationalNodeSchema>;
export type ValidatedRelationalEdge = z.infer<typeof RelationalEdgeSchema>;
export type ValidatedRelation = z.infer<typeof RelationSchema>;
export type ValidatedOcapFlags = z.infer<typeof OcapFlagsSchema>;
export type ValidatedAccountabilityTracking = z.infer<typeof AccountabilityTrackingSchema>;
export type ValidatedCeremonyLog = z.infer<typeof CeremonyLogSchema>;
export type ValidatedNarrativeBeat = z.infer<typeof NarrativeBeatSchema>;
export type ValidatedMedicineWheelCycle = z.infer<typeof MedicineWheelCycleSchema>;
export type ValidatedStructuralTensionChart = z.infer<typeof StructuralTensionChartSchema>;
export type ValidatedParticipation = z.infer<typeof ParticipationSchema>;
export type NewParticipation = z.infer<typeof NewParticipationSchema>;
