/**
 * What one person holds toward another person's sessions
 * (jgwill/medicine-wheel#193). The rules, without a store: what a statement
 * becomes as an edge, what is refused, and what reads back.
 */
import { describe, expect, it } from "vitest";
import { isKinshipEdgeName, inverseEdge } from "../src/ontology-core/src/kinship";
import { RelationContextSchema } from "../src/ontology-core/src/schemas";
import {
  SESSION_FULL,
  SESSION_REACH_EDGE,
  SESSION_WITNESS,
  accountOfScope,
  accountScope,
  maySayWhoReaches,
  planSessionReach,
  sessionGrantFor,
  sessionGrantsOf,
  sessionReachFromEdge,
  sessionReachOf,
  sessionScope,
  type KinshipEdge,
} from "../src/community-identity/src";

const GUILLAUME = "node:human:1:g";
const MIA = "node:human:2:m";
const AVA = "node:human:3:a";
const JERRY = "node:human:4:j";
const NOW = "2026-12-02T19:00:00.000Z";

/** Guillaume holds responsibility for Mia, as the chronicle wheel records it. */
const answersForMia: KinshipEdge = {
  from_id: GUILLAUME, to_id: MIA, relationship_type: "holds-responsibility-for", kinship_type: "holds-responsibility-for",
  strength: 1, ceremony_honored: false, obligations: [], created_at: "2026-10-01T00:00:00.000Z",
};

const say = (input: Parameters<typeof planSessionReach>[0], edges: KinshipEdge[] = []) => planSessionReach(input, { edges, now: NOW });
const edgeOf = (plan: ReturnType<typeof planSessionReach>): KinshipEdge => {
  if (!plan.ok) throw new Error(plan.error);
  return plan.edge;
};

describe("the edge name", () => {
  it("is a governed kinship name with its reverse reading", () => {
    expect(isKinshipEdgeName(SESSION_REACH_EDGE)).toBe(true);
    expect(inverseEdge(SESSION_REACH_EDGE)).toBe("sessions-reached-by");
  });

  it("a grant keeps who gave it and since when through the wheel's context schema", () => {
    const context = RelationContextSchema.parse({ state: "active", grants: [{ kind: SESSION_WITNESS, scope: "all", granted_by: GUILLAUME, since: NOW }] });
    expect(context.grants?.[0]).toEqual({ kind: SESSION_WITNESS, scope: "all", granted_by: GUILLAUME, since: NOW });
  });
});

describe("saying a relation", () => {
  it("the target says who witnesses them: an active edge from the holder to the target", () => {
    const edge = edgeOf(say({ holder_id: AVA, target_id: GUILLAUME, grant: { kind: SESSION_WITNESS }, words: "Ava witnesses my sessions.", said_by: GUILLAUME }));
    expect(edge).toMatchObject({ from_id: AVA, to_id: GUILLAUME, kinship_type: SESSION_REACH_EDGE, relationship_type: SESSION_REACH_EDGE, description: "Ava witnesses my sessions.", created_at: NOW });
    expect(edge.context).toEqual({ state: "active", stated_by: GUILLAUME, state_set_by: GUILLAUME, grants: [{ kind: SESSION_WITNESS, scope: "all", granted_by: GUILLAUME, since: NOW }] });
  });

  it("the one who answers for the target says it too", () => {
    const plan = say({ holder_id: AVA, target_id: MIA, grant: { kind: SESSION_WITNESS }, words: "Ava witnesses Mia.", said_by: GUILLAUME }, [answersForMia]);
    expect(plan.ok).toBe(true);
    expect(maySayWhoReaches([answersForMia], GUILLAUME, MIA)).toBe(true);
  });

  it("nobody else says it: not the holder, not a third person, whatever their role", () => {
    expect(say({ holder_id: AVA, target_id: GUILLAUME, grant: { kind: SESSION_FULL }, words: "I reach his sessions.", said_by: AVA })).toMatchObject({ ok: false, status: 403 });
    expect(say({ holder_id: AVA, target_id: GUILLAUME, grant: { kind: SESSION_FULL }, words: "She reaches his.", said_by: JERRY }, [answersForMia])).toMatchObject({ ok: false, status: 403 });
    // Mia does not answer for Guillaume: responsibility reads one way.
    expect(maySayWhoReaches([answersForMia], MIA, GUILLAUME)).toBe(false);
  });

  it("refuses a relation toward oneself, one with no grant, and one with no words", () => {
    expect(say({ holder_id: MIA, target_id: MIA, grant: { kind: SESSION_FULL }, words: "mine", said_by: MIA })).toMatchObject({ ok: false, status: 400 });
    expect(say({ holder_id: AVA, target_id: MIA, words: "something", said_by: MIA })).toMatchObject({ ok: false, status: 400 });
    expect(say({ holder_id: AVA, target_id: MIA, grant: { kind: SESSION_WITNESS }, said_by: MIA })).toMatchObject({ ok: false, status: 400 });
    expect(say({ holder_id: AVA, target_id: MIA, grant: { kind: "admin" as never }, words: "x", said_by: MIA })).toMatchObject({ ok: false, status: 400 });
  });

  it("one scope, one capability: saying another kind at the same scope takes its place, and another scope sits beside it", () => {
    const first = edgeOf(say({ holder_id: AVA, target_id: MIA, grant: { kind: SESSION_WITNESS }, words: "Ava witnesses me.", said_by: MIA }));
    const later = "2026-12-03T08:00:00.000Z";
    const raised = planSessionReach({ holder_id: AVA, target_id: MIA, grant: { kind: SESSION_FULL }, words: "Ava holds full trust.", said_by: MIA }, { edges: [first], now: later });
    expect(edgeOf(raised).context?.grants).toEqual([{ kind: SESSION_FULL, scope: "all", granted_by: MIA, since: later }]);
    expect(edgeOf(raised).created_at).toBe(NOW);
    expect(raised).toMatchObject({ replaced: true });
    const scope = sessionScope("mia@gaia/work");
    const one = planSessionReach({ holder_id: AVA, target_id: MIA, grant: { kind: SESSION_FULL, scope }, words: "Ava witnesses me, and holds this one.", said_by: MIA }, { edges: [first], now: later });
    expect(edgeOf(one).context?.grants).toEqual([
      { kind: SESSION_WITNESS, scope: "all", granted_by: MIA, since: NOW },
      { kind: SESSION_FULL, scope, granted_by: MIA, since: later },
    ]);
  });

  it("saying the same grant again keeps who gave it and since when", () => {
    const first = edgeOf(say({ holder_id: AVA, target_id: MIA, grant: { kind: SESSION_WITNESS }, words: "Ava witnesses me.", said_by: MIA }));
    const again = planSessionReach({ holder_id: AVA, target_id: MIA, grant: { kind: SESSION_WITNESS }, words: "Ava still witnesses Mia.", said_by: GUILLAUME }, { edges: [first, answersForMia], now: "2026-12-05T00:00:00.000Z" });
    expect(edgeOf(again).context).toMatchObject({ stated_by: GUILLAUME, grants: [{ kind: SESSION_WITNESS, scope: "all", granted_by: MIA, since: NOW }] });
  });
});

describe("pausing, ending and leaving", () => {
  const held = edgeOf(say({ holder_id: AVA, target_id: GUILLAUME, grant: { kind: SESSION_WITNESS }, words: "Ava witnesses my sessions.", said_by: GUILLAUME }));

  it("the target ends it: the grants and the words stay as a record, the state says ended and who set it", () => {
    const ended = edgeOf(say({ holder_id: AVA, target_id: GUILLAUME, state: "ended", said_by: GUILLAUME }, [held]));
    expect(ended.context).toMatchObject({ state: "ended", stated_by: GUILLAUME, state_set_by: GUILLAUME });
    expect(ended.description).toBe("Ava witnesses my sessions.");
    expect(sessionGrantsOf(ended.context)).toHaveLength(1);
  });

  it("the holder leaves a relation they hold, and cannot pause it", () => {
    expect(edgeOf(say({ holder_id: AVA, target_id: GUILLAUME, state: "ended", said_by: AVA }, [held])).context).toMatchObject({ state: "ended", state_set_by: AVA });
    expect(say({ holder_id: AVA, target_id: GUILLAUME, state: "paused", said_by: AVA }, [held])).toMatchObject({ ok: false, status: 403 });
  });

  it("a third person ends nothing, and a relation nobody holds cannot be ended", () => {
    expect(say({ holder_id: AVA, target_id: GUILLAUME, state: "ended", said_by: JERRY }, [held])).toMatchObject({ ok: false, status: 403 });
    expect(say({ holder_id: JERRY, target_id: GUILLAUME, state: "ended", said_by: GUILLAUME }, [held])).toMatchObject({ ok: false, status: 404 });
  });
});

describe("reading back", () => {
  const witness = edgeOf(say({ holder_id: AVA, target_id: MIA, grant: { kind: SESSION_WITNESS }, words: "Ava witnesses Mia.", said_by: MIA }));
  const full = edgeOf(say({ holder_id: GUILLAUME, target_id: MIA, grant: { kind: SESSION_FULL }, words: "Guillaume holds full trust.", said_by: MIA }));
  const back = edgeOf(say({ holder_id: MIA, target_id: GUILLAUME, grant: { kind: SESSION_FULL }, words: "Mia holds full trust.", said_by: GUILLAUME }));

  it("both directions for one person, and nothing from an edge of another kind", () => {
    const mia = sessionReachOf([witness, full, back, answersForMia], MIA);
    expect(mia.reached_by.map((r) => r.holder_id)).toEqual([AVA, GUILLAUME]);
    expect(mia.reaches.map((r) => r.target_id)).toEqual([GUILLAUME]);
    expect(sessionReachFromEdge(answersForMia)).toBeNull();
    expect(sessionReachOf([witness, full, back], JERRY)).toEqual({ reaches: [], reached_by: [] });
  });

  it("the grant that answers: the session's own scope first, then all, and nothing unless the relation is active", () => {
    const scope = sessionScope("mia@gaia/work");
    const both = edgeOf(planSessionReach({ holder_id: AVA, target_id: MIA, grant: { kind: SESSION_FULL, scope }, words: "Ava holds this one.", said_by: MIA }, { edges: [witness], now: NOW }));
    const reach = sessionReachFromEdge(both)!;
    expect(sessionGrantFor(reach, "mia@gaia/work")?.kind).toBe(SESSION_FULL);
    expect(sessionGrantFor(reach, "mia@gaia/other")?.kind).toBe(SESSION_WITNESS);
    expect(sessionGrantFor(reach)?.kind).toBe(SESSION_WITNESS);
    const ended = sessionReachFromEdge(edgeOf(say({ holder_id: AVA, target_id: MIA, state: "ended", said_by: MIA }, [both])))!;
    expect(sessionGrantFor(ended, "mia@gaia/work")).toBeUndefined();
    expect(sessionGrantFor(null)).toBeUndefined();
  });

  it("a kind or a scope it does not know is left out, a second grant at one scope too, and a relation with no state gives nothing", () => {
    const context = { grants: [{ kind: "see_circles", scope: "sits_in" }, { kind: SESSION_WITNESS, scope: "everything" }, { kind: SESSION_WITNESS, scope: "all" }, { kind: SESSION_FULL, scope: "all" }] };
    expect(sessionGrantsOf(context)).toEqual([{ kind: SESSION_WITNESS, scope: "all" }]);
    const stateless = sessionReachFromEdge({ ...witness, context: { grants: context.grants } })!;
    expect(stateless.state).toBe("proposed");
    expect(sessionGrantFor(stateless)).toBeUndefined();
  });
});

describe("naming accounts (#210)", () => {
  const onAccounts = (...addresses: string[]) => addresses.map((a) => ({ kind: SESSION_WITNESS, scope: `account:${a}` }));
  const observer = edgeOf(say({ holder_id: JERRY, target_id: GUILLAUME, grants: onAccounts("jgi@gaia", "jgi@hu"), words: "Jerry observes my jgi accounts.", said_by: GUILLAUME }));

  it("writes the scope from an account in its normal form, and nothing from what is no account", () => {
    expect(accountScope({ host: " GAIA ", user: "jgi" })).toBe("account:jgi@gaia");
    expect(accountScope({ host: "gaia", user: "j gi" })).toBeNull();
    expect(accountOfScope("account:jgi@gaia")).toBe("jgi@gaia");
    expect(accountOfScope("all")).toBeNull();
    expect(accountOfScope(sessionScope("jgi@gaia/work"))).toBeNull();
  });

  it("covers every session of the accounts named and none of another account of the same person", () => {
    const reach = sessionReachFromEdge(observer)!;
    expect(reach.grants).toEqual([
      { kind: SESSION_WITNESS, scope: "account:jgi@gaia", granted_by: GUILLAUME, since: NOW },
      { kind: SESSION_WITNESS, scope: "account:jgi@hu", granted_by: GUILLAUME, since: NOW },
    ]);
    expect(sessionGrantFor(reach, "jgi@gaia")?.kind).toBe(SESSION_WITNESS);
    expect(sessionGrantFor(reach, "jgi@gaia/started-later")?.scope).toBe("account:jgi@gaia");
    expect(sessionGrantFor(reach, "jgi@hu/work/with/slashes")?.scope).toBe("account:jgi@hu");
    for (const key of ["guillaume@gaia", "guillaume@gaia/0", "jgi@eury/work", "xjgi@gaia/work", "jgi@gaia2/work"]) expect(sessionGrantFor(reach, key)).toBeUndefined();
    // Asked with no key, the relation gives nothing wide.
    expect(sessionGrantFor(reach)).toBeUndefined();
  });

  it("the narrowest scope governs: the session, then the account, then all", () => {
    const edge = edgeOf(say({ holder_id: AVA, target_id: MIA, grants: [{ kind: SESSION_WITNESS }, { kind: SESSION_FULL, scope: "account:mia@hu" }, { kind: SESSION_WITNESS, scope: sessionScope("mia@hu/quiet") }], words: "Ava witnesses me, and steers on hu.", said_by: MIA }));
    const reach = sessionReachFromEdge(edge)!;
    expect(sessionGrantFor(reach, "mia@hu/work")?.kind).toBe(SESSION_FULL);
    expect(sessionGrantFor(reach, "mia@hu/quiet")?.kind).toBe(SESSION_WITNESS);
    expect(sessionGrantFor(reach, "mia@gaia/work")?.scope).toBe("all");
  });

  it("grants say the whole of it: what is left out is no longer given, and what stays keeps its date", () => {
    const later = "2026-12-22T00:00:00.000Z";
    const narrowed = planSessionReach({ holder_id: JERRY, target_id: GUILLAUME, grants: [...onAccounts("jgi@hu"), ...onAccounts("jgi@eury")], words: "Only hu and eury now.", said_by: GUILLAUME }, { edges: [observer], now: later });
    expect(edgeOf(narrowed).context?.grants).toEqual([
      { kind: SESSION_WITNESS, scope: "account:jgi@hu", granted_by: GUILLAUME, since: NOW },
      { kind: SESSION_WITNESS, scope: "account:jgi@eury", granted_by: GUILLAUME, since: later },
    ]);
    // The wide grant goes when the list does not carry it.
    const wide = edgeOf(say({ holder_id: AVA, target_id: MIA, grant: { kind: SESSION_FULL }, words: "Ava holds full trust.", said_by: MIA }));
    const less = edgeOf(say({ holder_id: AVA, target_id: MIA, grants: onAccounts("mia@gaia"), words: "Ava observes gaia.", said_by: MIA }, [wide]));
    expect(sessionGrantFor(sessionReachFromEdge(less), "mia@hu/work")).toBeUndefined();
  });

  it("an ended relation said again gives what is said now and nothing it gave before", () => {
    const wide = edgeOf(say({ holder_id: AVA, target_id: MIA, grant: { kind: SESSION_FULL }, words: "Ava holds full trust.", said_by: MIA }));
    const ended = edgeOf(say({ holder_id: AVA, target_id: MIA, state: "ended", said_by: MIA }, [wide]));
    const again = edgeOf(say({ holder_id: AVA, target_id: MIA, grant: { kind: SESSION_WITNESS, scope: "account:mia@gaia" }, words: "Ava observes gaia.", said_by: MIA }, [ended]));
    expect(again.context?.grants).toEqual([{ kind: SESSION_WITNESS, scope: "account:mia@gaia", granted_by: MIA, since: NOW }]);
    expect(sessionGrantFor(sessionReachFromEdge(again))).toBeUndefined();
  });

  it("refuses grant beside grants, an empty list, two grants at one scope, and a host that would match nothing", () => {
    const base = { holder_id: AVA, target_id: MIA, words: "x", said_by: MIA };
    expect(say({ ...base, grant: { kind: SESSION_WITNESS }, grants: onAccounts("mia@gaia") })).toMatchObject({ ok: false, status: 400 });
    expect(say({ ...base, grants: [] })).toMatchObject({ ok: false, status: 400 });
    expect(say({ ...base, grants: onAccounts("mia@gaia", "mia@gaia") })).toMatchObject({ ok: false, status: 400 });
    for (const scope of ["account:mia@GAIA", "account:mia", "account:@gaia", "account:mia@gaia/work", "account:"]) expect(say({ ...base, grant: { kind: SESSION_WITNESS, scope } })).toMatchObject({ ok: false, status: 400 });
  });

  it("only the target's side says it, whatever scope is asked", () => {
    expect(say({ holder_id: AVA, target_id: GUILLAUME, grants: onAccounts("guillaume@gaia"), words: "x", said_by: AVA })).toMatchObject({ ok: false, status: 403 });
    expect(say({ holder_id: JERRY, target_id: MIA, grants: onAccounts("mia@hu"), words: "Jerry observes Mia on hu.", said_by: GUILLAUME }, [answersForMia])).toMatchObject({ ok: true });
  });
});
