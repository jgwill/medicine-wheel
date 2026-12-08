/**
 * Participation numbering, filters and ordering shared by every provider
 * (0.28.0, jgwill/medicine-wheel#198). The record is ontology-core's
 * `Participation`. A ceremony's participations are numbered in the order they
 * are written: `<ceremony_id>/p1`, `/p2`, and so on.
 */

import { foldCorrections, parseParticipationId, participationId } from '@medicine-wheel/ontology-core';
import type { CorrectionSummary } from '@medicine-wheel/ontology-core';
import type {
  CorrectionRecord,
  NewParticipationRecord,
  ParticipationFilters,
  ParticipationRecord,
  StorageProvider,
} from './interface.js';
import { ParticipationExistsError, ParticipationsUnavailableError } from './interface.js';

export function matchesParticipationFilters(
  record: ParticipationRecord,
  filters: ParticipationFilters,
): boolean {
  if (filters.id !== undefined && record.id !== filters.id) return false;
  if (filters.ceremony_id !== undefined && record.ceremony_id !== filters.ceremony_id) return false;
  if (filters.session_id !== undefined && record.session?.session_id !== filters.session_id) return false;
  return true;
}

/** Filters, then orders oldest joined first, and by number within a ceremony. */
export function filterAndOrderParticipations(
  records: readonly ParticipationRecord[],
  filters: ParticipationFilters = {},
): ParticipationRecord[] {
  return records
    .filter((record) => matchesParticipationFilters(record, filters))
    .sort((left, right) => {
      const byTime = Date.parse(left.joined_at) - Date.parse(right.joined_at);
      if (Number.isFinite(byTime) && byTime !== 0) return byTime;
      return (parseParticipationId(left.id)?.n ?? 0) - (parseParticipationId(right.id)?.n ?? 0);
    });
}

/**
 * The record as it will be stored: numbered after the highest number already
 * written in its ceremony when it has no id. Throws ParticipationExistsError
 * when its id is among `existing`.
 */
export function numberParticipation(
  record: NewParticipationRecord,
  existing: readonly ParticipationRecord[],
): ParticipationRecord {
  if (record.id) {
    if (existing.some((candidate) => candidate.id === record.id)) throw new ParticipationExistsError(record.id);
    return { ...record, id: record.id };
  }
  let highest = 0;
  for (const candidate of existing) {
    const parsed = parseParticipationId(candidate.id);
    if (parsed && parsed.ceremony_id === record.ceremony_id && parsed.n > highest) highest = parsed.n;
  }
  return { ...record, id: participationId(record.ceremony_id, highest + 1) };
}

/** A participation as a reader sees it: corrected, with what corrected it (#200). */
export type ReadParticipation = ParticipationRecord & { correction?: CorrectionSummary };

export interface ParticipationReadOptions {
  /** Keep retracted participations in the list, marked `correction.retracted`. */
  include_retracted?: boolean;
}

/** The participation operations of a provider. */
export interface ParticipationStore {
  append(record: NewParticipationRecord): Promise<ParticipationRecord>;
  /** As corrected. A retracted participation is returned too, marked `correction.retracted`, so a link to it resolves. */
  get(id: string): Promise<ReadParticipation | null>;
  /** As corrected, oldest first. Retracted participations are left out unless `include_retracted`. */
  list(filters?: ParticipationFilters, options?: ParticipationReadOptions): Promise<ReadParticipation[]>;
  /** The line as it was written, before any correction. */
  stored(id: string): Promise<ParticipationRecord | null>;
}

/**
 * A provider's participation operations, or ParticipationsUnavailableError
 * naming the provider when it does not implement them.
 *
 * The store never rewrites a participation. Its corrections (#200) are kept
 * beside it and folded over it here, on every read, so every reader gets the
 * corrected record. A provider without corrections reads the lines as written.
 */
export function participationStore(store: StorageProvider): ParticipationStore {
  const { appendParticipation, getParticipation, listParticipations, listCorrections } = store;
  if (!appendParticipation || !getParticipation || !listParticipations) {
    throw new ParticipationsUnavailableError(
      store.name,
      'it does not implement appendParticipation, getParticipation and listParticipations',
    );
  }

  async function fold(
    records: ParticipationRecord[],
    targetId?: string,
  ): Promise<Array<{ record: ReadParticipation; retracted: boolean }>> {
    if (!listCorrections || records.length === 0) return records.map((record) => ({ record, retracted: false }));
    const corrections = await listCorrections.call(store, { kind: 'participation', ...(targetId ? { target_id: targetId } : {}) });
    const byTarget = new Map<string, CorrectionRecord[]>();
    for (const correction of corrections) {
      byTarget.set(correction.target_id, [...(byTarget.get(correction.target_id) ?? []), correction]);
    }
    return records.map((stored) => {
      const folded = foldCorrections(stored as unknown as Record<string, unknown>, byTarget.get(stored.id) ?? []);
      const record = folded.record as unknown as ParticipationRecord;
      return { record: folded.summary ? { ...record, correction: folded.summary } : record, retracted: folded.retracted };
    });
  }

  return {
    append: (record) => appendParticipation.call(store, record),
    get: async (id) => {
      const stored = await getParticipation.call(store, id);
      return stored ? (await fold([stored], id))[0].record : null;
    },
    list: async (filters = {}, options = {}) => {
      const folded = await fold(await listParticipations.call(store, filters));
      const kept = folded.filter((entry) => options.include_retracted || !entry.retracted).map((entry) => entry.record);
      return filterAndOrderParticipations(kept, filters) as ReadParticipation[];
    },
    stored: (id) => getParticipation.call(store, id),
  };
}
