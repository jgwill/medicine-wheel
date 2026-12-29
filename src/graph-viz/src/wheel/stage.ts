/**
 * @medicine-wheel/graph-viz/wheel — the stage and the marks
 *
 * The two directions of the stateloom stage (jgwill/smcraft, Spec 83), over the
 * wheel instead of a drawing:
 *
 *   · **A tour** shows: each step lights something and says one thing about it.
 *   · **A mark** answers: a person points at beings or an area and says
 *     something, and the thread stays where it was raised.
 *
 * The field names are stateloom's, so a `.tour.json` or a `.marks.json` made on
 * one surface parses on the other. A wheel's focus names are its own:
 * `direction:west`, `kind:west/review`, `being:<id>`.
 *
 * Neither ever changes the wheel.
 */

import type { DirectionName } from '@medicine-wheel/ontology-core';
import { OJIBWE_NAMES } from '@medicine-wheel/ontology-core';

import {
  HEART,
  SUNWISE,
  kindLabel,
  kindOf,
  parseFocus,
  polar,
  type WheelIndex,
  type WheelPath,
  type WheelScene,
} from './scene.js';
import { boxesOverlap, unionBoxes, type WheelBox } from './viewport.js';

// ── Tours ───────────────────────────────────────────────────────────────────

export interface WheelTourStep {
  /** The level to show. Absent: the whole wheel. */
  path?: WheelPath;
  /** One element to bring to the middle. */
  focus?: string;
  /** Elements to light while the rest dims. */
  spotlight?: string[];
  region?: WheelBox;
  title?: string;
  say: string;
  /** How long the step stays, in ms. Absent: estimated from the words. */
  holdMs?: number;
}

export interface WheelTour {
  settings: { namespace: string; name: string; description?: string; author?: string };
  steps: WheelTourStep[];
}

/** Long enough to read the words, at about 160 a minute. */
export function holdFor(step: Pick<WheelTourStep, 'say' | 'holdMs'>): number {
  if (step.holdMs !== undefined) return step.holdMs;
  const words = step.say.trim().split(/\s+/).length;
  return Math.max(3500, Math.round((words / 160) * 60_000) + 1200);
}

const n = (value: number): string => value.toLocaleString('en-CA').replace(/[\u00a0\u202f]/g, ',');
const plural = (count: number, one: string, many = `${one}s`): string => `${n(count)} ${count === 1 ? one : many}`;

/**
 * A walk of the wheel, sunwise from the East, written from the data alone:
 * every number in it is counted here.
 */
export function sunwiseTour(index: WheelIndex): WheelTour {
  const nodes = [...index.nodes.values()];
  const degree = (id: string): number => index.relations.get(id)?.length ?? 0;
  const at = (d: string) => nodes.filter((x) => (x.direction ?? HEART) === d);
  const undirected = at(HEART).length;
  const steps: WheelTourStep[] = [
    {
      title: 'The whole wheel',
      say:
        `${plural(nodes.length, 'being')} and ${plural(index.links.length, 'relation')}.` +
        (undirected
          ? ` ${plural(undirected, 'being')} ${undirected === 1 ? 'has' : 'have'} no direction yet and ${undirected === 1 ? 'sits' : 'sit'} at the heart.`
          : ''),
    },
  ];
  for (const d of SUNWISE) {
    const here = at(d);
    const title = `${d.charAt(0).toUpperCase()}${d.slice(1)} · ${OJIBWE_NAMES[d as DirectionName]}`;
    if (!here.length) {
      steps.push({ title, spotlight: [`direction:${d}`], say: 'No being sits in this direction yet.' });
      continue;
    }
    const kinds = new Map<string, number>();
    for (const x of here) kinds.set(kindOf(x), (kinds.get(kindOf(x)) ?? 0) + 1);
    const top = [...kinds].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).slice(0, 3);
    const hub = here.reduce((a, b) => (degree(b.id) > degree(a.id) ? b : a));
    const mine = new Set(here.map((x) => x.id));
    const across = index.links.filter(({ link }) => mine.has(link.source) !== mine.has(link.target)).length;
    steps.push({
      title,
      spotlight: [`direction:${d}`],
      say:
        `${plural(here.length, 'being')}. ${kinds.size > 3 ? 'Mostly' : 'They are'} ${top.map(([k, c]) => `${kindLabel(k)} (${n(c)})`).join(', ')}.` +
        (degree(hub.id) ? ` The most related is “${hub.label}”, with ${plural(degree(hub.id), 'relation')}.` : '') +
        ` ${plural(across, 'relation')} ${across === 1 ? 'reaches' : 'reach'} outside this direction.`,
    });
  }
  const honored = index.links.filter(({ link }) => link.ceremonyHonored);
  const ends = new Set(honored.flatMap(({ link }) => [link.source, link.target]));
  steps.push({
    title: 'Ceremony',
    ...(ends.size ? { spotlight: [...ends].map((id) => `being:${id}`) } : {}),
    say: honored.length
      ? `${plural(honored.length, 'relation')} of ${n(index.links.length)} ${honored.length === 1 ? 'is' : 'are'} honored in ceremony. They are the gold threads.`
      : 'No relation is honored in ceremony yet. When one is, its thread turns gold.',
  });
  return { settings: { namespace: 'medicine-wheel', name: 'Sunwise', description: 'The wheel, East to North, counted from its data' }, steps };
}

// ── Where things are ────────────────────────────────────────────────────────

export interface WheelElement {
  focus: string;
  box: WheelBox;
}

function sectorBox(a0: number, a1: number, r0: number, r1: number): WheelBox {
  const points: WheelBox[] = [];
  const steps = Math.max(2, Math.ceil((a1 - a0) / 10));
  for (let i = 0; i <= steps; i++) {
    const deg = a0 + ((a1 - a0) * i) / steps;
    for (const r of [r0, r1]) points.push({ ...polar(r, deg), width: 0, height: 0 });
  }
  return unionBoxes(points)!;
}

/** Every element of a level and its box, beings last so a point finds them first. */
export function wheelElements(scene: WheelScene): WheelElement[] {
  return [
    ...scene.sectors.map((s) => ({ focus: s.focus, box: sectorBox(s.a0, s.a1, scene.heartRadius, scene.radius) })),
    ...scene.districts
      .filter((d) => !scene.sectors.some((s) => s.focus === d.focus))
      .map((d) => ({ focus: d.focus, box: sectorBox(d.band.a0, d.band.a1, d.band.r0, d.band.r1) })),
    ...scene.beings.map((b) => ({
      focus: `being:${b.id}`,
      box: { x: b.x - b.r, y: b.y - b.r, width: b.r * 2, height: b.r * 2 },
    })),
  ];
}

/** The beings an element holds at this level: itself, or everyone in its direction or kind. */
export function beingsOf(scene: WheelScene, focus: string): string[] {
  const { kind, name } = parseFocus(focus);
  if (kind === 'being') return scene.byId.has(name) ? [name] : [];
  if (kind === 'direction') return scene.beings.filter((b) => b.sector === name).map((b) => b.id);
  if (kind === 'kind') {
    const slash = name.indexOf('/');
    return scene.beings
      .filter((b) => b.sector === name.slice(0, slash) && b.kind === name.slice(slash + 1))
      .map((b) => b.id);
  }
  return [];
}

/** The beings whose centre an area takes in. */
export function beingsInRegion(scene: WheelScene, region: WheelBox): string[] {
  return scene.beings
    .filter((b) => boxesOverlap({ x: b.x, y: b.y, width: 0.001, height: 0.001 }, region))
    .map((b) => b.id);
}

// ── Marks ───────────────────────────────────────────────────────────────────

export type WheelMarkKind = 'comment' | 'question' | 'looks_good' | 'delete';
export type WheelMarkStatus = 'open' | 'answered' | 'resolved';

export interface WheelMarkAuthor {
  id: string;
  name: string;
  role: 'person' | 'agent';
}

export interface WheelMark {
  id: string;
  kind: WheelMarkKind;
  elements?: string[];
  region?: WheelBox;
  /** The level it was made on, as the path joined with ` › `. Absent: the whole wheel. */
  level?: string;
  text: string;
  author: WheelMarkAuthor;
  at: string;
  status: WheelMarkStatus;
  replies?: { author: WheelMarkAuthor; text: string; at: string }[];
}

/** What a hand gives. The host stamps the rest with `stampMark`. */
export interface WheelMarkDraft {
  kind: WheelMarkKind;
  elements?: string[];
  region?: WheelBox;
  level?: string;
  text: string;
}

export const LEVEL_SEPARATOR = ' › ';
export const levelName = (path: WheelPath): string | undefined =>
  path.length ? path.join(LEVEL_SEPARATOR) : undefined;

export function stampMark(draft: WheelMarkDraft, author: WheelMarkAuthor, id: string, at: string): WheelMark {
  return { id, ...draft, author, at, status: 'open' };
}

/** Add a reply. The other side's word answers a mark, one's own opens it again, and a resolved mark stays resolved. */
export function replyToMark(mark: WheelMark, author: WheelMarkAuthor, text: string, at: string): WheelMark {
  return {
    ...mark,
    status: mark.status === 'resolved' ? 'resolved' : author.role !== mark.author.role ? 'answered' : 'open',
    replies: [...(mark.replies ?? []), { author, text, at }],
  };
}

/**
 * Where a mark's pin sits at this level, or `null` when nothing it points at is
 * drawn here. A mark on a being follows the being into any level. A mark on an
 * area alone belongs to the level it was drawn on.
 */
export function markSeat(scene: WheelScene, mark: Pick<WheelMark, 'elements' | 'region' | 'level'>): { x: number; y: number } | null {
  // A direction or a kind is an arc, and the top of its box can lie in the
  // next direction. Its pin stands in the middle of the arc.
  const only = mark.elements?.length === 1 ? mark.elements[0] : undefined;
  const sector = scene.sectors.find((s) => s.focus === only);
  if (sector) return polar((scene.heartRadius + scene.radius) / 2, (sector.a0 + sector.a1) / 2);
  const band = scene.districts.find((d) => d.focus === only)?.band;
  if (band) return polar((band.r0 + band.r1) / 2, (band.a0 + band.a1) / 2);
  const elements = wheelElementsByFocus(scene, mark.elements ?? []);
  const box =
    unionBoxes(elements) ?? (mark.region && mark.level === levelName(scene.path) ? mark.region : null);
  return box ? { x: box.x + box.width / 2, y: box.y } : null;
}

export interface MarkPin<M> {
  mark: M;
  seat: { x: number; y: number };
  /** Its number, from its place in the whole list, so it is the same on every level. */
  n: number;
  /** How many pins before it stand on the same seat. */
  nth: number;
}

/** The pins of this level. Marks on one being share its seat, so each says how many stand there before it. */
export function pinMarks<M extends Pick<WheelMark, 'elements' | 'region' | 'level' | 'status'>>(scene: WheelScene, marks: readonly M[]): MarkPin<M>[] {
  const taken = new Map<string, number>();
  return marks.flatMap((mark, i) => {
    const seat = mark.status === 'resolved' ? null : markSeat(scene, mark);
    if (!seat) return [];
    const key = `${seat.x},${seat.y}`;
    const nth = taken.get(key) ?? 0;
    taken.set(key, nth + 1);
    return [{ mark, seat, n: i + 1, nth }];
  });
}

export function wheelElementsByFocus(scene: WheelScene, focuses: readonly string[]): WheelBox[] {
  if (!focuses.length) return [];
  const want = new Set(focuses);
  return wheelElements(scene).filter((e) => want.has(e.focus)).map((e) => e.box);
}
