/**
 * `GET /api/edges` answers only the edges that match `from`, `to` and `kinship_type`, and counts
 * `limit` after them (jgwill/medicine-wheel#194). Before, the door read `limit` alone and every
 * filtered list was the whole store.
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@medicine-wheel/storage-provider", async () => {
  return await import("../src/storage-provider/src/index");
});

const ORIGINAL_MW_DATA_DIR = process.env.MW_DATA_DIR;
let tempDir: string;
let edges: typeof import("../app/api/edges/route");

type Edge = { from_id: string; to_id: string; relationship_type: string; kinship_type?: string };

const list = async (query: string) => {
  const res = await edges.GET(new Request(`http://wheel.test/api/edges?${query}`));
  expect(res.status).toBe(200);
  return ((await res.json()) as Edge[]).map((e) => `${e.from_id}>${e.to_id}:${e.relationship_type}`).sort();
};

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-edges-filter-"));
  process.env.MW_DATA_DIR = tempDir;
  const nodes = await import("../app/api/nodes/route");
  edges = await import("../app/api/edges/route");
  for (const id of ["p:1", "p:2", "c:1", "c:2"]) {
    const res = await nodes.POST(new Request("http://wheel.test/api/nodes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, name: id, type: "human" }) }));
    expect(res.status).toBeLessThan(300);
  }
  for (const [from_id, to_id, relationship_type] of [["p:1", "c:1", "member_of"], ["p:2", "c:1", "facilitates"], ["p:1", "c:2", "member_of"], ["c:2", "p:2", "holds"]]) {
    const res = await edges.POST(new Request("http://wheel.test/api/edges", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from_id, to_id, relationship_type }) }));
    expect(res.status).toBe(201);
  }
});

afterAll(() => {
  if (ORIGINAL_MW_DATA_DIR === undefined) delete process.env.MW_DATA_DIR;
  else process.env.MW_DATA_DIR = ORIGINAL_MW_DATA_DIR;
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe("GET /api/edges filters", () => {
  it("with no filter answers every edge", async () => {
    expect(await list("limit=all")).toHaveLength(4);
  });

  it("to= answers the edges arriving at that node", async () => {
    expect(await list("to=c:1&limit=all")).toEqual(["p:1>c:1:member_of", "p:2>c:1:facilitates"]);
  });

  it("from= answers the edges leaving that node", async () => {
    expect(await list("from=p:1&limit=all")).toEqual(["p:1>c:1:member_of", "p:1>c:2:member_of"]);
  });

  it("from= and to= together answer the pair", async () => {
    expect(await list("from=p:1&to=c:2&limit=all")).toEqual(["p:1>c:2:member_of"]);
  });

  it("kinship_type= answers only the edges that name it", async () => {
    expect(await list("kinship_type=SERVES&limit=all")).toEqual([]);
  });

  it("limit counts after the filter", async () => {
    expect(await list("to=c:1&limit=1")).toHaveLength(1);
  });
});
