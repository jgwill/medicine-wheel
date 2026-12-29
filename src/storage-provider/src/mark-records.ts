/**
 * Mark entries: numbering, filters and the mark operations of a provider
 * (jgwill/medicine-wheel#218). The record is ontology-core's `MarkEntry`, kept
 * append-only and numbered in the order it is written: `<mark id>/e1`, `/e2`.
 * A reader gets the thread (`Mark`), folded from the entries on every read.
 */

import { foldMark, foldMarks, markEntryId, markEntryNumber, newMarkId } from '@medicine-wheel/ontology-core';
import type { Mark, MarkRequest } from '@medicine-wheel/ontology-core';
import type { MarkEntryFilters, MarkEntryRecord, NewMarkEntryRecord, StorageProvider } from './interface.js';
import { MarkNotFoundError, MarksUnavailableError } from './interface.js';

export function matchesMarkEntryFilters(record: MarkEntryRecord, filters: MarkEntryFilters): boolean {
  return filters.mark_id === undefined || record.mark_id === filters.mark_id;
}

/** The entry as it will be stored: numbered after the highest number already written in its mark. */
export function numberMarkEntry(record: NewMarkEntryRecord, existing: readonly MarkEntryRecord[]): MarkEntryRecord {
  let highest = 0;
  for (const candidate of existing) {
    if (candidate.mark_id === record.mark_id) highest = Math.max(highest, markEntryNumber(candidate.id));
  }
  return { id: markEntryId(record.mark_id, highest + 1), ...record };
}

/** The mark operations of a provider. */
export interface MarkStore {
  /** Writes one entry and returns the thread as it reads after it. Throws MarkNotFoundError when the mark it names is not there. */
  write(request: MarkRequest, now?: string): Promise<Mark>;
  get(id: string): Promise<Mark | null>;
  /** Oldest first. */
  list(): Promise<Mark[]>;
}

/** A provider's mark operations, or MarksUnavailableError naming the provider when it has none. */
export function markStore(store: StorageProvider): MarkStore {
  const { appendMarkEntry, listMarkEntries } = store;
  if (!appendMarkEntry || !listMarkEntries) {
    throw new MarksUnavailableError(store.name, 'it does not implement appendMarkEntry and listMarkEntries');
  }
  const get = async (id: string): Promise<Mark | null> => foldMark(await listMarkEntries.call(store, { mark_id: id }));
  return {
    get,
    list: async () => foldMarks(await listMarkEntries.call(store)),
    async write(request, now = new Date().toISOString()) {
      const at = request.at ?? now;
      if (request.act === 'mark') {
        const { act, author, text, kind, elements, region, level } = request;
        const mark_id = newMarkId();
        await appendMarkEntry.call(store, {
          mark_id,
          act,
          author,
          at,
          text,
          kind,
          ...(elements?.length ? { elements } : {}),
          ...(region ? { region } : {}),
          ...(level ? { level } : {}),
        });
        return (await get(mark_id))!;
      }
      if (!(await get(request.mark_id))) throw new MarkNotFoundError(request.mark_id);
      await appendMarkEntry.call(store, {
        mark_id: request.mark_id,
        act: request.act,
        author: request.author,
        at,
        ...(request.act === 'reply' ? { text: request.text } : {}),
      });
      return (await get(request.mark_id))!;
    },
  };
}
