import * as fs from "node:fs";
import * as path from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

import { WORK_KINDS, WORK_KIND_NAMES, isWorkKindName } from "../src/ontology-core/src/work-kinds";
import {
  PARTICIPATION_ORIGINS,
  PARTICIPATION_ORIGIN_NAMES,
  PARTICIPATION_ROLES,
  PARTICIPATION_ROLE_NAMES,
  parseParticipationId,
  participationId,
} from "../src/ontology-core/src/participation";
import { VOCABULARY_NAMES, vocabularyDocuments } from "../src/ontology-core/src/vocabularies";
import { CEREMONY_TYPES } from "../src/ontology-core/src/constants";
import {
  CeremonyLogSchema,
  NewParticipationSchema,
  ParticipationSchema,
} from "../src/ontology-core/src/schemas";

const ONTOLOGY_CORE = path.resolve(__dirname, "../src/ontology-core");

const participation = {
  id: "cer-1/p1",
  ceremony_id: "cer-1",
  session: { session_id: "9f2f2a84-0053-47ac-a79a-ffe04b34b23d", agent: "claude", host: "eury" },
  speaks_as: "node:human:1789710466321:95nnhl",
  role: "coordinator",
  origin: "named",
  state: "Working",
  joined_at: "2026-12-08T11:47:00.000Z",
};

describe("kinds of work and participation vocabularies (0.28.0, #198)", () => {
  it("seeds WORK_KINDS with software_development only, shaped like the kinship vocabulary", () => {
    expect(WORK_KIND_NAMES).toEqual(["software_development"]);
    for (const [key, kind] of Object.entries(WORK_KINDS)) {
      expect(kind.name).toBe(key);
      expect(kind.description.length).toBeGreaterThan(0);
      for (const form of kind.forms) expect(CEREMONY_TYPES).toContain(form);
      for (const role of kind.roles) expect(PARTICIPATION_ROLE_NAMES).toContain(role);
    }
    expect(WORK_KINDS.software_development.description).toContain("we're doing some software development");
    expect(isWorkKindName("software_development")).toBe(true);
    expect(isWorkKindName("gardening")).toBe(false);
  });

  it("names four roles and four origins, each name matching its key", () => {
    expect(PARTICIPATION_ROLE_NAMES).toEqual(["worker", "witness", "coordinator", "companion"]);
    expect(PARTICIPATION_ORIGIN_NAMES).toEqual(["named", "default", "moved", "routed"]);
    for (const [key, entry] of [...Object.entries(PARTICIPATION_ROLES), ...Object.entries(PARTICIPATION_ORIGINS)]) {
      expect(entry.name).toBe(key);
    }
  });

  it("numbers a participation in its ceremony and reads the number back", () => {
    expect(participationId("f584400b-71d8-415f-a3ea-61064bdee6d4", 3)).toBe("f584400b-71d8-415f-a3ea-61064bdee6d4/p3");
    expect(parseParticipationId("a/b/p12")).toEqual({ ceremony_id: "a/b", n: 12 });
    expect(parseParticipationId("cer-1/p0")).toBeNull();
    expect(parseParticipationId("cer-1")).toBeNull();
  });
});

describe("the JSON copies of the vocabularies", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ONTOLOGY_CORE, "package.json"), "utf-8"));
  const dir = path.join(ONTOLOGY_CORE, "dist", "vocabularies");

  it("are written by the build, one per vocabulary and no other", () => {
    expect(fs.readdirSync(dir).sort()).toEqual(VOCABULARY_NAMES.map((name) => `${name}.json`).sort());
  });

  it("equal the TypeScript source, at the package's version", () => {
    const documents = vocabularyDocuments();
    for (const name of VOCABULARY_NAMES) {
      const copy = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), "utf-8"));
      expect(copy).toEqual({ package: "@medicine-wheel/ontology-core", version: pkg.version, ...documents[name] });
    }
    expect(documents["ceremony-forms"].entries.map((entry) => entry.name)).toEqual([...CEREMONY_TYPES]);
  });

  it("are exported as @medicine-wheel/ontology-core/vocabularies/<name>.json", () => {
    const require = createRequire(path.join(ONTOLOGY_CORE, "..", "..", "package.json"));
    const resolved = require.resolve("@medicine-wheel/ontology-core/vocabularies/work-kinds.json");
    expect(fs.realpathSync(resolved)).toBe(fs.realpathSync(path.join(dir, "work-kinds.json")));
  });
});

describe("the Participation schema and CeremonyLog.work_kind", () => {
  it("accepts a participation that carries an AgentSessionRef", () => {
    expect(ParticipationSchema.safeParse(participation).success).toBe(true);
    expect(ParticipationSchema.safeParse({ ...participation, session: { session_id: "" } }).success).toBe(false);
  });

  it("refuses an unknown role or origin, and an id of another ceremony", () => {
    expect(ParticipationSchema.safeParse({ ...participation, role: "boss" }).success).toBe(false);
    expect(ParticipationSchema.safeParse({ ...participation, origin: "guessed" }).success).toBe(false);
    expect(ParticipationSchema.safeParse({ ...participation, id: "cer-2/p1" }).success).toBe(false);
  });

  it("requires moved_from on a move, and only on a move", () => {
    expect(ParticipationSchema.safeParse({ ...participation, id: "cer-1/p2", origin: "moved" }).success).toBe(false);
    expect(ParticipationSchema.safeParse({ ...participation, id: "cer-1/p2", origin: "moved", moved_from: "home/p1" }).success).toBe(true);
    expect(ParticipationSchema.safeParse({ ...participation, moved_from: "home/p1" }).success).toBe(false);
  });

  it("lets a writer leave out the id and joined_at", () => {
    const { id: _id, joined_at: _joined, ...rest } = participation;
    expect(NewParticipationSchema.safeParse(rest).success).toBe(true);
    expect(ParticipationSchema.safeParse(rest).success).toBe(false);
  });

  it("keeps type as the form and adds an optional work_kind from the vocabulary", () => {
    const ceremony = { id: "c", type: "talking_circle", direction: "north", participants: [], medicines_used: [], intentions: [], timestamp: "2026-12-08T12:30:37.275Z" };
    expect(CeremonyLogSchema.safeParse(ceremony).success).toBe(true);
    expect(CeremonyLogSchema.safeParse({ ...ceremony, work_kind: "software_development" }).success).toBe(true);
    expect(CeremonyLogSchema.safeParse({ ...ceremony, work_kind: "gardening" }).success).toBe(false);
  });
});
