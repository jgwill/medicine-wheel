/**
 * Marks kept on the wheel (jgwill/medicine-wheel#218): the rules, the store, the
 * door, the client, and what the graph page does with a person's words.
 *
 * What these tests hold, in order of what would hurt a person most:
 *
 *  1. **Nothing said is lost or written twice**, by two replies at once or by a
 *     move that stops halfway.
 *  2. **Nothing goes to the wheel before the person says so.**
 *  3. **An answer reaches the one who asked**: whose turn it is follows from who spoke last.
 *  4. **No entry is ever rewritten.**
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createMedicineWheelClient } from "../src/client/src/index";
import { replyToMark, stampMark } from "../src/graph-viz/src/wheel";
import { foldMark, foldMarks, markWaitsOn, newMarkId, type MarkEntry } from "../src/ontology-core/src/marks";
import { markStore } from "../src/storage-provider/src/mark-records";
import { JsonlProvider } from "../src/storage-provider/src/jsonl";
import type { StorageProvider } from "../src/storage-provider/src/interface";
import { loadMarkKeeping, persistMarkKeeping } from "../lib/wheel-canvas-storage";
import { marksInOrder, putOnWheel, type KeptMark } from "../lib/wheel-marks";

vi.mock("@medicine-wheel/storage-provider", async () => await import("../src/storage-provider/src/index"));

const person = { id: "graph-page", name: "A person", role: "person" } as const;
const agent = { id: "agent", name: "An agent", role: "agent" } as const;

const ORIGINAL_MW_DATA_DIR = process.env.MW_DATA_DIR;
const ORIGINAL_PROVIDER = process.env.MW_STORAGE_PROVIDER;
let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-marks-"));
  process.env.MW_DATA_DIR = dir;
  delete process.env.MW_STORAGE_PROVIDER;
});
afterEach(() => {
  vi.unstubAllGlobals();
  if (ORIGINAL_MW_DATA_DIR === undefined) delete process.env.MW_DATA_DIR;
  else process.env.MW_DATA_DIR = ORIGINAL_MW_DATA_DIR;
  if (ORIGINAL_PROVIDER !== undefined) process.env.MW_STORAGE_PROVIDER = ORIGINAL_PROVIDER;
  fs.rmSync(dir, { recursive: true, force: true });
});

const lines = () => fs.readFileSync(path.join(dir, "marks.jsonl"), "utf-8").trim().split("\n").map((l) => JSON.parse(l) as MarkEntry);

async function door() {
  return await import("../app/api/marks/route");
}
async function post(body: unknown) {
  return (await door()).POST(new Request("http://wheel/api/marks", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) }));
}
async function get(qs = "") {
  return (await (await door()).GET(new Request(`http://wheel/api/marks${qs}`))).json();
}
/** The door as a `fetch`, for the client and the page's own helpers. */
const throughTheDoor = async (input: RequestInfo | URL, init?: RequestInit) => {
  const { GET, POST } = await door();
  const request = new Request(new URL(String(input), "http://wheel"), { method: init?.method, body: init?.body });
  return init?.method === "POST" ? POST(request) : GET(request);
};

describe("the rules of a thread", () => {
  const entry = (n: number, act: MarkEntry["act"], author: MarkEntry["author"], text?: string): MarkEntry => ({
    id: `mark:a/e${n}`, mark_id: "mark:a", act, author, at: `2026-12-29T10:0${n}:00.000Z`, ...(text ? { text } : {}),
  });

  it("reads entries as the thread the canvas draws, by the canvas's own reply rule", () => {
    const entries = [entry(1, "mark", person, "Why here?"), entry(2, "reply", agent, "Because"), entry(3, "reply", person, "And there?")];
    let drawn = stampMark({ kind: "comment", text: "Why here?" }, person, "mark:a", entries[0].at);
    expect(foldMark(entries.slice(0, 1))).toEqual(drawn);
    drawn = replyToMark(drawn, agent, "Because", entries[1].at);
    expect(foldMark(entries.slice(0, 2))).toEqual(drawn);
    drawn = replyToMark(drawn, person, "And there?", entries[2].at);
    expect(foldMark([entries[2], entries[0], entries[1]])).toEqual(drawn);
    expect(drawn.status).toBe("open");
  });

  it("keeps a resolved mark resolved until it is reopened", () => {
    const entries = [entry(1, "mark", person, "Fix this"), entry(2, "resolve", agent), entry(3, "reply", person, "Thanks")];
    expect(foldMark(entries)?.status).toBe("resolved");
    expect(foldMark([...entries, entry(4, "reopen", person)])?.status).toBe("open");
    expect(foldMark(entries.slice(1))).toBeNull();
    expect(foldMarks(entries.slice(1))).toEqual([]);
  });

  it("says whose turn it is", () => {
    const asked = { status: "open", author: person } as const;
    expect([markWaitsOn(asked, "agent"), markWaitsOn(asked, "person")]).toEqual([true, false]);
    const answered = { status: "answered", author: person } as const;
    expect([markWaitsOn(answered, "agent"), markWaitsOn(answered, "person")]).toEqual([false, true]);
    expect(markWaitsOn({ status: "resolved", author: person }, "person")).toBe(false);
  });

  it("gives ids that sort by when they were made", () => {
    expect(newMarkId(1, () => 0.99) < newMarkId(2_000_000_000_000, () => 0)).toBe(true);
  });
});

describe("the store", () => {
  it("adds a line for each thing said and rewrites none", async () => {
    const store = new JsonlProvider(dir);
    await store.connect();
    const marks = markStore(store);
    const left = await marks.write({ act: "mark", author: person, text: "Why?", kind: "question", elements: ["being:x"] });
    const before = fs.readFileSync(path.join(dir, "marks.jsonl"), "utf-8");
    await marks.write({ act: "reply", mark_id: left.id, author: agent, text: "So" });
    await marks.write({ act: "resolve", mark_id: left.id, author: person });
    expect(fs.readFileSync(path.join(dir, "marks.jsonl"), "utf-8").startsWith(before)).toBe(true);
    expect(lines().map((l) => l.id)).toEqual([1, 2, 3].map((n) => `${left.id}/e${n}`));
    expect(await marks.get(left.id)).toMatchObject({ status: "resolved", kind: "question", replies: [{ text: "So" }] });
  });

  it("keeps every reply when several arrive at once", async () => {
    const marks = markStore(new JsonlProvider(dir));
    const left = await marks.write({ act: "mark", author: person, text: "Who?", kind: "comment" });
    await Promise.all(Array.from({ length: 12 }, (_, i) => marks.write({ act: "reply", mark_id: left.id, author: agent, text: `r${i}` })));
    expect((await marks.get(left.id))?.replies).toHaveLength(12);
    expect(new Set(lines().map((l) => l.id)).size).toBe(13);
  });

  it("says which provider cannot keep marks", () => {
    expect(() => markStore({ name: "elsewhere" } as StorageProvider)).toThrow(/elsewhere provider cannot store marks/);
  });
});

describe("the marks door", () => {
  it("leaves a mark, takes an answer, and lists what waits on each side", async () => {
    const created = await post({ author: person, text: "  Why are these together?  ", kind: "question", elements: ["being:a", "direction:west"] });
    expect(created.status).toBe(201);
    const { mark } = await created.json();
    expect(mark).toMatchObject({ text: "Why are these together?", status: "open", author: person });
    expect((await get("?waiting_on=agent")).marks.map((m: { id: string }) => m.id)).toEqual([mark.id]);
    expect((await get("?waiting_on=person")).count).toBe(0);

    const answered = await (await post({ act: "reply", mark_id: mark.id, author: agent, text: "They share a ceremony." })).json();
    expect(answered.mark.status).toBe("answered");
    expect((await get("?waiting_on=person")).count).toBe(1);
    expect((await get("?element=being:a")).count).toBe(1);
    expect((await get("?element=being:b")).count).toBe(0);
    expect((await get("?status=answered")).count).toBe(1);
    expect((await get(`?id=${encodeURIComponent(mark.id)}`)).marks[0].replies[0].author).toEqual(agent);
  });

  it("refuses what is not a mark, writes nothing, and says why", async () => {
    for (const body of [
      { author: person, text: "   " },
      { author: { ...person, role: "admin" }, text: "x" },
      { author: person, text: "x", elements: ["w3"] },
      { author: person, text: "x", region: { x: 0, y: 0, width: 0, height: 4 } },
      { author: person, text: "x", at: "2999-01-01T00:00:00Z" },
      { author: person, text: "x", status: "resolved" },
      { act: "resolve", mark_id: "mark:a", author: person, text: "with words" },
      { act: "erase", mark_id: "mark:a", author: person },
      [],
    ]) {
      const refused = await post(body);
      expect(refused.status, JSON.stringify(body)).toBe(400);
      expect((await refused.json()).issues.length).toBeGreaterThan(0);
    }
    expect((await post("{")).status).toBe(400);
    expect((await post({ act: "reply", mark_id: "mark:none", author: agent, text: "x" })).status).toBe(404);
    expect(fs.existsSync(path.join(dir, "marks.jsonl"))).toBe(false);
    const { GET } = await door();
    expect((await GET(new Request("http://wheel/api/marks?status=new"))).status).toBe(400);
    expect((await GET(new Request("http://wheel/api/marks?waiting_on=me"))).status).toBe(400);
  });

  it("is reached through the client", async () => {
    const wheel = createMedicineWheelClient({ baseUrl: "http://wheel", fetch: throughTheDoor as typeof fetch });
    const left = await wheel.marks.leave({ author: person, text: "Look", elements: ["being:a"] });
    expect(left.kind).toBe("comment");
    expect((await wheel.marks.reply(left.id, agent, "Seen")).status).toBe("answered");
    expect((await wheel.marks.resolve(left.id, person)).status).toBe("resolved");
    expect((await wheel.marks.reopen(left.id, person)).status).toBe("open");
    expect((await wheel.marks.list({ waiting_on: "agent", element: "being:a" })).items).toHaveLength(1);
    expect(await wheel.marks.get("mark:none")).toBeNull();
    await expect(wheel.marks.reply("mark:none", agent, "x")).rejects.toMatchObject({ status: 404 });
  });
});

describe("the graph page", () => {
  it("holds no decision until the person makes one, and never one without a name", () => {
    const held = new Map<string, string>();
    const storage = { getItem: (k: string) => held.get(k) ?? null, setItem: (k: string, v: string) => void held.set(k, v) };
    expect(loadMarkKeeping(storage)).toEqual({ where: null, name: "" });
    persistMarkKeeping({ where: "wheel", name: "Ada" }, storage);
    expect(loadMarkKeeping(storage)).toEqual({ where: "wheel", name: "Ada" });
    for (const k of held.keys()) held.set(k, '{"where":"wheel","name":"  "}');
    expect(loadMarkKeeping(storage)).toEqual({ where: null, name: "" });
    for (const k of held.keys()) held.set(k, "{broken");
    expect(loadMarkKeeping(storage)).toEqual({ where: null, name: "" });
  });

  const earlier: KeptMark = {
    ...stampMark({ kind: "question", text: "Earlier", elements: ["being:a"] }, { ...person, name: "You" }, "mark-1", "2026-12-20T10:00:00.000Z"),
    replies: [
      { author: { ...person, name: "You" }, text: "first", at: "2026-12-20T10:01:00.000Z" },
      { author: { ...person, name: "You" }, text: "second", at: "2026-12-20T10:02:00.000Z" },
    ],
  };

  it("puts an earlier mark on the wheel with its replies and its dates", async () => {
    vi.stubGlobal("fetch", throughTheDoor);
    const left: (KeptMark | null)[] = [];
    await putOnWheel("Ada", earlier, (rest) => left.push(rest));
    expect(left.at(-1)).toBeNull();
    const [mark] = (await get()).marks;
    expect(mark).toMatchObject({ text: "Earlier", at: earlier.at, author: { name: "Ada", role: "person" }, status: "open" });
    expect(mark.replies.map((r: { text: string; at: string }) => [r.text, r.at])).toEqual(earlier.replies!.map((r) => [r.text, r.at]));
  });

  it("writes nothing twice when a move stops halfway and is tried again", async () => {
    let calls = 0;
    vi.stubGlobal("fetch", async (...args: Parameters<typeof throughTheDoor>) => {
      if (++calls === 3) throw new Error("the network went away");
      return throughTheDoor(...args);
    });
    let rest: KeptMark | null = earlier;
    await expect(putOnWheel("Ada", earlier, (r) => { rest = r; })).rejects.toThrow("the network went away");
    expect(rest).toMatchObject({ id: "mark-1", replies: [{ text: "second" }] });
    await putOnWheel("Ada", rest!, (r) => { rest = r; });
    expect(rest).toBeNull();
    const { marks } = await get();
    expect(marks).toHaveLength(1);
    expect(marks[0].replies.map((r: { text: string }) => r.text)).toEqual(["first", "second"]);
  });

  it("numbers pins by age, whichever place a mark is kept in", () => {
    const at = (id: string, when: string) => stampMark({ kind: "comment", text: id }, person, id, when);
    expect(marksInOrder([at("c", "2026-12-29T03:00:00Z"), at("a", "2026-12-29T01:00:00Z")], [at("b", "2026-12-29T02:00:00Z")]).map((m) => m.id)).toEqual(["a", "b", "c"]);
  });
});
