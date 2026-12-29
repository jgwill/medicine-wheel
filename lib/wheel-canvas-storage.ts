/**
 * What the wheel canvas keeps in this browser: the seats a person chose, the
 * marks they decided to keep here, and where their next marks go. The wheel's
 * own records are never written from here: `wheel-marks.ts` does that.
 *
 * Seats have their own key. The named dispositions of `graph-layout-storage`
 * are in the other renderer's coordinates and stay as they are.
 */
import type { MWGraphNodePositions } from "@medicine-wheel/graph-viz";
import type { WheelMark } from "@medicine-wheel/graph-viz/wheel";

import { sanitizeGraphPositions } from "./graph-layout-storage";

export const WHEEL_MARKS_STORAGE_KEY = "medicine-wheel:wheel-marks:v1";
export const WHEEL_SEATS_STORAGE_KEY = "medicine-wheel:wheel-seats:v1";
export const MARK_KEEPING_STORAGE_KEY = "medicine-wheel:mark-keeping:v1";

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function browserStorage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function read(key: string, storage: StorageLike | null): unknown {
  try {
    const raw = storage?.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function write(key: string, value: unknown, storage: StorageLike | null): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function isMark(value: unknown): value is WheelMark {
  const m = value as Partial<WheelMark> | null;
  return (
    !!m &&
    typeof m === "object" &&
    typeof m.id === "string" &&
    typeof m.text === "string" &&
    typeof m.kind === "string" &&
    typeof m.at === "string" &&
    typeof m.author?.name === "string" &&
    (m.elements === undefined || Array.isArray(m.elements)) &&
    (m.replies === undefined || Array.isArray(m.replies)) &&
    ["open", "answered", "resolved"].includes(m.status as string)
  );
}

/** The sidecar shape of a stateloom `.marks.json`: which drawing, and its marks. */
export function marksFile(marks: readonly WheelMark[]): { doc: string; marks: WheelMark[] } {
  return { doc: "medicine-wheel", marks: [...marks] };
}

export function loadWheelMarks(storage: StorageLike | null = browserStorage()): WheelMark[] {
  const file = read(WHEEL_MARKS_STORAGE_KEY, storage) as { marks?: unknown } | null;
  return Array.isArray(file?.marks) ? file.marks.filter(isMark) : [];
}

export function persistWheelMarks(
  marks: readonly WheelMark[],
  storage: StorageLike | null = browserStorage(),
): boolean {
  return write(WHEEL_MARKS_STORAGE_KEY, marksFile(marks), storage);
}

/**
 * Where a person's next mark goes, and the name they gave. `where` is `null`
 * until they have said: nothing of theirs goes to the wheel before that.
 */
export interface MarkKeeping {
  where: "wheel" | "browser" | null;
  name: string;
}

export function loadMarkKeeping(storage: StorageLike | null = browserStorage()): MarkKeeping {
  const kept = read(MARK_KEEPING_STORAGE_KEY, storage) as { where?: unknown; name?: unknown } | null;
  const name = typeof kept?.name === "string" ? kept.name.trim() : "";
  const where = kept?.where === "browser" ? "browser" : kept?.where === "wheel" && name ? "wheel" : null;
  return { where, name };
}

export function persistMarkKeeping(keeping: MarkKeeping, storage: StorageLike | null = browserStorage()): boolean {
  return write(MARK_KEEPING_STORAGE_KEY, keeping, storage);
}

export function loadWheelSeats(storage: StorageLike | null = browserStorage()): MWGraphNodePositions {
  return sanitizeGraphPositions(read(WHEEL_SEATS_STORAGE_KEY, storage));
}

export function persistWheelSeats(
  seats: MWGraphNodePositions,
  storage: StorageLike | null = browserStorage(),
): boolean {
  return write(WHEEL_SEATS_STORAGE_KEY, sanitizeGraphPositions(seats), storage);
}
