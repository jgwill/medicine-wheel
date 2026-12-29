/**
 * @medicine-wheel/ontology-core
 *
 * Foundational ontology layer for the Medicine Wheel Developer Suite.
 * Unified types, RDF vocabulary, Zod schemas, constants, and semantic
 * query helpers — grounded in Indigenous relational ontology.
 *
 * @packageDocumentation
 */

// ── Types ───────────────────────────────────────────────────────────────────
export type {
  DirectionName,
  Direction,
  NodeType,
  RelationalNode,
  RelationalEdge,
  ObligationCategory,
  RelationalObligation,
  OcapFlags,
  AccountabilityTracking,
  RelationContext,
  RelationState,
  RelationGrant,
  Relation,
  CeremonyType,
  CeremonyGuidance,
  CeremonyLog,
  NarrativeBeat,
  BeatOrigin,
  MedicineWheelCycle,
  TensionPhase,
  StructuralTensionChart,
  ActionStep,
  ActionStepStatus,
  AgentSessionRef,
  ChartMission,
  ChartSteward,
  FollowUpPrompt,
  DelayedResolution,
  DirectionResponse,
  MWTool,
  MWResource,
  MWPrompt,
  // Epistemic & axiological types
  EpistemicSource,
  AxiologicalPillar,
  // Specialized relation subtypes
  LandRelation,
  AncestorRelation,
  FutureRelation,
  CosmicRelation,
  // Production (film & media) relation subtype — additive
  ProductionEntityKind,
  ProductionRelation,
  // Infrastructure entity kinds — additive, ride existing nodes
  InfraEntityKind,
  // Academic entity kinds — additive, ride existing nodes (ep332)
  AcademicEntityKind,
  AcademicAppointment,
  AcademicRelation,
  // Developer entity kinds — additive, ride knowledge nodes
  DeveloperEntityKind,
  DeveloperRelation,
  // Design entity kinds and directed relations — additive, ride knowledge nodes
  DesignEntityKind,
  DesignRelation,
  DesignRelationType,
  // RSIS types
  SunName,
  CeremonyPhase,
  GovernanceAccess,
  PersonRole,
  RSISRelationType,
  GovernanceProtectedPath,
  GovernanceConfig,
  RSISConfig,
  KinshipHubInfo,
  KinshipRelation,
  ReciprocityFlow,
  ReciprocityBalance,
  CeremonyLineageEntry,
  DirectionDetail,
  DirectionDistribution,
  DirectionInfo,
  MedicineWheelView,
} from './types';

// ── Kinship Edge Vocabulary ─────────────────────────────────────────────────
export type { KinshipEdgeType, KinshipEdgeName, EdgeSymmetry } from './kinship';
export {
  KINSHIP_EDGE_TYPES,
  KINSHIP_EDGE_NAMES,
  getKinshipEdgeType,
  isKinshipEdgeName,
  inverseEdge,
} from './kinship';

// ── Kinds of work and participations (0.28.0, #198) ─────────────────────────
export type { WorkKind, WorkKindName } from './work-kinds';
export { WORK_KINDS, WORK_KIND_NAMES, getWorkKind, isWorkKindName } from './work-kinds';
export type {
  Participation,
  ParticipationRole,
  ParticipationRoleName,
  ParticipationOrigin,
  ParticipationOriginName,
} from './participation';
export {
  PARTICIPATION_ROLES,
  PARTICIPATION_ROLE_NAMES,
  isParticipationRoleName,
  PARTICIPATION_ORIGINS,
  PARTICIPATION_ORIGIN_NAMES,
  isParticipationOriginName,
  participationId,
  parseParticipationId,
} from './participation';

// ── What a turn or a diary entry speaks about (#212) ────────────────────────
export type { MediaMention } from './media-mention';
export { MEDIA_MENTIONS_MAX, MediaMentionSchema, MediaMentionsSchema, isMediaAddress, mentionsMedia } from './media-mention';

export type { VocabularyDocument, VocabularyName } from './vocabularies';
export { VOCABULARY_NAMES, vocabularyDocuments } from './vocabularies';

// ── Corrections (#200): a record repaired beside the original ───────────────
export type {
  Correction,
  CorrectionAction,
  CorrectableKind,
  CorrectionStanding,
  CorrectionPolicy,
  CorrectionRequest,
  CorrectorSeat,
  StandingAnswer,
  CorrectionSummary,
} from './corrections';
export {
  CORRECTION_ACTIONS,
  CORRECTABLE_KINDS,
  CORRECTION_POLICIES,
  DIARY_PHASES,
  DIARY_ENTRY_TYPES,
  CorrectionRequestSchema,
  isCorrectableKind,
  replacementProblems,
  applyReplacement,
  fieldsBefore,
  changesNothing,
  correctionStanding,
  correctionId,
  correctionNumber,
  edgeTargetId,
  parseEdgeTargetId,
  foldCorrections,
  orderCorrections,
} from './corrections';

// ── Marks (#218): what was said about a place on the wheel, and its answers ─
export type {
  Mark,
  MarkAct,
  MarkAuthor,
  MarkEntry,
  MarkKind,
  MarkRegion,
  MarkReply,
  MarkRequest,
  MarkRole,
  MarkStatus,
} from './marks';
export {
  MARK_ACTS,
  MARK_KINDS,
  MARK_ROLES,
  MARK_STATUSES,
  MarkAuthorSchema,
  MarkRequestSchema,
  foldMark,
  foldMarks,
  markEntryId,
  markEntryNumber,
  markWaitsOn,
  newMarkId,
} from './marks';

// ── Media Plan (a plan for a piece of media, kept before anything renders) ──
export type { MediaPlanMetadata, MediaPlanState } from './media-plan';
export {
  MEDIA_PLAN_KIND,
  MEDIA_PLAN_NODE_PREFIX,
  MEDIA_PLAN_STATES,
  MediaPlanMetadataSchema,
  isMediaPlanMetadata,
  mediaPlanCardId,
  mediaPlanNodeId,
} from './media-plan';

// ── Medicine Wheel Vocabulary (kinship-graph labels) ────────────────────────
export {
  MW_NS, IDS_NS, OCAP_NS, REL_NS, CER_NS, BEAT_NS,
  MW, CER, OCAP, REL, IDS, BEAT,
} from './vocabulary';

// ── RDF Interop Adapter (OPTIONAL — the kinship graph is primary) ───────────
// RDF/OWL is no longer the backbone; it is an optional serialization adapter.
export * as rdfInterop from './rdf-interop';

// ── Shared structural tension chart contract (0.31.0, jgwill/medicine-wheel#199) ──
// COAIA Narrative's chart records, their schemas, and the wheel's chart document
// mapped onto them. Also importable alone: '@medicine-wheel/ontology-core/stc-contract'.
export * as stc from './stc-contract';
// Back-compat named re-exports, now sourced from the adapter.
export {
  RDF_NS, RDFS_NS, OWL_NS, SKOS_NS, PROV_NS, SHACL_NS,
  PREFIXES,
  prefixed, expandIRI, compactIRI,
} from './rdf-interop';

// ── Constants ───────────────────────────────────────────────────────────────
export {
  DIRECTIONS,
  DIRECTION_COLORS,
  NODE_TYPE_COLORS,
  CEREMONY_ICONS,
  DIRECTION_MAP,
  DIRECTION_NAMES,
  NODE_TYPES,
  CEREMONY_TYPES,
  OJIBWE_NAMES,
  DIRECTION_SEASONS,
  DIRECTION_ACTS,
  ACT_DIRECTIONS,
  // RSIS constants
  SUN_NAMES,
  SUN_DESCRIPTIONS,
  CEREMONY_PHASES,
  CEREMONY_PHASE_DESCRIPTIONS,
  PERSON_ROLES,
  RSIS_RELATION_TYPES,
  RELATION_STATES,
  GOVERNANCE_ACCESS_LEVELS,
  DIRECTION_INFO,
} from './constants';

// ── Direction vocabularies (named, none default; #113, #125) ────────────────
export {
  DIRECTION_VOCABULARIES,
  DIRECTION_VOCABULARY_IDS,
  directionMeaning,
} from './direction-vocabularies';
export type {
  DirectionVocabulary,
  DirectionVocabularyId,
  DirectionVocabularyProvenance,
} from './direction-vocabularies';

// ── Infrastructure entity binding (additive — no NodeType was widened) ──────
export { INFRA_ENTITY_BINDING, INFRA_ENTITY_KINDS } from './types';

// ── Academic entity binding (additive — no NodeType was widened) ────────────
export { ACADEMIC_ENTITY_BINDING, ACADEMIC_ENTITY_KINDS } from './types';

// ── Developer entity binding (additive — no NodeType was widened) ───────────
export { DEVELOPER_ENTITY_BINDING, DEVELOPER_ENTITY_KINDS } from './types';

// ── Design entity binding (additive — no NodeType was widened) ───────────────
export { DESIGN_ENTITY_BINDING, DESIGN_ENTITY_KINDS } from './types';

// ── Zod Schemas ─────────────────────────────────────────────────────────────
export {
  DirectionNameSchema,
  NodeTypeSchema,
  CeremonyTypeSchema,
  ObligationCategorySchema,
  TensionPhaseSchema,
  EpistemicSourceSchema,
  AxiologicalPillarSchema,
  ConsentStateSchema,
  AccessLevelSchema,
  PossessionLocationSchema,
  KinshipEdgeNameSchema,
  KinshipEdgeTypeSchema,
  DirectionSchema,
  RelationalNodeSchema,
  RelationalEdgeSchema,
  RelationalObligationSchema,
  OcapFlagsSchema,
  AccountabilityTrackingSchema,
  CeremonyContextSchema,
  RelationContextSchema,
  RelationStateSchema,
  RelationGrantSchema,
  RelationSchema,
  CeremonyGuidanceSchema,
  CeremonyLogSchema,
  NarrativeBeatSchema,
  ParticipationIdSchema,
  BeatOriginSchema,
  MedicineWheelCycleSchema,
  ActionStepStatusSchema,
  AgentSessionRefSchema,
  ChartMissionSchema,
  ChartStewardSchema,
  FollowUpPromptSchema,
  DelayedResolutionSchema,
  ActionStepSchema,
  StructuralTensionChartSchema,
  DirectionResponseSchema,
  WorkKindNameSchema,
  ParticipationRoleSchema,
  ParticipationOriginSchema,
  ParticipationSchema,
  NewParticipationSchema,
} from './schemas';

// Re-export validated types
export type {
  ValidatedDirection,
  ValidatedRelationalNode,
  ValidatedRelationalEdge,
  ValidatedRelation,
  ValidatedOcapFlags,
  ValidatedAccountabilityTracking,
  ValidatedCeremonyLog,
  ValidatedNarrativeBeat,
  ValidatedMedicineWheelCycle,
  ValidatedStructuralTensionChart,
  ValidatedParticipation,
  NewParticipation,
} from './schemas';

// ── Semantic Query Helpers ──────────────────────────────────────────────────
export {
  nodesByDirection,
  nodesByType,
  nodeById,
  relationsForNode,
  relationsByType,
  neighborIds,
  traverseRelationalWeb,
  computeWilsonAlignment,
  aggregateWilsonAlignment,
  cycleWilsonAlignment,
  findAccountabilityGaps,
  checkOcapCompliance,
  auditOcapCompliance,
  beatsByDirection,
  beatsByAct,
  allDirectionsVisited,
  ceremoniesByDirection,
  ceremonyCounts,
  relationalCompleteness,
} from './queries';
