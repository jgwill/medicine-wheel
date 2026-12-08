/**
 * Participation numbering, filters and ordering shared by every provider
 * (0.28.0, jgwill/medicine-wheel#198). The record is ontology-core's
 * `Participation`. A ceremony's participations are numbered in the order they
 * are written: `<ceremony_id>/p1`, `/p2`, and so on.
 */

import { parseParticipationId, participationId } from '@medicine-wheel/ontology-core';
import type {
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

/** The participation operations of a provider. */
export interface ParticipationStore {
  append(record: NewParticipationRecord): Promise<ParticipationRecord>;
  get(id: string): Promise<ParticipationRecord | null>;
  list(filters?: ParticipationFilters): Promise<ParticipationRecord[]>;
}

/**
 * A provider's participation operations, or ParticipationsUnavailableError
 * naming the provider when it does not implement them.
 */
export function participationStore(store: StorageProvider): ParticipationStore {
  const { appendParticipation, getParticipation, listParticipations } = store;
  if (!appendParticipation || !getParticipation || !listParticipations) {
    throw new ParticipationsUnavailableError(
      store.name,
      'it does not implement appendParticipation, getParticipation and listParticipations',
    );
  }
  return {
    append: (record) => appendParticipation.call(store, record),
    get: (id) => getParticipation.call(store, id),
    list: (filters) => listParticipations.call(store, filters),
  };
}
