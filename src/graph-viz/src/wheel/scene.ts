/**
 * @medicine-wheel/graph-viz/wheel — the scene
 *
 * Where every being of the wheel sits, at the level a person is looking at.
 *
 * Four levels, entered and left like the composites of a state machine on the
 * stateloom canvas. The path is a list of focus names, `[]` for the whole wheel:
 *
 *   []                                        the whole wheel, four directions
 *   ['direction:west']                        one direction, a sector per kind
 *   ['direction:west', 'kind:west/review']    one kind, sunwise by date
 *   [..., 'being:<id>']                       one being, its relatives around it
 *
 * Rules that hold at every level:
 *
 *   · A being is drawn in its own direction. The four directions keep a quarter
 *     each, however many beings they hold: a full West spreads its beings
 *     closer, it does not take ground from the East.
 *   · Beings of one kind sit together, in a band. `metadata.kind` is the kind
 *     (the ontology's own discriminator) and the node type stands in for it.
 *   · Inside a band, date order runs sunwise, then outward.
 *   · Beings without a direction sit at the heart.
 *   · No two seats overlap.
 *
 * Pure and deterministic: same data, same path, same seats.
 */

import type { DirectionName, NodeType } from '@medicine-wheel/ontology-core';
import { OJIBWE_NAMES } from '@medicine-wheel/ontology-core';

import { constrainToWheel } from '../layout.js';
import type { MWGraphData, MWGraphLink, MWGraphNode, MWGraphNodePositions } from '../types.js';
import { routeThreads, type WheelThread } from './routes.js';
import type { WheelBox, WheelPoint } from './viewport.js';

// ── Names ───────────────────────────────────────────────────────────────────

/** Focus names, outermost first. Same `<kind>:<name>` grammar as a stateloom focus. */
export type WheelPath = readonly string[];
export type WheelLevel = 'wheel' | 'direction' | 'kind' | 'being';

/** Sunwise, from the East. */
export const SUNWISE: readonly DirectionName[] = ['east', 'south', 'west', 'north'];

/** Centre angle of each direction, in SVG degrees (0 = right, clockwise). */
const DIRECTION_ANGLE: Record<DirectionName, number> = { east: 0, south: 90, west: 180, north: 270 };

export const HEART = 'heart';

export function parseFocus(focus: string): { kind: string; name: string } {
  const i = focus.indexOf(':');
  return i < 0 ? { kind: '', name: focus } : { kind: focus.slice(0, i), name: focus.slice(i + 1) };
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function kindOf(node: MWGraphNode): string {
  const kind = node.metadata?.kind ?? node.data?.metadata?.kind;
  return typeof kind === 'string' && kind.trim() ? kind.trim() : node.type;
}

export function kindLabel(kind: string): string {
  return kind.replace(/[_-]+/g, ' ');
}

/** When it happened, or failing that when the wheel learned of it. */
export function whenOf(node: MWGraphNode): string {
  const occurred = node.metadata?.occurred_at ?? node.data?.metadata?.occurred_at;
  if (typeof occurred === 'string' && occurred) return occurred;
  return node.data?.created_at ?? '';
}

// ── The index ───────────────────────────────────────────────────────────────

export interface WheelRelation {
  /** The being at the other end. */
  other: string;
  link: MWGraphLink;
  index: number;
  outgoing: boolean;
}

export interface WheelIndex {
  nodes: Map<string, MWGraphNode>;
  relations: Map<string, WheelRelation[]>;
  links: { link: MWGraphLink; index: number }[];
  /** Relations that name a being the data does not hold. Counted, never drawn. */
  loose: number;
}

export function indexWheel(data: MWGraphData): WheelIndex {
  const nodes = new Map(data.nodes.map((n) => [n.id, n]));
  const relations = new Map<string, WheelRelation[]>();
  const links: WheelIndex['links'] = [];
  let loose = 0;
  const add = (id: string, r: WheelRelation): void => {
    const held = relations.get(id);
    if (held) held.push(r);
    else relations.set(id, [r]);
  };
  data.links.forEach((link, index) => {
    if (!nodes.has(link.source) || !nodes.has(link.target)) {
      loose += 1;
      return;
    }
    links.push({ link, index });
    add(link.source, { other: link.target, link, index, outgoing: true });
    if (link.source !== link.target) {
      add(link.target, { other: link.source, link, index, outgoing: false });
    }
  });
  return { nodes, relations, links, loose };
}

// ── The scene ───────────────────────────────────────────────────────────────

export interface WheelBeing {
  id: string;
  label: string;
  type: NodeType;
  kind: string;
  /** A direction, or `heart`. */
  sector: DirectionName | typeof HEART;
  /** How many relations it holds in the whole data, not only at this level. */
  degree: number;
  node: MWGraphNode;
  x: number;
  y: number;
  r: number;
  /** Steps from the being at the centre, at the `being` level. */
  hop?: number;
}

/** A run of ring: radii in world units, angles in degrees, clockwise. */
export interface WheelBand {
  r0: number;
  r1: number;
  a0: number;
  a1: number;
}

export interface WheelDistrict {
  focus: string;
  label: string;
  count: number;
  direction?: DirectionName;
  band: WheelBand;
}

export interface WheelSector {
  focus: string;
  label: string;
  sublabel?: string;
  direction?: DirectionName;
  count: number;
  a0: number;
  a1: number;
}

export interface WheelScene {
  level: WheelLevel;
  /** The path as far as the data could follow it. */
  path: string[];
  title: string;
  beings: WheelBeing[];
  byId: Map<string, WheelBeing>;
  sectors: WheelSector[];
  districts: WheelDistrict[];
  threads: WheelThread[];
  /** Where the first band starts. */
  heartRadius: number;
  /** The hoop. */
  radius: number;
  /** Everything, lettering included. */
  bounds: WheelBox;
  /** The being at the centre, at the `being` level. */
  centre?: string;
  /** Relations of these beings that leave the level. */
  outward: number;
  /** Relatives of relatives left out at the `being` level, by the hub that holds them. */
  held: { id: string; label: string; count: number }[];
}

export interface WheelSceneOptions {
  /** How many steps out from the being at the centre. Default 1. */
  depth?: 1 | 2;
  /** Seats a person chose, at the whole-wheel level. Kept inside the being's own direction. */
  positions?: MWGraphNodePositions;
}

/** Closest two beings may sit, and the widest a sparse direction spreads them. */
export const SEAT_PITCH = 26;
const SEAT_PITCH_MAX = 78;
const BAND_GAP = 24;
const SECTOR_PAD = 3;
/** A relative with more relations than this is shown and not expanded at two steps. */
export const HUB_DEGREE = 40;

const rad = (deg: number): number => (deg * Math.PI) / 180;
export const polar = (r: number, deg: number): WheelPoint => ({
  x: r * Math.cos(rad(deg)),
  y: r * Math.sin(rad(deg)),
});

interface Seat {
  node: MWGraphNode;
  hop?: number;
}
interface DistrictAsk {
  focus: string;
  label: string;
  direction?: DirectionName;
  seats: Seat[];
}
interface SeatAt extends Seat {
  x: number;
  y: number;
}

const byWhen = (a: Seat, b: Seat): number => {
  const x = whenOf(a.node);
  const y = whenOf(b.node);
  return x === y ? (a.node.id < b.node.id ? -1 : 1) : x < y ? -1 : 1;
};

/** Seats a row of `span` degrees can hold at `r`. */
const capacity = (r: number, span: number, pitch: number): number =>
  Math.max(1, Math.floor((rad(span) * r) / pitch));

/**
 * Seat one run of ring from `r0` outward: enough rows for everybody, then the
 * beings shared among the rows by their length, so no row is left ragged.
 */
function seatRun(seats: readonly Seat[], a0: number, a1: number, r0: number, pitch: number) {
  const span = a1 - a0;
  const caps: number[] = [];
  let room = 0;
  for (let r = r0 + pitch / 2; room < seats.length; r += pitch) {
    const c = capacity(r, span, pitch);
    caps.push(c);
    room += c;
  }
  const placed: SeatAt[] = [];
  let taken = 0;
  caps.forEach((cap, row) => {
    const last = row === caps.length - 1;
    const n = last
      ? seats.length - taken
      : Math.min(cap, Math.max(1, Math.round((seats.length * cap) / room)), seats.length - taken);
    const r = r0 + pitch / 2 + row * pitch;
    for (let i = 0; i < n; i++) {
      const p = polar(r, a0 + ((i + 0.5) * span) / n);
      placed.push({ ...seats[taken + i], x: p.x, y: p.y });
    }
    taken += n;
  });
  return { placed, r1: r0 + caps.length * pitch };
}

/** Seat a sector's districts, small ones sharing a band, larger ones outward. */
function seatSector(asks: readonly DistrictAsk[], a0: number, a1: number, r0: number, pitch: number) {
  const span = a1 - a0;
  const placed: SeatAt[] = [];
  const districts: WheelDistrict[] = [];
  let r = r0;
  let i = 0;
  while (i < asks.length) {
    // Kinds that fit side by side in one row share it.
    const room = capacity(r + pitch / 2, span, pitch);
    const share: DistrictAsk[] = [asks[i]];
    let total = Math.max(2, asks[i].seats.length);
    while (i + share.length < asks.length && share.length < 3) {
      const next = Math.max(2, asks[i + share.length].seats.length);
      if (total + next > room) break;
      total += next;
      share.push(asks[i + share.length]);
    }
    let from = a0;
    let outer = r;
    for (const ask of share) {
      const width = share.length === 1 ? span : (span * Math.max(2, ask.seats.length)) / total;
      const run = seatRun(ask.seats, from, from + width, r, pitch);
      placed.push(...run.placed);
      districts.push({
        focus: ask.focus,
        label: ask.label,
        count: ask.seats.length,
        direction: ask.direction,
        band: { r0: r, r1: run.r1, a0: from, a1: from + width },
      });
      outer = Math.max(outer, run.r1);
      from += width;
    }
    r = outer + BAND_GAP;
    i += share.length;
  }
  return { placed, districts, outer: asks.length ? r - BAND_GAP : r0, pitch };
}

/** The widest pitch whose sector still ends inside `radius`. */
function spreadSector(asks: readonly DistrictAsk[], a0: number, a1: number, r0: number, radius: number) {
  let best = seatSector(asks, a0, a1, r0, SEAT_PITCH);
  let lo = SEAT_PITCH;
  let hi = SEAT_PITCH_MAX;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    const run = seatSector(asks, a0, a1, r0, mid);
    if (run.outer <= radius) {
      best = run;
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return best;
}

function groupBy<T>(items: readonly T[], key: (t: T) => string): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const held = out.get(k);
    if (held) held.push(item);
    else out.set(k, [item]);
  }
  return out;
}

const sectorOf = (node: MWGraphNode): WheelBeing['sector'] =>
  node.direction && node.direction in DIRECTION_ANGLE ? node.direction : HEART;

const directionSpan = (d: DirectionName): [number, number] => [
  DIRECTION_ANGLE[d] - 45 + SECTOR_PAD,
  DIRECTION_ANGLE[d] + 45 - SECTOR_PAD,
];

/** Follow a path as far as the data goes. A name that leads nowhere ends it. */
export function resolvePath(index: WheelIndex, path: WheelPath): string[] {
  const out: string[] = [];
  let direction: string | null = null;
  for (const focus of path) {
    const { kind, name } = parseFocus(focus);
    if (kind === 'being') {
      if (!index.nodes.has(name)) break;
      out.push(focus);
    } else if (kind === 'direction' && out.length === 0) {
      const known = name === HEART || (SUNWISE as readonly string[]).includes(name);
      if (!known || ![...index.nodes.values()].some((n) => sectorOf(n) === name)) break;
      direction = name;
      out.push(focus);
    } else if (kind === 'kind' && direction && out.length === 1) {
      const slash = name.indexOf('/');
      const where = name.slice(0, slash);
      const what = name.slice(slash + 1);
      if (where !== direction) break;
      if (![...index.nodes.values()].some((n) => sectorOf(n) === where && kindOf(n) === what)) break;
      out.push(focus);
    } else {
      break;
    }
  }
  return out;
}

/** What a breadcrumb calls one step of a path. */
export function focusLabel(index: WheelIndex, focus: string): string {
  const { kind, name } = parseFocus(focus);
  if (kind === 'direction') return capital(name);
  if (kind === 'kind') return kindLabel(name.slice(name.indexOf('/') + 1));
  if (kind === 'being') return index.nodes.get(name)?.label ?? name;
  return name;
}

export function layoutWheelScene(
  index: WheelIndex,
  wanted: WheelPath = [],
  options: WheelSceneOptions = {},
): WheelScene {
  const path = resolvePath(index, wanted);
  const last = path.length ? parseFocus(path[path.length - 1]) : null;
  const level: WheelLevel =
    last === null ? 'wheel' : last.kind === 'being' ? 'being' : last.kind === 'kind' ? 'kind' : 'direction';
  const degree = (id: string): number => index.relations.get(id)?.length ?? 0;
  const all = [...index.nodes.values()];

  let heart: Seat[] = [];
  let centre: MWGraphNode | undefined;
  const held: WheelScene['held'] = [];
  const sectorAsks: { sector: Omit<WheelSector, 'count'>; asks: DistrictAsk[] }[] = [];

  const kindsOf = (nodes: MWGraphNode[], direction: string): DistrictAsk[] =>
    [...groupBy(nodes, kindOf)]
      .sort((a, b) => a[1].length - b[1].length || (a[0] < b[0] ? -1 : 1))
      .map(([kind, members]) => ({
        focus: `kind:${direction}/${kind}`,
        label: kindLabel(kind),
        direction: direction === HEART ? undefined : (direction as DirectionName),
        seats: members.map((node) => ({ node })).sort(byWhen),
      }));

  const directionSector = (d: DirectionName): Omit<WheelSector, 'count'> => {
    const [a0, a1] = directionSpan(d);
    return { focus: `direction:${d}`, label: capital(d), sublabel: OJIBWE_NAMES[d], direction: d, a0, a1 };
  };

  if (level === 'wheel') {
    heart = all.filter((n) => sectorOf(n) === HEART).map((node) => ({ node })).sort(byWhen);
    for (const d of SUNWISE) {
      sectorAsks.push({ sector: directionSector(d), asks: kindsOf(all.filter((n) => sectorOf(n) === d), d) });
    }
  } else if (level === 'direction') {
    const d = last!.name;
    const kinds = kindsOf(all.filter((n) => sectorOf(n) === d), d).reverse();
    // Shares by square root: a kind of 400 does not press a kind of 4 to a line.
    const weight = kinds.map((k) => Math.sqrt(k.seats.length) + 1.5);
    const total = weight.reduce((a, b) => a + b, 0);
    let from = -90;
    kinds.forEach((k, i) => {
      const span = (360 * weight[i]) / total;
      const pad = kinds.length > 1 ? Math.min(SECTOR_PAD / 2, span / 8) : 0;
      sectorAsks.push({
        sector: { focus: k.focus, label: k.label, direction: k.direction, a0: from + pad, a1: from + span - pad },
        asks: [k],
      });
      from += span;
    });
  } else if (level === 'kind') {
    const slash = last!.name.indexOf('/');
    const d = last!.name.slice(0, slash);
    const what = last!.name.slice(slash + 1);
    const only = kindsOf(all.filter((n) => sectorOf(n) === d && kindOf(n) === what), d);
    sectorAsks.push({
      sector: { focus: only[0].focus, label: only[0].label, direction: only[0].direction, a0: -90, a1: 270 },
      asks: only,
    });
  } else {
    centre = index.nodes.get(last!.name)!;
    const hop = new Map<string, number>([[centre.id, 0]]);
    for (const r of index.relations.get(centre.id) ?? []) if (!hop.has(r.other)) hop.set(r.other, 1);
    if (options.depth === 2) {
      for (const id of [...hop.keys()]) {
        if (id === centre.id) continue;
        const beyond = (index.relations.get(id) ?? []).filter((r) => !hop.has(r.other));
        if (degree(id) > HUB_DEGREE) {
          if (beyond.length) held.push({ id, label: index.nodes.get(id)!.label, count: beyond.length });
          continue;
        }
        for (const r of beyond) hop.set(r.other, 2);
      }
    }
    const around: Seat[] = [...hop]
      .filter(([id]) => id !== centre!.id)
      .map(([id, h]) => ({ node: index.nodes.get(id)!, hop: h }));
    heart = around.filter((s) => sectorOf(s.node) === HEART).sort((a, b) => a.hop! - b.hop! || byWhen(a, b));
    for (const d of SUNWISE) {
      const mine = around.filter((s) => sectorOf(s.node) === d);
      const asks: DistrictAsk[] = [1, 2].flatMap((h) => {
        const seats = mine.filter((s) => s.hop === h).sort((a, b) => {
          const x = kindOf(a.node);
          const y = kindOf(b.node);
          return x === y ? byWhen(a, b) : x < y ? -1 : 1;
        });
        return seats.length
          ? [{ focus: `hop:${d}/${h}`, label: h === 1 ? 'direct' : 'two steps', direction: d, seats }]
          : [];
      });
      sectorAsks.push({ sector: directionSector(d), asks });
    }
  }

  // ── The heart ──
  const heartSeats: SeatAt[] = [];
  let heartEdge = level === 'wheel' ? 46 : level === 'being' ? 70 : 96;
  if (heart.length) {
    if (level === 'being') {
      const run = seatRun(heart, -90, 270, 58, SEAT_PITCH * 1.5);
      heartSeats.push(...run.placed);
      heartEdge = run.r1 + 8;
    } else {
      // A sunflower: every seat about one pitch from the next, centre outward.
      const c = SEAT_PITCH / 1.65;
      heart.forEach((s, i) => {
        const p = polar(heart.length === 1 ? 0 : c * Math.sqrt(i + 0.5), i * 137.50776);
        heartSeats.push({ ...s, x: p.x, y: p.y });
      });
      heartEdge = Math.max(heartEdge, c * Math.sqrt(heart.length) + SEAT_PITCH * 0.8);
    }
  }
  const heartRadius = heartEdge;
  const r0 = heartRadius + BAND_GAP;

  // ── The directions ──
  const tight = sectorAsks.map((s) => seatSector(s.asks, s.sector.a0, s.sector.a1, r0, SEAT_PITCH));
  const radius = Math.max(level === 'being' ? 230 : 280, r0 + 60, ...tight.map((t) => t.outer)) + 10;
  const districts: WheelDistrict[] = [];
  const beings: WheelBeing[] = [];
  const seatBeing = (s: SeatAt, pitch: number): void => {
    const d = degree(s.node.id);
    beings.push({
      id: s.node.id,
      label: s.node.label,
      type: s.node.type,
      kind: kindOf(s.node),
      sector: sectorOf(s.node),
      degree: d,
      node: s.node,
      x: s.x,
      y: s.y,
      r: Math.min(pitch * 0.38, 4.2 + 1.7 * Math.sqrt(d)),
      ...(s.hop === undefined ? {} : { hop: s.hop }),
    });
  };
  for (const s of heartSeats) seatBeing(s, SEAT_PITCH);
  sectorAsks.forEach((s) => {
    const run = spreadSector(s.asks, s.sector.a0, s.sector.a1, r0, radius - 10);
    districts.push(...run.districts);
    for (const seat of run.placed) seatBeing(seat, run.pitch);
  });
  if (centre) {
    beings.push({
      id: centre.id,
      label: centre.label,
      type: centre.type,
      kind: kindOf(centre),
      sector: sectorOf(centre),
      degree: degree(centre.id),
      node: centre,
      x: 0,
      y: 0,
      r: 26,
      hop: 0,
    });
  }

  if (level === 'wheel' && options.positions) {
    for (const b of beings) {
      const p = options.positions[b.id];
      if (p) Object.assign(b, keepInDirection(p, b, { heartRadius, radius }));
    }
  }

  const byId = new Map(beings.map((b) => [b.id, b]));
  const inside = index.links.filter(({ link }) => byId.has(link.source) && byId.has(link.target));
  let ends = 0;
  for (const b of beings) ends += b.degree;
  let selfLoops = 0;
  for (const { link } of inside) if (link.source === link.target) selfLoops += 1;
  const margin = radius * 0.13 + 14;

  return {
    level,
    path,
    title: path.length ? focusLabel(index, path[path.length - 1]) : 'The whole wheel',
    beings,
    byId,
    sectors: sectorAsks.map((s) => ({
      ...s.sector,
      count: s.asks.reduce((n, a) => n + a.seats.length, 0),
    })),
    districts,
    threads: routeThreads(inside, (id) => byId.get(id)),
    heartRadius,
    radius,
    bounds: { x: -radius - margin, y: -radius - margin, width: (radius + margin) * 2, height: (radius + margin) * 2 },
    ...(centre ? { centre: centre.id } : {}),
    outward: ends - inside.length * 2 + selfLoops,
    held,
  };
}

/** Where a hand may leave a being: in its own direction, or at the heart when it has none. */
export function keepInDirection(
  p: WheelPoint,
  being: Pick<WheelBeing, 'sector' | 'r'>,
  scene: Pick<WheelScene, 'heartRadius' | 'radius'>,
): WheelPoint {
  return constrainToWheel(
    p,
    { centerX: 0, centerY: 0, radius: scene.radius - being.r, innerRadius: scene.heartRadius + being.r },
    being.sector === HEART ? undefined : being.sector,
    'sector',
  );
}

// ── Asking the scene ────────────────────────────────────────────────────────

export function beingAt(scene: WheelScene, p: WheelPoint, pad = 0): WheelBeing | null {
  let best: WheelBeing | null = null;
  let bestD = Infinity;
  for (const b of scene.beings) {
    const d = Math.hypot(b.x - p.x, b.y - p.y) - b.r;
    if (d <= pad && d < bestD) {
      best = b;
      bestD = d;
    }
  }
  return best;
}

/** Whether `deg` lies in `a0..a1`, whatever turn each is written in. */
function within(deg: number, a0: number, a1: number): boolean {
  const turn = (((deg - a0) % 360) + 360) % 360;
  return turn <= a1 - a0;
}

export function sectorAt(scene: WheelScene, p: WheelPoint): WheelSector | null {
  const r = Math.hypot(p.x, p.y);
  if (r < scene.heartRadius || r > scene.radius * 1.14) return null;
  const deg = (Math.atan2(p.y, p.x) * 180) / Math.PI;
  return scene.sectors.find((s) => within(deg, s.a0, s.a1)) ?? null;
}

export function districtAt(scene: WheelScene, p: WheelPoint): WheelDistrict | null {
  const r = Math.hypot(p.x, p.y);
  const deg = (Math.atan2(p.y, p.x) * 180) / Math.PI;
  return (
    scene.districts.find(
      (d) => r >= d.band.r0 - BAND_GAP / 2 && r <= d.band.r1 + BAND_GAP / 2 && within(deg, d.band.a0, d.band.a1),
    ) ?? null
  );
}

/** The nearest being in the direction an arrow key points, from where one stands. */
export function stepToward(scene: WheelScene, fromId: string | null, dx: number, dy: number): WheelBeing | null {
  const from = fromId ? scene.byId.get(fromId) : undefined;
  if (!from) {
    return scene.beings.reduce<WheelBeing | null>((a, b) => (!a || b.degree > a.degree ? b : a), null);
  }
  let best: WheelBeing | null = null;
  let bestCost = Infinity;
  for (const b of scene.beings) {
    if (b.id === from.id) continue;
    const vx = b.x - from.x;
    const vy = b.y - from.y;
    const along = vx * dx + vy * dy;
    const across = Math.abs(vx * dy - vy * dx);
    if (along <= 0 || across > along * 1.2) continue;
    const cost = along + across * 2;
    if (cost < bestCost) {
      best = b;
      bestCost = cost;
    }
  }
  return best;
}

/** Beings whose name, kind or id holds every word asked, best first. */
export function findBeings(index: WheelIndex, query: string, limit = 12): MWGraphNode[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const scored: { node: MWGraphNode; score: number }[] = [];
  for (const node of index.nodes.values()) {
    const label = node.label.toLowerCase();
    const rest = `${kindLabel(kindOf(node))} ${node.id}`.toLowerCase();
    if (!words.every((w) => label.includes(w) || rest.includes(w))) continue;
    const named = words.filter((w) => label.includes(w)).length * 100;
    const starts = label.startsWith(words[0]) ? 50 : 0;
    scored.push({ node, score: named + starts + Math.min(40, index.relations.get(node.id)?.length ?? 0) });
  }
  return scored
    .sort((a, b) => b.score - a.score || (a.node.label < b.node.label ? -1 : 1))
    .slice(0, limit)
    .map((s) => s.node);
}
