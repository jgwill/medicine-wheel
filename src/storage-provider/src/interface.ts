/**
 * Storage Provider Interface
 * 
 * Abstract interface for Medicine Wheel data persistence.
 * Implementations: JsonlProvider (local/default), NeonProvider (Postgres), RedisProvider (future)
 */

import type { MemoryConversation, MemoryConversationFilters, MemoryConversationPatch, MemoryConversationTurn } from '@medicine-wheel/memory';
import type {
  DirectionName,
  NodeType,
  CeremonyType,
  RelationalNode as OntologyRelationalNode,
  RelationalEdge as OntologyRelationalEdge,
  RelationContext,
  CeremonyLog as OntologyCeremonyLog,
  Participation,
  Correction,
  CorrectableKind,
  CorrectionAction,
  MarkEntry,
  MediaMention,
} from '@medicine-wheel/ontology-core';

// ── Domain Types ──

export interface RelationalNode extends OntologyRelationalNode {
  description?: string;
}

export interface RelationalEdge extends Omit<OntologyRelationalEdge, 'id'> {
  id?: string;
  last_ceremony?: string;
}

export type CeremonyLog = OntologyCeremonyLog;

/** Partial update for a node. `direction: null` releases the node from its direction. */
export interface NodePatch {
  name?: string;
  type?: NodeType;
  description?: string;
  direction?: DirectionName | null;
  metadata?: Record<string, unknown>;
}

/**
 * Partial update for an edge. The edge is identified by from_id + to_id, and
 * by its `kinship_type` when it carries one; a patch never changes that name.
 */
export interface EdgePatch {
  relationship_type?: string;
  strength?: number;
  ceremony_honored?: boolean;
  obligations?: string[];
  description?: string;
  /** Replaces the relation's whole context. */
  context?: RelationContext;
}

// ── Typed Errors ──
// Providers throw these so API layers can answer with honest status codes.

export class NodeNotFoundError extends Error {
  readonly code = 'NODE_NOT_FOUND';
  constructor(readonly nodeId: string) {
    super(`Node not found: ${nodeId}`);
    this.name = 'NodeNotFoundError';
  }
}

export class EdgeNotFoundError extends Error {
  readonly code = 'EDGE_NOT_FOUND';
  constructor(readonly fromId: string, readonly toId: string, readonly kinshipType?: string) {
    super(`Relation not found between ${fromId} and ${toId}${kinshipType ? ` (${kinshipType})` : ''}`);
    this.name = 'EdgeNotFoundError';
  }
}

/**
 * Deleting a node with living relations is refused: relational accountability
 * means severing each relation consciously before releasing the node.
 */
export class NodeHasRelationsError extends Error {
  readonly code = 'NODE_HAS_RELATIONS';
  constructor(readonly nodeId: string, readonly relationCount: number) {
    super(
      `This node holds ${relationCount} relation${relationCount === 1 ? '' : 's'} — release them first`,
    );
    this.name = 'NodeHasRelationsError';
  }
}

export type WeaveSyncState =
  | 'never-synced'
  | 'in-sync'
  | 'stale'
  | 'episode-copy-diverged';

export interface WeaveRecord extends Record<string, unknown> {
  id: string;
  weave: 1;
  artefact: {
    id: string;
    path?: string;
    [key: string]: unknown;
  };
  issue: string;
  issue_url?: string;
  episode: {
    path: string;
    number: number;
    [key: string]: unknown;
  };
  last_sync: {
    state: WeaveSyncState;
    at?: string;
    tree_sha256?: string;
    file_count?: number;
    bytes_total?: number;
    [key: string]: unknown;
  };
  source: {
    package: string;
    record_path?: string;
    registered_at: string;
    updated_at: string;
    [key: string]: unknown;
  };
}

export interface InquiryWeaveFilters {
  episode_path?: string;
  episode_number?: number;
  issue?: string;
  artefact?: string;
}

export interface PlanPerspectiveEpisode {
  path: string;
  number?: number;
  [key: string]: unknown;
}

export interface PlanPerspectiveRecord extends Record<string, unknown> {
  id: string;
  perspective: 1;
  plan: {
    session_id: string;
    plan_path?: string;
    plan_filename: string;
    plan_sha256: string;
    captured_at?: string;
    [key: string]: unknown;
  };
  narrative: {
    title: string;
    body_markdown: string;
    mia_context?: string;
    [key: string]: unknown;
  };
  lineage?: {
    user_inputs_path?: string;
    input_count?: number;
    first_input_at?: string;
    last_input_at?: string;
    excerpts?: string[];
    [key: string]: unknown;
  };
  episodes: PlanPerspectiveEpisode[];
  source: {
    package?: string;
    generator?: {
      system?: string;
      agent?: string;
      model?: string;
      producer_session_id?: string;
      [key: string]: unknown;
    };
    registered_at: string;
    updated_at: string;
    [key: string]: unknown;
  };
}

export interface PlanPerspectiveFilters {
  episode_path?: string;
  session_id?: string;
  id?: string;
}

// ── Ceremonial Diary Records ──
// The diary is a participant's voice across the Five-Phase ceremonial
// methodology. These Ojibwe phase names carry meaning that has no Four-
// Directions equivalent, so they live here as their own vocabulary while the
// diary domain package owns creation, pattern detection, and markdown export.

export type CeremonialPhase =
  | 'miigwechiwendam' // Sacred Space Creation
  | 'nindokendaan' // Two-Eyed Research Gathering
  | 'ningwaab' // Knowledge Integration
  | 'nindoodam' // Creative Expression
  | 'migwech'; // Ceremonial Closing

export type DiaryEntryType =
  | 'intention'
  | 'observation'
  | 'hypothesis'
  | 'data'
  | 'synthesis'
  | 'action'
  | 'reflection'
  | 'learning';

export interface DiaryEntryLocation {
  lat: number;
  lon: number;
  name?: string;
}

export interface DiaryEntryMetadata {
  location?: DiaryEntryLocation;
  activity?: 'walking' | 'sitting' | 'coding' | 'reflecting' | string;
  weather?: string;
  emotionalTone?: string;
  /** Related stories, sessions, or other entry keys. */
  relatedKeys?: string[];
  tags?: string[];
  [key: string]: unknown;
}

export interface DiaryEntryRecord extends Record<string, unknown> {
  id: string;
  /** ISO 8601 timestamp. */
  timestamp: string;
  /** Author identity — the participant whose voice this entry carries. */
  participant: string;
  /** Which agent facilitated this entry, when applicable. */
  agent?: string;
  phase: CeremonialPhase;
  entryType: DiaryEntryType;
  /** Main diary text; supports Markdown. */
  content: string;
  metadata: DiaryEntryMetadata;
  /**
   * Optional relation into the chronicle. Medicine-wheel node-id convention is
   * `chronicle:<episode-folder-name>` (a chronicle_episode node under parent
   * `chronicle:miadi-chronicle`). Entries without a chronicle reference remain
   * fully valid — the diary can speak whether or not it writes into an episode.
   */
  chronicle?: string;
  /**
   * The participation that wrote this entry, `<ceremony_id>/p<n>` (0.30.0,
   * jgwill/medicine-wheel#202). It names a participation in the entry's
   * ceremony (`metadata.ceremony_id`).
   */
  participation_id?: string;
  /** The films, music or other files this entry speaks about, each by its address (0.35.0, jgwill/medicine-wheel#212). */
  media?: MediaMention[];
}

export interface DiaryEntryFilters {
  participant?: string;
  /** Entries written by this participation. */
  participation_id?: string;
  /** Entries whose `media` names this address (0.35.0, #212). */
  media?: string;
  phase?: CeremonialPhase;
  entryType?: DiaryEntryType;
  dateRange?: {
    start: string;
    end: string;
  };
  tags?: string[];
  limit?: number;
}

// ── Ceremony Event Records ──
// GitHub happenings witnessed ceremonially: issues, pull requests, merges,
// commits. The direction reuses the ontology-core Four Directions, bridging the
// ceremonial phase into the wheel while preserving the original phase name.

export type CeremonyEventKind = 'issue' | 'pr' | 'merge' | 'commit';

export interface CeremonyEventParticipant {
  name: string;
  role: string;
  perspective: 'indigenous' | 'western' | 'both';
}

export interface CeremonyEventRecord extends Record<string, unknown> {
  id: string;
  /** Origin of the event — currently 'github'. */
  source: string;
  kind: CeremonyEventKind;
  phase: CeremonialPhase;
  /** Four-Directions bridge derived from the ceremonial phase. */
  direction?: DirectionName;
  participants: CeremonyEventParticipant[];
  relationshipImpacts: string[];
  /** Spiral key preserved from Miadi semantics (non-Redis, deterministic). */
  spiralKey: string;
  /** ISO 8601 timestamp. */
  timestamp: string;
  repository?: string;
  /** Issue/PR number or short commit sha. */
  reference?: string | number;
  metadata?: Record<string, unknown>;
}

export interface CeremonyEventFilters {
  source?: string;
  kind?: CeremonyEventKind;
  phase?: CeremonialPhase;
  direction?: DirectionName;
  repository?: string;
}

// ── Capture Records ──
// A registry of captures: records and URIs only, never bytes. The bytes stay
// behind the capture service that made them (@miadi/capture and the gmtermux
// edge); this registry makes captures queryable for chronicle surfaces.
// Vocabulary aligns with @miadi/episodic-memory-schema's artifact axes and is
// ruled by capture-vocabulary.spec.md (§8, the registry noun ruling).

/**
 * Kinds are published as a value, not only a type — a plain-JavaScript edge
 * device cannot import a TypeScript union, so the array is the checkable
 * contract and the type derives FROM it.
 */
export const CAPTURE_KINDS = ['audio', 'video', 'midi', 'other'] as const;

export type CaptureKind = (typeof CAPTURE_KINDS)[number];

/**
 * How a capture came to exist — the axis that says what must never be lost.
 * `captured` is unrepeatable: a device, an instant, one chance. `derived` is
 * regenerable from a source still held. `authored` was written rather than
 * captured or generated. Flattening these loses the only property that
 * distinguishes an irreplaceable take from a file rebuildable on demand.
 */
export const CAPTURE_ORIGINS = ['captured', 'derived', 'authored'] as const;

export type CaptureOrigin = (typeof CAPTURE_ORIGINS)[number];

export interface CaptureRecord extends Record<string, unknown> {
  /**
   * Stable upsert key. Convention: `capture:<episode_path>:<filename>` when
   * episode-bound, `capture:<filename>` otherwise — see captureRecordId().
   */
  id: string;
  /** The file's own name, as the capture service or author named it. */
  filename: string;
  kind: CaptureKind;
  origin: CaptureOrigin;
  /**
   * Where the bytes live — a URI or path the capture service answers for.
   * The registry stores this pointer and nothing behind it.
   */
  uri: string;

  // Capture provenance — observed, not demanded. An absent field is an
  // absence, not an error, and must not be filled in with a guess.

  /** The device that made the capture, as it named itself. */
  device?: string;
  /** ISO 8601 instant the capture began. */
  started_at?: string;
  /** ISO 8601 instant the capture finished. */
  stopped_at?: string;
  /** Duration of the finished take, in seconds. */
  duration_seconds?: number;
  /** Size of the finished file in bytes — a count, never the bytes themselves. */
  bytes?: number;
  sha256?: string;
  mimetype?: string;

  // Associations into the chronicle and the composition tree.

  /** Episode directory path relative to the chronicle root. */
  episode_path?: string;
  episode_number?: number;
  /** Composition slug this capture belongs to, when known. */
  composition?: string;
  /** For derived captures: the filename or record id this one was made from. */
  source_artifact?: string;

  /** ISO 8601 registration timestamp; the first registration's stamp survives upserts. */
  registered_at: string;
  /** Free-form origin-of-registration, e.g. '@miadi/capture' or 'gmtermux'. */
  source?: string;
}

export interface CaptureFilters {
  episode_path?: string;
  episode_number?: number;
  composition?: string;
  kind?: CaptureKind;
  origin?: CaptureOrigin;
  device?: string;
  filename?: string;
}

// ── Participations (0.28.0, jgwill/medicine-wheel#198) ──
// A session's participation in a ceremony. The record and its five rules live
// in ontology-core (`Participation`). Every provider keeps the records
// append-only: a participation is never rewritten, and a move is a new record
// with origin 'moved' and `moved_from`.

export type ParticipationRecord = Participation;

/** A participation as a writer hands it to the store. The store numbers it when `id` is absent. */
export type NewParticipationRecord = Omit<Participation, 'id'> & { id?: string };

export interface ParticipationFilters {
  ceremony_id?: string;
  /** Matches `session.session_id`. */
  session_id?: string;
  id?: string;
}

/** Writing a participation whose id is already stored. The first record stays. */
export class ParticipationExistsError extends Error {
  readonly code = 'PARTICIPATION_EXISTS';
  constructor(readonly participationId: string) {
    super(
      `${participationId} is stored, and a participation is never rewritten. A move is a new participation with origin 'moved' and moved_from.`,
    );
    this.name = 'ParticipationExistsError';
  }
}

/** A provider that cannot store participations says so, and why. */
export class ParticipationsUnavailableError extends Error {
  readonly code = 'PARTICIPATIONS_UNAVAILABLE';
  constructor(readonly provider: string, readonly reason: string) {
    super(`The ${provider} provider cannot store participations: ${reason}`);
    this.name = 'ParticipationsUnavailableError';
  }
}

// ── Corrections (jgwill/medicine-wheel#200) ──
// A correction repairs a record beside it: who, when, why, and what changed.
// The record and its rules live in ontology-core (`Correction`). Every
// provider keeps corrections append-only, like participations.

export type CorrectionRecord = Correction;

/** A correction as the door hands it to the store. The store numbers it when `id` is absent. */
export type NewCorrectionRecord = Omit<Correction, 'id'> & { id?: string };

export interface CorrectionFilters {
  kind?: CorrectableKind;
  target_id?: string;
  by?: string;
  action?: CorrectionAction;
}

/** Writing a correction whose id is already stored. The first record stays. */
export class CorrectionExistsError extends Error {
  readonly code = 'CORRECTION_EXISTS';
  constructor(readonly correctionId: string) {
    super(`${correctionId} is stored, and a correction is never rewritten. A further change is a further correction.`);
    this.name = 'CorrectionExistsError';
  }
}

/** A provider that cannot store corrections says so, and why. */
export class CorrectionsUnavailableError extends Error {
  readonly code = 'CORRECTIONS_UNAVAILABLE';
  constructor(readonly provider: string, readonly reason: string) {
    super(`The ${provider} provider cannot store corrections: ${reason}`);
    this.name = 'CorrectionsUnavailableError';
  }
}

// ── Marks (jgwill/medicine-wheel#218) ──
// What a person or an agent said about a place on the wheel. The entry and how
// entries read as a thread live in ontology-core (`MarkEntry`, `foldMark`).
// Every provider keeps the entries append-only, like corrections.

export type MarkEntryRecord = MarkEntry;

/** An entry as it is handed to the store, which numbers it. */
export type NewMarkEntryRecord = Omit<MarkEntry, 'id'>;

export interface MarkEntryFilters {
  mark_id?: string;
}

/** Answering a mark that is not on this wheel. */
export class MarkNotFoundError extends Error {
  readonly code = 'MARK_NOT_FOUND';
  constructor(readonly markId: string) {
    super(`No mark ${markId} on this wheel`);
    this.name = 'MarkNotFoundError';
  }
}

/** A provider that cannot store marks says so, and why. */
export class MarksUnavailableError extends Error {
  readonly code = 'MARKS_UNAVAILABLE';
  constructor(readonly provider: string, readonly reason: string) {
    super(`The ${provider} provider cannot store marks: ${reason}`);
    this.name = 'MarksUnavailableError';
  }
}

// ── Provider Interface ──

export interface StorageProvider {
  readonly name: string;
  
  // Lifecycle
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  
  // Node Operations
  createNode(node: RelationalNode): Promise<void>;
  getNode(id: string): Promise<RelationalNode | null>;
  getNodesByType(type: NodeType): Promise<RelationalNode[]>;
  getNodesByDirection(direction: DirectionName): Promise<RelationalNode[]>;
  getAllNodes(limit?: number): Promise<RelationalNode[]>;
  /**
   * Cardinality of the whole node collection, never a page of it.
   * `getAllNodes()` answers with a page (default 100), so its length is
   * `min(actual, limit)` and cannot be used as a total. Implementations answer
   * this without materialising the collection — a line count on jsonl, a
   * `COUNT(*)` on Postgres.
   */
  countNodes(): Promise<number>;
  /** Throws NodeNotFoundError when the node does not exist. */
  updateNode(id: string, patch: NodePatch): Promise<RelationalNode>;
  /** Throws NodeNotFoundError or NodeHasRelationsError (refusal, never cascade). */
  deleteNode(id: string): Promise<void>;

  // Edge Operations
  //
  // An edge is identified by its ordered pair (from_id, to_id). An edge that
  // carries a `kinship_type` is identified by the pair and that name, so one
  // pair can hold one edge without a kinship type and one edge for each
  // governed kinship type. `kinshipType` below selects among them: left out,
  // every operation reaches the edge without a kinship type, as it always did.
  /** Writes the edge, replacing the one with the same identity. */
  createEdge(edge: RelationalEdge): Promise<void>;
  getEdge(fromId: string, toId: string, kinshipType?: string): Promise<RelationalEdge | null>;
  getAllEdges(limit?: number): Promise<RelationalEdge[]>;
  getRelatedNodes(nodeId: string, direction?: 'from' | 'to' | 'both'): Promise<string[]>;
  /** Marks every edge of the pair as honored by this ceremony, with or without a kinship type. */
  updateEdgeCeremony(fromId: string, toId: string, ceremonyId: string): Promise<void>;
  /** Throws EdgeNotFoundError when no such relation exists between the pair. */
  updateEdge(fromId: string, toId: string, patch: EdgePatch, kinshipType?: string): Promise<RelationalEdge>;
  /** Throws EdgeNotFoundError when no such relation exists between the pair. */
  deleteEdge(fromId: string, toId: string, kinshipType?: string): Promise<void>;
  
  // Ceremony Operations
  logCeremony(ceremony: CeremonyLog): Promise<void>;
  getCeremony(id: string): Promise<CeremonyLog | null>;
  getCeremoniesTimeline(limit?: number): Promise<CeremonyLog[]>;
  getCeremoniesByDirection(direction: DirectionName): Promise<CeremonyLog[]>;
  getCeremoniesByType(type: CeremonyType): Promise<CeremonyLog[]>;
  getAllCeremonies(limit?: number): Promise<CeremonyLog[]>;
  /** Cardinality of the whole ceremony collection — see `countNodes()`. */
  countCeremonies(): Promise<number>;
  /** Removes one ceremony record. The route refuses while a closing, a beat or a diary entry names it. */
  deleteCeremony(id: string): Promise<void>;

  // Inquiry Weave Operations
  registerInquiryWeave(record: WeaveRecord): Promise<void>;
  getInquiryWeave(id: string): Promise<WeaveRecord | null>;
  listInquiryWeaves(filters?: InquiryWeaveFilters): Promise<WeaveRecord[]>;

  // Plan Perspective Operations
  registerPlanPerspective(record: PlanPerspectiveRecord): Promise<PlanPerspectiveRecord>;
  getPlanPerspective(id: string): Promise<PlanPerspectiveRecord | null>;
  listPlanPerspectives(filters?: PlanPerspectiveFilters): Promise<PlanPerspectiveRecord[]>;

  // Ceremonial Diary Operations
  registerDiaryEntry(record: DiaryEntryRecord): Promise<DiaryEntryRecord>;
  getDiaryEntry(id: string): Promise<DiaryEntryRecord | null>;
  listDiaryEntries(filters?: DiaryEntryFilters): Promise<DiaryEntryRecord[]>;
  deleteDiaryEntry(id: string): Promise<void>;

  // Ceremony Event Operations (GitHub-derived ceremonies)
  registerCeremonyEvent(record: CeremonyEventRecord): Promise<CeremonyEventRecord>;
  getCeremonyEvent(id: string): Promise<CeremonyEventRecord | null>;
  listCeremonyEvents(filters?: CeremonyEventFilters): Promise<CeremonyEventRecord[]>;

  // Capture Operations (records + URIs, never bytes)
  registerCapture(record: CaptureRecord): Promise<CaptureRecord>;
  getCapture(id: string): Promise<CaptureRecord | null>;
  listCaptures(filters?: CaptureFilters): Promise<CaptureRecord[]>;

  // Memory conversations (@medicine-wheel/memory): what a person or an agent asked the
  // memory and what it answered. Kept beside the store, never projected into the memory.
  // jgwill/medicine-wheel#174
  getMemoryConversation(id: string): Promise<MemoryConversation | null>;
  createMemoryConversation(record: MemoryConversation): Promise<MemoryConversation>;
  /** Reads the stored conversation again before appending, so two replies at once both land. */
  appendMemoryConversationTurn(id: string, turn: MemoryConversationTurn): Promise<MemoryConversation>;
  updateMemoryConversation(id: string, patch: MemoryConversationPatch): Promise<MemoryConversation>;
  listMemoryConversations(filters?: MemoryConversationFilters): Promise<MemoryConversation[]>;
  deleteMemoryConversation(id: string): Promise<void>;

  // Participations (0.28.0, jgwill/medicine-wheel#198). Append-only. Optional,
  // so a provider written outside this package still compiles: `participationStore()`
  // answers for one without them with ParticipationsUnavailableError.
  /** Numbers the record when it has no id. Throws ParticipationExistsError for an id already stored. */
  appendParticipation?(record: NewParticipationRecord): Promise<ParticipationRecord>;
  getParticipation?(id: string): Promise<ParticipationRecord | null>;
  /** Oldest first. */
  listParticipations?(filters?: ParticipationFilters): Promise<ParticipationRecord[]>;

  // Corrections (jgwill/medicine-wheel#200). Append-only. Optional, as
  // participations are: `correctionStore()` answers for a provider without
  // them with CorrectionsUnavailableError.
  /** Numbers the record when it has no id. Throws CorrectionExistsError for an id already stored. */
  appendCorrection?(record: NewCorrectionRecord): Promise<CorrectionRecord>;
  /** Oldest first. */
  listCorrections?(filters?: CorrectionFilters): Promise<CorrectionRecord[]>;

  // Marks (jgwill/medicine-wheel#218). Append-only. Optional, as corrections
  // are: `markStore()` answers for a provider without them with MarksUnavailableError.
  /** Numbers the entry in its mark. */
  appendMarkEntry?(record: NewMarkEntryRecord): Promise<MarkEntryRecord>;
  /** As they were written, in no promised order: `foldMark` orders them. */
  listMarkEntries?(filters?: MarkEntryFilters): Promise<MarkEntryRecord[]>;
}

export type ProviderType = 'jsonl' | 'neon' | 'redis' | 'auto';
