import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { JsonlProvider } from "../src/storage-provider/src/jsonl";
import { participationStore } from "../src/storage-provider/src/participation-records";
import { ParticipationExistsError, ParticipationsUnavailableError } from "../src/storage-provider/src/interface";
import type { StorageProvider } from "../src/storage-provider/src/interface";

const redis = vi.hoisted(() => {
  const sets = new Map<string, Set<string>>();
  const hashes = new Map<string, Record<string, string>>();
  return {
    sets,
    hashes,
    client: {
      async sAdd(key: string, value: string) { if (!sets.has(key)) sets.set(key, new Set()); sets.get(key)!.add(value); return 1; },
      async sMembers(key: string) { return [...(sets.get(key) ?? [])]; },
      async hSet(key: string, fields: Record<string, string>) { hashes.set(key, { ...(hashes.get(key) ?? {}), ...fields }); return 1; },
      async hGetAll(key: string) { return hashes.get(key) ?? {}; },
    },
  };
});
vi.mock("../src/data-store/src/connection", () => ({ getRedis: async () => redis.client }));

let dir: string;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-participations-")); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const base = {
  session: { session_id: "s-1", agent: "claude", host: "eury" },
  speaks_as: "node:human:a",
  role: "worker" as const,
  state: "Working",
  joined_at: "2026-12-08T12:00:00.000Z",
};

describe("participations on the jsonl provider (0.28.0, #198)", () => {
  it("numbers participations per ceremony and reads them by ceremony, session and id", async () => {
    const store = new JsonlProvider(dir);
    await store.connect();
    const a = await store.appendParticipation({ ...base, ceremony_id: "home", origin: "default" });
    const b = await store.appendParticipation({ ...base, ceremony_id: "home", origin: "named", session: { session_id: "s-2" }, joined_at: "2026-12-08T12:01:00.000Z" });
    const c = await store.appendParticipation({ ...base, ceremony_id: "work", origin: "named" });
    expect([a.id, b.id, c.id]).toEqual(["home/p1", "home/p2", "work/p1"]);
    expect((await store.listParticipations({ ceremony_id: "home" })).map((p) => p.id)).toEqual(["home/p1", "home/p2"]);
    expect((await store.listParticipations({ session_id: "s-1" })).map((p) => p.id)).toEqual(["home/p1", "work/p1"]);
    expect((await store.getParticipation("home/p2"))?.session.session_id).toBe("s-2");
    expect(await store.getParticipation("home/p9")).toBeNull();
  });

  it("writes a move as a new line and never rewrites the participation it was moved from", async () => {
    const store = new JsonlProvider(dir);
    await store.connect();
    const first = await store.appendParticipation({ ...base, ceremony_id: "home", origin: "default" });
    const file = path.join(dir, "participations.jsonl");
    const before = fs.readFileSync(file, "utf-8");

    const moved = await store.appendParticipation({ ...base, ceremony_id: "work", origin: "moved", moved_from: first.id, joined_at: "2026-12-08T13:00:00.000Z" });
    expect(moved).toMatchObject({ id: "work/p1", origin: "moved", moved_from: "home/p1" });
    const after = fs.readFileSync(file, "utf-8");
    expect(after.startsWith(before)).toBe(true);
    expect(after.trim().split("\n")).toHaveLength(2);
    expect(await store.getParticipation("home/p1")).toEqual(first);
    expect((await store.listParticipations({ session_id: "s-1" })).map((p) => p.ceremony_id)).toEqual(["home", "work"]);
  });

  it("refuses to write an id that is stored", async () => {
    const store = new JsonlProvider(dir);
    await store.connect();
    await store.appendParticipation({ ...base, ceremony_id: "home", origin: "named" });
    await expect(store.appendParticipation({ ...base, id: "home/p1", ceremony_id: "home", origin: "named" })).rejects.toBeInstanceOf(ParticipationExistsError);
  });

  it("names the provider and the reason when a provider cannot store participations", () => {
    const bare = { name: "elsewhere" } as unknown as StorageProvider;
    expect(() => participationStore(bare)).toThrow(ParticipationsUnavailableError);
    expect(() => participationStore(bare)).toThrow(/elsewhere provider cannot store participations/);
  });
});

describe("CeremonySessionLink indexes a participation on Redis", () => {
  it("links the session and the ceremony both ways and names the participation, its role and its origin", async () => {
    const { indexParticipation, getLinkMetadata, getCeremoniesForSession, getSessionsForCeremony, linkSessionToCeremony } = await import("../src/data-store/src/session-link");
    await indexParticipation({ ...base, id: "work/p1", ceremony_id: "work", origin: "moved", moved_from: "home/p1" });
    expect(await getSessionsForCeremony("work")).toEqual(["s-1"]);
    expect(await getCeremoniesForSession("s-1")).toEqual(["work"]);
    expect(await getLinkMetadata("work", "s-1")).toMatchObject({ ceremony_id: "work", session_id: "s-1", participation_id: "work/p1", role: "worker", origin: "moved" });

    await linkSessionToCeremony("plain", "s-9");
    const plain = await getLinkMetadata("plain", "s-9");
    expect(plain).not.toHaveProperty("participation_id");
    expect(plain).not.toHaveProperty("role");
  });
});
