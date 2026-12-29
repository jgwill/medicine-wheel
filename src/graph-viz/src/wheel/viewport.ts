/**
 * @medicine-wheel/graph-viz/wheel — viewport arithmetic
 *
 * One affine transform maps the wheel's world coordinates to screen pixels:
 *
 *     screen = world * scale + {x, y}
 *
 * The contract, the anchored zoom and the fit come from the stateloom canvas
 * (jgwill/smcraft, `bridge-protocol/src/viewport.ts`), so a hand that knows one
 * surface knows the other. The limits are wider here: a wheel holds a thousand
 * beings where a state machine level holds ten.
 *
 * Pure: no React, no DOM.
 */

export interface WheelPoint {
  x: number;
  y: number;
}

export interface WheelBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WheelViewport {
  /** Screen x of the world origin (the heart of the wheel). */
  x: number;
  /** Screen y of the world origin. */
  y: number;
  /** World-to-screen magnification. */
  scale: number;
}

export const WHEEL_SCALE_LIMITS = { min: 0.04, max: 8 } as const;

export function clampWheelScale(scale: number): number {
  if (!Number.isFinite(scale)) return 1;
  return Math.min(WHEEL_SCALE_LIMITS.max, Math.max(WHEEL_SCALE_LIMITS.min, scale));
}

export function screenToWorld(v: WheelViewport, p: WheelPoint): WheelPoint {
  return { x: (p.x - v.x) / v.scale, y: (p.y - v.y) / v.scale };
}

export function worldToScreen(v: WheelViewport, p: WheelPoint): WheelPoint {
  return { x: p.x * v.scale + v.x, y: p.y * v.scale + v.y };
}

export function panBy(v: WheelViewport, dx: number, dy: number): WheelViewport {
  return { x: v.x + dx, y: v.y + dy, scale: v.scale };
}

/** Set the scale and keep the world point under `anchor` under `anchor`. */
export function zoomTo(v: WheelViewport, target: number, anchor: WheelPoint): WheelViewport {
  const scale = clampWheelScale(target);
  if (scale === v.scale) return v;
  const world = screenToWorld(v, anchor);
  return { x: anchor.x - world.x * scale, y: anchor.y - world.y * scale, scale };
}

export function zoomAt(v: WheelViewport, factor: number, anchor: WheelPoint): WheelViewport {
  return zoomTo(v, v.scale * factor, anchor);
}

/** The viewport that frames `box`, centred, inside a pane of `width` × `height`. */
export function fitBox(
  box: WheelBox,
  width: number,
  height: number,
  options: { padding?: number; maxScale?: number } = {},
): WheelViewport {
  if (width <= 0 || height <= 0) return { x: 0, y: 0, scale: 1 };
  const padding = options.padding ?? 24;
  const usableW = Math.max(1, width - padding * 2);
  const usableH = Math.max(1, height - padding * 2);
  const w = Math.max(1, box.width);
  const h = Math.max(1, box.height);
  const scale = clampWheelScale(Math.min(options.maxScale ?? 2, usableW / w, usableH / h));
  return {
    x: width / 2 - (box.x + w / 2) * scale,
    y: height / 2 - (box.y + h / 2) * scale,
    scale,
  };
}

/**
 * A point `t` (0–1) of the way from one view to another. The world point at the
 * middle of the pane travels in a line and the scale changes by equal ratios,
 * so a long flight neither lurches nor drifts.
 */
export function viewportBetween(
  from: WheelViewport,
  to: WheelViewport,
  t: number,
  width: number,
  height: number,
): WheelViewport {
  if (t <= 0) return from;
  if (t >= 1) return to;
  const mid = { x: width / 2, y: height / 2 };
  const a = screenToWorld(from, mid);
  const b = screenToWorld(to, mid);
  const scale = Math.exp(Math.log(from.scale) * (1 - t) + Math.log(to.scale) * t);
  const cx = a.x + (b.x - a.x) * t;
  const cy = a.y + (b.y - a.y) * t;
  return { x: mid.x - cx * scale, y: mid.y - cy * scale, scale };
}

export function unionBoxes(boxes: readonly WheelBox[]): WheelBox | null {
  if (boxes.length === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function boxesOverlap(a: WheelBox, b: WheelBox): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}
