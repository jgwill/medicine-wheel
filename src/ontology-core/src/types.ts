/**
 * @medicine-wheel/ontology-core — Type Definitions
 *
 * Unified TypeScript types for the Medicine Wheel data model.
 * Single source of truth consumed by both mcp-medicine-wheel (server)
 * and mcp-medicine-wheel-ui (client).
 *
 * Grounded in Indigenous relational ontology: relationships are
 * first-class entities, not just labeled edges.
 */

import type { KinshipEdgeName } from './kinship';
import type { MediaMention } from './media-mention';
import type { WorkKindName } from './work-kinds';

// ── Direction Types ─────────────────────────────────────────────────────────

export type DirectionName = 'east' | 'south' | 'west' | 'north';

export interface Direction {
  name: DirectionName;
  ojibwe: string;
  season: string;
  color: string;
  lifeStage: string;
  ages: string;
  medicine: string[];
  teachings: string[];
  practices: string[];
}

// ── Node Types ──────────────────────────────────────────────────────────────

/**
 * The six foundational kinds correspond to the relations Wilson's chapter
 * "Relationality" is organized by (Research Is Ceremony, 2008): people
 * (`human`, p. 84), environment/land (`land`, p. 86), cosmos (`spirit`,
 * spirituality as "one's internal sense of connection to the universe",
 * pp. 89–91) and ideas (`knowledge`, p. 91); and to the ancestors and future
 * generations of Stan Wilson's editorial (`ancestor`, `future`, p. 80).
 * A correspondence, not a record of how the union was first designed.
 * `circle` and `agent` are later revisions (#152).
 */
export type NodeType =
  | 'human'
  | 'land'
  | 'spirit'
  | 'ancestor'
  | 'future'
  | 'knowledge'
  /** A circle of people who hold ceremony together (a talking circle, a story circle). Added 0.14.0. */
  | 'circle'
  /**
   * A being that holds a seat through software and speaks in ceremony, accountable
   * to the people it serves: Mia, Miette, a companion. Not a person and not an
   * object. Added 0.17.0 by ontology revision (jgwill/medicine-wheel#152).
   */
  | 'agent';

export interface RelationalNode {
  id: string;
  name: string;
  type: NodeType;
  direction?: DirectionName;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

// ── Relational Edge (simple edge) ───────────────────────────────────────────

export interface RelationalEdge {
  id: string;
  from_id: string;
  to_id: string;
  relationship_type: string;
  strength: number;
  ceremony_honored: boolean;
  obligations: string[];
  /** Why the two are related, in the words of whoever wove the relation. */
  description?: string;
  /**
   * Governed kinship-edge name from `kinship.ts`. Optional and additive. An
   * edge without one is identified by its two ends, as every edge was before
   * this field existed. An edge that carries one is identified by its two ends and this
   * name, so two beings can hold several governed relations in the same
   * direction: an agent comes from a person and also serves that person.
   * `relationship_type` carries the same name, for every reader that knows
   * only that field.
   */
  kinship_type?: KinshipEdgeName;
  /** Context that authorizes and bounds this relation. */
  context?: RelationContext;
  created_at: string;
}

// ── First-Class Relation ────────────────────────────────────────────────────
// In Indigenous relational ontology, relations are not just labeled edges
// between entities — they are beings in their own right, carrying their own
// obligations, protocols, ceremony context, and accountability tracking.

export type ObligationCategory = 'human' | 'land' | 'spirit' | 'future';

export interface RelationalObligation {
  category: ObligationCategory;
  obligations: string[];
}

export interface OcapFlags {
  /** Who owns this data/relation */
  ownership: string;
  /** Who controls access and use */
  control: string;
  /** Who may access this data */
  access: 'community' | 'researchers' | 'public' | 'restricted';
  /** Where is this data physically held */
  possession: 'on-premise' | 'community-server' | 'cloud-sovereign' | 'cloud-shared';
  /** Whether OCAP® compliance has been verified */
  compliant: boolean;
  /** Who is the data steward */
  steward?: string;
  /** Whether consent was given for this specific use */
  consent_given?: boolean;
  /** Scope of the consent */
  consent_scope?: string;
  /** Current state of consent: active, withdrawn, expired, or pending */
  consent_state?: 'active' | 'withdrawn' | 'expired' | 'pending';
  /** ISO 8601 timestamp of when consent was last affirmed */
  consent_last_affirmed?: string;
}

export interface AccountabilityTracking {
  /** Respect, reciprocity and responsibility, after Wilson (2008, p. 77; p. 99). The 0–1 scale is this library's. */
  respect: number;
  reciprocity: number;
  responsibility: number;
  /** Computed Wilson alignment (0–1) */
  wilson_alignment: number;
  /** Relations that have been honored through ceremony */
  relations_honored: string[];
  /** Last ceremony that touched this relation */
  last_ceremony_id?: string;
  /** Notes on accountability status */
  notes?: string;
}

/**
 * Context that authorizes and bounds a relation — the metadata that makes a
 * relation valid in some circles and not others. Optional and additive:
 * existing relations carry none. Consumed by the protocol-guard stack in
 * `@medicine-wheel/relational-query` to permit or escalate traversal.
 */
export interface RelationContext {
  /** Who authorized this relation (person, council, ceremony, or source dataset). */
  authorized_by?: string;
  /** The ceremony state or scope in which this relation is currently valid. */
  active_context?: string;
  /** Condition describing when the relation is traversable (free-form expression). */
  valid_when?: string;
  /** Condition describing when the relation must NOT be traversed. */
  forbidden_when?: string;
  /** Identities permitted to traverse this relation. */
  authorized_kin?: string[];
  /**
   * Where the relation stands in its own life. Absent on a relation that has
   * no such life. This is the relation's state, not the ceremony state
   * `active_context` names.
   */
  state?: RelationState;
  /** Who moved the relation to the state it is in: a node id. Kept apart from `stated_by`, because moving a relation's state does not change whose words it carries. */
  state_set_by?: string;
  /** Whose words the relation's description carries: the node id of the one who said them. */
  stated_by?: string;
  /**
   * What the being at the `from` end is given through the being at the `to`
   * end. Nothing passes along a relation unless it is named here.
   */
  grants?: RelationGrant[];
}

/** The life of a relation that is proposed before it holds, and can pause or end. */
export type RelationState = 'proposed' | 'active' | 'paused' | 'ended';

/**
 * One thing given along a relation: what kind of thing, and how far it
 * reaches. The kinds and their scopes are named by the package that reads
 * them (`@medicine-wheel/community-identity` for an agent and the person it
 * serves); this type only gives them a place on the relation.
 */
export interface RelationGrant {
  kind: string;
  scope: string;
  /** Who gave this grant: the node id of the one who said it. Kept by the grants that record it. */
  granted_by?: string;
  /** When it was given, as an ISO time. */
  since?: string;
}

/**
 * First-class Relation entity.
 * Extends RelationalEdge with ceremony context, OCAP® metadata,
 * and accountability tracking — making relationships ontological
 * units with their own lifecycles.
 */
export interface Relation {
  id: string;
  /** Source entity */
  from_id: string;
  /** Target entity */
  to_id: string;
  /** Type of relationship (e.g., kinship, treaty, ceremony, mentorship) */
  relationship_type: string;
  /**
   * Governed kinship-edge name from the kinship vocabulary (e.g.
   * 'holds-responsibility-for'). Optional and additive — `relationship_type`
   * is retained for back-compat; `kinship_type` references the registry in
   * `kinship.ts` and carries symmetry + inverse for directional reasoning.
   */
  kinship_type?: KinshipEdgeName;
  /** Relational strength (0–1) */
  strength: number;
  /** Direction alignment */
  direction?: DirectionName;
  /** Ceremony context */
  ceremony_context?: {
    ceremony_id?: string;
    ceremony_type?: CeremonyType;
    ceremony_honored: boolean;
  };
  /** Relational obligations */
  obligations: RelationalObligation[];
  /** OCAP® governance */
  ocap: OcapFlags;
  /** Wilson relational accountability tracking */
  accountability: AccountabilityTracking;
  /** Context that authorizes and bounds this relation (feeds protocol guards). */
  context?: RelationContext;
  /** Metadata */
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

// ── Ceremony Types ──────────────────────────────────────────────────────────

export type CeremonyType =
  | 'smudging'
  | 'talking_circle'
  | 'spirit_feeding'
  | 'opening'
  | 'closing';

export interface CeremonyGuidance {
  opening_practice: string;
  intention: string;
  protocol: string;
  medicines_used: string[];
  timeline?: string;
}

export interface CeremonyLog {
  id: string;
  type: CeremonyType;
  direction: DirectionName;
  participants: string[];
  medicines_used: string[];
  intentions: string[];
  timestamp: string;
  research_context?: string;
  /** Relations honored during this ceremony */
  relations_honored?: string[];
  /** OCAP® governance for ceremony data */
  ocap?: OcapFlags;
  /**
   * Episode binding, typed (0.14.0). Before this the binding lived as a JSON
   * string inside `research_context` (`{"episode_path","episode_number","source"}`),
   * written by gmtermux and Miadi; readers still accept that form. `episode_path`
   * is the chronicle directory name (`YYYY-MM-DD-episode-NNN-slug`).
   */
  episode_path?: string;
  episode_number?: number;
  /** Who or what opened the ceremony — e.g. 'gmtermux:3768', 'miadi:/api/ceremony/list', 'mcp'. */
  source?: string;
  /** For a `closing`: the id of the ceremony it closes. Before 0.14.0 this rode in `research_context`. */
  closes?: string;
  /** The circle (node of type `circle`) this ceremony is held in, when any. */
  circle_id?: string;
  /**
   * The node this ceremony is held about, when it gathers around something: a
   * review (`review:<uuid>`), a knowledge node, any node. Added 0.15.5 (#146).
   */
  subject_id?: string;
  /**
   * The kind of work the ceremony holds, a name from `WORK_KINDS`. `type`
   * stays the ceremony's form. Added 0.28.0 (jgwill/medicine-wheel#198).
   */
  work_kind?: WorkKindName;
}

// ── Narrative Types ─────────────────────────────────────────────────────────

export interface NarrativeBeat {
  id: string;
  direction: DirectionName;
  title: string;
  description: string;
  prose?: string;
  ceremonies: string[];
  learnings: string[];
  timestamp: string;
  act: number;
  relations_honored: string[];
  /** The research cycle this beat belongs to. Absent on beats recorded before cycles were bound. */
  cycle_id?: string;
  /** Set when this beat was telescoped out of a coarser one. */
  parent_beat_id?: string;
  /** IDs of beats this one was telescoped into. */
  sub_beats?: string[];
  /** How this beat entered the wheel — authored by hand, derived by a processor, or witnessed from an event stream. */
  origin?: BeatOrigin;
  /** In a talking circle: the node id (or name) of the one who spoke this beat. Added 0.14.0. */
  speaker?: string;
  /** In a talking circle: node ids (or names) of those who witnessed this beat. Added 0.14.0. */
  witnesses?: string[];
  /**
   * The participation that wrote this turn, `<ceremony_id>/p<n>` (0.30.0,
   * jgwill/medicine-wheel#202): which session spoke, when two sessions speak
   * as one voice in the same ceremony. It names a participation in one of the
   * beat's `ceremonies`.
   */
  participation_id?: string;
  /** The films, music or other files this turn speaks about, each by its address (0.35.0, jgwill/medicine-wheel#212). */
  media?: MediaMention[];
}

/** Provenance of a beat: who or what put it on the wheel. */
export interface BeatOrigin {
  /** Producer identity — e.g. 'hand', 'narrative-cluster', 'github-ceremony', 'session-reader'. */
  producer: string;
  /** Identifier of the thing the beat was derived from (cluster id, event id, commit sha…). */
  source_ref?: string;
  /** Free-text note on how the derivation was made. */
  method?: string;
}

// ── Cycle Types ─────────────────────────────────────────────────────────────

export interface MedicineWheelCycle {
  id: string;
  research_question: string;
  start_date: string;
  current_direction: DirectionName;
  beats: string[];
  ceremonies_conducted: number;
  relations_mapped: number;
  wilson_alignment: number;
  ocap_compliant: boolean;
}

// ── Structural Tension Types ────────────────────────────────────────────────

export type TensionPhase =
  | 'germination'
  | 'assimilation'
  | 'completion';

export interface StructuralTensionChart {
  id: string;
  desired_outcome: string;
  current_reality: string;
  action_steps: ActionStep[];
  phase: TensionPhase;
  direction?: DirectionName;
  /** When the desired outcome is wanted (ISO). */
  due_date?: string;
  /** Each move of due_date, oldest first. */
  due_date_history?: Array<{ from: string | null; to: string; at: string }>;
  /** The GitHub issue the chart is linked to, always as the full owner/repo#number. */
  github_issue?: { ref: string; owner: string; repo: string; number: number; url: string };
  status?: 'active' | 'paused' | 'resolved' | 'archived';
  /** On a sub-chart: the chart and step it telescopes from, and its depth (top level is 0). */
  parent_chart_id?: string;
  parent_action_step_id?: string;
  level?: number;
  /** The person who holds the chart (stc contract version 2, in the wheel's snake_case). */
  steward?: ChartSteward;
  /** Those who hold it with the steward. */
  co_stewards?: ChartSteward[];
  /** The one Mission live on the chart. */
  mission?: ChartMission;
  /** The Missions that ended, oldest first, never overwritten. */
  mission_history?: ChartMission[];
  created_at: string;
  updated_at: string;
}

/** A person who holds a chart. `StewardRecord` of the shared contract, in snake_case. */
export interface ChartSteward {
  /** The person's id where they are named (a Miadi person id, a login), stored as given. */
  person_id: string;
  name?: string;
  /** When they took the chart up. */
  since?: string;
  [key: string]: unknown;
}

/** One attempt at a chart's action steps. `MissionRecord` of the shared contract, in snake_case. */
export interface ChartMission {
  /** The Mission's id where it was requested (e.g. `run_request:<uuid>`), stored as given. */
  mission_id: string;
  started_at: string;
  started_by?: string;
  /** The run it came from, as the system that runs it names it. */
  run?: string;
  /** The session doing the work. */
  session?: AgentSessionRef;
  ended_at?: string;
  ended_by?: string;
  /** How it ended. Absent while it is live. */
  ending?: 'closed' | 'declined';
  end_note?: string;
  [key: string]: unknown;
}

/**
 * Status of an action step as the MCP writes it. `delayed` means someone
 * strategically chose to delay the step's resolution (see DelayedResolution).
 */
export type ActionStepStatus = 'pending' | 'in_progress' | 'completed' | 'delayed';

/** The agent session a delayed step brings back (rehydrates) when its delay ends. */
export interface AgentSessionRef {
  /** Claude Code session id, or another agent's. */
  session_id: string;
  /** Agent kind; "claude" when not given. */
  agent?: string;
  host?: string;
  /** The local account it runs in on that host. A host keeps one tmux server per account: `tmux` names a session only with both. */
  account?: string;
  cwd?: string;
  /** tmux session or pane. */
  tmux?: string;
  /** e.g. `cd <cwd> && claude --resume <id>` */
  resume_command?: string;
  /** Path of the session's record in the session inventory. */
  inventory_record?: string;
  /**
   * The session's LLMOps record, as `@miadi/llmops` writes it, e.g.
   * `miadi-tracing:ceremony/session/<id>`. Begins with `miadi-`; stored as given.
   */
  trace?: string;
  /**
   * The pinned prompt version that rehydrates the session, e.g.
   * `miadi-tracing:ceremony/prompt/miadiRun-<name>@<N>`. Begins with `miadi-`; stored as given.
   */
  rehydrate_with?: string;
}

/**
 * The follow-up prompt composed when a delay was chosen (0.26.0). At the date,
 * a talking circle takes it up: what is rehydrated is this prompt, potentially
 * with the session. Design: Episode 297, delayed-resolution-design-261019.md.
 */
export interface FollowUpPrompt {
  /** The prompt's address, e.g. `miadi-prompt:ceremony/<name>@<v>`. Begins with `miadi-`; stored as given. */
  address: string;
  /** The prompt's text as composed, so a circle can read it without the provider. */
  text?: string;
  /** Set by the tool to the delay's chosen_at; a caller's value is ignored. */
  composed_at: string;
  /** The person or seat that composed it (an agent may propose it). */
  composed_by?: string;
}

/**
 * A strategic choice to delay a step's resolution in favour of a longer-term
 * (primary) choice. Kept after it ends, with ended_at, ended_by and outcome.
 * Design: Miadi Chronicle Episode 297, delayed-resolution-design-261019.md.
 */
export interface DelayedResolution {
  chosen_at: string;
  chosen_by: string;
  /** When resolution is wanted (ISO, in the future when chosen). */
  resolve_by: string;
  reason: string;
  /** What the delay serves; defaults to the chart's desired outcome at the time of choosing. */
  primary_choice?: string;
  /** Event cues, in words. */
  wake_on?: string[];
  session?: AgentSessionRef;
  /** The follow-up prompt composed when the delay was chosen (0.26.0). */
  follow_up_prompt?: FollowUpPrompt;
  ended_at?: string;
  ended_by?: string;
  /** rehydrated or released by end_delayed_resolution; resolved when the step is completed. */
  outcome?: 'rehydrated' | 'released' | 'resolved';
  end_note?: string;
}

export interface ActionStep {
  id: string;
  title: string;
  description?: string;
  completed: boolean;
  direction?: DirectionName;
  due_date?: string;
  /** Fields the MCP's structural tension tools write on a step. */
  status?: ActionStepStatus;
  progress?: number;
  current_reality?: string;
  sub_chart_id?: string;
  completed_at?: string;
  ceremonies_honored?: string[];
  relations_honored?: string[];
  /** The current delay, open or ended. */
  delayed_resolution?: DelayedResolution;
  /** Earlier delays, oldest first. Nothing is overwritten. */
  delayed_resolution_history?: DelayedResolution[];
}

// ── Direction Response (from MCP tools) ─────────────────────────────────────

export interface DirectionResponse {
  direction: string;
  stage: string;
  ceremony_guidance: CeremonyGuidance;
  relational_obligations: RelationalObligation[];
  suggested_practices: unknown[];
  accountability_checkpoint?: unknown;
  relational_accountability_summary?: unknown;
}

// ── RSIS Thematic Suns ──────────────────────────────────────────────────────

export type SunName =
  | 'NovelEmergence'
  | 'CreativeActualization'
  | 'WovenMeaning'
  | 'FirstCause'
  | 'EmbodiedPractice'
  | 'SustainedPresence';

// ── RSIS Ceremony Phases (Ceremonial Inquiry Ecosystem cadence) ─────────────

export type CeremonyPhase = 'opening' | 'council' | 'integration' | 'closure';

// ── RSIS Governance ─────────────────────────────────────────────────────────

export type GovernanceAccess = 'open' | 'ceremony_required' | 'restricted' | 'sacred';

export type PersonRole = 'steward' | 'contributor' | 'elder' | 'firekeeper';

export type RSISRelationType =
  | 'STEWARDS'
  | 'BORN_FROM'
  | 'SERVES'
  | 'GIVES_BACK_TO'
  | 'ALIGNED_WITH'
  | 'KINSHIP_OF';

export interface GovernanceProtectedPath {
  path: string;
  authority: string[];
  access: GovernanceAccess;
  description?: string;
}

export interface GovernanceConfig {
  protected_paths?: GovernanceProtectedPath[];
  ceremony_required_changes?: string[];
  index_exclusions?: string[];
}

export interface RSISConfig {
  enabled: boolean;
  charts?: string[];
  kinship_paths?: string[];
  ceremony?: {
    current_cycle?: string;
    host_sun?: SunName;
    phase?: CeremonyPhase;
  };
  directions?: {
    auto_classify_commits?: boolean;
    heuristics?: 'default' | string;
  };
  governance?: GovernanceConfig;
}

// ── RSIS Kinship Hub ────────────────────────────────────────────────────────

export interface KinshipHubInfo {
  path: string;
  identity: string;
  lineage: string;
  humanAccountabilities: string[];
  moreThanHumanAccountabilities: string[];
  boundaries: string[];
}

export interface KinshipRelation {
  from: string;
  to: string;
  type: string;
}

// ── RSIS Reciprocity ────────────────────────────────────────────────────────

export interface ReciprocityFlow {
  from: string;
  to: string;
  type: string;
  count: number;
}

export interface ReciprocityBalance {
  entity: string;
  giving: number;
  receiving: number;
}

// ── RSIS Ceremony Lineage ───────────────────────────────────────────────────

export interface CeremonyLineageEntry {
  ceremonyId: string;
  ceremonyName: string;
  sun: string;
  cycle: string;
  phase: CeremonyPhase;
  stewards: string[];
}

// ── RSIS Direction Classification ───────────────────────────────────────────

export interface DirectionDetail {
  name: string;
  direction: DirectionName;
  reason: string;
}

export interface DirectionDistribution {
  east: number;
  south: number;
  west: number;
  north: number;
}

export interface DirectionInfo {
  name: DirectionName;
  emoji: string;
  focus: string;
  guidance: string;
}

// ── RSIS Medicine Wheel View (for UI) ───────────────────────────────────────

export interface MedicineWheelView {
  suns: Array<{ name: SunName; inquiryCount: number }>;
  directions: Record<DirectionName, { count: number; recent: string[] }>;
  reciprocity: {
    flows: ReciprocityFlow[];
    balance: ReciprocityBalance[];
  };
  kinship: {
    hubs: KinshipHubInfo[];
    relations: KinshipRelation[];
  };
}

// ── Epistemic Source Dimensions ──────────────────────────────────────────────

/**
 * The relational origin dimension of knowledge.
 * Canonical definition — re-exported by importance-unit.
 * - `land` — place-grounded, embodied knowing
 * - `dream` — liminal, spirit-state knowing
 * - `code` — technical, implementation knowing
 * - `vision` — intentional, architectural knowing
 */
export type EpistemicSource = 'land' | 'dream' | 'code' | 'vision';

// ── Axiological Pillars ─────────────────────────────────────────────────────

/**
 * Wilson's four elements of a research paradigm (ontology, epistemology,
 * methodology, axiology), drawn as a circle, each informing the others
 * (Research Is Ceremony, 2008, ch. 4; p. 108).
 * Every piece of knowledge addresses at least one pillar.
 */
export type AxiologicalPillar = 'ontology' | 'epistemology' | 'methodology' | 'axiology';

// ── Specialized Relation Subtypes ───────────────────────────────────────────

/**
 * A relation grounded in place — rivers, forests, land forms.
 * Land teaches through embodied presence and seasonal rhythms.
 */
export interface LandRelation extends Relation {
  relationship_type: 'land-kinship' | 'land-teaching' | 'land-stewardship';
  /** The specific place or land feature this relation connects to */
  place?: string;
  /** Seasonal context of the relation */
  season?: string;
}

/**
 * A relation with ancestors — those who came before.
 * Ancestor relations carry intergenerational obligations.
 */
export interface AncestorRelation extends Relation {
  relationship_type: 'ancestor-teaching' | 'ancestor-obligation' | 'ancestor-lineage';
  /** Name or identifier of the ancestor(s) */
  ancestor?: string;
  /** The lineage or tradition this relation belongs to */
  lineage?: string;
}

/**
 * A relation with future generations — those yet to come.
 * Future relations carry forward-looking responsibility.
 */
export interface FutureRelation extends Relation {
  relationship_type: 'future-obligation' | 'future-gift' | 'future-teaching';
  /** Number of generations this relation looks forward */
  generationsForward?: number;
}

/**
 * A relation with cosmic or spirit entities.
 * Cosmic relations honor the more-than-human world.
 */
export interface CosmicRelation extends Relation {
  relationship_type: 'cosmic-kinship' | 'spirit-teaching' | 'cosmic-reciprocity';
  /** The cosmic or spirit entity this relation connects to */
  entity?: string;
}

// ── Production Relation Subtype (film & media as knowledge practice) ──────────
// Additive support for agent-supported film production. Film entities are NOT
// new NodeTypes — they ride on existing `knowledge` nodes carrying a
// `metadata.kind: ProductionEntityKind` discriminator, connected by
// ProductionRelation edges. This mirrors LandRelation/AncestorRelation and
// leaves the NodeType / CeremonyType unions (and their Zod schemas) untouched.

/** Discriminator for film/production entities riding on `knowledge` nodes. */
export type ProductionEntityKind =
  | 'shot'
  | 'rush'
  | 'sequence'
  | 'scene'
  | 'recording'
  | 'collaborator'
  | 'edit-brief'
  | 'media-plan';

/**
 * A relation grounded in film/media production. Knowledge emerges through
 * witnessed relationship (Wilson; Renaud) rather than extractive capture —
 * `witnessed-by` records the participant that witnessed a rush, not merely a
 * source that owns it.
 */
export interface ProductionRelation extends Relation {
  relationship_type:
    | 'shot-of'
    | 'rush-of'
    | 'sequence-of'
    | 'witnessed-by'
    | 'directed-by'
    | 'sounds-in'
    | 'holds-plan' // notebook → media plan
    | 'seeded-from'; // media plan → the plan it was started from
  /** The production session / episode this relation belongs to. */
  production_id?: string;
  /** Timecode or transcript offset anchoring this relation. */
  timecode?: string;
}

// ── Infrastructure Entity Kinds (hosts, tenants, services) ───────────────────
// The same additive move as ProductionEntityKind above, and for the same reason:
// a machine, a unix account and a systemd unit are already beings this ontology
// can hold — `land`, `human`, `knowledge`. They are NOT new NodeTypes. They ride
// existing nodes carrying a `metadata.kind: InfraEntityKind` discriminator, and
// their machine specifics live in the typed facets of `@medicine-wheel/infra`,
// keyed by node id. The NodeType union stays closed at eight (six foundational
// kinds plus circle and agent).

/** Discriminator for infrastructure entities riding on existing nodes. */
export type InfraEntityKind = 'host' | 'tenant' | 'service';

/**
 * Which closed `NodeType` each infrastructure kind rides, and which direction it
 * serves.
 *
 * The directions are not decoration. A service is **west** — the thing that
 * executes. A tenant is **south** — an account is a being whose readiness is a
 * precondition. A host carries no direction of its own: it is the ground the
 * others stand on, and giving the land a direction would put the wheel inside
 * one of its own quadrants.
 */
export const INFRA_ENTITY_BINDING = {
  host: { nodeType: 'land', direction: undefined },
  tenant: { nodeType: 'human', direction: 'south' },
  service: { nodeType: 'knowledge', direction: 'west' },
} as const satisfies Record<
  InfraEntityKind,
  { nodeType: NodeType; direction: DirectionName | undefined }
>;

/** `'host' | 'tenant' | 'service'` — the registered infrastructure kinds. */
export const INFRA_ENTITY_KINDS: readonly InfraEntityKind[] = ['host', 'tenant', 'service'];

// ── Academic Entity Kinds (faculty, research fields, programs, institutions) ─
// The same additive move as ProductionEntityKind and InfraEntityKind above, and
// for the same reason: a faculty member, a research field, a graduate program
// and an institution are already beings this ontology can hold — `human`,
// `knowledge`, `land`. They are NOT new NodeTypes. They ride existing nodes
// carrying a `metadata.kind: AcademicEntityKind` discriminator. Born in ep332
// from the Renaud relation (ep067) the same way ProductionRelation was born in
// ep068: outreach to a department is a greeting between kin, and the wheel
// holds the relation before any letter travels.

/** Discriminator for academic entities riding on existing nodes. */
export type AcademicEntityKind = 'faculty' | 'research-field' | 'program' | 'institution';

/**
 * Which closed `NodeType` each academic kind rides, and which direction it
 * serves. A faculty member is **south** — protocol and consent, a relation
 * being established before any action. A research field is **east** — a mode
 * of inquiry, the door a work is seen through. A program is **south** — the
 * structure consent-based entry moves through (application, supervision). An
 * institution carries no direction of its own: like a host, it is the ground
 * the others stand on.
 */
export const ACADEMIC_ENTITY_BINDING = {
  faculty: { nodeType: 'human', direction: 'south' },
  'research-field': { nodeType: 'knowledge', direction: 'east' },
  program: { nodeType: 'knowledge', direction: 'south' },
  institution: { nodeType: 'land', direction: undefined },
} as const satisfies Record<
  AcademicEntityKind,
  { nodeType: NodeType; direction: DirectionName | undefined }
>;

/** The registered academic kinds. */
export const ACADEMIC_ENTITY_KINDS: readonly AcademicEntityKind[] = [
  'faculty',
  'research-field',
  'program',
  'institution',
];

/**
 * Appointment status of a faculty member. `unverified` is a first-class value,
 * not an absence: a claim the evidence does not yet earn keeps the weaker word.
 * The supervisor requirement (the principal supervisor must be a full-time
 * member of the department — Renaud, ep067) is checkable only against this.
 */
export type AcademicAppointment =
  | 'full-time'
  | 'part-time'
  | 'tenure-track'
  | 'tenured'
  | 'affiliated'
  | 'emeritus'
  | 'unverified';

/**
 * A relation grounded in academic kinship. `field-aligns-with` records that a
 * research field and a work recognize each other; an alignment claim carries
 * its `grounding` — the vessel, roster or issue where it was measured — so the
 * edge can be challenged at its source rather than argued from memory.
 */
export interface AcademicRelation extends Relation {
  relationship_type:
    | 'researches-in' // faculty → research-field
    | 'appointed-at' // faculty → institution (carries `appointment`)
    | 'supervises-in' // faculty → program
    | 'field-aligns-with' // research-field ↔ episode / work
    | 'profiled-in' // faculty → the vessel or episode that profiled them
    | 'corresponds-with'; // human ↔ human — the living relation
  /** Where the claim was measured — a vessel path, a roster, or owner/repo#n. */
  grounding?: string;
  /** Appointment status, when the relation is `appointed-at`. */
  appointment?: AcademicAppointment;
}

// ── Developer Entity Kinds (repositories, features, capabilities) ───────────
// The same additive move as InfraEntityKind and AcademicEntityKind above. A
// repository, a feature observed in it and a capability the platform offers
// are already beings this ontology can hold — `knowledge`. They are NOT new
// NodeTypes. They ride `knowledge` nodes carrying a
// `metadata.kind: DeveloperEntityKind` discriminator, and their specifics live
// in the typed facets of `@medicine-wheel/capabilities` and
// `@medicine-wheel/developer-repository-mapping`, keyed by node id. Whoever
// holds a repository is already a being too: a `human` node, or an `agent`
// node for a companion's account.

/** Discriminator for developer entities riding on `knowledge` nodes. */
export type DeveloperEntityKind = 'repository' | 'feature' | 'capability';

/**
 * Which closed `NodeType` each developer kind rides, and which direction it
 * serves. A capability is **west** — what executes and is offered — for the
 * reason a service is. A repository carries no direction of its own: like a
 * host, it is the ground its features stand on. A feature carries none yet:
 * whether an observed feature is a vision, a growth or an act is not settled
 * here, and giving it one is an ontology revision with its own issue.
 */
export const DEVELOPER_ENTITY_BINDING = {
  repository: { nodeType: 'knowledge', direction: undefined },
  feature: { nodeType: 'knowledge', direction: undefined },
  capability: { nodeType: 'knowledge', direction: 'west' },
} as const satisfies Record<
  DeveloperEntityKind,
  { nodeType: NodeType; direction: DirectionName | undefined }
>;

/** The registered developer kinds. */
export const DEVELOPER_ENTITY_KINDS: readonly DeveloperEntityKind[] = [
  'repository',
  'feature',
  'capability',
];

/**
 * A relation between repositories, the features observed in them and the
 * capabilities they offer. The first five names are governed kinship edges
 * (the developer edges of `KINSHIP_EDGE_TYPES`), so a fork between two
 * repositories reads with the same grammar as any other kinship. A
 * repository's research fields reuse `field-aligns-with` from
 * {@link AcademicRelation}.
 */
export interface DeveloperRelation extends Relation {
  relationship_type:
    | 'forked-from' // repository → the repository it was copied from
    | 'grew-into' // prototype repository → the implementation that continued it
    | 'provides' // repository or service → capability
    | 'realizes' // feature → capability
    | 'consumes' // repository → repository whose package, API or schema it depends on
    | 'field-aligns-with'; // repository ↔ research-field
  /** Where the claim was observed — a commit, a file path, a package.json, owner/repo#n. */
  grounding?: string;
}

// ── Design entity kinds (systems and the drawings they hold) ─────────────────

/** Design documents carried by knowledge nodes as `metadata.kind`. */
export type DesignEntityKind = 'system' | 'diagram';

/** Design documents leave direction for a knowledge holder to name (#151). */
export const DESIGN_ENTITY_BINDING = {
  system: { nodeType: 'knowledge', direction: undefined },
  diagram: { nodeType: 'knowledge', direction: undefined },
} as const satisfies Record<
  DesignEntityKind,
  { nodeType: NodeType; direction: DirectionName | undefined }
>;

export const DESIGN_ENTITY_KINDS: readonly DesignEntityKind[] = ['system', 'diagram'];

export type DesignRelationType =
  | 'member-of' // diagram → system listing its source
  | 'drawn-by'; // capability → system drawing it

/** Relations between the source documents and the knowledge they describe. */
export interface DesignRelation extends Relation {
  relationship_type: DesignRelationType;
}

// ── MCP Tool/Resource/Prompt types ──────────────────────────────────────────

export interface MWTool {
  name: string;
  description: string;
  inputSchema: unknown;
  handler: (args: unknown) => Promise<unknown>;
}

export interface MWResource {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
  content: unknown;
}

export interface MWPrompt {
  name: string;
  description: string;
  arguments?: unknown[];
  handler: (args: unknown) => Promise<unknown>;
}
