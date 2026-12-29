'use client';

/**
 * @medicine-wheel/graph-viz/wheel — WheelCanvas
 *
 * The whole wheel as one surface a person moves through by hand. It is the
 * stateloom canvas's way of working (jgwill/smcraft, `bridge-canvas`), brought
 * to a round world of a thousand beings:
 *
 *   · props in, callbacks out. The host owns the data and every write;
 *   · one viewport: zoom under the pointer, two-finger pinch, fit;
 *   · drill: whole wheel → direction → kind → one being and its relatives,
 *     with a breadcrumb back;
 *   · threads routed together and labels settled, or left out;
 *   · a stage: a tour lights things and says one sentence about each;
 *   · marks: point at beings or an area, say something, and the thread stays;
 *   · weaving a relation in two taps, and a menu under right-click or a held
 *     finger;
 *   · everything reachable from the keyboard and announced.
 *
 * How it stays quick: the resting wheel is a handful of merged paths that only
 * change with the scene. Hover, selection, tours and drags draw a small lit
 * layer over it, and pan and zoom change one transform.
 */

import React, {
  forwardRef,
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type { DirectionName, NodeType } from '@medicine-wheel/ontology-core';

import type { MWGraphData, MWGraphLink, MWGraphNode, MWGraphNodePositions } from '../types.js';
import {
  elide,
  labelWidth,
  scaleStep,
  settleLabels,
  spotsAlong,
  spotsAround,
  type LabelAsk,
  type SettledLabel,
} from './labels.js';
import { routeThread, threadAt, type WheelThread } from './routes.js';
import {
  HEART,
  SUNWISE,
  beingAt,
  districtAt,
  findBeings,
  focusLabel,
  indexWheel,
  keepInDirection,
  kindLabel,
  kindOf,
  layoutWheelScene,
  polar,
  sectorAt,
  stepToward,
  type WheelBeing,
  type WheelPath,
  type WheelRelation,
  type WheelScene,
} from './scene.js';
import {
  beingsInRegion,
  beingsOf,
  holdFor,
  levelName,
  pinMarks,
  sunwiseTour,
  wheelElementsByFocus,
  type WheelMark,
  type WheelMarkDraft,
  type WheelMarkKind,
  type WheelTour,
} from './stage.js';
import { WHEEL_CANVAS_CSS } from './styles.js';
import {
  boxesOverlap,
  fitBox,
  panBy,
  screenToWorld,
  unionBoxes,
  viewportBetween,
  worldToScreen,
  zoomAt,
  zoomTo,
  type WheelBox,
  type WheelPoint,
  type WheelViewport,
} from './viewport.js';

// ── Props ───────────────────────────────────────────────────────────────────

export interface WheelCanvasProps {
  data: MWGraphData;
  /** Canvas height (CSS). Width fills the container. Default 600. */
  height?: number | string;
  /** Default true. */
  darkMode?: boolean;
  className?: string;
  /** The level shown, as focus names. Uncontrolled when absent. */
  path?: WheelPath;
  defaultPath?: WheelPath;
  onPathChange?: (path: string[]) => void;
  /** Print names. Default true. */
  showLabels?: boolean;
  /** Flights, blooms and the flow along gold threads. Default true; the system's reduced-motion setting wins. */
  animationsEnabled?: boolean;
  /** Default true. */
  showMiniMap?: boolean;
  /** Size of every word on the canvas at first. The A− and A+ buttons change it. Default 1. */
  textScale?: number;
  onTextScaleChange?: (scale: number) => void;
  /** Keep one direction lit. */
  highlightDirection?: DirectionName;
  onSelect?: (node: MWGraphNode | null) => void;
  /** "Open" on the card and in the menu, and the `o` key. */
  onNodeOpen?: (node: MWGraphNode) => void;
  /** Seats a person chose on the whole wheel. */
  nodePositions?: MWGraphNodePositions;
  /** A being was left somewhere else in its own direction. Absent: beings do not move. */
  onNodeMove?: (id: string, position: WheelPoint) => void;
  /** A relation was woven. Absent: no weaving. */
  onRelationCreate?: (sourceId: string, targetId: string, relationType: string) => void;
  onNodeCreateRequest?: (request: { name: string; type: NodeType; direction?: DirectionName; position: WheelPoint }) => void;
  onEdgeCeremonyRequest?: (link: MWGraphLink) => void;
  onEdgeDeleteRequest?: (link: MWGraphLink) => void;
  marks?: readonly WheelMark[];
  /** A person said something about the wheel. Absent: no marking. */
  onMarkAdd?: (draft: WheelMarkDraft) => void;
  onMarkReply?: (id: string, text: string) => void;
  onMarkResolve?: (id: string) => void;
  /** The tour the play button starts. Default: a sunwise walk counted from the data. */
  tour?: WheelTour;
  /** Start `tour` when this value changes. */
  tourKey?: string | number;
}

export interface WheelCanvasHandle {
  fit(): void;
  /** Select a being, going to the whole wheel first when this level does not hold it. */
  show(id: string): void;
  play(): void;
  element(): SVGSVGElement | null;
}

// ── Shapes ──────────────────────────────────────────────────────────────────

const f = (v: number): string => String(Math.round(v * 10) / 10);
const poly = (points: WheelPoint[]): string => `M${points.map((p) => `${f(p.x)} ${f(p.y)}`).join('L')}Z`;
/** A circle as two half turns. The chord is exactly twice the printed radius, or the halves bulge. */
const round = (x: number, y: number, radius: number): string => {
  const r = Math.round(radius * 10) / 10;
  return `M${f(x - r)} ${f(y)}a${f(r)} ${f(r)} 0 1 0 ${f(r * 2)} 0a${f(r)} ${f(r)} 0 1 0 ${f(-r * 2)} 0Z`;
};
const around = (x: number, y: number, r: number, turns: number, start: number, inner = 1): string =>
  poly(
    Array.from({ length: inner === 1 ? turns : turns * 2 }, (_, i) => {
      const p = polar(inner !== 1 && i % 2 ? r * inner : r, start + (i * 360) / (inner === 1 ? turns : turns * 2));
      return { x: x + p.x, y: y + p.y };
    }),
  );

/** A node type is a shape, so it can be told without its colour. */
export function beingShape(type: NodeType, x: number, y: number, r: number): string {
  switch (type) {
    case 'human':
      return around(x, y, r * 1.12, 5, -90);
    case 'land':
      return around(x, y, r * 1.18, 4, 45);
    case 'spirit':
      return around(x, y, r * 1.3, 4, -90, 0.45);
    case 'ancestor':
      return around(x, y, r * 1.25, 3, -90);
    case 'future':
      return around(x, y, r * 1.1, 6, 0);
    case 'agent':
      return around(x, y, r * 1.22, 4, 0);
    case 'circle':
      return round(x, y, r) + round(x, y, r * 0.5);
    default:
      return round(x, y, r);
  }
}

const SHAPES: { type: NodeType; says: string }[] = [
  { type: 'knowledge', says: 'knowledge' },
  { type: 'human', says: 'human' },
  { type: 'agent', says: 'agent' },
  { type: 'circle', says: 'circle' },
  { type: 'land', says: 'land' },
  { type: 'spirit', says: 'spirit' },
  { type: 'ancestor', says: 'ancestor' },
  { type: 'future', says: 'future' },
];

function arc(r: number, a0: number, a1: number, sweep: 0 | 1): string {
  const [from, to] = sweep ? [a0, a1] : [a1, a0];
  const p = polar(r, from);
  const q = polar(r, to);
  return `M${f(p.x)} ${f(p.y)}A${f(r)} ${f(r)} 0 ${a1 - a0 > 180 ? 1 : 0} ${sweep} ${f(q.x)} ${f(q.y)}`;
}

function ringSector(r0: number, r1: number, a0: number, a1: number): string {
  if (a1 - a0 >= 359.9) return round(0, 0, r1) + round(0, 0, r0);
  const p = [polar(r1, a0), polar(r1, a1), polar(r0, a1), polar(r0, a0)];
  const big = a1 - a0 > 180 ? 1 : 0;
  return (
    `M${f(p[0].x)} ${f(p[0].y)}A${f(r1)} ${f(r1)} 0 ${big} 1 ${f(p[1].x)} ${f(p[1].y)}` +
    `L${f(p[2].x)} ${f(p[2].y)}A${f(r0)} ${f(r0)} 0 ${big} 0 ${f(p[3].x)} ${f(p[3].y)}Z`
  );
}

const sectorClass = (d?: string): string => `mwc-${d ?? HEART}`;
const TYPE_OPTIONS: NodeType[] = ['human', 'land', 'spirit', 'ancestor', 'future', 'knowledge'];

// ── The resting layers ──────────────────────────────────────────────────────

/** How a sector's name is lettered on the hoop, or `null` when the hoop is too short for it. */
function rimWords(scene: WheelScene, i: number) {
  const s = scene.sectors[i];
  const many = scene.sectors.length > 4;
  const letter = Math.max(15, scene.radius * 0.052);
  const hoop = Math.max(4, scene.radius * 0.013);
  const size = many ? letter * 0.62 : letter;
  const middle = (((s.a0 + s.a1) / 2) % 360 + 360) % 360;
  const under = middle > 20 && middle < 160;
  const words = `${s.label}${s.sublabel ? ` · ${s.sublabel}` : ''} ${s.count.toLocaleString()}`;
  const width = labelWidth(words, size) * 1.12;
  // The letters stand on the hoop, or hang under it where the wheel turns them over.
  const at = under ? scene.radius + hoop + size * 0.95 : scene.radius + hoop + size * 0.35;
  if (width > ((s.a1 - s.a0) * Math.PI * at) / 180) return null;
  return { size, under, at, half: ((width / 2) * 180) / (Math.PI * at), centre: (s.a0 + s.a1) / 2 };
}

/** The ground the rim lettering stands on, in screen px, so no being's name prints over a direction's. */
function rimPlates(scene: WheelScene, scale: number): WheelBox[] {
  return scene.sectors.flatMap((_, i) => {
    const w = rimWords(scene, i);
    if (!w) return [];
    const middle = w.at + (w.under ? -0.35 : 0.35) * w.size;
    const steps = Math.max(1, Math.ceil((w.half * 2 * Math.PI * w.at) / 180 / w.size));
    return Array.from({ length: steps + 1 }, (_unused, k) => {
      const p = polar(middle, w.centre - w.half + (w.half * 2 * k) / steps);
      const side = w.size * scale;
      return { x: p.x * scale - side / 2, y: p.y * scale - side / 2, width: side, height: side };
    });
  });
}

const Ground = memo(function Ground({ scene, uid, lit }: { scene: WheelScene; uid: string; lit: string }) {
  const { radius, heartRadius } = scene;
  const hoop = Math.max(4, radius * 0.013);
  const on = lit ? lit.split('\n') : [];
  return (
    <g>
      {scene.sectors.map((s, i) => {
        const words = rimWords(scene, i);
        return (
          <g key={s.focus} className={sectorClass(s.direction)}>
            <path
              className={`mwc-ground${on.includes(s.focus) ? ' mwc-ground--on' : ''}`}
              fillRule="evenodd"
              d={ringSector(heartRadius, radius, s.a0, s.a1)}
            />
            <path className="mwc-hoop" strokeWidth={hoop} d={s.a1 - s.a0 >= 359.9 ? round(0, 0, radius) : arc(radius, s.a0, s.a1, 1)} />
            {words && (
              <>
                <path id={`${uid}-s${i}`} fill="none" d={arc(words.at, s.a0, Math.min(s.a1, s.a0 + 359), words.under ? 0 : 1)} />
                <text className="mwc-letter" fontSize={words.size}>
                  <textPath href={`#${uid}-s${i}`} startOffset="50%" textAnchor="middle">
                    {s.label}
                    {s.sublabel && <tspan>{` · ${s.sublabel}`}</tspan>}
                    <tspan>{` ${s.count.toLocaleString()}`}</tspan>
                  </textPath>
                </text>
              </>
            )}
          </g>
        );
      })}
      {scene.districts.map((d) => (
        <path
          key={d.focus}
          className={`mwc-band ${sectorClass(d.direction)}`}
          d={d.band.a1 - d.band.a0 >= 359.9 ? round(0, 0, d.band.r0 - 6) : arc(d.band.r0 - 6, d.band.a0, d.band.a1, 1)}
        />
      ))}
      <circle className="mwc-hub" r={heartRadius} />
      {(scene.level === 'direction' || scene.level === 'kind') && (
        <text className="mwc-heart-word" y={5} fontSize={Math.min(18, (heartRadius * 3) / Math.max(6, scene.title.length))}>
          {scene.title}
        </text>
      )}
    </g>
  );
});

/** Every thread and every being at rest, merged into one path per look. */
const Resting = memo(function Resting({ scene }: { scene: WheelScene }) {
  const looks = useMemo(() => {
    const plain: string[] = [];
    const gold: string[] = [];
    for (const t of scene.threads) (t.ceremony ? gold : plain).push(t.path);
    const seats = new Map<string, string[]>();
    for (const b of scene.beings) {
      const held = seats.get(b.sector) ?? [];
      held.push(beingShape(b.type, b.x, b.y, b.r));
      seats.set(b.sector, held);
    }
    return { plain: plain.join(''), gold: gold.join(''), seats: [...seats].map(([s, d]) => [s, d.join('')] as const) };
  }, [scene]);
  return (
    <g>
      <path className="mwc-threads" d={looks.plain} />
      <path className="mwc-threads mwc-threads--gold" d={looks.gold} />
      {looks.seats.map(([sector, d]) => (
        <path key={sector} className={`mwc-seats ${sectorClass(sector)}`} fillRule="evenodd" d={d} />
      ))}
    </g>
  );
});

/**
 * The labels near the pane. All of them are settled, so a label never jumps as
 * the wheel moves, and only those within reach of the eye are put on the page.
 * The window moves by half panes, so most of a pan changes nothing.
 */
function nearPane(labels: readonly SettledLabel[], col: number, row: number, w: number, h: number): SettledLabel[] {
  const x0 = (col - 1) * (w / 2);
  const y0 = (row - 1) * (h / 2);
  const pane = { x: x0, y: y0, width: w * 2, height: h * 2 };
  return labels.filter((l) => boxesOverlap(l.box, pane));
}

const Words = memo(function Words({
  labels,
  size,
  scale,
  look,
}: {
  labels: readonly SettledLabel[];
  size: number;
  scale: number;
  look: (id: string) => string;
}) {
  return (
    <g fontSize={size / scale} strokeWidth={(size * 0.32) / scale} pointerEvents="none">
      {labels.map((l) => (
        <text key={l.id} x={l.x} y={l.y} textAnchor={l.anchor} className={`mwc-word ${look(l.id)}`}>
          {l.text}
        </text>
      ))}
    </g>
  );
});

// ── Gestures ────────────────────────────────────────────────────────────────

const TOUCH_SLOP = 8;
const MOUSE_SLOP = 3;
const LONG_PRESS_MS = 500;
/** Below this radius on screen a being is a speck: a click selects it, a double-click opens what it stands in. */
const SPECK_PX = 7;
/** Px at the bottom of the pane kept for the controls when a level is framed. */
const HUD_ROOM = 48;

type Press =
  | { kind: 'pan'; id: number; x: number; y: number; start: WheelViewport; moved: boolean; hit: Hit; slop: number }
  | { kind: 'move'; id: number; x: number; y: number; being: WheelBeing; moved: boolean; slop: number }
  | { kind: 'lasso'; id: number; x: number; y: number; from: WheelPoint; moved: boolean; hit: Hit; slop: number }
  | { kind: 'pinch'; a: number; b: number; dist: number; mid: WheelPoint; start: WheelViewport };

interface Hit {
  being: WheelBeing | null;
  thread: WheelThread | null;
}

type Popup =
  | { kind: 'menu'; at: WheelPoint; world: WheelPoint; hit: Hit; confirm?: boolean; create?: boolean }
  | { kind: 'compose'; at: WheelPoint; draft: Omit<WheelMarkDraft, 'text' | 'kind'> }
  | { kind: 'thread'; at: WheelPoint; id: string }
  | { kind: 'weave'; at: WheelPoint; from: string; to: string }
  | null;

const HELP: [string, string][] = [
  ['Drag', 'move the wheel'],
  ['Ctrl/⌘ + wheel, pinch', 'zoom where you point'],
  ['Click', 'select a being or a relation'],
  ['Double-click', 'step inside a being, a kind or a direction'],
  ['Right-click, held finger', 'menu'],
  ['← ↑ ↓ →', 'go to the next being that way'],
  ['N / P', "walk the selected being's relations"],
  ['Enter', 'follow the relation, or step inside'],
  ['Backspace, Esc', 'step back out'],
  ['/', 'find a being'],
  ['T', 'walk the wheel sunwise'],
  ['M', 'mark: tap or draw an area, then say something'],
  ['W', 'weave a relation: tap one being, then the other'],
  ['+ − 0', 'zoom in, out, whole level'],
];

const plainWord = (): string => '';
const countRelations = (n: number): string => `${n} ${n === 1 ? 'relation' : 'relations'}`;

const typing = (target: EventTarget | null): boolean => {
  const el = target as HTMLElement | null;
  return !!el?.closest?.('input,textarea,select,[contenteditable=true]');
};

const calm = (): boolean =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

// ── Component ───────────────────────────────────────────────────────────────

export const WheelCanvas = forwardRef<WheelCanvasHandle, WheelCanvasProps>(function WheelCanvas(props, ref) {
  const {
    data,
    height = 600,
    darkMode = true,
    className,
    showLabels = true,
    animationsEnabled = true,
    showMiniMap = true,
    highlightDirection,
    nodePositions,
    marks,
  } = props;
  const uid = `mwc${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const paneRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const findRef = useRef<HTMLInputElement>(null);
  const callbacks = useRef(props);
  callbacks.current = props;

  // ── Where we are ──
  const [ownPath, setOwnPath] = useState<string[]>([...(props.defaultPath ?? [])]);
  const wanted = props.path ?? ownPath;
  const [depth, setDepth] = useState<1 | 2>(1);
  const index = useMemo(() => indexWheel(data), [data]);
  const wantedKey = wanted.join('\n');
  const scene = useMemo(
    () => layoutWheelScene(index, wantedKey ? wantedKey.split('\n') : [], { depth, positions: nodePositions }),
    [index, wantedKey, depth, nodePositions],
  );
  const goTo = useCallback((path: string[]) => {
    setOwnPath(path);
    callbacks.current.onPathChange?.(path);
  }, []);

  // ── What is in hand ──
  const [selected, setSelected] = useState<string | null>(null);
  const [heldThread, setHeldThread] = useState<string | null>(null);
  const [hover, setHover] = useState<{ being?: string; thread?: string; sector?: string } | null>(null);
  const [popup, setPopup] = useState<Popup>(null);
  const [mode, setMode] = useState<'move' | 'mark' | 'weave'>('move');
  const [weaveFrom, setWeaveFrom] = useState<string | null>(null);
  const [help, setHelp] = useState(false);
  const [query, setQuery] = useState('');
  const [said, setSaid] = useState('');
  const [textScale, setTextScale] = useState(props.textScale ?? 1);
  useEffect(() => {
    if (props.textScale !== undefined) setTextScale(props.textScale);
  }, [props.textScale]);

  const select = useCallback(
    (id: string | null) => {
      setSelected(id);
      setHeldThread(null);
      const node = id ? index.nodes.get(id) ?? null : null;
      callbacks.current.onSelect?.(node);
      if (node) {
        setSaid(
          `${node.label}, ${kindLabel(kindOf(node))}, ${node.direction ?? 'at the heart'}, ${countRelations(index.relations.get(node.id)?.length ?? 0)}`,
        );
      }
    },
    [index],
  );

  // ── The view ──
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [view, setView] = useState<WheelViewport>({ x: 0, y: 0, scale: 1 });
  const viewRef = useRef(view);
  viewRef.current = view;
  const touched = useRef(false);
  const flight = useRef(0);
  const moving = animationsEnabled;

  const land = useCallback((v: WheelViewport) => {
    cancelAnimationFrame(flight.current);
    viewRef.current = v;
    setView(v);
  }, []);
  const fly = useCallback(
    (to: WheelViewport) => {
      cancelAnimationFrame(flight.current);
      if (!moving || calm() || !size.w) return land(to);
      const from = viewRef.current;
      const start = performance.now();
      const tick = (now: number): void => {
        const t = Math.min(1, (now - start) / 420);
        const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        const v = viewportBetween(from, to, eased, size.w, size.h);
        viewRef.current = v;
        setView(v);
        if (t < 1) flight.current = requestAnimationFrame(tick);
      };
      flight.current = requestAnimationFrame(tick);
    },
    [land, moving, size.w, size.h],
  );
  useEffect(() => () => cancelAnimationFrame(flight.current), []);

  // The controls stand along the bottom, so the wheel is framed above them.
  const fitView = useMemo(
    () => fitBox(scene.bounds, size.w, size.h - HUD_ROOM, { padding: 6 }),
    [scene.bounds, size.w, size.h],
  );
  const fit = useCallback(() => {
    touched.current = false;
    fly(fitView);
  }, [fly, fitView]);

  useLayoutEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    const measure = (): void => {
      const w = pane.clientWidth;
      const h = pane.clientHeight;
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(pane);
    return () => watch.disconnect();
  }, []);

  // A new level is framed. A resize is framed too, until a hand has moved the view.
  const levelKey = scene.path.join('\n');
  const framed = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!size.w) return;
    const fresh = framed.current !== levelKey;
    if (fresh || !touched.current) land(fitView);
    if (fresh) touched.current = false;
    framed.current = levelKey;
  }, [levelKey, fitView, size.w, land]);

  /** Bring world boxes to the middle, no closer than reading distance. */
  const frame = useCallback(
    (boxes: WheelBox[]) => {
      const box = unionBoxes(boxes);
      if (!box || !size.w) return;
      touched.current = true;
      fly(fitBox(box, size.w, size.h, { padding: Math.min(size.w, size.h) * 0.16, maxScale: Math.max(1.5, fitView.scale * 1.6) }));
    },
    [fly, fitView.scale, size.w, size.h],
  );
  /** Pan only as far as needed for a being to be on screen. */
  const reveal = useCallback(
    (id: string) => {
      const b = scene.byId.get(id);
      if (!b || !size.w) return;
      const v = viewRef.current;
      const p = worldToScreen(v, b);
      const pad = 90;
      const dx = p.x < pad ? pad - p.x : p.x > size.w - pad ? size.w - pad - p.x : 0;
      const dy = p.y < pad ? pad - p.y : p.y > size.h - pad ? size.h - pad - p.y : 0;
      if (dx || dy) {
        touched.current = true;
        fly(panBy(v, dx, dy));
      }
    },
    [scene, size.w, size.h, fly],
  );

  const pending = useRef<string | null>(null);
  const show = useCallback(
    (id: string) => {
      if (!index.nodes.has(id)) return;
      select(id);
      if (scene.byId.has(id)) {
        const b = scene.byId.get(id)!;
        frame([{ x: b.x - 90, y: b.y - 90, width: 180, height: 180 }]);
      } else {
        pending.current = id;
        goTo([]);
      }
    },
    [frame, goTo, index, scene, select],
  );
  useEffect(() => {
    const id = pending.current;
    if (!id || !size.w || !scene.byId.has(id)) return;
    pending.current = null;
    const b = scene.byId.get(id)!;
    frame([{ x: b.x - 90, y: b.y - 90, width: 180, height: 180 }]);
  }, [scene, size.w, frame]);

  // `data.focusedNodeId` keeps its meaning from the other renderers.
  const focused = data.focusedNodeId;
  const shownFocus = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!focused || shownFocus.current === focused || !size.w || !index.nodes.has(focused)) return;
    shownFocus.current = focused;
    show(focused);
  }, [focused, index, show, size.w]);

  const stepInto = useCallback(
    (focus: string) => {
      const path = scene.path;
      const at = path.indexOf(focus);
      setPopup(null);
      setHover(null);
      if (focus.startsWith('being:')) select(focus.slice(6));
      else select(null);
      goTo(at >= 0 ? path.slice(0, at + 1) : focus.startsWith('kind:')
        ? [`direction:${focus.slice(5, focus.indexOf('/'))}`, focus]
        : focus.startsWith('direction:') ? [focus] : [...path, focus]);
    },
    [goTo, scene.path, select],
  );
  const stepOut = useCallback(() => {
    if (scene.path.length) goTo(scene.path.slice(0, -1));
  }, [goTo, scene.path]);

  // ── The stage ──
  const ownTour = useMemo(() => props.tour ?? sunwiseTour(index), [props.tour, index]);
  const [step, setStep] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const now = step === null ? null : ownTour.steps[step] ?? null;
  const play = useCallback(() => {
    select(null);
    setPopup(null);
    setMode('move');
    setStep((s) => s ?? 0);
    setPlaying(true);
  }, [select]);
  const closeTour = useCallback(() => {
    setStep(null);
    setPlaying(false);
    fit();
  }, [fit]);
  useEffect(() => {
    if (props.tourKey !== undefined) {
      setStep(0);
      setPlaying(true);
    }
  }, [props.tourKey]);
  const goToRef = useRef(goTo);
  goToRef.current = goTo;
  const nowPath = now ? (now.path ?? []).join('\n') : null;
  useEffect(() => {
    if (nowPath !== null && nowPath !== levelKey) goToRef.current(nowPath ? nowPath.split('\n') : []);
    // Only a new step moves the level: a person may look elsewhere while paused.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, nowPath]);
  useEffect(() => {
    if (!now || !playing || step === null) return;
    const timer = setTimeout(() => {
      if (step + 1 < ownTour.steps.length) setStep(step + 1);
      else setPlaying(false);
    }, holdFor(now));
    return () => clearTimeout(timer);
  }, [now, playing, step, ownTour]);
  useEffect(() => {
    if (!now || !size.w || nowPath !== levelKey) return;
    const boxes = now.region ? [now.region] : wheelElementsByFocus(scene, now.focus ? [now.focus] : now.spotlight ?? []);
    if (boxes.length) frame(boxes);
    else fly(fitView);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, levelKey, size.w, size.h]);

  // ── What is lit ──
  const threadByKey = useMemo(() => new Map(scene.threads.map((t) => [t.key, t])), [scene]);
  const threadsOf = useMemo(() => {
    const out = new Map<string, WheelThread[]>();
    for (const t of scene.threads) {
      for (const id of t.source === t.target ? [t.source] : [t.source, t.target]) {
        const held = out.get(id);
        if (held) held.push(t);
        else out.set(id, [t]);
      }
    }
    return out;
  }, [scene]);
  const found = useMemo(() => findBeings(index, query), [index, query]);
  const stageLit = now ? [...(now.focus ? [now.focus] : []), ...(now.spotlight ?? [])] : null;
  const stageKey = stageLit?.join('\n') ?? '';

  const lit = useMemo(() => {
    const beings = new Set<string>();
    const threads = new Map<string, WheelThread>();
    const main = new Set<string>();
    const thread = hover?.thread ?? heldThread;
    const held = thread ? threadByKey.get(thread) : undefined;
    const being = hover?.being ?? (held && !hover ? undefined : selected ?? undefined);
    if (held && !hover?.being) {
      threads.set(held.key, held);
      for (const id of [held.source, held.target]) {
        beings.add(id);
        main.add(id);
      }
    }
    if (being && scene.byId.has(being)) {
      beings.add(being);
      main.add(being);
      for (const t of threadsOf.get(being) ?? []) {
        threads.set(t.key, t);
        beings.add(t.source);
        beings.add(t.target);
      }
    }
    if (!beings.size) {
      const focuses = stageKey ? stageKey.split('\n') : highlightDirection ? [`direction:${highlightDirection}`] : [];
      for (const focus of focuses) for (const id of beingsOf(scene, focus)) beings.add(id);
      if (stageKey) {
        // A spotlight on both ends of a gold thread lights the thread.
        for (const t of scene.threads) if (t.ceremony && beings.has(t.source) && beings.has(t.target)) threads.set(t.key, t);
      }
    }
    if (query.trim() && found.length && !hover?.being) for (const n of found) if (scene.byId.has(n.id)) beings.add(n.id);
    return { beings, threads: [...threads.values()], main, held };
  }, [hover, heldThread, selected, scene, threadByKey, threadsOf, stageKey, highlightDirection, query, found]);
  const dim = lit.beings.size > 0;

  // ── Words ──
  const fontSize = 12.5 * textScale;
  // Resettling waits for the hand: until it is done the words of the last step
  // scale with the wheel, so a zoom never stops for them.
  const bucket = useDeferredValue(scaleStep(view.scale));
  const closeness = Math.max(1, bucket / scaleStep(fitView.scale || 1));
  const districtWords = useMemo(() => {
    if (scene.level !== 'wheel' || !showLabels) return [];
    const asks: LabelAsk[] = [...scene.districts]
      .sort((a, b) => b.count - a.count)
      .map((d) => ({
        id: d.focus,
        text: `${d.label} ${d.count}`,
        spots: [0.5, 0.36, 0.64, 0.24, 0.76, 0.14, 0.86].map((t) =>
          polar(d.band.r0 - 6, d.band.a0 + (d.band.a1 - d.band.a0) * t),
        ),
      }));
    return settleLabels(asks, { scale: bucket, fontSize: fontSize * 1.04, margin: 4, taken: rimPlates(scene, bucket) });
  }, [scene, bucket, fontSize, showLabels]);
  const byDegree = useMemo(() => [...scene.beings].sort((a, b) => b.degree - a.degree || (a.id < b.id ? -1 : 1)), [scene]);
  const restingWords = useMemo(() => {
    if (!showLabels) return [];
    const room = Math.max(10, Math.round((size.w * size.h) / 26000 / (textScale * textScale)));
    return settleLabels(
      byDegree.map((b) => ({ id: b.id, text: elide(b.label, 30), spots: spotsAround(b, bucket, fontSize) })),
      {
        scale: bucket,
        fontSize,
        budget: Math.round(room * closeness * closeness),
        taken: [...rimPlates(scene, bucket), ...districtWords.map((w) => w.box)],
      },
    );
  }, [scene, byDegree, bucket, closeness, districtWords, fontSize, showLabels, size.w, size.h, textScale]);

  // Label plates are in px at `bucket`, so the pane is placed in the same px.
  const col = size.w ? Math.floor((-view.x * (bucket / view.scale)) / (size.w / 2)) : 0;
  const row = size.h ? Math.floor((-view.y * (bucket / view.scale)) / (size.h / 2)) : 0;
  const wordsHere = useMemo(() => nearPane(restingWords, col, row, size.w, size.h), [restingWords, col, row, size.w, size.h]);

  const litWords = useMemo(() => {
    if (!dim) return { beings: [] as SettledLabel[], threads: [] as SettledLabel[] };
    const crowd = lit.beings.size > 160;
    const order = byDegree
      .filter((b) => lit.beings.has(b.id))
      .sort((a, b) => Number(lit.main.has(b.id)) - Number(lit.main.has(a.id)));
    const beings = settleLabels(
      order.map((b) => ({ id: b.id, text: elide(b.label, lit.main.has(b.id) ? 60 : 34), spots: spotsAround(b, bucket, fontSize) })),
      { scale: bucket, fontSize, budget: crowd ? 18 : 60, taken: rimPlates(scene, bucket) },
    );
    const threads = lit.threads.length > 40 && !lit.held
      ? []
      : settleLabels(
          (lit.held ? [lit.held] : lit.threads)
            .filter((t) => t.link.label)
            .map((t) => ({ id: t.key, text: kindLabel(t.link.label!), spots: spotsAlong(t.at) })),
          { scale: bucket, fontSize: fontSize * 0.92, taken: beings.map((w) => w.box) },
        );
    return { beings, threads };
  }, [dim, scene, lit, byDegree, bucket, fontSize]);

  // ── Arrivals: beings the data did not hold a moment ago ──
  const known = useRef<Set<string> | null>(null);
  const [arrivals, setArrivals] = useState<string[]>([]);
  useEffect(() => {
    const before = known.current;
    known.current = new Set(index.nodes.keys());
    if (!before?.size) return;
    const fresh = [...index.nodes.keys()].filter((id) => !before.has(id));
    if (!fresh.length || fresh.length > 40) return;
    setArrivals(fresh);
    const timer = setTimeout(() => setArrivals([]), 3200);
    return () => clearTimeout(timer);
  }, [index]);

  // ── Hands ──
  const press = useRef<Press | null>(null);
  const fingers = useRef(new Map<number, WheelPoint>());
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number }>({ t: 0, x: 0, y: 0 });
  const spaceHeld = useRef(false);
  const [panning, setPanning] = useState(false);
  const [lasso, setLasso] = useState<WheelBox | null>(null);
  const [ghost, setGhost] = useState<{ id: string; x: number; y: number } | null>(null);
  const [pointer, setPointer] = useState<WheelPoint | null>(null);

  const local = useCallback((e: { clientX: number; clientY: number }): WheelPoint => {
    const rect = svgRef.current?.getBoundingClientRect();
    return { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) };
  }, []);
  const hitAt = useCallback(
    (screen: WheelPoint, coarse: boolean): Hit => {
      const v = viewRef.current;
      const p = screenToWorld(v, screen);
      const being = beingAt(scene, p, (coarse ? 14 : 4) / v.scale);
      if (being) return { being, thread: null };
      // A lit thread answers first. The others answer where they can be told apart.
      const reach = (coarse ? 14 : 6) / v.scale;
      const apart = scene.level === 'being' || v.scale > fitView.scale * 1.8;
      return { being: null, thread: threadAt(lit.threads, p, reach) ?? (apart ? threadAt(scene.threads, p, reach) : null) };
    },
    [scene, lit.threads, fitView.scale],
  );
  const dropHold = (): void => {
    if (hold.current) clearTimeout(hold.current);
    hold.current = null;
  };
  useEffect(() => dropHold, []);

  const openMenu = useCallback((at: WheelPoint, hit: Hit) => {
    if (hit.being) select(hit.being.id);
    setHover(null);
    setPopup({ kind: 'menu', at, world: screenToWorld(viewRef.current, at), hit });
  }, [select]);

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>): void => {
    const at = local(e);
    const coarse = e.pointerType === 'touch';
    fingers.current.set(e.pointerId, at);
    cancelAnimationFrame(flight.current);
    setPopup(null);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // The pointer ended before this line. There is nothing to hold.
    }
    if (fingers.current.size === 2) {
      dropHold();
      setLasso(null);
      setGhost(null);
      const [[a, p], [b, q]] = [...fingers.current];
      press.current = {
        kind: 'pinch',
        a,
        b,
        dist: Math.max(1, Math.hypot(p.x - q.x, p.y - q.y)),
        mid: { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 },
        start: viewRef.current,
      };
      return;
    }
    if (fingers.current.size > 2 || (e.button !== 0 && e.button !== 1)) return;
    const slop = coarse ? TOUCH_SLOP : MOUSE_SLOP;
    const hit = hitAt(at, coarse);
    const grip = e.button === 1 || spaceHeld.current;
    if (mode === 'mark' && !grip) {
      press.current = { kind: 'lasso', id: e.pointerId, ...at, from: screenToWorld(viewRef.current, at), moved: false, hit, slop };
      return;
    }
    // A mouse on a being may move it. A finger there pans: moving a being by
    // touch would fight the gesture that moves the wheel.
    if (hit.being && !coarse && !grip && mode === 'move' && scene.level === 'wheel' && callbacks.current.onNodeMove) {
      press.current = { kind: 'move', id: e.pointerId, ...at, being: hit.being, moved: false, slop };
      return;
    }
    press.current = { kind: 'pan', id: e.pointerId, ...at, start: viewRef.current, moved: false, hit, slop };
    if (coarse) {
      dropHold();
      hold.current = setTimeout(() => {
        press.current = null;
        openMenu(at, hit);
      }, LONG_PRESS_MS);
    }
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>): void => {
    const at = local(e);
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, at);
    const p = press.current;
    if (!p) {
      if (e.pointerType === 'touch' || fingers.current.size) return;
      const hit = hitAt(at, false);
      const world = screenToWorld(viewRef.current, at);
      const next = hit.being
        ? { being: hit.being.id }
        : hit.thread
          ? { thread: hit.thread.key }
          : { sector: sectorAt(scene, world)?.focus };
      setHover((h) =>
        h?.being === next.being && h?.thread === next.thread && h?.sector === next.sector
          ? h
          : next.being || next.thread || next.sector
            ? next
            : null,
      );
      if (mode === 'weave') setPointer(world);
      return;
    }
    if (p.kind === 'pinch') {
      const a = fingers.current.get(p.a);
      const b = fingers.current.get(p.b);
      if (!a || !b) return;
      // Measured against the frame the pinch began in, so it never drifts.
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const zoomed = zoomTo(p.start, p.start.scale * (Math.hypot(a.x - b.x, a.y - b.y) / p.dist), p.mid);
      touched.current = true;
      land(panBy(zoomed, mid.x - p.mid.x, mid.y - p.mid.y));
      return;
    }
    if (p.id !== e.pointerId) return;
    if (!p.moved && Math.hypot(at.x - p.x, at.y - p.y) <= p.slop) return;
    if (!p.moved) {
      p.moved = true;
      dropHold();
      setHover(null);
      if (p.kind === 'pan') setPanning(true);
    }
    if (p.kind === 'pan') {
      touched.current = true;
      land(panBy(p.start, at.x - p.x, at.y - p.y));
    } else if (p.kind === 'move') {
      const seat = keepInDirection(screenToWorld(viewRef.current, at), p.being, scene);
      setGhost({ id: p.being.id, ...seat });
    } else {
      const w = screenToWorld(viewRef.current, at);
      setLasso({
        x: Math.min(p.from.x, w.x),
        y: Math.min(p.from.y, w.y),
        width: Math.abs(w.x - p.from.x),
        height: Math.abs(w.y - p.from.y),
      });
    }
  };

  const compose = (at: WheelPoint, elements: string[], region?: WheelBox): void => {
    const level = levelName(scene.path);
    setPopup({
      kind: 'compose',
      at,
      draft: { ...(elements.length ? { elements } : {}), ...(region ? { region } : {}), ...(level ? { level } : {}) },
    });
    setMode('move');
  };

  const tap = (at: WheelPoint, hit: Hit, doubled: boolean): void => {
    const world = screenToWorld(viewRef.current, at);
    if (mode === 'weave') {
      if (!hit.being) return;
      if (!weaveFrom) {
        setWeaveFrom(hit.being.id);
        setSaid(`Weaving from ${hit.being.label}. Choose the other being.`);
      } else if (weaveFrom !== hit.being.id) {
        setPopup({ kind: 'weave', at, from: weaveFrom, to: hit.being.id });
        setMode('move');
        setWeaveFrom(null);
        setPointer(null);
      }
      return;
    }
    // Seen from far, a double-click means the ground and not the speck under it.
    const speck = !!hit.being && scene.level !== 'being' && hit.being.r * viewRef.current.scale < SPECK_PX;
    if (hit.being && !(doubled && speck)) {
      if (doubled && hit.being.id !== scene.centre) stepInto(`being:${hit.being.id}`);
      else select(hit.being.id);
      return;
    }
    if (hit.thread) {
      setHeldThread(hit.thread.key);
      return;
    }
    if (doubled && (scene.level === 'wheel' || scene.level === 'direction')) {
      const r = Math.hypot(world.x, world.y);
      if (r < scene.heartRadius && scene.level === 'wheel' && scene.beings.some((b) => b.sector === HEART)) {
        stepInto(`direction:${HEART}`);
        return;
      }
      // Far out, a direction opens. Once a kind can be told from its neighbours, the kind does.
      const district = districtAt(scene, world);
      const sector = sectorAt(scene, world);
      if (district && (scene.level === 'direction' || viewRef.current.scale > fitView.scale * 1.5)) stepInto(district.focus);
      else if (sector?.count) stepInto(sector.focus);
      return;
    }
    select(null);
    setQuery('');
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>): void => {
    const at = local(e);
    fingers.current.delete(e.pointerId);
    dropHold();
    setPanning(false);
    const p = press.current;
    if (!p) return;
    if (p.kind === 'pinch') {
      // The finger still down goes on moving the wheel from where it is.
      const rest = [...fingers.current][0];
      press.current = rest
        ? { kind: 'pan', id: rest[0], ...rest[1], start: viewRef.current, moved: true, hit: { being: null, thread: null }, slop: 0 }
        : null;
      return;
    }
    if (p.id !== e.pointerId) return;
    press.current = null;
    if (e.type === 'pointercancel') {
      setLasso(null);
      setGhost(null);
      return;
    }
    if (p.kind === 'move' && p.moved) {
      if (ghost) callbacks.current.onNodeMove?.(ghost.id, { x: ghost.x, y: ghost.y });
      setGhost(null);
      return;
    }
    if (p.kind === 'lasso') {
      if (p.moved && lasso) {
        const ids = beingsInRegion(scene, lasso);
        compose(at, ids.length <= 30 ? ids.map((id) => `being:${id}`) : [], lasso);
      } else if (p.hit.being) {
        compose(at, [`being:${p.hit.being.id}`]);
      } else {
        const w = screenToWorld(viewRef.current, at);
        const focus = districtAt(scene, w)?.focus ?? sectorAt(scene, w)?.focus;
        if (focus && !focus.startsWith('hop:')) compose(at, [focus]);
      }
      setLasso(null);
      return;
    }
    if (p.moved || e.button === 1) return;
    const t = performance.now();
    const doubled = t - lastTap.current.t < 380 && Math.hypot(at.x - lastTap.current.x, at.y - lastTap.current.y) < 24;
    lastTap.current = doubled ? { t: 0, x: 0, y: 0 } : { t, ...at };
    tap(at, p.kind === 'move' ? { being: p.being, thread: null } : p.hit, doubled);
  };

  // Wheel: pans, and zooms under Ctrl/⌘, which is also how a browser delivers a
  // trackpad pinch. Native, because React's wheel listener cannot be prevented.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault();
      cancelAnimationFrame(flight.current);
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      touched.current = true;
      if (e.ctrlKey || e.metaKey) land(zoomAt(viewRef.current, Math.exp(-e.deltaY * unit * 0.0025), local(e)));
      else if (e.shiftKey) land(panBy(viewRef.current, -(e.deltaX || e.deltaY) * unit, 0));
      else land(panBy(viewRef.current, -e.deltaX * unit, -e.deltaY * unit));
    };
    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [land, local]);

  const zoomBy = (factor: number): void => {
    touched.current = true;
    fly(zoomAt(viewRef.current, factor, { x: size.w / 2, y: size.h / 2 }));
  };
  const toggleMode = (next: 'mark' | 'weave'): void => {
    setPopup(null);
    setWeaveFrom(next === 'weave' && mode !== 'weave' ? selected : null);
    setPointer(null);
    setMode((m) => (m === next ? 'move' : next));
  };

  const relationsHere = selected ? threadsOf.get(selected) ?? [] : [];
  const walkRelations = (by: number): void => {
    if (!relationsHere.length) return;
    const i = relationsHere.findIndex((t) => t.key === heldThread);
    const next = relationsHere[(i + by + relationsHere.length + (i < 0 && by < 0 ? 1 : 0)) % relationsHere.length];
    setHeldThread(next.key);
    const other = next.source === selected ? next.target : next.source;
    setSaid(`${kindLabel(next.link.label ?? 'relation')}, ${next.source === selected ? 'to' : 'from'} ${index.nodes.get(other)?.label ?? other}`);
    reveal(other);
  };

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (typing(e.target)) {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setPopup(null);
        setQuery('');
        svgRef.current?.focus();
      }
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const onButton = !!(e.target as HTMLElement).closest?.('button');
    if (onButton && (e.key === 'Enter' || e.key === ' ')) return;
    const steps: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    let used = true;
    if (steps[e.key]) {
      const next = stepToward(scene, selected, ...steps[e.key]);
      if (next) {
        select(next.id);
        reveal(next.id);
      }
    } else if (e.key === ' ') spaceHeld.current = true;
    else if (e.key === 'n' || e.key === 'p') walkRelations(e.key === 'n' ? 1 : -1);
    else if (e.key === 'Enter') {
      const held = heldThread ? threadByKey.get(heldThread) : undefined;
      if (held && selected) {
        const other = held.source === selected ? held.target : held.source;
        select(other);
        reveal(other);
      } else if (selected && selected !== scene.centre) stepInto(`being:${selected}`);
    } else if (e.key === 'Escape') {
      if (popup) setPopup(null);
      else if (help) setHelp(false);
      else if (mode !== 'move') {
        setMode('move');
        setWeaveFrom(null);
      } else if (now) closeTour();
      else if (heldThread) setHeldThread(null);
      else if (selected && selected !== scene.centre) select(null);
      else if (scene.path.length) stepOut();
      else used = false;
    } else if (e.key === 'Backspace') stepOut();
    else if (e.key === '+' || e.key === '=') zoomBy(1.3);
    else if (e.key === '-') zoomBy(1 / 1.3);
    else if (e.key === '0') fit();
    else if (e.key === '/') findRef.current?.focus();
    else if (e.key === '?') setHelp((h) => !h);
    else if (e.key === 't') (now ? closeTour : play)();
    else if (e.key === 'm' && props.onMarkAdd) toggleMode('mark');
    else if (e.key === 'w' && props.onRelationCreate) toggleMode('weave');
    else if (e.key === 'o' && selected) props.onNodeOpen?.(index.nodes.get(selected)!);
    else used = false;
    if (used) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // A card or a form that closes takes the focus with it. The canvas takes it
  // back, or the next key would go to the page.
  const hasFocus = useRef(false);
  useEffect(() => {
    if (hasFocus.current && document.activeElement === document.body) svgRef.current?.focus({ preventScroll: true });
  });

  useImperativeHandle(ref, () => ({ fit, show, play, element: () => svgRef.current }), [fit, show, play]);

  // ── Drawing helpers ──
  const seatOf = (id: string): WheelBeing | undefined => {
    const b = scene.byId.get(id);
    return b && ghost?.id === id ? { ...b, x: ghost.x, y: ghost.y } : b;
  };
  const litThreads: WheelThread[] = ghost
    ? (threadsOf.get(ghost.id) ?? []).map((t) => routeThread(t.key, t.link, seatOf(t.source)!, seatOf(t.target)!))
    : lit.threads;
  const litBeings = ghost ? [seatOf(ghost.id)!] : byDegree.filter((b) => lit.beings.has(b.id));
  const place = (at: WheelPoint, w: number, h: number): React.CSSProperties => ({
    left: Math.max(8, Math.min(at.x + 6, size.w - w - 8)),
    top: Math.max(8, Math.min(at.y + 6, size.h - h - 8)),
  });
  const relationTypes = useMemo(() => {
    const count = new Map<string, number>();
    for (const { link } of index.links) if (link.label) count.set(link.label, (count.get(link.label) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1]).map(([type]) => type);
  }, [index]);
  const pins = useMemo(() => pinMarks(scene, marks ?? []), [marks, scene]);
  const groundLit = [hover?.sector, ...(stageLit ?? []), highlightDirection && `direction:${highlightDirection}`]
    .filter((s): s is string => !!s && !s.startsWith('being:'))
    .join('\n');

  const card = selected ? index.nodes.get(selected) : undefined;
  const held = lit.held && !hover ? lit.held : undefined;
  const name = (id: string): string => index.nodes.get(id)?.label ?? id;
  const paneMode = mode !== 'move' ? mode : panning ? 'panning' : hover?.being || hover?.thread ? 'pointing' : 'move';
  const heartCount = scene.level === 'wheel' ? scene.beings.filter((b) => b.sector === HEART).length : 0;

  return (
    <div
      ref={paneRef}
      className={`mwc${darkMode ? '' : ' mwc--light'}${moving ? ' mwc--moving' : ''}${className ? ` ${className}` : ''}`}
      style={{ height, ['--mwc-ts' as string]: textScale }}
      data-mode={paneMode}
      data-level={scene.level}
      onFocus={() => {
        hasFocus.current = true;
      }}
      onBlur={(e) => {
        const left = e.target;
        if (e.relatedTarget === null) setTimeout(() => {
          if (left.isConnected && document.activeElement === document.body) hasFocus.current = false;
        });
        else if (!e.currentTarget.contains(e.relatedTarget)) hasFocus.current = false;
      }}
      onKeyDown={onKeyDown}
      onKeyUp={(e) => {
        if (e.key === ' ') spaceHeld.current = false;
      }}
    >
      <style dangerouslySetInnerHTML={{ __html: WHEEL_CANVAS_CSS }} />
      <svg
        ref={svgRef}
        className="mwc-svg"
        tabIndex={0}
        role="application"
        aria-label={`${scene.title}: ${scene.beings.length} beings, ${scene.threads.length} relations. Arrow keys move between beings, question mark lists the keys.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => !press.current && setHover(null)}
        onBlur={() => {
          spaceHeld.current = false;
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          if (press.current?.kind === 'pinch') return;
          const at = local(e);
          openMenu(at, hitAt(at, false));
        }}
      >
        <g transform={`translate(${view.x} ${view.y}) scale(${view.scale})`}>
          <g key={levelKey} className={moving ? 'mwc-bloom' : undefined}>
            <Ground scene={scene} uid={uid} lit={groundLit} />
            {/* Threads keep one px at any scale, so from far they thin out or they would fill the wheel. */}
            <g
              className={`mwc-rest${dim || ghost ? ' mwc-rest--dim' : ''}`}
              style={{ ['--mwc-far' as string]: Math.max(0.35, Math.min(1, bucket / 0.6)) }}
            >
              <Resting scene={scene} />
              {!dim && !ghost && <Words labels={wordsHere} size={fontSize} scale={bucket} look={plainWord} />}
            </g>
            {!dim && (
              <Words
                labels={districtWords}
                size={fontSize * 1.04}
                scale={bucket}
                look={(id) => `mwc-word--kind ${sectorClass(id.slice(5, id.indexOf('/')))}`}
              />
            )}
          </g>
          <g pointerEvents="none">
            {litThreads.map((t) => {
              const tip = t.at(0.985);
              const back = t.at(0.93);
              const turn = (Math.atan2(tip.y - back.y, tip.x - back.x) * 180) / Math.PI;
              const isHeld = t.key === lit.held?.key;
              return (
                <g key={t.key}>
                  <path className={`mwc-thread${t.ceremony ? ' mwc-thread--gold' : ''}${isHeld ? ' mwc-thread--held' : ''}`} d={t.path} />
                  {(isHeld || litThreads.length <= 40) && (
                    <path className="mwc-tip" transform={`translate(${tip.x} ${tip.y}) rotate(${turn}) scale(${1 / view.scale})`} d="M0 0L-10 4.5L-10 -4.5Z" />
                  )}
                </g>
              );
            })}
            {litBeings.map((b) => (
              <path key={b.id} className={`mwc-seats ${sectorClass(b.sector)}`} fillRule="evenodd" d={beingShape(b.type, b.x, b.y, b.r)} />
            ))}
            {query.trim() && found.map((n) => scene.byId.get(n.id)).map((b) => b && <circle key={b.id} className="mwc-ring mwc-ring--found" cx={b.x} cy={b.y} r={b.r + 5 / view.scale} />)}
            {[selected, weaveFrom, hover?.being].map((id, i) => {
              const b = id ? seatOf(id) : undefined;
              return b && <circle key={i} className={`mwc-ring${i === 2 ? ' mwc-ring--hover' : ''}`} cx={b.x} cy={b.y} r={b.r + 4 / view.scale} />;
            })}
            {arrivals.map((id) => scene.byId.get(id)).map((b) => b && <circle key={b.id} className="mwc-arrive" cx={b.x} cy={b.y} r={b.r + 8} />)}
            {weaveFrom && pointer && scene.byId.get(weaveFrom) && (
              <path className="mwc-thread mwc-thread--held" strokeDasharray="6 5" d={`M${scene.byId.get(weaveFrom)!.x} ${scene.byId.get(weaveFrom)!.y}L${pointer.x} ${pointer.y}`} />
            )}
            {!ghost && <Words labels={litWords.threads} size={fontSize * 0.92} scale={bucket} look={() => 'mwc-word--thread'} />}
            {!ghost && <Words labels={litWords.beings} size={fontSize} scale={bucket} look={(id) => (lit.main.has(id) ? 'mwc-word--main' : '')} />}
            {(lasso ?? now?.region) && <rect className="mwc-lasso" {...(lasso ?? now!.region!)} />}
          </g>
        </g>
      </svg>

      <div className="mwc-panel mwc-top">
        <nav className="mwc-panel mwc-crumbs" aria-label="Where you are in the wheel">
          <button type="button" onClick={() => goTo([])} aria-current={scene.path.length ? undefined : 'page'}>
            The whole wheel
          </button>
          {scene.path.map((focus, i) => (
            <React.Fragment key={focus}>
              <span aria-hidden="true">›</span>
              <button type="button" onClick={() => goTo(scene.path.slice(0, i + 1))} aria-current={i === scene.path.length - 1 ? 'page' : undefined}>
                {focusLabel(index, focus)}
              </button>
            </React.Fragment>
          ))}
        </nav>
        <div className="mwc-find">
          <input
            ref={findRef}
            value={query}
            placeholder="Find a being  /"
            aria-label="Find a being"
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && found[0]) {
                show(found[0].id);
                setQuery('');
                svgRef.current?.focus();
              }
            }}
          />
          {query.trim() && (
            <ul className="mwc-panel">
              {found.map((node) => (
                <li key={node.id}>
                  <button
                    type="button"
                    onClick={() => {
                      show(node.id);
                      setQuery('');
                      svgRef.current?.focus();
                    }}
                  >
                    {node.label} <small>{kindLabel(kindOf(node))} · {node.direction ?? 'heart'}</small>
                  </button>
                </li>
              ))}
              {!found.length && <li style={{ padding: 8 }}>No being has these words.</li>}
            </ul>
          )}
        </div>
      </div>

      {mode !== 'move' && (
        <div className="mwc-panel mwc-hint" role="status">
          {mode === 'mark' ? 'Tap what you want to speak about, or draw around it' : weaveFrom ? `From ${elide(name(weaveFrom), 28)}: tap the other being` : 'Tap the being the relation starts from'}
        </div>
      )}

      {pins.map(({ mark, seat, n, nth }) => {
        // Pins on one seat stand side by side, five to a row, so none covers another.
        const { x, y } = worldToScreen(view, seat);
        const at = { x: x + (nth % 5) * 32, y: y - Math.floor(nth / 5) * 32 };
        if (at.x < 0 || at.y < 0 || at.x > size.w || at.y > size.h + 30) return null;
        return (
          <button
            key={mark.id}
            type="button"
            className="mwc-pin"
            data-status={mark.status}
            style={{ left: at.x, top: at.y }}
            aria-label={`Mark ${n}, ${mark.status}: ${mark.text}`}
            onClick={() => setPopup({ kind: 'thread', at, id: mark.id })}
          >
            {n}
          </button>
        );
      })}

      {card && !now && !popup && (
        <section className="mwc-panel mwc-card" aria-label="Selected being">
          <button type="button" className="mwc-x" aria-label="Let go" onClick={() => select(null)}>✕</button>
          <h4>{card.label}</h4>
          <small>{kindLabel(kindOf(card))} · {card.direction ?? 'at the heart'} · {countRelations(index.relations.get(card.id)?.length ?? 0)}</small>
          {held?.link.metadata?.description ? <p style={{ margin: '6px 0 0' }}>“{String(held.link.metadata.description)}”</p> : null}
          <div className="mwc-row">
            {card.id !== scene.centre && <button type="button" className="mwc-main" onClick={() => stepInto(`being:${card.id}`)}>Step inside</button>}
            {props.onNodeOpen && <button type="button" onClick={() => props.onNodeOpen!(card)}>Open</button>}
            {props.onRelationCreate && <button type="button" onClick={() => { setMode('weave'); setWeaveFrom(card.id); }}>Weave</button>}
            {props.onMarkAdd && <button type="button" onClick={() => { const b = scene.byId.get(card.id); compose(b ? worldToScreen(view, b) : { x: 20, y: 60 }, [`being:${card.id}`]); }}>Mark</button>}
          </div>
          <RelationList relations={index.relations.get(card.id) ?? []} name={name} onFollow={(id) => (scene.byId.has(id) ? (select(id), reveal(id)) : show(id))} />
        </section>
      )}

      {held && !card && !now && !popup && (
        <section className="mwc-panel mwc-card" aria-label="Selected relation">
          <button type="button" className="mwc-x" aria-label="Let go" onClick={() => setHeldThread(null)}>✕</button>
          <h4>{kindLabel(held.link.label ?? 'relation')}</h4>
          <small>{held.ceremony ? 'honored in ceremony' : 'no ceremony yet'}</small>
          {held.link.metadata?.description ? <p style={{ margin: '6px 0 0' }}>“{String(held.link.metadata.description)}”</p> : null}
          <ul className="mwc-list">
            <li><button type="button" onClick={() => select(held.source)}><small>from</small> {name(held.source)}</button></li>
            <li><button type="button" onClick={() => select(held.target)}><small>to</small> {name(held.target)}</button></li>
          </ul>
        </section>
      )}

      {now && step !== null && (
        <section className="mwc-panel mwc-caption" aria-live="polite" aria-label="Walking the wheel">
          <button type="button" className="mwc-x" aria-label="Close the walk" onClick={closeTour}>✕</button>
          <strong>{now.title ?? ownTour.settings.name}</strong> <small>{step + 1} / {ownTour.steps.length}</small>
          <p>{now.say}</p>
          <div className="mwc-row">
            <button type="button" aria-disabled={step === 0} onClick={() => setStep(Math.max(0, step - 1))} aria-label="Previous step">‹ Back</button>
            <button type="button" className="mwc-main" onClick={() => (step === ownTour.steps.length - 1 && !playing ? (setStep(0), setPlaying(true)) : setPlaying(!playing))}>
              {playing ? 'Pause' : step === ownTour.steps.length - 1 ? 'Again' : 'Play'}
            </button>
            <button type="button" aria-disabled={step === ownTour.steps.length - 1} onClick={() => setStep(Math.min(ownTour.steps.length - 1, step + 1))} aria-label="Next step">Next ›</button>
            {ownTour.steps.length <= 24 && <span className="mwc-dots" aria-hidden="true">{ownTour.steps.map((_, i) => <i key={i} data-on={i <= step || undefined} />)}</span>}
          </div>
        </section>
      )}

      {showMiniMap && !help && size.w > 640 && touched.current && (
        <MiniMap scene={scene} view={view} size={size} onGo={(p) => { touched.current = true; land({ ...view, x: size.w / 2 - p.x * view.scale, y: size.h / 2 - p.y * view.scale }); }} />
      )}

      <div className="mwc-panel mwc-hud" role="toolbar" aria-label="Wheel controls">
        <button type="button" onClick={() => (now ? closeTour() : play())} aria-pressed={!!now} title="Walk the wheel sunwise (T)">▶ Walk</button>
        {scene.level === 'being' && (
          <button type="button" onClick={() => setDepth(depth === 1 ? 2 : 1)} aria-pressed={depth === 2} title="Show the relatives of the relatives">Two steps</button>
        )}
        {props.onMarkAdd && <button type="button" onClick={() => toggleMode('mark')} aria-pressed={mode === 'mark'} title="Say something about part of the wheel (M)">Mark</button>}
        {props.onRelationCreate && <button type="button" onClick={() => toggleMode('weave')} aria-pressed={mode === 'weave'} title="Weave a relation (W)">Weave</button>}
        <button type="button" onClick={() => zoomBy(1 / 1.3)} aria-label="Zoom out">−</button>
        <button type="button" onClick={fit} title="Show the whole level (0)">Fit</button>
        <button type="button" onClick={() => zoomBy(1.3)} aria-label="Zoom in">+</button>
        {([['A−', 1 / 1.2, 'Smaller words'], ['A+', 1.2, 'Larger words']] as const).map(([label, by, says]) => (
          <button
            key={label}
            type="button"
            aria-label={says}
            title={says}
            onClick={() => {
              const next = Math.min(2.4, Math.max(0.8, Math.round(textScale * by * 100) / 100));
              setTextScale(next);
              props.onTextScaleChange?.(next);
            }}
          >
            {label}
          </button>
        ))}
        <button type="button" onClick={() => setHelp(!help)} aria-expanded={help} aria-label="Keys and shapes">?</button>
      </div>

      {help && (
        <section className="mwc-panel mwc-help" aria-label="Keys and shapes">
          <button type="button" className="mwc-x" aria-label="Close" onClick={() => setHelp(false)}>✕</button>
          <strong>Hands and keys</strong>
          <dl>{HELP.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>
          <strong>Shapes</strong>
          <div className="mwc-row mwc-north">
            {SHAPES.map(({ type, says }) => (
              <span key={type} style={{ display: 'inline-flex', alignItems: 'center', gap: 5, marginRight: 8 }}>
                <svg width="20" height="20" viewBox="-10 -10 20 20" aria-hidden="true"><path className="mwc-seats" fillRule="evenodd" d={beingShape(type, 0, 0, 7)} /></svg>
                {says}
              </span>
            ))}
          </div>
          <p style={{ margin: '10px 0 0' }}><small>A being takes the colour of its direction and grows with its relations. In a band, date order runs sunwise, then outward. Gold threads are honored in ceremony.{heartCount ? ` ${heartCount} beings have no direction and sit at the heart.` : ''}{index.loose ? ` ${index.loose} relations name a being that is not in this data and are not drawn.` : ''}</small></p>
        </section>
      )}

      {scene.held.length > 0 && !popup && (
        <div className="mwc-panel" style={{ left: 10, top: 62, padding: '6px 10px', maxWidth: 300 }}>
          <small>{scene.held.slice(0, 3).map((h) => `${elide(h.label, 24)} holds ${h.count} more`).join(' · ')}{scene.held.length > 3 ? ` · and ${scene.held.length - 3} other hubs` : ''}. Not expanded.</small>
        </div>
      )}

      {popup?.kind === 'menu' && (
        <div className="mwc-panel mwc-menu" role="menu" style={place(popup.at, 290, 230)}>
          {popup.hit.being ? (
            <>
              <small style={{ padding: '4px 10px', display: 'block' }}>{elide(popup.hit.being.label, 60)}</small>
              {popup.hit.being.id !== scene.centre && <button type="button" role="menuitem" onClick={() => stepInto(`being:${popup.hit.being!.id}`)}>Step inside</button>}
              {props.onNodeOpen && <button type="button" role="menuitem" onClick={() => { setPopup(null); props.onNodeOpen!(popup.hit.being!.node); }}>Open node</button>}
              {props.onRelationCreate && <button type="button" role="menuitem" onClick={() => { setPopup(null); setMode('weave'); setWeaveFrom(popup.hit.being!.id); }}>Weave a relation from here</button>}
              {props.onMarkAdd && <button type="button" role="menuitem" onClick={() => compose(popup.at, [`being:${popup.hit.being!.id}`])}>Mark</button>}
            </>
          ) : popup.hit.thread ? (
            <>
              <small style={{ padding: '4px 10px', display: 'block' }}>
                {elide(name(popup.hit.thread.source), 24)} · {kindLabel(popup.hit.thread.link.label ?? 'relation')} · {elide(name(popup.hit.thread.target), 24)}
              </small>
              {props.onEdgeCeremonyRequest && (
                <button type="button" role="menuitem" disabled={popup.hit.thread.ceremony} onClick={() => { setPopup(null); props.onEdgeCeremonyRequest!(popup.hit.thread!.link); }}>
                  {popup.hit.thread.ceremony ? 'Honored in ceremony' : 'Honor in ceremony'}
                </button>
              )}
              {props.onEdgeDeleteRequest && (
                <button
                  type="button"
                  role="menuitem"
                  className="mwc-danger"
                  onClick={() => {
                    if (!popup.confirm) return setPopup({ ...popup, confirm: true });
                    setPopup(null);
                    setHeldThread(null);
                    props.onEdgeDeleteRequest!(popup.hit.thread!.link);
                  }}
                >
                  {popup.confirm ? 'Confirm: release this relation' : 'Release relation'}
                </button>
              )}
            </>
          ) : popup.create ? (
            <CreateBeing
              direction={directionAt(scene, popup.world)}
              onCancel={() => setPopup(null)}
              onCreate={(being, type) => {
                setPopup(null);
                const direction = directionAt(scene, popup.world);
                props.onNodeCreateRequest?.({ name: being, type, ...(direction ? { direction } : {}), position: popup.world });
              }}
            />
          ) : (
            <>
              {props.onNodeCreateRequest && scene.level === 'wheel' && (
                <button type="button" role="menuitem" onClick={() => setPopup({ ...popup, create: true })}>Place a being {directionAt(scene, popup.world) ? `in the ${directionAt(scene, popup.world)}` : 'at the heart'}</button>
              )}
              {[sectorAt(scene, popup.world), districtAt(scene, popup.world)]
                .filter((s, i, both) => s && s.count > 0 && !s.focus.startsWith('hop:') && !scene.path.includes(s.focus) && both.findIndex((o) => o?.focus === s.focus) === i)
                .map((s) => <button key={s!.focus} type="button" role="menuitem" onClick={() => stepInto(s!.focus)}>Step into {s!.label}</button>)}
              {scene.path.length > 0 && <button type="button" role="menuitem" onClick={() => { setPopup(null); stepOut(); }}>Step back out</button>}
              <button type="button" role="menuitem" onClick={() => { setPopup(null); fit(); }}>Show the whole level</button>
            </>
          )}
        </div>
      )}

      {popup?.kind === 'weave' && (
        <WeaveForm
          style={place(popup.at, 320, 220)}
          from={name(popup.from)}
          to={name(popup.to)}
          types={relationTypes}
          listId={`${uid}-types`}
          onCancel={() => setPopup(null)}
          onWeave={(type) => {
            setPopup(null);
            select(popup.from);
            props.onRelationCreate?.(popup.from, popup.to, type);
          }}
        />
      )}

      {popup?.kind === 'compose' && (
        <MarkForm
          style={place(popup.at, 320, 270)}
          about={popup.draft.elements?.length ? aboutOf(popup.draft.elements, (x) => focusLabel(index, x)) : 'this area'}
          onCancel={() => setPopup(null)}
          onSave={(kind, text) => {
            setPopup(null);
            props.onMarkAdd?.({ ...popup.draft, kind, text });
          }}
        />
      )}

      {popup?.kind === 'thread' && (() => {
        const mark = marks?.find((m) => m.id === popup.id);
        if (!mark) return null;
        return (
          <MarkThreadCard
            key={mark.id}
            style={place(popup.at, 320, 320)}
            mark={mark}
            onClose={() => setPopup(null)}
            onReply={props.onMarkReply && ((text) => props.onMarkReply!(mark.id, text))}
            onResolve={props.onMarkResolve && (() => { setPopup(null); props.onMarkResolve!(mark.id); })}
          />
        );
      })()}

      <div className="mwc-sr" role="status" aria-live="polite">{said}</div>
    </div>
  );
});

// ── Parts ───────────────────────────────────────────────────────────────────

/** The direction a point of the whole wheel lies in, `undefined` at the heart. */
function directionAt(scene: WheelScene, p: WheelPoint): DirectionName | undefined {
  if (Math.hypot(p.x, p.y) < scene.heartRadius) return undefined;
  const deg = ((Math.atan2(p.y, p.x) * 180) / Math.PI + 360 + 45) % 360;
  return SUNWISE[Math.floor(deg / 90) % 4];
}

function aboutOf(elements: string[], label: (focus: string) => string): string {
  const first = elements.slice(0, 2).map((x) => elide(label(x), 32)).join(', ');
  return elements.length > 2 ? `${first} and ${elements.length - 2} more` : first;
}

/** A being's relations as buttons, gathered by what they are: the same graph, for a reader who does not use the drawing. */
function RelationList({ relations, name, onFollow }: { relations: WheelRelation[]; name: (id: string) => string; onFollow: (id: string) => void }) {
  const groups = useMemo(() => {
    const out = new Map<string, WheelRelation[]>();
    for (const r of relations) {
      const key = `${r.outgoing ? '→' : '←'} ${kindLabel(r.link.label ?? 'relation')}`;
      out.set(key, [...(out.get(key) ?? []), r]);
    }
    return [...out].sort((a, b) => b[1].length - a[1].length);
  }, [relations]);
  return (
    <>
      {groups.map(([key, members]) => (
        <details key={key} open={members.length <= 4} style={{ marginTop: 6 }}>
          <summary style={{ cursor: 'pointer' }}>{key} <small>{members.length}</small></summary>
          <ul className="mwc-list">
            {members.slice(0, 60).map((r) => (
              <li key={r.index}><button type="button" onClick={() => onFollow(r.other)}>{r.link.ceremonyHonored ? '✦ ' : ''}{elide(name(r.other), 60)}</button></li>
            ))}
            {members.length > 60 && <li><small>and {members.length - 60} more: step inside to see them all</small></li>}
          </ul>
        </details>
      ))}
    </>
  );
}

function MiniMap({ scene, view, size, onGo }: { scene: WheelScene; view: WheelViewport; size: { w: number; h: number }; onGo: (p: WheelPoint) => void }) {
  const box = scene.bounds;
  const a = screenToWorld(view, { x: 0, y: 0 });
  const b = screenToWorld(view, { x: size.w, y: size.h });
  const go = (e: React.PointerEvent<HTMLDivElement>): void => {
    const r = e.currentTarget.getBoundingClientRect();
    onGo({ x: box.x + ((e.clientX - r.left) / r.width) * box.width, y: box.y + ((e.clientY - r.top) / r.height) * box.height });
  };
  return (
    <div
      className="mwc-panel mwc-map"
      aria-hidden="true"
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); go(e); }}
      onPointerMove={(e) => e.buttons && go(e)}
    >
      <svg viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}>
        <MapSeats scene={scene} />
        <rect x={a.x} y={a.y} width={b.x - a.x} height={b.y - a.y} strokeWidth={box.width / 90} />
      </svg>
    </div>
  );
}

const MapSeats = memo(function MapSeats({ scene }: { scene: WheelScene }) {
  return (
    <>
      {scene.sectors.map((s) => (
        <path key={s.focus} className={`mwc-ground mwc-ground--on ${sectorClass(s.direction)}`} fillRule="evenodd" d={ringSector(scene.heartRadius, scene.radius, s.a0, s.a1)} />
      ))}
      {scene.districts.map((d) => (
        <path key={d.focus} className={`mwc-seats ${sectorClass(d.direction)}`} fillOpacity={0.55} fillRule="evenodd" d={ringSector(d.band.r0, d.band.r1, d.band.a0, d.band.a1)} />
      ))}
    </>
  );
});

function CreateBeing({ direction, onCreate, onCancel }: { direction?: DirectionName; onCreate: (name: string, type: NodeType) => void; onCancel: () => void }) {
  const [name, setName] = useState('');
  const [type, setType] = useState<NodeType>('human');
  return (
    <form style={{ padding: 8, display: 'grid', gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (name.trim()) onCreate(name.trim(), type); }}>
      <small>A new being {direction ? `in the ${direction}` : 'at the heart'}</small>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Its name" aria-label="Its name" />
      <select value={type} onChange={(e) => setType(e.target.value as NodeType)} aria-label="Its type">
        {TYPE_OPTIONS.map((t) => <option key={t} value={t}>{t}</option>)}
      </select>
      <div className="mwc-row"><button type="submit" className="mwc-main" disabled={!name.trim()}>Place</button><button type="button" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function WeaveForm({ from, to, types, listId, style, onWeave, onCancel }: { from: string; to: string; types: string[]; listId: string; style: React.CSSProperties; onWeave: (type: string) => void; onCancel: () => void }) {
  const [type, setType] = useState('speaks-with');
  return (
    <form className="mwc-panel mwc-compose" style={style} onSubmit={(e) => { e.preventDefault(); if (type.trim()) onWeave(type.trim()); }}>
      <h4>{elide(from, 40)} → {elide(to, 40)}</h4>
      <label><small>What the relation is</small>
        <input autoFocus list={listId} value={type} onChange={(e) => setType(e.target.value)} onFocus={(e) => e.target.select()} />
      </label>
      <datalist id={listId}>{types.map((t) => <option key={t} value={t} />)}</datalist>
      <div className="mwc-row"><button type="submit" className="mwc-main" disabled={!type.trim()}>Weave</button><button type="button" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

const MARK_KINDS: [WheelMarkKind, string][] = [
  ['comment', 'Comment'],
  ['question', 'Question'],
  ['looks_good', 'Looks good'],
  ['delete', 'Should go'],
];

function MarkForm({ about, style, onSave, onCancel }: { about: string; style: React.CSSProperties; onSave: (kind: WheelMarkKind, text: string) => void; onCancel: () => void }) {
  const [kind, setKind] = useState<WheelMarkKind>('comment');
  const [text, setText] = useState('');
  const save = (): void => {
    if (text.trim()) onSave(kind, text.trim());
  };
  return (
    <form className="mwc-panel mwc-compose" style={style} onSubmit={(e) => { e.preventDefault(); save(); }}>
      <h4>About {about}</h4>
      <div className="mwc-row">
        {MARK_KINDS.map(([k, says]) => <button key={k} type="button" aria-pressed={kind === k} onClick={() => setKind(k)}>{says}</button>)}
      </div>
      <textarea
        autoFocus
        rows={3}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(); }}
        placeholder="What do you want to say?"
        aria-label="What you want to say"
        style={{ marginTop: 8 }}
      />
      <div className="mwc-row"><button type="submit" className="mwc-main" disabled={!text.trim()}>Leave the mark</button><button type="button" onClick={onCancel}>Cancel</button></div>
    </form>
  );
}

function MarkThreadCard({ mark, style, onReply, onResolve, onClose }: { mark: WheelMark; style: React.CSSProperties; onReply?: (text: string) => void; onResolve?: () => void; onClose: () => void }) {
  const [text, setText] = useState('');
  return (
    <section className="mwc-panel mwc-compose" style={style} aria-label="Mark">
      <button type="button" className="mwc-x" aria-label="Close" onClick={onClose}>✕</button>
      <h4>{MARK_KINDS.find(([k]) => k === mark.kind)?.[1] ?? mark.kind} <small>{mark.status}</small></h4>
      {[{ author: mark.author, text: mark.text, at: mark.at }, ...(mark.replies ?? [])].map((r, i) => (
        <blockquote key={i} data-role={r.author.role}><small>{r.author.name}</small><br />{r.text}</blockquote>
      ))}
      {onReply && (
        <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) { onReply(text.trim()); setText(''); } }} style={{ marginTop: 8 }}>
          <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Reply" aria-label="Reply" />
        </form>
      )}
      {onResolve && <div className="mwc-row"><button type="button" onClick={onResolve}>Resolve</button></div>}
    </section>
  );
}
