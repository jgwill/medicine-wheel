/**
 * A circle anchored to a person, and its first ceremony (jgwill/medicine-wheel#189),
 * beside the episode anchor it follows (#168): the shapes, the finders, and a
 * round trip through the wheel's own routes on a store of its own, where a
 * person's circle and an episode's main circle are created, held in and read
 * back side by side. None of the people here is a real person.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@medicine-wheel/storage-provider", async () => {
  return await import("../src/storage-provider/src/index");
});

import {
  CirclePatchSchema,
  NewCircleSchema,
  circleFromNode,
  circleNode,
  circleNodePatch,
  episodeMainCircle,
  episodeSubjectId,
  mainCeremonyOf,
  mainCircleOf,
  personCircleIntention,
  personCircleName,
  personCircleOf,
  personMainCeremonyOf,
  personMainCircle,
  personNode,
  type Circle,
} from "../src/community-identity/src/index";

const EP = "2026-12-02-episode-901-a-person-and-an-episode-each-keep-a-circle";
const ada = personNode({ id: "node:human:ada", name: "Ada", role: "participant" });
const noor = personNode({ id: "node:human:noor", name: "Noor", role: "participant" });

describe("a circle anchored to a person: the shape (#189)", () => {
  it("opens as the person's own: theirs, facilitated by them, ongoing, east, private", () => {
    const input = NewCircleSchema.parse(personMainCircle(ada));
    expect(input).toMatchObject({
      name: "Ada's circle",
      intention: "Hold the conversation between Ada and the agents that serve Ada",
      facilitator_id: ada.id,
      person_id: ada.id,
      person_role: "main",
      direction: "east",
      circle_type: "ongoing",
    });
    expect(input).not.toHaveProperty("episode_path");
    const node = circleNode(input);
    expect(node.metadata).toMatchObject({ person_id: ada.id, person_role: "main", is_public: false, container: { private_by_default: true } });
    expect(circleFromNode(node)).toMatchObject({ person_id: ada.id, person_role: "main", facilitator_id: ada.id });
  });

  it("takes the opener's name and intention, and refuses a person with no id or name", () => {
    expect(personMainCircle(ada, { name: " Ada at home ", intention: " to talk " })).toMatchObject({ name: "Ada at home", intention: "to talk" });
    expect(personCircleName({ name: " Noor " })).toBe("Noor's circle");
    expect(personCircleIntention({ name: "Noor" })).toBe("Hold the conversation between Noor and the agents that serve Noor");
    expect(() => personMainCircle({ id: " ", name: "X" })).toThrow(TypeError);
    expect(() => personCircleName({ name: " " })).toThrow(TypeError);
  });

  it("reads only a known role, refuses an unknown one, and releases both fields with null", () => {
    const node = circleNode(personMainCircle(ada));
    expect(circleFromNode({ ...node, metadata: { ...node.metadata, person_role: "side" } })!.person_role).toBeUndefined();
    expect(circleFromNode({ ...node, metadata: { ...node.metadata, person_id: "" } })).not.toHaveProperty("person_id");
    expect(() => NewCircleSchema.parse({ ...personMainCircle(ada), person_role: "side" })).toThrow();
    const released = circleFromNode({ ...node, metadata: circleNodePatch(node, CirclePatchSchema.parse({ person_id: null, person_role: null })).metadata })!;
    expect(released).not.toHaveProperty("person_id");
    expect(released).not.toHaveProperty("person_role");
    const given = circleFromNode({ ...node, metadata: circleNodePatch(node, CirclePatchSchema.parse({ person_id: noor.id })).metadata })!;
    expect(given.person_id).toBe(noor.id);
  });

  it("finds a person's own circle: active, theirs, main, the earliest", () => {
    const at = (created_at: string, meta: Record<string, unknown>, id: string): Circle =>
      circleFromNode({ ...circleNode({ ...personMainCircle(ada), id }), created_at, metadata: { ...circleNode(personMainCircle(ada)).metadata, ...meta } })!;
    const later = at("2026-12-02T11:00:00.000Z", {}, "circle:later");
    const first = at("2026-12-02T10:00:00.000Z", {}, "circle:first");
    const closed = at("2026-12-02T09:00:00.000Z", { active: false }, "circle:closed");
    const other = at("2026-12-02T08:00:00.000Z", { person_role: undefined }, "circle:other");
    const noors = at("2026-12-02T07:00:00.000Z", { person_id: noor.id }, "circle:noor");
    expect(personCircleOf(ada.id, [later, first, closed, other, noors])!.id).toBe("circle:first");
    expect(personCircleOf(noor.id, [later, first, noors])!.id).toBe("circle:noor");
    expect(personCircleOf(ada.id, [other, closed])).toBeNull();
  });

  it("finds the main ceremony: the earliest open talking circle in it about the person", () => {
    const records = [
      { id: "about-noor", type: "talking_circle" as const, timestamp: "2026-12-02T09:00:00Z", circle_id: "c", subject_id: noor.id },
      { id: "smudge", type: "smudging" as const, timestamp: "2026-12-02T09:00:00Z", circle_id: "c", subject_id: ada.id },
      { id: "closed", type: "talking_circle" as const, timestamp: "2026-12-02T09:30:00Z", circle_id: "c", subject_id: ada.id },
      { id: "closing", type: "closing" as const, timestamp: "2026-12-02T09:45:00Z", circle_id: "c", closes: "closed" },
      { id: "main", type: "talking_circle" as const, timestamp: "2026-12-02T10:00:00Z", circle_id: "c", subject_id: ada.id },
      { id: "elsewhere", type: "talking_circle" as const, timestamp: "2026-12-02T08:00:00Z", circle_id: "d", subject_id: ada.id },
    ];
    expect(personMainCeremonyOf(records, { person_id: ada.id, circle_id: "c" })!.id).toBe("main");
    expect(personMainCeremonyOf(records.slice(0, 2), { person_id: ada.id, circle_id: "c" })).toBeNull();
  });
});

describe("a person's circle and an episode's main circle, created and read back through the wheel (#189)", () => {
  const ORIGINAL_MW_DATA_DIR = process.env.MW_DATA_DIR;
  let tempDir: string;
  let nodesRoute: typeof import("../app/api/nodes/route");
  let ceremoniesRoute: typeof import("../app/api/ceremonies/route");
  const req = (method: string, url: string, body?: unknown) =>
    new Request(`http://wheel.test${url}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const answer = async (res: Response) => ({ status: res.status, body: await res.json() });

  const adaCircle = circleNode({ ...personMainCircle(ada), id: "circle:ada-own" });
  const epCircle = circleNode({ ...episodeMainCircle({ path: EP, number: 901 }, ada.id), id: "circle:ep-901" });
  const episodeNode = { id: episodeSubjectId(EP), name: "Episode 901", type: "knowledge", metadata: { kind: "chronicle_episode" } };

  beforeAll(async () => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-person-circle-"));
    process.env.MW_DATA_DIR = tempDir;
    nodesRoute = await import("../app/api/nodes/route");
    ceremoniesRoute = await import("../app/api/ceremonies/route");
  });

  afterAll(() => {
    if (ORIGINAL_MW_DATA_DIR === undefined) delete process.env.MW_DATA_DIR;
    else process.env.MW_DATA_DIR = ORIGINAL_MW_DATA_DIR;
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it("writes both circles and their first ceremonies, and each finder answers only its own", async () => {
    for (const node of [ada, noor, episodeNode, adaCircle, epCircle]) {
      const res = await answer(await nodesRoute.POST(req("POST", "/api/nodes", node)));
      expect(res.status, JSON.stringify(res.body)).toBe(201);
    }

    const personCeremony = await answer(await ceremoniesRoute.POST(req("POST", "/api/ceremonies", {
      type: "talking_circle", direction: "east", participants: [ada.id], intentions: [adaCircle.metadata!.intention],
      circle_id: adaCircle.id, subject_id: ada.id, source: "test:person-circle",
    })));
    expect(personCeremony.status, JSON.stringify(personCeremony.body)).toBe(201);
    const episodeCeremony = await answer(await ceremoniesRoute.POST(req("POST", "/api/ceremonies", {
      type: "talking_circle", direction: "east", participants: [ada.id], intentions: ["the episode"],
      circle_id: epCircle.id, subject_id: episodeSubjectId(EP), episode_path: EP, source: "test:person-circle",
    })));
    expect(episodeCeremony.status, JSON.stringify(episodeCeremony.body)).toBe(201);

    // Read back from the store, not from what was sent.
    const listed = await answer(await nodesRoute.GET(req("GET", "/api/nodes?type=circle&limit=all")));
    const circles = (listed.body.nodes as unknown[]).map((n) => circleFromNode(n as never)).filter((c): c is Circle => c !== null);
    expect(circles.map((c) => c.id).sort()).toEqual(["circle:ada-own", "circle:ep-901"]);

    const own = personCircleOf(ada.id, circles)!;
    expect(own).toMatchObject({ id: "circle:ada-own", name: "Ada's circle", person_id: ada.id, person_role: "main", facilitator_id: ada.id, is_public: false });
    expect(own).not.toHaveProperty("episode_path");
    const main = mainCircleOf(EP, circles)!;
    expect(main).toMatchObject({ id: "circle:ep-901", name: "Episode 901 Root Circle", episode_path: EP, episode_role: "main" });
    expect(main).not.toHaveProperty("person_id");
    expect(personCircleOf(noor.id, circles)).toBeNull();

    const inOwn = (await answer(await ceremoniesRoute.GET(req("GET", `/api/ceremonies?circle_id=${own.id}`)))).body.ceremonies;
    const inMain = (await answer(await ceremoniesRoute.GET(req("GET", `/api/ceremonies?circle_id=${main.id}`)))).body.ceremonies;
    expect(personMainCeremonyOf(inOwn, { person_id: ada.id, circle_id: own.id })!.id).toBe(personCeremony.body.ceremony.id);
    expect(mainCeremonyOf(inMain, { episode_path: EP, circle_id: main.id })!.id).toBe(episodeCeremony.body.ceremony.id);
    // Neither finder answers the other's ceremony.
    expect(mainCeremonyOf(inOwn, { episode_path: EP, circle_id: own.id })).toBeNull();
    expect(personMainCeremonyOf(inMain, { person_id: ada.id, circle_id: main.id })).toBeNull();

    // The wheel already answers "which ceremonies gathered around this person".
    const aboutAda = (await answer(await ceremoniesRoute.GET(req("GET", `/api/ceremonies?subject_id=${encodeURIComponent(ada.id)}`)))).body.ceremonies;
    expect(aboutAda.map((c: { id: string }) => c.id)).toEqual([personCeremony.body.ceremony.id]);
  });
});
