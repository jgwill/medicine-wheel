import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createMedicineWheelClient } from "../src/client/src/index";

vi.mock("@medicine-wheel/storage-provider", async () => {
  return await import("../src/storage-provider/src/index");
});

const ORIGINAL_MW_DATA_DIR = process.env.MW_DATA_DIR;
let tempDir: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-participations-door-"));
  process.env.MW_DATA_DIR = tempDir;
  delete process.env.MW_STORAGE_PROVIDER;
});

afterEach(() => {
  if (ORIGINAL_MW_DATA_DIR === undefined) delete process.env.MW_DATA_DIR;
  else process.env.MW_DATA_DIR = ORIGINAL_MW_DATA_DIR;
  fs.rmSync(tempDir, { recursive: true, force: true });
});

async function post(body: unknown) {
  const { POST } = await import("../app/api/participations/route");
  return POST(new Request("http://wheel/api/participations", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
}
async function get(qs = "") {
  const { GET } = await import("../app/api/participations/route");
  return GET(new Request(`http://wheel/api/participations${qs}`));
}
async function ceremony(id: string) {
  const { createProvider } = await import("../src/storage-provider/src/index");
  const store = await createProvider();
  await store.logCeremony({ id, type: "talking_circle", direction: "north", participants: [], medicines_used: [], intentions: [], timestamp: new Date().toISOString() });
}

const session = { session_id: "s-1", agent: "claude", host: "eury", account: "someone", tmux: "t8-mw" };
const joining = { session, speaks_as: "node:human:a", role: "worker", origin: "named", state: "Working" };

describe("the participations door (0.28.0, #198)", () => {
  it("writes a participation into a ceremony and reads it by ceremony, by session and by id", async () => {
    await ceremony("cer-1");
    const created = await post({ ...joining, ceremony_id: "cer-1" });
    expect(created.status).toBe(201);
    const { participation } = await created.json();
    expect(participation).toMatchObject({ id: "cer-1/p1", ceremony_id: "cer-1", session, role: "worker", origin: "named" });
    expect(typeof participation.joined_at).toBe("string");

    const byCeremony = await (await get("?ceremony_id=cer-1")).json();
    expect(byCeremony).toMatchObject({ count: 1, matched: 1, truncated: false });
    const bySession = await (await get("?session_id=s-1")).json();
    expect(bySession.participations.map((p: { id: string }) => p.id)).toEqual(["cer-1/p1"]);
    const one = await (await get("?id=cer-1%2Fp1")).json();
    expect(one.participations[0].id).toBe("cer-1/p1");
  });

  it("moves a session as a new participation that names the first, which stays", async () => {
    await ceremony("home");
    await ceremony("work");
    const first = (await (await post({ ...joining, ceremony_id: "home", origin: "default" })).json()).participation;
    const moved = await post({ ...joining, ceremony_id: "work", origin: "moved", moved_from: first.id });
    expect(moved.status).toBe(201);
    expect((await moved.json()).participation).toMatchObject({ id: "work/p1", moved_from: "home/p1" });
    const history = await (await get("?session_id=s-1")).json();
    expect(history.participations.map((p: { ceremony_id: string; origin: string }) => `${p.ceremony_id}:${p.origin}`)).toEqual(["home:default", "work:moved"]);
  });

  it("refuses what the write rule refuses", async () => {
    await ceremony("cer-1");
    expect((await post("not json")).status).toBe(400);
    expect((await post({ ...joining, ceremony_id: "cer-1", role: "boss" })).status).toBe(400);
    expect((await post({ ...joining, ceremony_id: "cer-1", origin: "moved" })).status).toBe(400);
    expect((await post({ ...joining, ceremony_id: "ghost" })).status).toBe(404);
    expect((await post({ ...joining, ceremony_id: "cer-1", origin: "moved", moved_from: "cer-1/p7" })).status).toBe(404);

    await post({ ...joining, ceremony_id: "cer-1" });
    const otherSession = await post({ ...joining, session: { session_id: "s-2" }, ceremony_id: "cer-1", origin: "moved", moved_from: "cer-1/p1" });
    expect(otherSession.status).toBe(400);
    const again = await post({ ...joining, id: "cer-1/p1", ceremony_id: "cer-1" });
    expect(again.status).toBe(409);
    expect((await get("")).status).toBe(400);
  });
});

describe("CeremonyLog.work_kind on the ceremonies door", () => {
  async function postCeremony(body: Record<string, unknown>) {
    const { POST } = await import("../app/api/ceremonies/route");
    return POST(new Request("http://wheel/api/ceremonies", { method: "POST", body: JSON.stringify(body) }));
  }

  it("stores a kind of work from the vocabulary beside the form, and refuses a name outside it", async () => {
    const opened = await postCeremony({ id: "cer-w", type: "talking_circle", direction: "north", work_kind: "software_development" });
    expect(opened.status).toBe(201);
    const { createProvider } = await import("../src/storage-provider/src/index");
    const stored = await (await createProvider()).getCeremony("cer-w");
    expect(stored).toMatchObject({ type: "talking_circle", work_kind: "software_development" });

    const refused = await postCeremony({ type: "opening", direction: "east", work_kind: "gardening" });
    expect(refused.status).toBe(400);
    expect((await refused.json()).hint).toBe("software_development");
  });
});

describe("@medicine-wheel/client participations", () => {
  it("lists, reads and creates participations through /api/participations", async () => {
    const seen: string[] = [];
    const record = { id: "cer-1/p1", ceremony_id: "cer-1", ...joining, joined_at: "2026-12-08T12:00:00.000Z" };
    const wheel = createMedicineWheelClient({
      baseUrl: "http://wheel",
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        seen.push(`${(init?.method ?? "GET").toUpperCase()} ${url.pathname}${url.search}`);
        if (init?.method === "POST") return new Response(JSON.stringify({ participation: { ...JSON.parse(String(init.body)), id: "cer-1/p1" } }), { status: 201 });
        return new Response(JSON.stringify({ participations: [record], count: 1, matched: 1, truncated: false }), { status: 200 });
      }) as typeof fetch,
    });
    const page = await wheel.participations.list({ ceremony_id: "cer-1" });
    expect(page).toMatchObject({ count: 1, matched: 1, truncated: false });
    expect((await wheel.participations.get("cer-1/p1"))?.id).toBe("cer-1/p1");
    const created = await wheel.participations.create({ ceremony_id: "cer-1", ...joining } as never);
    expect(created.id).toBe("cer-1/p1");
    expect(seen).toEqual(["GET /api/participations?ceremony_id=cer-1", "GET /api/participations?id=cer-1%2Fp1", "POST /api/participations"]);
  });
});
