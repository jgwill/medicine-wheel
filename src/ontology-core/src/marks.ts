/**
 * @medicine-wheel/ontology-core — Marks
 *
 * A mark is something a person or an agent said about a place on the wheel: a
 * being, a kind, a direction, or an area drawn around several. The thread stays
 * at that place, and the other side answers in it (jgwill/medicine-wheel#218).
 * Spec: rispecs/wheel-marks.spec.md.
 *
 * A mark is kept as entries, one per thing said or done, and no entry is ever
 * rewritten. This module holds the rules and no store: what an entry is, and
 * how the entries of a mark read as one thread. The thread has the shape of a
 * stateloom mark (jgwill/smcraft, Spec 83), so either surface reads the other's.
 *
 * A mark never changes the record it is about.
 */

import { z } from 'zod';

export const MARK_KINDS = ['comment', 'question', 'looks_good', 'delete'] as const;
export type MarkKind = (typeof MARK_KINDS)[number];

export const MARK_STATUSES = ['open', 'answered', 'resolved'] as const;
export type MarkStatus = (typeof MARK_STATUSES)[number];

/** `mark` begins a thread, `reply` adds to it, `resolve` closes it and `reopen` opens it again. */
export const MARK_ACTS = ['mark', 'reply', 'resolve', 'reopen'] as const;
export type MarkAct = (typeof MARK_ACTS)[number];

export const MARK_ROLES = ['person', 'agent'] as const;
export type MarkRole = (typeof MARK_ROLES)[number];

/** Who speaks, as they gave it. The wheel has no sign-in: it does not prove the name. */
export interface MarkAuthor {
  id: string;
  name: string;
  role: MarkRole;
}

/** An area of one level, in that level's coordinates. */
export interface MarkRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One thing said or done in a mark's thread, as it is stored. */
export interface MarkEntry {
  /** `${mark_id}/e${n}`: the n-th entry of that mark. */
  id: string;
  mark_id: string;
  act: MarkAct;
  author: MarkAuthor;
  at: string;
  /** `mark` and `reply` say something. */
  text?: string;
  /** The next four are the place and the kind, and belong to `mark` alone. */
  kind?: MarkKind;
  /** `being:<node id>`, `kind:<direction>/<kind>` or `direction:<name>`. */
  elements?: string[];
  region?: MarkRegion;
  /** The level it was made on, as its path joined with ` › `. Absent: the whole wheel. */
  level?: string;
}

export interface MarkReply {
  author: MarkAuthor;
  text: string;
  at: string;
}

/** A mark as a reader sees it: the thread, and where it stands. */
export interface Mark {
  id: string;
  kind: MarkKind;
  elements?: string[];
  region?: MarkRegion;
  level?: string;
  text: string;
  author: MarkAuthor;
  at: string;
  status: MarkStatus;
  replies?: MarkReply[];
}

const said = z.string().trim().min(1).max(4000);
const name = z.string().trim().min(1).max(120);
const finite = z.number().finite();

export const MarkAuthorSchema = z
  .object({ id: z.string().trim().min(1).max(200), name, role: z.enum(MARK_ROLES) })
  .strict();

const element = z
  .string()
  .max(400)
  .regex(/^(being|kind|direction):.+/, 'An element is being:<node id>, kind:<direction>/<kind> or direction:<name>');

const place = {
  elements: z.array(element).max(60).optional(),
  region: z.object({ x: finite, y: finite, width: finite.positive(), height: finite.positive() }).strict().optional(),
  level: z.string().min(1).max(1200).optional(),
};

/** When it was said. A mark put on the wheel later keeps its own time, never a time to come. */
const at = z
  .string()
  .refine((value) => Number.isFinite(Date.parse(value)), 'at is a date and time')
  .refine((value) => !(Date.parse(value) > Date.now() + 5 * 60_000), 'at is not in the future')
  .optional();

/** What a writer sends. `act` is `mark` when it is left out. */
export const MarkRequestSchema = z.preprocess(
  (value) => (value && typeof value === 'object' && !Array.isArray(value) && !('act' in value) ? { ...value, act: 'mark' } : value),
  z.discriminatedUnion('act', [
    z
      .object({ act: z.literal('mark'), author: MarkAuthorSchema, text: said, kind: z.enum(MARK_KINDS).default('comment'), ...place, at })
      .strict(),
    z.object({ act: z.literal('reply'), mark_id: z.string().min(1), author: MarkAuthorSchema, text: said, at }).strict(),
    z.object({ act: z.literal('resolve'), mark_id: z.string().min(1), author: MarkAuthorSchema, at }).strict(),
    z.object({ act: z.literal('reopen'), mark_id: z.string().min(1), author: MarkAuthorSchema, at }).strict(),
  ]),
);
export type MarkRequest = z.output<typeof MarkRequestSchema>;

const ENTRY_ID = /^(.+)\/e([1-9]\d*)$/;

export function markEntryId(markId: string, n: number): string {
  return `${markId}/e${n}`;
}

/** The number of an entry in its mark, or 0 when the id is not an entry's. */
export function markEntryNumber(id: string): number {
  return Number(ENTRY_ID.exec(id)?.[2] ?? 0);
}

/** `mark:<time><random>`. The time has a fixed width, so ids sort by when they were made. */
export function newMarkId(now: number = Date.now(), random: () => number = Math.random): string {
  const tail = Math.floor(random() * 36 ** 6).toString(36).padStart(6, '0');
  return `mark:${Math.max(0, Math.floor(now)).toString(36).padStart(9, '0')}${tail}`;
}

/**
 * The entries of one mark read as a thread, or `null` when nothing began it.
 *
 * A reply from the other side answers the mark, and one from the side that made
 * it opens it again: they added to what they asked. A resolved mark stays
 * resolved until someone reopens it. These are stateloom's rules.
 */
export function foldMark(entries: readonly MarkEntry[]): Mark | null {
  const inOrder = [...entries].sort((a, b) => markEntryNumber(a.id) - markEntryNumber(b.id));
  const first = inOrder.find((entry) => entry.act === 'mark');
  if (!first) return null;
  let status: MarkStatus = 'open';
  const replies: MarkReply[] = [];
  for (const entry of inOrder) {
    if (entry.act === 'resolve') status = 'resolved';
    else if (entry.act === 'reopen') status = 'open';
    else if (entry.act === 'reply') {
      replies.push({ author: entry.author, text: entry.text ?? '', at: entry.at });
      if (status !== 'resolved') status = entry.author.role !== first.author.role ? 'answered' : 'open';
    }
  }
  return {
    id: first.mark_id,
    kind: first.kind ?? 'comment',
    ...(first.elements?.length ? { elements: first.elements } : {}),
    ...(first.region ? { region: first.region } : {}),
    ...(first.level ? { level: first.level } : {}),
    text: first.text ?? '',
    author: first.author,
    at: first.at,
    status,
    ...(replies.length ? { replies } : {}),
  };
}

/** Every mark the entries hold, oldest first. */
export function foldMarks(entries: readonly MarkEntry[]): Mark[] {
  const byMark = new Map<string, MarkEntry[]>();
  for (const entry of entries) {
    const thread = byMark.get(entry.mark_id);
    if (thread) thread.push(entry);
    else byMark.set(entry.mark_id, [entry]);
  }
  return [...byMark.values()]
    .map(foldMark)
    .filter((mark): mark is Mark => mark !== null)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.id < b.id ? -1 : 1));
}

/**
 * Whether a mark waits on this side. The other side's open mark waits on them.
 * An answered mark waits on the side that asked, which follows up or resolves it.
 */
export function markWaitsOn(mark: Pick<Mark, 'status' | 'author'>, role: MarkRole): boolean {
  if (mark.status === 'resolved') return false;
  return mark.status === 'open' ? mark.author.role !== role : mark.author.role === role;
}
