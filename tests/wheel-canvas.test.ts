/**
 * The wheel canvas — where beings sit, how threads run, which words print.
 *
 * What these tests hold, in order of what would mislead a person most:
 *
 *  1. **A being is drawn in its own direction**, at any size of wheel, and a
 *     hand cannot leave it in another one.
 *  2. **Nothing is dropped in silence.** Every being has a seat, no two seats
 *     overlap, and a relation that cannot be drawn is counted.
 *  3. **No label prints over another.** It takes a clear spot or stays out.
 *  4. **Zoom keeps the point under the hand** under the hand.
 *  5. **A tour says only what the data holds.**
 *
 * @see src/graph-viz/src/wheel/
 */

import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { buildGraphData } from "../src/graph-viz/src/converters";
import type { MWGraphData, MWGraphNode } from "../src/graph-viz/src/types";
import {
  HUB_DEGREE,
  WheelCanvas,
  beingAt,
  beingsInRegion,
  beingsOf,
  boxesOverlap,
  findBeings,
  fitBox,
  heartPull,
  indexWheel,
  keepInDirection,
  layoutWheelScene,
  markSeat,
  pinMarks,
  polar,
  replyToMark,
  resolvePath,
  screenToWorld,
  settleLabels,
  spotsAround,
  stampMark,
  stepToward,
  sunwiseTour,
  threadAt,
  viewportBetween,
  worldToScreen,
  zoomAt,
  type WheelScene,
} from "../src/graph-viz/src/wheel";
import {
  loadWheelMarks,
  loadWheelSeats,
  persistWheelMarks,
  persistWheelSeats,
} from "../lib/wheel-canvas-storage";

type Dir = MWGraphNode["direction"];
const node = (id: string, direction?: Dir, kind = "review", type: MWGraphNode["type"] = "knowledge"): MWGraphNode => ({
  id,
  label: `Being ${id}`,
  type,
  direction,
  metadata: { kind, occurred_at: `2026-01-${String((id.length * 7 + id.charCodeAt(id.length - 1)) % 28 + 1).padStart(2, "0")}` },
});

/** A lopsided wheel, as the live one is: a crowded West, a sparse South. */
function wheel(west = 420): MWGraphData {
  const nodes: MWGraphNode[] = [];
  for (let i = 0; i < west; i++) nodes.push(node(`w${i}`, "west", i % 5 ? "trace" : "review"));
  for (let i = 0; i < 90; i++) nodes.push(node(`e${i}`, "east", i % 3 ? "episode" : "circle"));
  for (let i = 0; i < 6; i++) nodes.push(node(`s${i}`, "south", "person", "human"));
  for (let i = 0; i < 140; i++) nodes.push(node(`n${i}`, "north", "service"));
  for (let i = 0; i < 60; i++) nodes.push(node(`h${i}`, undefined, "agent", "agent"));
  const links = Array.from({ length: 700 }, (_, i) => ({
    source: nodes[(i * 37) % nodes.length].id,
    target: nodes[(i * 101 + 13) % nodes.length].id,
    label: i % 2 ? "relates_to" : "member_of",
    ceremonyHonored: i % 50 === 0,
  }));
  return { nodes, links };
}

const inSector = (b: { x: number; y: number }, d: string): boolean => {
  const deg = ((Math.atan2(b.y, b.x) * 180) / Math.PI + 360 + 45) % 360;
  return ["east", "south", "west", "north"][Math.floor(deg / 90) % 4] === d;
};
const overlaps = (scene: WheelScene): string[] => {
  const out: string[] = [];
  scene.beings.forEach((a, i) => {
    for (const b of scene.beings.slice(i + 1)) {
      if (Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r - 0.01) out.push(`${a.id}/${b.id}`);
    }
  });
  return out;
};

describe("the whole wheel", () => {
  const index = indexWheel(wheel());
  const scene = layoutWheelScene(index);

  it("seats every being once, in its own direction, and none on another", () => {
    expect(scene.beings).toHaveLength(716);
    expect(new Set(scene.beings.map((b) => b.id)).size).toBe(716);
    const astray = scene.beings.filter((b) => {
      const r = Math.hypot(b.x, b.y);
      return b.sector === "heart" ? r >= scene.heartRadius : !inSector(b, b.sector) || r + b.r > scene.radius;
    });
    expect(astray).toEqual([]);
    expect(overlaps(scene)).toEqual([]);
  });

  it("gives the four directions the same ground, whatever they hold", () => {
    expect(scene.sectors.map((s) => s.a1 - s.a0)).toEqual([84, 84, 84, 84]);
    expect(scene.sectors.map((s) => s.count)).toEqual([90, 6, 420, 140]);
  });

  it("draws the same wheel twice from the same data", () => {
    const again = layoutWheelScene(indexWheel(wheel()));
    expect(again.beings.map((b) => [b.id, b.x, b.y])).toEqual(scene.beings.map((b) => [b.id, b.x, b.y]));
  });

  it("counts a relation whose being is absent, and draws the rest", () => {
    const data = wheel(10);
    const loose = indexWheel({ ...data, links: [{ source: "w1", target: "gone" }, { source: "w1", target: "e1" }] });
    expect(loose.loose).toBe(1);
    expect(layoutWheelScene(loose).threads).toHaveLength(1);
  });

  it("draws an empty wheel and a wheel of one", () => {
    expect(layoutWheelScene(indexWheel({ nodes: [], links: [] })).beings).toEqual([]);
    const one = layoutWheelScene(indexWheel({ nodes: [node("a")], links: [] }));
    expect([one.beings[0].x, one.beings[0].y]).toEqual([0, 0]);
  });

  it("keeps a chosen seat inside the being's own direction", () => {
    const moved = layoutWheelScene(index, [], { positions: { e1: { x: -300, y: 0 }, h1: { x: 900, y: 0 } } });
    expect(inSector(moved.byId.get("e1")!, "east")).toBe(true);
    const h = moved.byId.get("h1")!;
    expect(Math.hypot(h.x, h.y)).toBeLessThanOrEqual(moved.heartRadius);
    const p = keepInDirection({ x: 0, y: 5000 }, { sector: "south", r: 5 }, scene);
    expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(scene.radius);
  });
});

describe("stepping inside", () => {
  const index = indexWheel(wheel());

  it("shows one direction, then one kind, whole", () => {
    const west = layoutWheelScene(index, ["direction:west"]);
    expect(west.level).toBe("direction");
    expect(west.beings).toHaveLength(420);
    expect(west.sectors.map((s) => s.focus).sort()).toEqual(["kind:west/review", "kind:west/trace"]);
    expect(overlaps(west)).toEqual([]);
    const kind = layoutWheelScene(index, ["direction:west", "kind:west/review"]);
    expect(kind.beings).toHaveLength(84);
    expect(overlaps(kind)).toEqual([]);
  });

  it("puts one being at the centre and each relative in its own direction", () => {
    const hub = [...index.relations].sort((a, b) => b[1].length - a[1].length)[0][0];
    const scene = layoutWheelScene(index, [`being:${hub}`]);
    expect(scene.centre).toBe(hub);
    const relatives = new Set(index.relations.get(hub)!.map((r) => r.other));
    relatives.delete(hub);
    expect(scene.beings).toHaveLength(relatives.size + 1);
    for (const b of scene.beings) if (b.hop && b.sector !== "heart") expect(inSector(b, b.sector)).toBe(true);
    expect(overlaps(scene)).toEqual([]);
    const two = layoutWheelScene(index, [`being:${hub}`], { depth: 2 });
    expect(two.beings.length).toBeGreaterThan(scene.beings.length);
    expect(overlaps(two)).toEqual([]);
  });

  it("names a hub it did not expand, with what lies beyond it", () => {
    const many = HUB_DEGREE + 5;
    const nodes = [node("me", "east"), node("hub", "west"), ...Array.from({ length: many }, (_, i) => node(`x${i}`, "north"))];
    const links = [{ source: "me", target: "hub" }, ...Array.from({ length: many }, (_, i) => ({ source: "hub", target: `x${i}` }))];
    const scene = layoutWheelScene(indexWheel({ nodes, links }), ["being:me"], { depth: 2 });
    expect(scene.beings.map((b) => b.id).sort()).toEqual(["hub", "me"]);
    expect(scene.held).toEqual([{ id: "hub", label: "Being hub", count: many }]);
    expect(scene.outward).toBe(many);
  });

  it("stops a path where the data stops", () => {
    expect(resolvePath(index, ["direction:west", "kind:west/none", "being:w1"])).toEqual(["direction:west"]);
    expect(resolvePath(index, ["being:gone"])).toEqual([]);
    expect(resolvePath(index, ["direction:west", "kind:west/review", "being:w0"])).toHaveLength(3);
  });
});

describe("threads", () => {
  it("bends across the wheel through the heart, and hardly within a direction", () => {
    expect(heartPull({ x: 100, y: 0 }, { x: -100, y: 1 })).toBeLessThan(0.3);
    expect(heartPull({ x: 100, y: 0 }, { x: 100, y: 10 })).toBeGreaterThan(0.8);
  });

  it("gives relations between one pair their own lanes, both ways", () => {
    const data: MWGraphData = {
      nodes: [node("a", "east"), node("b", "west")],
      links: [{ source: "a", target: "b" }, { source: "b", target: "a" }, { source: "a", target: "b" }, { source: "a", target: "a" }],
    };
    const scene = layoutWheelScene(indexWheel(data));
    expect(new Set(scene.threads.map((t) => t.key)).size).toBe(4);
    const [ab, ba, ab2] = scene.threads.map((t) => t.at(0.5));
    expect(Math.hypot(ab.x - ba.x, ab.y - ba.y)).toBeGreaterThan(5);
    expect(Math.hypot(ab.x - ab2.x, ab.y - ab2.y)).toBeGreaterThan(5);
    for (const t of scene.threads) expect(t.path).not.toMatch(/NaN|Infinity/);
    expect(threadAt(scene.threads, ba, 3)?.key).toBe("b>a#1");
    expect(threadAt(scene.threads, { x: 9999, y: 0 }, 3)).toBeNull();
  });
});

describe("labels", () => {
  it("never prints one over another, at any scale", () => {
    const scene = layoutWheelScene(indexWheel(wheel()));
    for (const scale of [0.3, 1, 3]) {
      const placed = settleLabels(
        scene.beings.map((b) => ({ id: b.id, text: b.label, spots: spotsAround(b, scale, 13) })),
        { scale, fontSize: 13 },
      );
      expect(placed.length).toBeGreaterThan(5);
      const printedOver = placed.flatMap((a, i) =>
        placed.slice(i + 1).filter((b) => boxesOverlap(a.box, b.box)).map((b) => `${a.id}/${b.id}`),
      );
      expect(printedOver).toEqual([]);
    }
  });
});

describe("the view", () => {
  it("keeps the point under the hand while zooming, and lands a flight exactly", () => {
    const v = { x: 40, y: -20, scale: 0.7 };
    const hand = { x: 310, y: 120 };
    const before = screenToWorld(v, hand);
    const after = screenToWorld(zoomAt(v, 1.9, hand), hand);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
    const to = fitBox({ x: -100, y: -100, width: 200, height: 200 }, 800, 600);
    expect(viewportBetween(v, to, 1, 800, 600)).toEqual(to);
    expect(worldToScreen(to, { x: 0, y: 0 })).toEqual({ x: 400, y: 300 });
  });
});

describe("asking the scene", () => {
  const index = indexWheel(wheel());
  const scene = layoutWheelScene(index);

  it("finds a being by a point, by words and by an arrow key", () => {
    const b = scene.byId.get("w7")!;
    expect(beingAt(scene, b)?.id).toBe("w7");
    expect(beingAt(scene, { x: 9999, y: 9999 })).toBeNull();
    expect(findBeings(index, "being w7")[0].id).toBe("w7");
    expect(findBeings(index, "episode", 200)).toHaveLength(60);
    expect(findBeings(index, "  ")).toEqual([]);
    const right = stepToward(scene, "h0", 1, 0)!;
    expect(right.x).toBeGreaterThan(scene.byId.get("h0")!.x);
    expect(stepToward(scene, null, 1, 0)).not.toBeNull();
  });

  it("resolves a direction, a kind and an area to the beings they hold", () => {
    expect(beingsOf(scene, "direction:south")).toHaveLength(6);
    expect(beingsOf(scene, "kind:west/review")).toHaveLength(84);
    expect(beingsInRegion(scene, scene.bounds)).toHaveLength(716);
  });
});

describe("the walk and the marks", () => {
  it("walks sunwise and says only what the data holds", () => {
    const tour = sunwiseTour(indexWheel(wheel()));
    expect(tour.steps.map((s) => s.title?.split(" ")[0])).toEqual(["The", "East", "South", "West", "North", "Ceremony"]);
    expect(tour.steps[0].say).toBe("716 beings and 700 relations. 60 beings have no direction yet and sit at the heart.");
    expect(tour.steps[3].say).toContain("420 beings. They are trace (336), review (84).");
    expect(tour.steps[5].say).toContain("14 relations of 700 are honored in ceremony.");
    const bare = sunwiseTour(indexWheel({ nodes: [node("a", "east")], links: [] }));
    expect(bare.steps[1].say).not.toContain("most related");
    expect(bare.steps[2].say).toBe("No being sits in this direction yet.");
  });

  const person = { id: "p", name: "A person", role: "person" } as const;
  const agent = { id: "a", name: "An agent", role: "agent" } as const;

  it("lets a mark follow its being, and keeps an area on its own level", () => {
    const index = indexWheel(wheel());
    const whole = layoutWheelScene(index);
    const west = layoutWheelScene(index, ["direction:west"]);
    const east = layoutWheelScene(index, ["direction:east"]);
    const onBeing = stampMark({ kind: "question", text: "Why?", elements: ["being:w3"] }, person, "m1", "2026-12-29");
    expect(markSeat(whole, onBeing)).not.toBeNull();
    expect(markSeat(west, onBeing)).not.toBeNull();
    expect(markSeat(east, onBeing)).toBeNull();
    const area = { region: { x: 0, y: 0, width: 10, height: 10 }, level: "direction:west" };
    expect(markSeat(west, area)).toEqual({ x: 5, y: 0 });
    expect(markSeat(whole, area)).toBeNull();
  });

  it("stands a mark about a direction or a kind inside it", () => {
    const scene = layoutWheelScene(indexWheel(wheel()));
    for (const focus of [...scene.sectors, ...scene.districts].map((s) => s.focus)) {
      const seat = markSeat(scene, { elements: [focus] })!;
      const direction = focus.split(":")[1].split("/")[0];
      const sector = scene.sectors.find((s) => s.focus === `direction:${direction}`);
      if (!sector) continue; // the heart has no direction to keep
      const middle = polar(Math.hypot(seat.x, seat.y), (sector.a0 + sector.a1) / 2);
      expect(Math.hypot(seat.x - middle.x, seat.y - middle.y), focus).toBeLessThan(Math.hypot(seat.x, seat.y) * 0.77);
    }
  });

  it("gives marks on one being a place each, and keeps their numbers", () => {
    const scene = layoutWheelScene(indexWheel(wheel()));
    const on = (id: string, being: string) => stampMark({ kind: "comment", text: id, elements: [`being:${being}`] }, person, id, "2026-12-29");
    const marks = [on("a", "w3"), { ...on("b", "w3"), status: "resolved" as const }, on("c", "w4"), on("d", "w3")];
    expect(pinMarks(scene, marks).map((p) => [p.mark.id, p.n, p.nth])).toEqual([["a", 1, 0], ["c", 3, 0], ["d", 4, 1]]);
  });

  it("is answered by the other side only", () => {
    const mark = stampMark({ kind: "comment", text: "Hello" }, person, "m1", "2026-12-29");
    expect(replyToMark(mark, person, "And also", "t").status).toBe("open");
    const answered = replyToMark(mark, agent, "Seen", "t");
    expect(answered.status).toBe("answered");
    expect(mark.replies).toBeUndefined();
    expect(replyToMark(answered, person, "One more thing", "t").status).toBe("open");
    expect(replyToMark({ ...answered, status: "resolved" }, person, "Thanks", "t").status).toBe("resolved");
  });

  it("keeps marks and seats in the browser, and survives a damaged store", () => {
    const held = new Map<string, string>();
    const storage = { getItem: (k: string) => held.get(k) ?? null, setItem: (k: string, v: string) => void held.set(k, v) };
    const mark = stampMark({ kind: "comment", text: "Hello" }, person, "m1", "2026-12-29");
    expect(persistWheelMarks([mark], storage)).toBe(true);
    expect(loadWheelMarks(storage)).toEqual([mark]);
    persistWheelSeats({ a: { x: 1, y: 2 } }, storage);
    expect(loadWheelSeats(storage)).toEqual({ a: { x: 1, y: 2 } });
    for (const k of held.keys()) held.set(k, '{"marks":[{"id":1}]');
    expect(loadWheelMarks(storage)).toEqual([]);
    expect(loadWheelSeats(storage)).toEqual({});
    expect(persistWheelMarks([mark], null)).toBe(false);
  });
});

describe("<WheelCanvas>", () => {
  it("renders on a server, names itself, and needs no React Flow", () => {
    const html = renderToStaticMarkup(createElement(WheelCanvas, { data: wheel(20) }));
    expect(html).toContain('role="application"');
    expect(html).toContain("The whole wheel: 316 beings");
    expect(html).not.toMatch(/NaN|Infinity|react-flow/);
  });

  it("carries the words of a relation from the store", () => {
    const stamp = { created_at: "", updated_at: "" };
    const edge = { id: "e", from_id: "a", to_id: "b", relationship_type: "guides", strength: 1, ceremony_honored: false, obligations: [], ...stamp };
    expect(buildGraphData([], [{ ...edge, description: "They walked together" }]).links[0].metadata).toEqual({ description: "They walked together" });
    expect(buildGraphData([], [edge]).links[0]).not.toHaveProperty("metadata");
  });
});
