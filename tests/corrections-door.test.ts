import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@medicine-wheel/storage-provider", async () => {
  return await import("../src/storage-provider/src/index");
});

const ORIGINAL_MW_DATA_DIR = process.env.MW_DATA_DIR;
let tempDir: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-corrections-door-"));
  process.env.MW_DATA_DIR = tempDir;
  delete process.env.MW_STORAGE_PROVIDER;
});

afterEach(() => {
  if (ORIGINAL_MW_DATA_DIR === undefined) delete process.env.MW_DATA_DIR;
  else process.env.MW_DATA_DIR = ORIGINAL_MW_DATA_DIR;
  fs.rmSync(tempDir, { recursive: true, force: true });
});

async function provider() {
  const { createProvider } = await import("../src/storage-provider/src/index");
  return createProvider();
}
async function correct(body: unknown) {
  const { POST } = await import("../app/api/corrections/route");
  return POST(new Request("http://wheel/api/corrections", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
}
async function history(kind: string, targetId: string) {
  const { GET } = await import("../app/api/corrections/route");
  return GET(new Request(`http://wheel/api/corrections?kind=${kind}&target_id=${encodeURIComponent(targetId)}`));
}
async function participations(qs: string) {
  const { GET } = await import("../app/api/participations/route");
  return (await GET(new Request(`http://wheel/api/participations${qs}`))).json();
}
async function participate(body: unknown) {
  const { POST } = await import("../app/api/participations/route");
  return POST(new Request("http://wheel/api/participations", { method: "POST", body: JSON.stringify(body) }));
}

const now = "2026-12-08T12:00:00.000Z";
async function person(id: string, role: string, status?: string) {
  await (await provider()).createNode({
    id, type: "human", name: id, description: "", direction: undefined,
    metadata: { kind: "person", role, ...(status ? { status } : {}) }, created_at: now, updated_at: now,
  });
}
async function ceremony(id: string) {
  await (await provider()).logCeremony({ id, type: "talking_circle", direction: "north", participants: [], medicines_used: [], intentions: [], timestamp: now });
}

const ADMIN = "node:human:admin";
const JERRY = "node:human:jerry";
const OTHER = "node:human:other";
const session = { session_id: "s-1", agent: "claude", host: "eury" };
const routed = { session, speaks_as: JERRY, role: "worker", origin: "routed", routing_decision_id: "commit e495f0f6", state: "Working" };

async function seed() {
  await person(ADMIN, "admin");
  await person(JERRY, "participant");
  await person(OTHER, "participant");
  await ceremony("home");
  await ceremony("work");
  await participate({ ...routed, ceremony_id: "home", origin: "named", routing_decision_id: undefined });
  await participate({ ...routed, ceremony_id: "work" });
}

describe("correcting a participation (#200): the line stays, every read is corrected", () => {
  it("replaces fields beside the stored line, and reads corrected by id, by ceremony and by session", async () => {
    await seed();
    const file = path.join(tempDir, "participations.jsonl");
    const written = fs.readFileSync(file);

    const res = await correct({
      kind: "participation", target_id: "work/p1", action: "replace",
      replacement: { origin: "moved", moved_from: "home/p1", routing_decision_id: null },
      by: ADMIN, reason: "It was a move, not a routing", ruling_ref: "miadi-chronicle://587 take 261208131917",
    });
    expect(res.status).toBe(201);
    const { correction, current } = await res.json();
    expect(correction).toMatchObject({
      id: "participation:work/p1/c1", standing: "admin", by: ADMIN,
      before: { origin: "routed", moved_from: null, routing_decision_id: "commit e495f0f6" },
    });
    expect(current).toMatchObject({ origin: "moved", moved_from: "home/p1", correction: { count: 1, last_by: ADMIN, retracted: false } });
    expect(current.routing_decision_id).toBeUndefined();

    expect(fs.readFileSync(file).equals(written)).toBe(true);
    for (const qs of ["?id=work%2Fp1", "?ceremony_id=work", "?session_id=s-1"]) {
      const read = (await participations(qs)).participations.find((p: { id: string }) => p.id === "work/p1");
      expect(read).toMatchObject({ origin: "moved", moved_from: "home/p1" });
    }

    const story = await (await history("participation", "work/p1")).json();
    expect(story.original).toMatchObject({ origin: "routed", routing_decision_id: "commit e495f0f6" });
    expect(story.current).toMatchObject({ origin: "moved" });
    expect(story.corrections.map((c: { id: string }) => c.id)).toEqual(["participation:work/p1/c1"]);
  });

  it("retracts and restores, and the lists follow", async () => {
    await seed();
    const retracted = await correct({ kind: "participation", target_id: "home/p1", action: "retract", by: ADMIN, reason: "Written by a test run" });
    expect(retracted.status).toBe(201);
    expect((await participations("?session_id=s-1")).participations.map((p: { id: string }) => p.id)).toEqual(["work/p1"]);
    expect((await participations("?session_id=s-1&include_retracted=1")).count).toBe(2);
    expect((await participations("?id=home%2Fp1")).participations[0].correction).toMatchObject({ retracted: true, last_by: ADMIN });

    // A move names a participation that stands.
    const move = await participate({ ...routed, ceremony_id: "work", origin: "moved", moved_from: "home/p1", routing_decision_id: undefined });
    expect(move.status).toBe(409);
    expect((await correct({ kind: "participation", target_id: "home/p1", action: "retract", by: ADMIN, reason: "again" })).status).toBe(409);

    const restored = await correct({ kind: "participation", target_id: "home/p1", action: "restore", by: ADMIN, reason: "The run was real" });
    expect(restored.status).toBe(201);
    expect((await restored.json()).correction.restores).toBe("participation:home/p1/c1");
    expect((await participations("?session_id=s-1")).count).toBe(2);
  });

  it("lets the voice correct its own record, but only an administrator re-attributes it", async () => {
    await seed();
    const own = await correct({ kind: "participation", target_id: "work/p1", action: "replace", replacement: { state: "Returned", left_at: "2026-12-08T13:00:00Z" }, by: JERRY, reason: "I returned" });
    expect(own.status).toBe(201);
    expect((await own.json()).correction.standing).toBe("writer");

    const reattribute = await correct({ kind: "participation", target_id: "work/p1", action: "replace", replacement: { speaks_as: OTHER }, by: JERRY, reason: "mine?" });
    expect(reattribute.status).toBe(403);
    expect((await reattribute.json()).error).toMatch(/Only an administrator replaces speaks_as/);
    expect((await correct({ kind: "participation", target_id: "work/p1", action: "replace", replacement: { speaks_as: OTHER }, by: ADMIN, reason: "Written in Jerry's name" })).status).toBe(201);
    expect((await correct({ kind: "participation", target_id: "work/p1", action: "retract", by: JERRY, reason: "not mine any more" })).status).toBe(403);
  });

  it("refuses what the rules refuse, with the status and the reason", async () => {
    await seed();
    await person("node:human:gone", "admin", "deactivated");
    const base = { kind: "participation", target_id: "work/p1", action: "replace", by: ADMIN, reason: "fix" };
    const cases: Array<[unknown, number, RegExp]> = [
      ["not json", 400, /JSON/],
      [{ ...base, reason: " " }, 400, /Not a correction/],
      [{ ...base, replacement: { ceremony_id: "home" } }, 400, /replacement/],
      [{ ...base, replacement: { session: { session_id: "s-2" } } }, 400, /replacement/],
      [{ ...base, replacement: { colour: "red" } }, 400, /replacement/],
      [{ ...base, replacement: { origin: "moved" } }, 400, /breaks its rules/],
      [{ ...base, replacement: { role: "worker" } }, 409, /changes nothing/],
      [{ ...base, target_id: "work/p9", replacement: { role: "witness" } }, 404, /No participation/],
      [{ ...base, by: OTHER, replacement: { role: "witness" } }, 403, /Only an administrator or/],
      [{ ...base, by: "node:human:nobody", replacement: { role: "witness" } }, 403, /names no person/],
      [{ ...base, by: "node:human:gone", replacement: { role: "witness" } }, 403, /deactivated/],
      [{ ...base, action: "retract", replacement: { role: "witness" } }, 400, /Not a correction/],
    ];
    for (const [body, status, message] of cases) {
      const res = await correct(body);
      expect(res.status, JSON.stringify(body)).toBe(status);
      const answer = await res.json();
      expect(`${answer.error} ${(answer.issues ?? []).join(" ")}`).toMatch(message);
    }
  });
});

describe("correcting the kinds the provider rewrites (#200): applied in place, with before kept", () => {
  it("a diary entry: its participant replaces their words; an administrator cannot, and retracts instead", async () => {
    await seed();
    const store = await provider();
    await store.registerDiaryEntry({ id: "d-1", timestamp: now, participant: JERRY, phase: "nindokendaan", entryType: "action", content: "first words", metadata: { ceremony_id: "home" } });

    const own = await correct({ kind: "diary", target_id: "d-1", action: "replace", replacement: { content: "what I meant", metadata: { ceremony_id: "work" } }, by: JERRY, reason: "Wrong ceremony, and a typo" });
    expect(own.status).toBe(201);
    expect(await store.getDiaryEntry("d-1")).toMatchObject({ content: "what I meant", metadata: { ceremony_id: "work" } });
    expect((await own.json()).correction.before).toEqual({ content: "first words", metadata: { ceremony_id: "home" } });

    const words = await correct({ kind: "diary", target_id: "d-1", action: "replace", replacement: { content: "better words" }, by: ADMIN, reason: "style" });
    expect(words.status).toBe(403);
    expect((await words.json()).error).toMatch(/words of node:human:jerry/);

    expect((await correct({ kind: "diary", target_id: "d-1", action: "retract", by: ADMIN, reason: "Written to the wrong wheel" })).status).toBe(201);
    expect(await store.getDiaryEntry("d-1")).toBeNull();
    expect((await correct({ kind: "diary", target_id: "d-1", action: "replace", replacement: { phase: "migwech" }, by: ADMIN, reason: "x" })).status).toBe(409);

    const story = await (await history("diary", "d-1")).json();
    expect(story).toMatchObject({ retracted: true, current: null, original: { content: "first words", metadata: { ceremony_id: "home" } } });
    expect(story.corrections.map((c: { action: string }) => c.action)).toEqual(["replace", "retract"]);

    expect((await correct({ kind: "diary", target_id: "d-1", action: "restore", by: JERRY, reason: "mine" })).status).toBe(403);
    expect((await correct({ kind: "diary", target_id: "d-1", action: "restore", by: ADMIN, reason: "It belonged here" })).status).toBe(201);
    expect(await store.getDiaryEntry("d-1")).toMatchObject({ content: "what I meant" });
  });

  it("a node and an edge are corrected by an administrator only, and a held node is not retracted", async () => {
    await seed();
    const store = await provider();
    await store.createNode({ id: "k-1", type: "knowledge", name: "Wrong name", description: "", metadata: {}, created_at: now, updated_at: now });
    await store.createEdge({ from_id: "k-1", to_id: JERRY, relationship_type: "about", strength: 0.2, ceremony_honored: false, obligations: [], created_at: now });

    expect((await correct({ kind: "node", target_id: "k-1", action: "replace", replacement: { name: "Right name" }, by: JERRY, reason: "x" })).status).toBe(403);
    expect((await correct({ kind: "node", target_id: "k-1", action: "replace", replacement: { name: "Right name", direction: "west" }, by: ADMIN, reason: "Misnamed" })).status).toBe(201);
    expect(await store.getNode("k-1")).toMatchObject({ name: "Right name", direction: "west" });

    const edge = await correct({ kind: "edge", target_id: `k-1->${JERRY}`, action: "replace", replacement: { strength: 0.8 }, by: ADMIN, reason: "Stronger than written" });
    expect(edge.status).toBe(201);
    expect((await store.getEdge("k-1", JERRY))?.strength).toBe(0.8);
    expect((await correct({ kind: "edge", target_id: "no-arrow", action: "retract", by: ADMIN, reason: "x" })).status).toBe(400);

    const held = await correct({ kind: "node", target_id: "k-1", action: "retract", by: ADMIN, reason: "Not real" });
    expect(held.status).toBe(409);
    expect((await correct({ kind: "edge", target_id: `k-1->${JERRY}`, action: "retract", by: ADMIN, reason: "Not real" })).status).toBe(201);
    expect((await correct({ kind: "node", target_id: "k-1", action: "retract", by: ADMIN, reason: "Not real" })).status).toBe(201);

    const story = await (await history("node", "k-1")).json();
    expect(story.original).toMatchObject({ name: "Wrong name" });
    expect(story.original.direction).toBeUndefined();
  });

  it("a ceremony that sessions take part in is not retracted", async () => {
    await seed();
    const res = await correct({ kind: "ceremony", target_id: "work", action: "retract", by: ADMIN, reason: "x" });
    expect(res.status).toBe(409);
    expect((await res.json()).error).toMatch(/1 participation/);
    expect((await correct({ kind: "ceremony", target_id: "work", action: "replace", replacement: { direction: "west", work_kind: "software_development" }, by: ADMIN, reason: "It sat in the west" })).status).toBe(201);
    expect(await (await provider()).getCeremony("work")).toMatchObject({ direction: "west", work_kind: "software_development" });
  });

  it("lists corrections across records, newest first", async () => {
    await seed();
    await correct({ kind: "participation", target_id: "work/p1", action: "replace", replacement: { state: "Returned" }, by: ADMIN, reason: "one" });
    await correct({ kind: "participation", target_id: "home/p1", action: "retract", by: ADMIN, reason: "two" });
    const { GET } = await import("../app/api/corrections/route");
    const page = await (await GET(new Request(`http://wheel/api/corrections?by=${encodeURIComponent(ADMIN)}`))).json();
    expect(page.corrections.map((c: { reason: string }) => c.reason)).toEqual(["two", "one"]);
    expect((await GET(new Request("http://wheel/api/corrections?kind=beat"))).status).toBe(400);
  });
});
