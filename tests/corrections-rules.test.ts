import { describe, expect, it } from "vitest";
import {
  correctionStanding,
  edgeTargetId,
  foldCorrections,
  parseEdgeTargetId,
  replacementProblems,
  type Correction,
} from "../src/ontology-core/src/index";
import { NeonProvider } from "../src/storage-provider/src/neon";
import { CorrectionExistsError } from "../src/storage-provider/src/interface";
import { createMedicineWheelClient } from "../src/client/src/index";

const admin = { id: "node:human:admin", role: "admin", active: true };
const jerry = { id: "node:human:jerry", role: "participant", active: true };

describe("who may correct (D6)", () => {
  const participation = { id: "c/p1", speaks_as: jerry.id };
  const diary = { id: "d-1", participant: jerry.id, content: "words" };

  it("answers with the standing, or the reason", () => {
    expect(correctionStanding({ kind: "participation", action: "retract", record: participation, seat: admin })).toEqual({ ok: true, standing: "admin" });
    expect(correctionStanding({ kind: "participation", action: "replace", replacement: { state: "Returned" }, record: participation, seat: jerry })).toEqual({ ok: true, standing: "writer" });
    expect(correctionStanding({ kind: "participation", action: "replace", replacement: { speaks_as: admin.id }, record: participation, seat: jerry }).ok).toBe(false);
    expect(correctionStanding({ kind: "diary", action: "replace", replacement: { content: "other" }, record: diary, seat: admin }).ok).toBe(false);
    expect(correctionStanding({ kind: "diary", action: "replace", replacement: { phase: "migwech" }, record: diary, seat: admin }).ok).toBe(true);
    expect(correctionStanding({ kind: "node", action: "retract", record: { id: "n" }, seat: jerry }).ok).toBe(false);
    expect(correctionStanding({ kind: "node", action: "retract", record: { id: "n" }, seat: { ...admin, active: false } }).ok).toBe(false);
    expect(correctionStanding({ kind: "node", action: "retract", record: { id: "n" }, seat: null }).ok).toBe(false);
    expect(correctionStanding({ kind: "diary", action: "restore", record: diary, seat: jerry, retractedBy: admin.id }).ok).toBe(false);
    expect(correctionStanding({ kind: "diary", action: "restore", record: diary, seat: jerry, retractedBy: jerry.id }).ok).toBe(true);
  });

  it("refuses identity fields and fields outside the kind", () => {
    expect(replacementProblems("edge", { to_id: "x" })[0]).toMatch(/never replaced/);
    expect(replacementProblems("node", { name: null })[0]).toMatch(/cannot be removed/);
    expect(replacementProblems("ceremony", { direction: "up" })[0]).toMatch(/^direction:/);
    expect(replacementProblems("ceremony", { direction: "west", closes: null })).toEqual([]);
  });
});

describe("edge target ids", () => {
  it("name the ends, and the kinship type when the edge has one, through ids that hold colons", () => {
    const edge = { from_id: "node:human:1:a", to_id: "node:agent:2:b", kinship_type: "BORN_FROM" };
    expect(parseEdgeTargetId(edgeTargetId(edge))).toEqual(edge);
    expect(parseEdgeTargetId("a->b")).toEqual({ from_id: "a", to_id: "b" });
    expect(parseEdgeTargetId("a->b#not-a-kinship")).toEqual({ from_id: "a", to_id: "b#not-a-kinship" });
    expect(parseEdgeTargetId("no arrow")).toBeNull();
  });
});

describe("the fold", () => {
  it("applies corrections oldest first, and a restore undoes a retraction", () => {
    const c = (n: number, action: Correction["action"], at: string, replacement?: Record<string, unknown>): Correction => ({
      id: `participation:c/p1/c${n}`, kind: "participation", target_id: "c/p1", action, ...(replacement ? { replacement } : {}),
      by: admin.id, standing: "admin", reason: "r", at,
    });
    const folded = foldCorrections({ id: "c/p1", state: "Working" }, [
      c(3, "restore", "2026-12-08T12:03:00Z"),
      c(1, "replace", "2026-12-08T12:01:00Z", { state: "Returned" }),
      c(2, "retract", "2026-12-08T12:02:00Z"),
    ]);
    expect(folded).toMatchObject({ record: { state: "Returned" }, retracted: false, summary: { count: 3, last_at: "2026-12-08T12:03:00Z" } });
  });
});

describe("corrections on Neon (#200)", () => {
  /** A stand-in for the neon() query function: the corrections table, in memory. */
  function fakeNeon() {
    const rows = new Map<string, Record<string, unknown>>();
    const sql = async (strings: TemplateStringsArray, ...params: unknown[]) => {
      const text = strings.join("?");
      if (/^\s*CREATE/.test(text)) return [];
      if (text.includes("INSERT INTO corrections")) {
        const [id, payload] = params as [string, string];
        if (rows.has(id)) return [];
        rows.set(id, JSON.parse(payload));
        return [{ id }];
      }
      if (text.includes("FROM corrections")) {
        const all = [...rows.values()];
        const [kind, target] = params as [string | undefined, string | undefined];
        return all
          .filter((r) => (kind === undefined || r.kind === kind) && (target === undefined || r.target_id === target))
          .map((payload) => ({ payload }));
      }
      throw new Error(`unexpected query: ${text}`);
    };
    const provider = new NeonProvider();
    (provider as unknown as { sql: typeof sql }).sql = sql;
    return provider;
  }

  it("numbers each record's corrections, never replaces one, and lists them oldest first", async () => {
    const neon = fakeNeon();
    const base = { kind: "participation" as const, target_id: "c/p1", by: admin.id, standing: "admin" as const, reason: "r" };
    const first = await neon.appendCorrection({ ...base, action: "replace", replacement: { state: "Returned" }, at: "2026-12-08T12:00:00Z" });
    const second = await neon.appendCorrection({ ...base, action: "retract", at: "2026-12-08T12:01:00Z" });
    await neon.appendCorrection({ ...base, target_id: "c/p2", action: "retract", at: "2026-12-08T12:02:00Z" });
    expect([first.id, second.id]).toEqual(["participation:c/p1/c1", "participation:c/p1/c2"]);
    await expect(neon.appendCorrection({ ...base, id: first.id, action: "restore", at: "2026-12-08T12:03:00Z" })).rejects.toBeInstanceOf(CorrectionExistsError);
    expect((await neon.listCorrections({ kind: "participation", target_id: "c/p1" })).map((c) => c.action)).toEqual(["replace", "retract"]);
    expect((await neon.listCorrections({ by: admin.id })).length).toBe(3);
  });
});

describe("@medicine-wheel/client corrections", () => {
  it("creates, reads a history and lists through /api/corrections", async () => {
    const seen: string[] = [];
    const wheel = createMedicineWheelClient({
      baseUrl: "http://wheel",
      fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input));
        seen.push(`${(init?.method ?? "GET").toUpperCase()} ${url.pathname}${url.search}`);
        if (init?.method === "POST") {
          const body = JSON.parse(String(init.body));
          return new Response(JSON.stringify({ correction: { id: `${body.kind}:${body.target_id}/c1`, ...body }, current: null, retracted: true }), { status: 201 });
        }
        if (url.searchParams.get("target_id") === "gone") return new Response(JSON.stringify({ error: "No participation gone" }), { status: 404 });
        if (url.searchParams.has("target_id")) return new Response(JSON.stringify({ kind: "participation", target_id: "c/p1", original: {}, current: {}, retracted: false, corrections: [] }), { status: 200 });
        return new Response(JSON.stringify({ corrections: [], count: 0, matched: 0, truncated: false }), { status: 200 });
      }) as typeof fetch,
    });
    const made = await wheel.corrections.create({ kind: "diary", target_id: "d-1", action: "retract", by: admin.id, reason: "wrong wheel" });
    expect(made).toMatchObject({ correction: { id: "diary:d-1/c1" }, current: null, retracted: true });
    expect((await wheel.corrections.history("participation", "c/p1"))?.target_id).toBe("c/p1");
    expect(await wheel.corrections.history("participation", "gone")).toBeNull();
    expect((await wheel.corrections.list({ by: admin.id })).count).toBe(0);
    expect(seen).toEqual([
      "POST /api/corrections",
      "GET /api/corrections?kind=participation&target_id=c%2Fp1",
      "GET /api/corrections?kind=participation&target_id=gone",
      "GET /api/corrections?by=node%3Ahuman%3Aadmin",
    ]);
  });
});
