/**
 * @medicine-wheel/graph-viz/wheel — settled labels
 *
 * A label is printed where it can be read or not at all. Each one is offered a
 * few spots around its being (or along its thread) and takes the first that is
 * clear of the labels already settled. The most related beings choose first, so
 * the far view names the hubs and every zoom step names more.
 *
 * The rule is the stateloom canvas's (`bridge-protocol/src/edgeLabels.ts`). The
 * arithmetic is in screen pixels at a given scale, because a wheel is read at
 * scales a hundred times apart and its words must stay one size.
 *
 * Pure: widths are estimated from the character count, never measured.
 */

import { boxesOverlap, type WheelBox, type WheelPoint } from './viewport.js';

/** Estimated advance width in px. 0.56em a character, wide enough for lowercase names. */
export const labelWidth = (text: string, size: number): number => text.length * size * 0.56;

export function elide(text: string, max: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

export interface LabelAsk {
  id: string;
  text: string;
  /** Spots to try, in order, in world units: the centre of the label. `r` shifts it clear of a being. */
  spots: readonly LabelSpot[];
}

export interface LabelSpot {
  x: number;
  y: number;
  /** Screen px to add after scaling: how a label stays beside a being at any zoom. */
  dx?: number;
  dy?: number;
  anchor?: 'start' | 'middle' | 'end';
}

export interface SettledLabel {
  id: string;
  text: string;
  /** World position of the text's anchor point, on its vertical middle. */
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
  /** The plate it occupies, in screen px at the scale it was settled for (pan excluded). */
  box: WheelBox;
}

export interface SettleOptions {
  scale: number;
  fontSize: number;
  /** Stop after this many. */
  budget?: number;
  /** Plates already taken, in the same screen px. */
  taken?: readonly WheelBox[];
  /** Px kept clear on every side of a label. */
  margin?: number;
}

const CELL = 120;

export function settleLabels(asks: readonly LabelAsk[], options: SettleOptions): SettledLabel[] {
  const { scale, fontSize, budget = Infinity, margin = 3 } = options;
  const grid = new Map<number, WheelBox[]>();
  /** Visit the cells a plate touches, until `visit` says no. */
  const each = (b: WheelBox, visit: (key: number) => boolean): boolean => {
    const x1 = Math.floor((b.x + b.width) / CELL);
    const y1 = Math.floor((b.y + b.height) / CELL);
    for (let cx = Math.floor(b.x / CELL); cx <= x1; cx++) {
      for (let cy = Math.floor(b.y / CELL); cy <= y1; cy++) {
        if (!visit(cx * 100_003 + cy)) return false;
      }
    }
    return true;
  };
  const occupy = (b: WheelBox): void => {
    each(b, (key) => {
      const held = grid.get(key);
      if (held) held.push(b);
      else grid.set(key, [b]);
      return true;
    });
  };
  const clear = (b: WheelBox): boolean =>
    each(b, (key) => {
      for (const held of grid.get(key) ?? []) if (boxesOverlap(held, b)) return false;
      return true;
    });

  for (const b of options.taken ?? []) occupy(b);

  const out: SettledLabel[] = [];
  for (const ask of asks) {
    if (out.length >= budget) break;
    const width = labelWidth(ask.text, fontSize) + margin * 2;
    const height = fontSize * 1.25 + margin * 2;
    for (const spot of ask.spots) {
      const anchor = spot.anchor ?? 'middle';
      const sx = spot.x * scale + (spot.dx ?? 0);
      const sy = spot.y * scale + (spot.dy ?? 0);
      const left = anchor === 'middle' ? sx - width / 2 : anchor === 'start' ? sx - margin : sx - width + margin;
      const box = { x: left, y: sy - height / 2, width, height };
      if (!clear(box)) continue;
      occupy(box);
      out.push({ id: ask.id, text: ask.text, x: sx / scale, y: sy / scale, anchor, box });
      break;
    }
  }
  return out;
}

/** The spots around a being: below, above, right, left. */
export function spotsAround(seat: WheelPoint & { r: number }, scale: number, fontSize: number): LabelSpot[] {
  const off = seat.r * scale + fontSize * 0.85;
  const side = seat.r * scale + 6;
  return [
    { x: seat.x, y: seat.y, dy: off },
    { x: seat.x, y: seat.y, dy: -off },
    { x: seat.x, y: seat.y, dx: side, anchor: 'start' },
    { x: seat.x, y: seat.y, dx: -side, anchor: 'end' },
  ];
}

/** The spots along a thread: its middle first, then outward to both ends. */
export function spotsAlong(at: (t: number) => WheelPoint): LabelSpot[] {
  return [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74, 0.82].map((t) => at(t));
}

/** Labels are settled for steps of the scale, so a zoom does not resettle them at every notch. */
export function scaleStep(scale: number): number {
  return Math.pow(2, Math.round(Math.log2(scale) * 4) / 4);
}
