/**
 * The steward and the Missions of a chart through the MCP tools, over the local
 * JSONL store and over HTTP against the real /api/charts route.
 * Contract: rispecs/chart-stewardship.spec.md (jgwill/medicine-wheel#206).
 */
import * as fs from "node:fs";
import * as http from "node:http";
import * as os from "node:os";
import * as path from "node:path";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HttpStore } from "../src/http-store.js";
import { JsonlStore } from "../src/jsonl-store.js";
import { createStructuralTensionTools, type StructuralTensionStore } from "../src/tools/structural-tension.js";

const ORIGINAL = process.env.MW_DATA_DIR;
let dir: string;
let server: http.Server | undefined;

async function httpStore(): Promise<StructuralTensionStore> {
  process.env.MW_DATA_DIR = dir;
  const route = await import("../../app/api/charts/route");
  server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const url = `http://wheel.test${req.url}`;
    const answer = req.method === "POST"
      ? await route.POST(new Request(url, { method: "POST", body: Buffer.concat(chunks).toString() }))
      : await route.GET(new Request(url));
    res.writeHead(answer.status, { "content-type": "application/json" });
    res.end(await answer.text());
  });
  await new Promise<void>((done) => server!.listen(0, "127.0.0.1", done));
  return new HttpStore(`http://127.0.0.1:${(server.address() as AddressInfo).port}`);
}

beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-mcp-stewardship-")); });
afterEach(async () => {
  if (server) await new Promise((done) => server!.close(done));
  server = undefined;
  if (ORIGINAL === undefined) delete process.env.MW_DATA_DIR; else process.env.MW_DATA_DIR = ORIGINAL;
  fs.rmSync(dir, { recursive: true, force: true });
});

describe.each([
  ["local JSONL store", async () => new JsonlStore(dir) as StructuralTensionStore],
  ["HTTP store over /api/charts", httpStore],
])("a chart's steward and Missions, %s", (_name, open) => {
  async function ready() {
    const store = await open();
    const tools = createStructuralTensionTools(store);
    const call = (name: string, args: Record<string, unknown>) => tools.find(t => t.name === name)!.handler(args) as Promise<any>;
    const { chart_id } = await call("create_structural_tension_chart", { desired_outcome: "o", current_reality: "r", direction: "east", action_steps: ["a"] });
    return { store, call, chart_id: chart_id as string };
  }

  it("names the steward, begins a Mission, refuses a second, ends it, and begins another", async () => {
    const { call, chart_id } = await ready();
    expect(await call("set_chart_steward", { chart_id, steward: { person_id: "person-0001", name: "S" }, co_stewards: ["person-0002"] }))
      .toMatchObject({ steward: { person_id: "person-0001", name: "S" }, co_stewards: [{ person_id: "person-0002" }], previous_steward: null });

    const begun = await call("begin_mission", { chart_id, mission_id: "run_request:one", started_by: "person-0001", session: { session_id: "s1", host: "gaia" } });
    expect(begun.mission).toMatchObject({ mission_id: "run_request:one", started_by: "person-0001", session: { session_id: "s1", host: "gaia" } });
    expect(await call("begin_mission", { chart_id, mission_id: "run_request:two" }))
      .toMatchObject({ status: "refused", refusal: "mission_live", live_mission: "run_request:one" });
    expect(await call("end_mission", { chart_id, mission_id: "run_request:two", ending: "closed", ended_by: "person-0001" }))
      .toMatchObject({ status: "refused", refusal: "mission_mismatch" });

    const ended = await call("end_mission", { chart_id, ending: "closed", ended_by: "person-0001", end_note: "done" });
    expect(ended.ended).toMatchObject({ mission_id: "run_request:one", ending: "closed", ended_by: "person-0001", end_note: "done" });
    expect(ended.mission).toBeUndefined();
    expect(await call("end_mission", { chart_id, ending: "closed", ended_by: "person-0001" })).toMatchObject({ refusal: "no_live_mission" });
    expect(await call("begin_mission", { chart_id, mission_id: "run_request:one" })).toMatchObject({ status: "refused" });
    expect((await call("begin_mission", { chart_id, mission_id: "run_request:two" })).mission.mission_id).toBe("run_request:two");

    // Every read shows them, and another chart tool's save keeps them.
    await call("update_current_reality", { chart_id, new_observations: ["moved"], current_reality: "moved" });
    expect((await call("get_chart", { chart_id })).chart).toMatchObject({ steward: { person_id: "person-0001" }, mission: { mission_id: "run_request:two" } });
    expect(await call("get_chart_progress", { chart_id })).toMatchObject({ mission: { mission_id: "run_request:two" }, mission_history: [{ mission_id: "run_request:one" }] });
    expect((await call("list_structural_tension_charts", {})).charts[0]).toMatchObject({ steward: { person_id: "person-0001" }, missions_ended: 1 });
  });

  it("refuses a Mission that sits on another chart, and an ending the contract does not know", async () => {
    const { call, chart_id } = await ready();
    await call("begin_mission", { chart_id, mission_id: "run_request:one" });
    await new Promise(r => setTimeout(r, 5));
    const other = (await call("create_structural_tension_chart", { desired_outcome: "o2", current_reality: "r", direction: "east" })).chart_id;
    expect(await call("begin_mission", { chart_id: other, mission_id: "run_request:one" })).toMatchObject({ status: "refused", message: expect.stringContaining(chart_id) });
    expect(await call("end_mission", { chart_id, ending: "revised", ended_by: "p" })).toMatchObject({ refusal: "ending_invalid" });
  });
});

it("a store that drops the fields is reported as not_persisted, not as a Mission begun", async () => {
  const inner = new JsonlStore(dir);
  const older = {
    saveChart: (c: any) => { const { steward, co_stewards, mission, mission_history, ...rest } = c; return inner.saveChart(rest); },
    getChart: (id: string) => structuredClone(inner.getChart(id)), getAllCharts: (d?: string) => inner.getAllCharts(d), saveMmot: () => undefined,
  } as StructuralTensionStore;
  const tools = createStructuralTensionTools(older);
  const call = (name: string, args: Record<string, unknown>) => tools.find(t => t.name === name)!.handler(args) as Promise<any>;
  const { chart_id } = await call("create_structural_tension_chart", { desired_outcome: "o", current_reality: "r", direction: "east" });
  expect(await call("begin_mission", { chart_id, mission_id: "run_request:one" })).toMatchObject({ status: "not_persisted" });
  expect(await call("set_chart_steward", { chart_id, steward: "person-0001" })).toMatchObject({ status: "not_persisted" });
});
