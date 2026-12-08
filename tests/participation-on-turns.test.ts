import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NarrativeBeatSchema } from "../src/ontology-core/src/index";
import { createMedicineWheelClient } from "../src/client/src/index";

vi.mock("@medicine-wheel/storage-provider", async () => {
  return await import("../src/storage-provider/src/index");
});

const ORIGINAL_MW_DATA_DIR = process.env.MW_DATA_DIR;
let tempDir: string;

beforeEach(() => {
  // lib/store binds its JSONL directory when it loads: each case loads it again.
  vi.resetModules();
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-participation-turns-"));
  process.env.MW_DATA_DIR = tempDir;
  delete process.env.MW_STORAGE_PROVIDER;
});

afterEach(() => {
  if (ORIGINAL_MW_DATA_DIR === undefined) delete process.env.MW_DATA_DIR;
  else process.env.MW_DATA_DIR = ORIGINAL_MW_DATA_DIR;
  fs.rmSync(tempDir, { recursive: true, force: true });
});

const MIA = "node:human:mia";
const now = "2026-12-08T22:00:00.000Z";

async function seed() {
  const { createProvider } = await import("../src/storage-provider/src/index");
  const store = await createProvider();
  for (const id of ["circle-cer", "other-cer"]) {
    await store.logCeremony({ id, type: "talking_circle", direction: "north", participants: [], medicines_used: [], intentions: [], timestamp: now });
  }
  await store.createNode({ id: "node:human:admin", type: "human", name: "admin", description: "", metadata: { kind: "person", role: "admin" }, created_at: now, updated_at: now });
  const { POST } = await import("../app/api/participations/route");
  for (const session_id of ["companion-a", "companion-b"]) {
    await POST(new Request("http://wheel/api/participations", {
      method: "POST",
      body: JSON.stringify({ ceremony_id: "circle-cer", session: { session_id }, speaks_as: MIA, role: "companion", origin: "routed", state: "Joined" }),
    }));
  }
  return store;
}

async function postBeat(body: Record<string, unknown>) {
  const { POST } = await import("../app/api/narrative/beats/route");
  return POST(new Request("http://wheel/api/narrative/beats", { method: "POST", body: JSON.stringify({ direction: "east", ceremonies: ["circle-cer"], speaker: MIA, ...body }) }));
}
async function listBeats(qs = "") {
  const { GET } = await import("../app/api/narrative/beats/route");
  return GET(new Request(`http://wheel/api/narrative/beats${qs}`));
}
async function postDiary(body: Record<string, unknown>) {
  const { POST } = await import("../app/api/diary/route");
  return POST(new Request("http://wheel/api/diary", { method: "POST", body: JSON.stringify({ participant: MIA, phase: "nindokendaan", entryType: "observation", ceremony_id: "circle-cer", ...body }) }));
}

describe("a turn names the participation that wrote it (W1, #202)", () => {
  it("is stored with its participation and listed by it, when two sessions speak as one voice", async () => {
    await seed();
    const first = await postBeat({ title: "From session A", description: "a", participation_id: "circle-cer/p1" });
    expect(first.status).toBe(201);
    expect((await first.json()).participation_id).toBe("circle-cer/p1");
    expect((await postBeat({ title: "From session B", description: "b", participation_id: "circle-cer/p2" })).status).toBe(201);
    expect((await postBeat({ title: "Unnamed", description: "c" })).status).toBe(201);

    const byA = await (await listBeats("?participation_id=circle-cer%2Fp1")).json();
    expect(byA.map((b: { title: string }) => b.title)).toEqual(["From session A"]);
    expect((await (await listBeats()).json())).toHaveLength(3);
    expect((await listBeats("?participation_id=not-an-id")).status).toBe(400);
  });

  it("keeps the participation when the turn is posted again without naming one", async () => {
    await seed();
    const beat = await (await postBeat({ title: "Said once", description: "d", participation_id: "circle-cer/p1" })).json();
    const again = await (await postBeat({ id: beat.id, title: "Said once, amended", description: "d" })).json();
    expect(again.participation_id).toBe("circle-cer/p1");
  });

  it("refuses a participation that is malformed, of another ceremony, unknown or retracted", async () => {
    const store = await seed();
    const refusals: Array<[Record<string, unknown>, number, RegExp]> = [
      [{ participation_id: "circle-cer" }, 400, /<ceremony_id>\/p<n>/],
      [{ participation_id: "other-cer/p1" }, 400, /participation in ceremony other-cer/],
      [{ participation_id: "circle-cer/p1", ceremonies: [] }, 400, /names its ceremony/],
      [{ participation_id: "circle-cer/p9" }, 404, /No participation/],
    ];
    for (const [body, status, message] of refusals) {
      const res = await postBeat({ title: "t", description: "d", ...body });
      expect(res.status, JSON.stringify(body)).toBe(status);
      expect((await res.json()).error).toMatch(message);
    }
    const { correctionStore } = await import("../src/storage-provider/src/index");
    await correctionStore(store).append({ kind: "participation", target_id: "circle-cer/p2", action: "retract", by: "node:human:admin", standing: "admin", reason: "a test run", at: now });
    const retracted = await postBeat({ title: "t", description: "d", participation_id: "circle-cer/p2" });
    expect(retracted.status).toBe(409);
  });

  it("validates the id in ontology-core's schema", () => {
    const beat = { id: "b", direction: "east", title: "t", description: "d", ceremonies: ["c"], learnings: [], timestamp: now, act: 1, relations_honored: [] };
    expect(NarrativeBeatSchema.safeParse({ ...beat, participation_id: "c/p1" }).success).toBe(true);
    expect(NarrativeBeatSchema.safeParse({ ...beat, participation_id: "c/p0" }).success).toBe(false);
  });
});

describe("a diary entry names the participation that wrote it (W1, #202)", () => {
  it("is stored with it, listed by it, and refused outside its ceremony", async () => {
    await seed();
    const created = await postDiary({ content: "what session A saw", participation_id: "circle-cer/p1" });
    expect(created.status).toBe(201);
    expect((await created.json()).entry.participation_id).toBe("circle-cer/p1");
    await postDiary({ content: "what session B saw", participation_id: "circle-cer/p2" });

    const { GET } = await import("../app/api/diary/route");
    const byA = await (await GET(new Request("http://wheel/api/diary?participation_id=circle-cer%2Fp1"))).json();
    expect(byA.entries.map((e: { content: string }) => e.content)).toEqual(["what session A saw"]);

    expect((await postDiary({ content: "x", ceremony_id: "other-cer", participation_id: "circle-cer/p1" })).status).toBe(400);
    expect((await postDiary({ content: "x", ceremony_id: undefined, participation_id: "circle-cer/p1" })).status).toBe(400);
  });
});

describe("@medicine-wheel/client and participation_id", () => {
  it("asks the beats door and the diary door by participation, and filters beats itself for an older wheel", async () => {
    const seen: string[] = [];
    const wheel = createMedicineWheelClient({
      baseUrl: "http://wheel",
      fetch: (async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        seen.push(`${url.pathname}${url.search}`);
        if (url.pathname === "/api/diary") return new Response(JSON.stringify({ entries: [], count: 0 }), { status: 200 });
        // An older wheel ignores the query and answers every beat.
        return new Response(JSON.stringify([
          { id: "1", direction: "east", ceremonies: ["c"], participation_id: "c/p1" },
          { id: "2", direction: "east", ceremonies: ["c"], participation_id: "c/p2" },
        ]), { status: 200 });
      }) as typeof fetch,
    });
    const page = await wheel.beats.list({ participation_id: "c/p1" });
    expect(page.items.map((b) => b.id)).toEqual(["1"]);
    await wheel.diary.list({ participation_id: "c/p1" });
    expect(seen).toEqual(["/api/narrative/beats?participation_id=c%2Fp1", "/api/diary?participation_id=c%2Fp1"]);
  });
});
