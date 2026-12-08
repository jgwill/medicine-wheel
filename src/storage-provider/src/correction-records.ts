/**
 * Correction numbering, filters and ordering shared by every provider
 * (jgwill/medicine-wheel#200). The record is ontology-core's `Correction`. A
 * record's corrections are numbered in the order they are written:
 * `<kind>:<target_id>/c1`, `/c2`, and so on.
 */

import { correctionId, correctionNumber, orderCorrections } from '@medicine-wheel/ontology-core';
import type {
  CorrectionFilters,
  CorrectionRecord,
  NewCorrectionRecord,
  StorageProvider,
} from './interface.js';
import { CorrectionExistsError, CorrectionsUnavailableError } from './interface.js';

export function matchesCorrectionFilters(record: CorrectionRecord, filters: CorrectionFilters): boolean {
  if (filters.kind !== undefined && record.kind !== filters.kind) return false;
  if (filters.target_id !== undefined && record.target_id !== filters.target_id) return false;
  if (filters.by !== undefined && record.by !== filters.by) return false;
  if (filters.action !== undefined && record.action !== filters.action) return false;
  return true;
}

/** Filters, then orders oldest first, and by number within a record. */
export function filterAndOrderCorrections(
  records: readonly CorrectionRecord[],
  filters: CorrectionFilters = {},
): CorrectionRecord[] {
  return orderCorrections(records.filter((record) => matchesCorrectionFilters(record, filters)));
}

/**
 * The record as it will be stored: numbered after the highest number already
 * written for its target when it has no id. Throws CorrectionExistsError when
 * its id is among `existing`.
 */
export function numberCorrection(
  record: NewCorrectionRecord,
  existing: readonly CorrectionRecord[],
): CorrectionRecord {
  if (record.id) {
    if (existing.some((candidate) => candidate.id === record.id)) throw new CorrectionExistsError(record.id);
    return { ...record, id: record.id };
  }
  let highest = 0;
  for (const candidate of existing) {
    if (candidate.kind === record.kind && candidate.target_id === record.target_id) {
      highest = Math.max(highest, correctionNumber(candidate.id));
    }
  }
  return { ...record, id: correctionId(record.kind, record.target_id, highest + 1) };
}

/** The correction operations of a provider. */
export interface CorrectionStore {
  append(record: NewCorrectionRecord): Promise<CorrectionRecord>;
  list(filters?: CorrectionFilters): Promise<CorrectionRecord[]>;
}

/** A provider's correction operations, or CorrectionsUnavailableError naming the provider when it has none. */
export function correctionStore(store: StorageProvider): CorrectionStore {
  const { appendCorrection, listCorrections } = store;
  if (!appendCorrection || !listCorrections) {
    throw new CorrectionsUnavailableError(store.name, 'it does not implement appendCorrection and listCorrections');
  }
  return {
    append: (record) => appendCorrection.call(store, record),
    list: (filters) => listCorrections.call(store, filters),
  };
}
