/**
 * A hub's index of what its repositories provide.
 *
 * Each repository says what it provides in its own committed
 * `.miadi/capabilities.jsonl`. A hub copies those rows into `provided.jsonl`
 * so that whoever reads the hub, on GitHub or through a tool, sees what its
 * owner's repositories offer without cloning each one.
 *
 * Two rules keep the copy answerable to its sources:
 *
 * - Only a repository the hub lists is indexed. A public hub has no row for a
 *   private repository, so nothing a private repository provides is ever
 *   written into it, whatever clones are given.
 * - Only a repository that holds its own committed capability file is
 *   indexed. The hub repeats what a repository said of itself; it never
 *   writes a reading of its own in a repository's name.
 *
 * Rows of repositories that were not read this time stay as they are, so
 * indexing three clones never erases the others.
 */

import { readFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { CapabilityFacet } from '@medicine-wheel/capabilities';
import { hasErrors } from '../check';
import { MAPPING_FILES, type MappingIssue } from '../types';
import { buildCapabilityMap } from './capability-scan';
import { readMappingDir, renderProvided, writeProvided } from './fs';

export interface CapabilityIndexResult {
  /** the hub's mapping folder */
  dir: string;
  file: string;
  /** repositories read this time and written into the index */
  indexed: { repository: string; clone: string; commit: string; capabilities: number }[];
  /** clones whose repository this hub does not list: nothing of theirs is written */
  notListed: { clone: string; repository: string }[];
  /** clones of a listed repository that holds no capability file of its own: nothing is written for them */
  noFile: { clone: string; repository: string }[];
  /** clones that could not be read */
  failed: { clone: string; error: string }[];
  /** repositories already in the index and not read this time: their rows stay */
  kept: string[];
  /** every row the index holds after this reading */
  rows: CapabilityFacet[];
  text: string;
  /** the file would change (or does not exist yet) */
  differs: boolean;
  wrote: boolean;
  issues: MappingIssue[];
}

export async function indexProvidedCapabilities(
  dir: string,
  clones: readonly string[],
  options: { observedBy: string; ref?: string; now?: Date; write: boolean },
): Promise<CapabilityIndexResult> {
  const read = await readMappingDir(dir);
  if (!read.mapping || hasErrors(read.issues)) {
    throw new Error(`${dir}: rows fail to parse; fix them before indexing (mw-repomap validate)`);
  }
  // GitHub names are case-insensitive: a clone of JGWill/miadi is jgwill/Miadi's row, written as the hub spells it.
  const listed = new Map(read.mapping.repositories.map((r) => [r.nodeId.toLowerCase(), r.nodeId]));
  const map = await buildCapabilityMap(clones, { observedBy: options.observedBy, ...(options.ref ? { ref: options.ref } : {}), ...(options.now ? { now: options.now } : {}) });

  const indexed: CapabilityIndexResult['indexed'] = [];
  const notListed: CapabilityIndexResult['notListed'] = [];
  const noFile: CapabilityIndexResult['noFile'] = [];
  const failed: CapabilityIndexResult['failed'] = [];
  const issues: MappingIssue[] = [];
  const readNow = new Map<string, string>();
  for (const r of map.repositories) {
    if (r.error || !r.repository || !r.commit) {
      failed.push({ clone: r.clone, error: r.error ?? 'no repository read' });
      continue;
    }
    const spelled = listed.get(r.repository.toLowerCase());
    if (!spelled) {
      notListed.push({ clone: r.clone, repository: r.repository });
      continue;
    }
    if (r.source !== 'file') {
      noFile.push({ clone: r.clone, repository: spelled });
      continue;
    }
    if (readNow.has(spelled.toLowerCase())) {
      issues.push({ severity: 'warning', file: r.clone, message: `${spelled} was already read from another clone; this one is not indexed` });
      continue;
    }
    readNow.set(spelled.toLowerCase(), spelled);
    indexed.push({ repository: spelled, clone: r.clone, commit: r.commit, capabilities: 0 });
    issues.push(...r.issues.map((i) => ({ ...i, file: `${spelled.replace(/^repository:/, '')}:${i.file ?? ''}` })));
  }

  const fresh: CapabilityFacet[] = [];
  for (const c of map.capabilities) {
    const spelled = c.providedBy.length === 1 ? readNow.get(c.providedBy[0]!.toLowerCase()) : undefined;
    if (!spelled) continue;
    fresh.push({ ...c, providedBy: [spelled] });
    const entry = indexed.find((i) => i.repository === spelled);
    if (entry) entry.capabilities += 1;
  }
  // What the index already holds for repositories not read this time stays; a repository the hub no longer lists goes.
  const keptRows = (read.mapping.provided ?? []).filter((c) => c.providedBy.every((p) => listed.has(p.toLowerCase()) && !readNow.has(p.toLowerCase())));
  const kept = [...new Set(keptRows.flatMap((c) => c.providedBy))].sort();
  const rows = [...keptRows, ...fresh];
  const text = renderProvided(rows);
  const file = path.join(dir, MAPPING_FILES.provided);
  let current: string | undefined;
  try {
    current = await readFile(file, 'utf8');
  } catch {
    current = undefined;
  }
  const differs = current !== text;
  if (differs && options.write) await writeProvided(dir, rows);
  return { dir, file, indexed, notListed, noFile, failed, kept, rows, text, differs, wrote: differs && options.write, issues };
}
