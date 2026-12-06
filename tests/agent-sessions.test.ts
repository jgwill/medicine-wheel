/**
 * What an agent inherits of the sessions of the persons it serves
 * (jgwill/medicine-wheel#197, for jgwill/Miadi#1203).
 */
import { describe, expect, it } from "vitest";
import {
  AgentServiceSchema,
  START_SESSIONS,
  agentSessionGrants,
  inheritedSessionCapability,
  personMayStart,
  serviceEdge,
  serviceGrantsOf,
  type KinshipEdge,
} from "../src/community-identity/src";

const GUILLAUME = "node:human:1:g";
const IGGY = "node:agent:2:i";
const MIA = "node:human:3:m";
const NOW = "2026-12-06T17:00:00.000Z";

const serves = (grants: unknown[] | undefined, said_by = GUILLAUME, agent = IGGY, person = GUILLAUME): KinshipEdge => ({
  from_id: agent, to_id: person, relationship_type: "SERVES", kinship_type: "SERVES",
  strength: 1, ceremony_honored: false, obligations: [], created_at: NOW,
  description: "Iggy works with me.",
  context: { stated_by: said_by, ...(grants ? { grants: grants as never } : {}) },
});

describe("session grants on the service relation", () => {
  it("are chosen by the person, in the words of session-reach", () => {
    const ok = AgentServiceSchema.safeParse({ person_id: GUILLAUME, words: "Iggy works with me.", said_by: GUILLAUME, grants: [{ kind: "see_circles", scope: "sits_in" }, { kind: START_SESSIONS, scope: "all" }, { kind: "session_full", scope: "all" }] });
    expect(ok.success).toBe(true);
    const edge = serviceEdge(IGGY, ok.success ? ok.data : (null as never), NOW);
    expect(serviceGrantsOf(edge.context).map((g) => g.kind)).toEqual(["see_circles", START_SESSIONS, "session_full"]);
  });

  it("refuse two reaches, a scope other than all, and a grant said by someone else", () => {
    const two = AgentServiceSchema.safeParse({ person_id: GUILLAUME, words: "w", said_by: GUILLAUME, grants: [{ kind: "session_full", scope: "all" }, { kind: "session_witness", scope: "all" }] });
    expect(two.success).toBe(false);
    const scoped = AgentServiceSchema.safeParse({ person_id: GUILLAUME, words: "w", said_by: GUILLAUME, grants: [{ kind: "session_full", scope: "session:mia@gaia/x" }] });
    expect(scoped.success).toBe(false);
    const foreign = AgentServiceSchema.safeParse({ person_id: GUILLAUME, words: "w", said_by: MIA, grants: [{ kind: START_SESSIONS, scope: "all" }] });
    expect(foreign.success).toBe(false);
  });
});

describe("agentSessionGrants", () => {
  it("answers none for a relation with no session grant: defining an agent gives nothing", () => {
    expect(agentSessionGrants(IGGY, [serves([{ kind: "see_circles", scope: "sits_in" }])])).toEqual([
      { agent_id: IGGY, person_id: GUILLAUME, start: false, reach: null, words: "Iggy works with me.", said_by: GUILLAUME, since: NOW },
    ]);
    expect(agentSessionGrants(IGGY, [serves(undefined)])[0]).toMatchObject({ start: false, reach: null });
  });

  it("reads start and reach apart: reach without start, start without reach, both", () => {
    expect(agentSessionGrants(IGGY, [serves([{ kind: "session_witness", scope: "all" }])])[0]).toMatchObject({ start: false, reach: "session_witness" });
    expect(agentSessionGrants(IGGY, [serves([{ kind: START_SESSIONS, scope: "all" }])])[0]).toMatchObject({ start: true, reach: null });
    expect(agentSessionGrants(IGGY, [serves([{ kind: START_SESSIONS, scope: "all" }, { kind: "session_full", scope: "all" }])])[0]).toMatchObject({ start: true, reach: "session_full" });
  });

  it("does not read grants said by anyone but the person served", () => {
    expect(agentSessionGrants(IGGY, [serves([{ kind: START_SESSIONS, scope: "all" }, { kind: "session_full", scope: "all" }], MIA)])[0]).toMatchObject({ start: false, reach: null });
  });

  it("reads only the agent's own service relations, never a reach relation or another agent's", () => {
    const reach: KinshipEdge = { ...serves([{ kind: "session_full", scope: "all" }]), relationship_type: "reaches-sessions-of", kinship_type: "reaches-sessions-of" };
    const other = serves([{ kind: "session_full", scope: "all" }], GUILLAUME, "node:agent:9:x");
    expect(agentSessionGrants(IGGY, [reach, other])).toEqual([]);
  });
});

describe("inheritedSessionCapability", () => {
  it("caps what the person holds at the reach chosen, and never passes on the seat", () => {
    expect(inheritedSessionCapability("own", "session_full")).toBe("session_full");
    expect(inheritedSessionCapability("own", "session_witness")).toBe("session_witness");
    expect(inheritedSessionCapability("session_full", "session_full")).toBe("session_full");
    expect(inheritedSessionCapability("session_full", "session_witness")).toBe("session_witness");
    expect(inheritedSessionCapability("session_witness", "session_full")).toBe("session_witness");
    expect(inheritedSessionCapability(null, "session_full")).toBe(null);
    expect(inheritedSessionCapability("own", null)).toBe(null);
  });

  it("lets the person start where they hold their seat or full trust, never as a witness", () => {
    expect([personMayStart("own"), personMayStart("session_full"), personMayStart("session_witness"), personMayStart(null)]).toEqual([true, true, false, false]);
  });
});
