/**
 * @medicine-wheel/graph-viz/wheel — threads
 *
 * A relation is drawn as a curve that bends toward the heart of the wheel: a
 * little when both beings sit in one direction, almost through the centre when
 * they face each other across it. Relations between the same two parts of the
 * wheel then run together, and a crossing of the wheel reads as a crossing.
 *
 * Two rules come from the stateloom canvas (`bridge-protocol/src/edgeRoutes.ts`):
 * a line leaves a being on the side that faces where it goes, and relations that
 * join the same pair each get their own lane. The path and `at(t)` share their
 * control points, so a label rides the line that is drawn.
 *
 * Pure: same seats, same curves.
 */

import type { MWGraphLink } from '../types.js';
import type { WheelPoint } from './viewport.js';

export interface ThreadSeat {
  id: string;
  x: number;
  y: number;
  r: number;
}

export interface WheelThread {
  /** `<source>><target>#<index in the data>`: unique, parallel relations included. */
  key: string;
  link: MWGraphLink;
  source: string;
  target: string;
  ceremony: boolean;
  path: string;
  /** Point at `t`, 0 = source, 1 = target. */
  at: (t: number) => WheelPoint;
}

/** Distance between the lanes of two relations that join the same pair. */
export const LANE_PITCH = 16;

const round = (n: number): number => Math.round(n * 10) / 10;

function cubic(p0: WheelPoint, p1: WheelPoint, p2: WheelPoint, p3: WheelPoint) {
  return (t: number): WheelPoint => {
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    return {
      x: a * p0.x + b * p1.x + c * p2.x + d * p3.x,
      y: a * p0.y + b * p1.y + c * p2.y + d * p3.y,
    };
  };
}

/** The point on a being's rim that faces `toward`. */
function rim(seat: ThreadSeat, toward: WheelPoint): WheelPoint {
  const dx = toward.x - seat.x;
  const dy = toward.y - seat.y;
  const d = Math.hypot(dx, dy);
  if (d < 1e-6) return { x: seat.x, y: seat.y };
  return { x: seat.x + (dx / d) * seat.r, y: seat.y + (dy / d) * seat.r };
}

/** How far a control point is pulled to the heart: 1 stays on the being, 0 is the centre. */
export function heartPull(a: WheelPoint, b: WheelPoint): number {
  if (Math.hypot(a.x, a.y) < 1 || Math.hypot(b.x, b.y) < 1) return 1;
  let delta = Math.abs(Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x));
  if (delta > Math.PI) delta = Math.PI * 2 - delta;
  return 0.86 - 0.62 * (delta / Math.PI);
}

export function routeThread(
  key: string,
  link: MWGraphLink,
  a: ThreadSeat,
  b: ThreadSeat,
  lane = 0,
): WheelThread {
  let p0: WheelPoint;
  let p1: WheelPoint;
  let p2: WheelPoint;
  let p3: WheelPoint;

  if (a.id === b.id) {
    // A relation to oneself bulges away from the heart.
    const d = Math.hypot(a.x, a.y) || 1;
    const ux = a.x / d || (d === 1 ? 1 : 0);
    const uy = a.y / d;
    const reach = a.r * 3 + 14 + Math.abs(lane) * LANE_PITCH;
    p1 = { x: a.x + ux * reach - uy * a.r * 2, y: a.y + uy * reach + ux * a.r * 2 };
    p2 = { x: a.x + ux * reach + uy * a.r * 2, y: a.y + uy * reach - ux * a.r * 2 };
    p0 = rim(a, p1);
    p3 = rim(a, p2);
  } else {
    const pull = heartPull(a, b);
    // The lane is measured across the pair's own axis, the same one whichever
    // way the relation points, so A→B and B→A take two lanes and not one.
    const forward = a.id < b.id ? 1 : -1;
    const dx = (b.x - a.x) * forward;
    const dy = (b.y - a.y) * forward;
    const d = Math.hypot(dx, dy) || 1;
    const ox = (-dy / d) * lane * LANE_PITCH;
    const oy = (dx / d) * lane * LANE_PITCH;
    if (pull === 1) {
      p1 = { x: a.x + (b.x - a.x) / 3 + ox, y: a.y + (b.y - a.y) / 3 + oy };
      p2 = { x: a.x + ((b.x - a.x) * 2) / 3 + ox, y: a.y + ((b.y - a.y) * 2) / 3 + oy };
    } else {
      p1 = { x: a.x * pull + ox, y: a.y * pull + oy };
      p2 = { x: b.x * pull + ox, y: b.y * pull + oy };
    }
    p0 = rim(a, p1);
    p3 = rim(b, p2);
  }

  return {
    key,
    link,
    source: link.source,
    target: link.target,
    ceremony: link.ceremonyHonored === true,
    path: `M${round(p0.x)} ${round(p0.y)}C${round(p1.x)} ${round(p1.y)} ${round(p2.x)} ${round(p2.y)} ${round(p3.x)} ${round(p3.y)}`,
    at: cubic(p0, p1, p2, p3),
  };
}

/**
 * Route every relation whose two ends have a seat. `links` keep their index in
 * the data, which is what makes a key stable between two levels of one wheel.
 */
export function routeThreads(
  links: readonly { link: MWGraphLink; index: number }[],
  seatOf: (id: string) => ThreadSeat | undefined,
): WheelThread[] {
  const drawn: { link: MWGraphLink; index: number; a: ThreadSeat; b: ThreadSeat; pair: string }[] = [];
  const count = new Map<string, number>();
  for (const { link, index } of links) {
    const a = seatOf(link.source);
    const b = seatOf(link.target);
    if (!a || !b) continue;
    const pair = a.id < b.id ? `${a.id}\n${b.id}` : `${b.id}\n${a.id}`;
    count.set(pair, (count.get(pair) ?? 0) + 1);
    drawn.push({ link, index, a, b, pair });
  }
  const next = new Map<string, number>();
  return drawn.map(({ link, index, a, b, pair }) => {
    const n = count.get(pair)!;
    const i = next.get(pair) ?? 0;
    next.set(pair, i + 1);
    return routeThread(`${link.source}>${link.target}#${index}`, link, a, b, i - (n - 1) / 2);
  });
}

/** The thread nearest to a point, within `reach` world units. */
export function threadAt(
  threads: readonly WheelThread[],
  p: WheelPoint,
  reach: number,
): WheelThread | null {
  let best: WheelThread | null = null;
  let bestD = reach;
  const steps = 14;
  for (const thread of threads) {
    let prev = thread.at(0);
    for (let i = 1; i <= steps; i++) {
      const cur = thread.at(i / steps);
      const vx = cur.x - prev.x;
      const vy = cur.y - prev.y;
      const len2 = vx * vx + vy * vy || 1;
      const t = Math.max(0, Math.min(1, ((p.x - prev.x) * vx + (p.y - prev.y) * vy) / len2));
      const d = Math.hypot(p.x - (prev.x + vx * t), p.y - (prev.y + vy * t));
      if (d < bestD) {
        bestD = d;
        best = thread;
      }
      prev = cur;
    }
  }
  return best;
}
