/**
 * The graph page's side of the marks door (jgwill/medicine-wheel#218): read the
 * marks of this wheel, and say something in them under the name a person gave.
 */
import type { WheelMark, WheelMarkDraft } from "@medicine-wheel/graph-viz/wheel";

/** The page has no sign-in. The id says a name was typed here, not that it was proven. */
const author = (name: string) => ({ id: "graph-page", name, role: "person" as const });

async function answered<T>(res: Response): Promise<T> {
  if (res.ok) return (await res.json()) as T;
  const body = (await res.json().catch(() => null)) as { error?: string } | null;
  throw new Error(body?.error ?? `The wheel answered ${res.status}`);
}

async function say(entry: Record<string, unknown>): Promise<WheelMark> {
  const res = await fetch("/api/marks", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(entry),
  });
  return (await answered<{ mark: WheelMark }>(res)).mark;
}

export async function readWheelMarks(): Promise<WheelMark[]> {
  return (await answered<{ marks: WheelMark[] }>(await fetch("/api/marks?limit=all", { cache: "no-store" }))).marks;
}

export const leaveMark = (name: string, draft: WheelMarkDraft, at?: string): Promise<WheelMark> =>
  say({ act: "mark", author: author(name), ...draft, ...(at ? { at } : {}) });

export const replyToWheelMark = (name: string, id: string, text: string, at?: string): Promise<WheelMark> =>
  say({ act: "reply", mark_id: id, author: author(name), text, ...(at ? { at } : {}) });

export const resolveWheelMark = (name: string, id: string): Promise<WheelMark> =>
  say({ act: "resolve", mark_id: id, author: author(name) });

/** A mark of this browser whose thread has begun on the wheel, while the rest of it follows. */
export type KeptMark = WheelMark & { onWheel?: string };

/**
 * A mark kept in this browser, put on the wheel with its replies and its own
 * dates. `remaining` hears what is still only in the browser after each step,
 * `null` at the end: stopped halfway and tried again, nothing is written twice.
 */
export async function putOnWheel(name: string, mark: KeptMark, remaining: (rest: KeptMark | null) => void): Promise<void> {
  const { kind, elements, region, level, text } = mark;
  const id = mark.onWheel ?? (await leaveMark(name, { kind, elements, region, level, text }, mark.at)).id;
  const replies = [...(mark.replies ?? [])];
  while (replies.length) {
    remaining({ ...mark, onWheel: id, replies: [...replies] });
    const next = replies.shift()!;
    await replyToWheelMark(name, id, next.text, next.at);
  }
  remaining(null);
}

/** The two places' marks as one list, oldest first, so a pin keeps its number when a new mark comes. */
export function marksInOrder(...places: readonly (readonly WheelMark[])[]): WheelMark[] {
  return places.flat().sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.id < b.id ? -1 : 1));
}
