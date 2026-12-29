/**
 * Medicine Wheel Storage Provider
 * 
 * Abstract storage layer supporting multiple backends:
 * - JSONL - Current default/local backend
 * - Neon (Postgres) - First production backend path
 * - Redis (Upstash) - Coming soon
 * 
 * @example
 * ```ts
 * import { createProvider } from '@medicine-wheel/storage-provider';
 * 
 * const store = await createProvider(); // Defaults to JSONL unless MW_STORAGE_PROVIDER explicitly selects another backend
 * await store.createNode({ id: 'elder-1', type: 'human', ... });
 * const node = await store.getNode('elder-1');
 * ```
 */

// Interface & Types
export type {
  StorageProvider,
  RelationalNode,
  RelationalEdge,
  CeremonyLog,
  WeaveRecord,
  WeaveSyncState,
  InquiryWeaveFilters,
  PlanPerspectiveRecord,
  PlanPerspectiveEpisode,
  PlanPerspectiveFilters,
  CeremonialPhase,
  DiaryEntryType,
  DiaryEntryLocation,
  DiaryEntryMetadata,
  DiaryEntryRecord,
  DiaryEntryFilters,
  CeremonyEventKind,
  CeremonyEventParticipant,
  CeremonyEventRecord,
  CeremonyEventFilters,
  CaptureKind,
  CaptureOrigin,
  CaptureRecord,
  CaptureFilters,
  ProviderType,
  NodePatch,
  EdgePatch,
  ParticipationRecord,
  NewParticipationRecord,
  ParticipationFilters,
  CorrectionRecord,
  NewCorrectionRecord,
  CorrectionFilters,
  MarkEntryRecord,
  NewMarkEntryRecord,
  MarkEntryFilters,
} from './interface.js';

// Capture vocabulary as values — checkable from plain JavaScript
export { CAPTURE_KINDS, CAPTURE_ORIGINS } from './interface.js';

// Typed errors (thrown by update/delete operations)
export {
  NodeNotFoundError,
  EdgeNotFoundError,
  NodeHasRelationsError,
  ParticipationExistsError,
  ParticipationsUnavailableError,
  CorrectionExistsError,
  CorrectionsUnavailableError,
  MarkNotFoundError,
  MarksUnavailableError,
} from './interface.js';

// Participation numbering, filters and ordering (shared across providers), and
// the operations of a provider, or an error naming why it has none (0.28.0, #198)
export {
  matchesParticipationFilters,
  filterAndOrderParticipations,
  numberParticipation,
  participationStore,
} from './participation-records.js';
export type { ParticipationStore, ReadParticipation, ParticipationReadOptions } from './participation-records.js';

// Correction numbering, filters and ordering, and the operations of a provider (#200)
export {
  matchesCorrectionFilters,
  filterAndOrderCorrections,
  numberCorrection,
  correctionStore,
} from './correction-records.js';
export type { CorrectionStore } from './correction-records.js';

// Mark entries: numbering, filters, and the mark operations of a provider (#218)
export { matchesMarkEntryFilters, numberMarkEntry, markStore } from './mark-records.js';
export type { MarkStore } from './mark-records.js';

// Plan Perspective merge/filter semantics (shared across providers)
export {
  mergePlanPerspectiveRecords,
  unionPlanPerspectiveEpisodes,
  matchesPlanPerspectiveFilters,
} from './plan-perspectives.js';

// Inquiry Weave filter semantics (shared across providers)
export {
  matchesInquiryWeaveFilters,
  filterInquiryWeaves,
} from './inquiry-weaves.js';

// Ceremonial Diary filter/ordering semantics (shared across providers)
export {
  matchesDiaryEntryFilters,
  filterAndOrderDiaryEntries,
} from './diary-records.js';

// Ceremony Event filter semantics (shared across providers)
export { matchesCeremonyEventFilters } from './ceremony-events.js';

// Capture id/filter/merge semantics (shared across providers)
export {
  captureRecordId,
  matchesCaptureFilters,
  filterAndOrderCaptures,
  mergeCaptureRecords,
} from './capture-records.js';

// Factory
export { createProvider, detectProvider } from './factory.js';

// Providers (for direct instantiation)
export { JsonlProvider } from './jsonl.js';
export { NeonProvider } from './neon.js';
