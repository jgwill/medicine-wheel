import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NarrativeBeatSchema, isMediaAddress } from "../src/ontology-core/src/index";
import { createMedicineWheelClient } from "../src/client/src/index";

vi.mock("@medicine-wheel/ontology-core", async () => await import("../src/ontology-core/src/index"));
vi.mock("@medicine-wheel/storage-provider", async () => await import("../src/storage-provider/src/index"));
vi.mock("@medicine-wheel/narrative-engine", async () => await import("../src/narrative-engine/src/index"));
vi.mock("@medicine-wheel/ceremonial-diary", async () => await import("../src/ceremonial-diary/src/index"));

const ORIGINAL_MW_DATA_DIR = process.env.MW_DATA_DIR;
let tempDir: string;

beforeEach(() => {
  // lib/store binds its JSONL directory when it loads: each case loads it again.
  vi.resetModules();
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-media-turns-"));
  process.env.MW_DATA_DIR = tempDir;
  delete process.env.MW_STORAGE_PROVIDER;
});

afterEach(() => {
  if (ORIGINAL_MW_DATA_DIR === undefined) delete process.env.MW_DATA_DIR;
  else process.env.MW_DATA_DIR = ORIGINAL_MW_DATA_DIR;
  fs.rmSync(tempDir, { recursive: true, force: true });
});

const FILM = `miadi-media:${"a".repeat(64)}`;
const SONG = `miadi-media:${"b".repeat(64)}`;
const ANA = "node:human:ana";

async function postBeat(body: Record<string, unknown>) {
  const { POST } = await import("../app/api/narrative/beats/route");
  return POST(new Request("http://wheel/api/narrative/beats", { method: "POST", body: JSON.stringify({ direction: "east", title: "t", description: "d", ceremonies: ["cer"], speaker: ANA, ...body }) }));
}
async function listBeats(qs = "") {
  const { GET } = await import("../app/api/narrative/beats/route");
  return GET(new Request(`http://wheel/api/narrative/beats${qs}`));
}
async function postDiary(body: Record<string, unknown>) {
  const { POST } = await import("../app/api/diary/route");
  return POST(new Request("http://wheel/api/diary", { method: "POST", body: JSON.stringify({ participant: ANA, phase: "nindokendaan", entryType: "observation", content: "c", ...body }) }));
}
async function listDiary(qs = "") {
  const { GET } = await import("../app/api/diary/route");
  return GET(new Request(`http://wheel/api/diary${qs}`));
}
/** The turns of this file's ceremony: a new store starts with an example turn of its own. */
async function ourBeats(qs = ""): Promise<{ title: string; ceremonies: string[] }[]> {
  return (await (await listBeats(qs)).json()).filter((beat: { ceremonies: string[] }) => beat.ceremonies.includes("cer"));
}
const by = (address: string) => `?media=${encodeURIComponent(address)}`;

/** What the wheel refuses in `media`, on both records. */
const WRONG: unknown[] = [
  FILM,
  { address: FILM },
  [FILM],
  [{ title: "no address" }],
  [{ address: "no scheme" }],
  [{ address: "javascript:alert(1)" }],
  [{ address: `${FILM} and more` }],
  [{ address: FILM, title: "" }],
  [{ address: FILM, seconds: 40 }],
  Array.from({ length: 13 }, () => ({ address: FILM })),
];

describe("a turn names the files it speaks about (#212)", () => {
  it("keeps them, and is read by the address of one", async () => {
    const created = await postBeat({ title: "The film", media: [{ address: FILM, title: "How do they know" }, { address: SONG }] });
    expect(created.status).toBe(201);
    expect((await created.json()).media).toEqual([{ address: FILM, title: "How do they know" }, { address: SONG }]);
    await postBeat({ title: "The song", media: [{ address: SONG }] });
    await postBeat({ title: "Neither" });

    const titles = async (qs: string) => (await ourBeats(qs)).map((beat) => beat.title).sort();
    expect(await titles(by(FILM))).toEqual(["The film"]);
    expect(await titles(by(SONG))).toEqual(["The film", "The song"]);
    expect(await titles("")).toHaveLength(3);
    expect((await listBeats("?media=not-an-address")).status).toBe(400);
  });

  it("carries no field when it names none, as every turn written before", async () => {
    expect(await (await postBeat({})).json()).not.toHaveProperty("media");
    expect(await (await postBeat({ media: [] })).json()).not.toHaveProperty("media");
  });

  it("keeps them through a witness and through a later write that leaves them out, and an empty list removes them", async () => {
    const { id } = await (await postBeat({ media: [{ address: FILM }] })).json();
    const { PATCH } = await import("../app/api/narrative/beats/[id]/route");
    const witnessed = await PATCH(new Request(`http://wheel/api/narrative/beats/${id}`, { method: "PATCH", body: JSON.stringify({ witnesses: ["node:human:ben"] }) }), { params: Promise.resolve({ id }) });
    expect((await witnessed.json()).media).toEqual([{ address: FILM }]);
    expect((await (await postBeat({ id, description: "amended" })).json()).media).toEqual([{ address: FILM }]);
    expect(await (await postBeat({ id, media: [] })).json()).not.toHaveProperty("media");
    expect(await (await listBeats(by(FILM))).json()).toEqual([]);
  });

  it("refuses a wrong form, and stores nothing", async () => {
    for (const media of WRONG) expect((await postBeat({ media })).status, JSON.stringify(media).slice(0, 80)).toBe(400);
    expect(await ourBeats()).toEqual([]);
  });
});

describe("a diary entry names the files it speaks about (#212)", () => {
  it("keeps them, is read by the address of one, and keeps them through a later write", async () => {
    const created = await postDiary({ content: "on the film", media: [{ address: FILM, title: "How do they know" }] });
    expect(created.status).toBe(201);
    const { entry } = await created.json();
    expect(entry.media).toEqual([{ address: FILM, title: "How do they know" }]);
    const plain = (await (await postDiary({ content: "on nothing" })).json()).entry;
    expect(plain).not.toHaveProperty("media");

    const read = await (await listDiary(by(FILM))).json();
    expect(read.entries.map((e: { content: string }) => e.content)).toEqual(["on the film"]);
    expect((await listDiary("?media=nothing")).status).toBe(400);

    expect((await (await postDiary({ id: entry.id, content: "amended" })).json()).entry.media).toEqual(entry.media);
    expect((await (await postDiary({ id: entry.id, content: "amended", media: [] })).json()).entry).not.toHaveProperty("media");
  });

  it("refuses a wrong form, and stores nothing", async () => {
    for (const media of WRONG) expect((await postDiary({ media })).status, JSON.stringify(media).slice(0, 80)).toBe(400);
    expect((await (await listDiary()).json()).entries).toEqual([]);
  });
});

describe("the form of an address", () => {
  it("is one another reader could open", () => {
    for (const address of [FILM, "https://example.org/a/film", "ni:///sha-256;abc"]) expect(isMediaAddress(address), address).toBe(true);
    for (const address of ["", "film", "https:", "file:///home/ana/film.mp4", "data:text/html,x", "JavaScript:x", "https://a b", `https://${"a".repeat(2100)}`, 7]) expect(isMediaAddress(address), String(address).slice(0, 40)).toBe(false);
  });

  it("is checked by the turn's schema, where the field stays optional", () => {
    const beat = { id: "b", direction: "east", title: "t", description: "d", ceremonies: ["c"], learnings: [], timestamp: "2026-12-25T22:00:00.000Z", act: 1, relations_honored: [] };
    expect(NarrativeBeatSchema.safeParse(beat).success).toBe(true);
    expect(NarrativeBeatSchema.safeParse({ ...beat, media: [{ address: FILM }] }).success).toBe(true);
    expect(NarrativeBeatSchema.safeParse({ ...beat, media: [{ address: "film" }] }).success).toBe(false);
  });
});

describe("@medicine-wheel/client and media", () => {
  it("asks both doors by address, and filters the answer of an older wheel", async () => {
    const seen: string[] = [];
    const records = [{ id: "1", direction: "east", ceremonies: ["c"], media: [{ address: FILM }] }, { id: "2", direction: "east", ceremonies: ["c"] }];
    const wheel = createMedicineWheelClient({
      baseUrl: "http://wheel",
      fetch: (async (input: RequestInfo | URL) => {
        const url = new URL(String(input));
        seen.push(`${url.pathname}${url.search}`);
        return new Response(JSON.stringify(url.pathname === "/api/diary" ? { entries: records, count: 2 } : records), { status: 200 });
      }) as typeof fetch,
    });
    expect((await wheel.beats.list({ media: FILM })).items.map((b) => b.id)).toEqual(["1"]);
    const diary = await wheel.diary.list({ media: FILM });
    expect(diary.items.map((e) => e.id)).toEqual(["1"]);
    expect(diary.count).toBe(1);
    expect(seen).toEqual([`/api/narrative/beats?media=${encodeURIComponent(FILM)}`, `/api/diary?media=${encodeURIComponent(FILM)}`]);
  });
});
