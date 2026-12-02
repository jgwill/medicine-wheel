import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  circleFromNode,
  circleNode,
  circlesOf,
  hasPermission,
  hasRoleLevel,
  invitationState,
  JsonlCredentialStore,
  JsonlInvitationStore,
  membersOf,
  membershipEdge,
  personFromNode,
  personNode,
  publicCredential,
  roleGrant,
  rolesAtOrAbove,
  speakerKindOf,
  TOKEN_PREFIX,
} from "../src/community-identity/src/index";
import { NodeTypeSchema, NODE_TYPES } from "../src/ontology-core/src/index";

let tempDir: string;
beforeEach(() => { tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "mw-identity-")); });
afterEach(() => { fs.rmSync(tempDir, { recursive: true, force: true }); });

describe("a seat held by an agent (0.17.0, #152)", () => {
  it("the ontology holds agents as their own type", () => {
    expect(NodeTypeSchema.parse("agent")).toBe("agent");
    expect(NODE_TYPES).toContain("agent");
  });

  it("an agent's seat is an agent node; a person's is human; both read back as seat-holders", () => {
    const mia = personNode({ name: "Mia", role: "ceremony_facilitator", agent: true });
    expect(mia.type).toBe("agent");
    expect(mia.id).toMatch(/^node:agent:\d+:[a-z0-9]+$/);
    expect(personFromNode(mia)).toMatchObject({ name: "Mia", role: "ceremony_facilitator", being: "agent" });
    const guillaume = personNode({ name: "Guillaume", role: "admin" });
    expect(guillaume.type).toBe("human");
    expect(personFromNode(guillaume)?.being).toBe("human");
  });

  it("a node re-typed to agent keeps its id and is still the same seat", () => {
    const before = personNode({ name: "Miette", role: "participant" });
    const after = { ...before, type: "agent" as const };
    expect(personFromNode(after)).toMatchObject({ id: before.id, name: "Miette", being: "agent" });
  });

  it("says whose words they are: an agent, a person, or an AI role on a human node recorded before the revision", () => {
    expect(speakerKindOf(personNode({ name: "Mia", role: "ceremony_facilitator", agent: true }))).toBe("agent");
    expect(speakerKindOf(personNode({ name: "Guillaume", role: "admin" }))).toBe("person");
    expect(speakerKindOf(personNode({ name: "Ava", role: "companion_ai" }))).toBe("agent");
    expect(speakerKindOf({ id: "k", name: "k", type: "knowledge", metadata: {}, created_at: "", updated_at: "" })).toBeUndefined();
    expect(speakerKindOf(null)).toBeUndefined();
  });
});

describe("roles", () => {
  it("copies STPB's permission map and hierarchy", () => {
    expect(hasPermission("participant", "join_circles")).toBe(true);
    expect(hasPermission("participant", "create_circles")).toBe(false);
    expect(hasPermission("ceremony_facilitator", "invite_members")).toBe(true);
    expect(hasPermission("admin", "manage_people")).toBe(true);
    expect(hasRoleLevel("story_keeper", "firekeeper")).toBe(true);
    expect(hasRoleLevel("emerging_guide", "firekeeper")).toBe(false);
    expect(rolesAtOrAbove("firekeeper")).toEqual(["firekeeper", "story_keeper", "admin"]);
  });
});

describe("people and circles on the wheel", () => {
  it("a person is a human node with kind and role; a circle is a circle node; membership is an edge", () => {
    const g = personNode({ name: "Guillaume", role: "admin", email: "g@example.org" });
    expect(g.type).toBe("human");
    expect(personFromNode(g)).toMatchObject({ id: g.id, name: "Guillaume", role: "admin", email: "g@example.org" });
    expect(personFromNode({ ...g, metadata: {} })).toBeNull();
    expect(roleGrant("firekeeper", { email: "x" })).toEqual({ email: "x", kind: "person", role: "firekeeper" });

    const c = circleNode({ name: "Ep349", intention: "one ceremony", facilitator_id: g.id });
    expect(c.type).toBe("circle");
    const circle = circleFromNode(c)!;
    expect(circle.container.private_by_default).toBe(true);
    expect(circle.facilitator_id).toBe(g.id);

    const m = personNode({ name: "Mia", role: "participant" });
    const edges = [membershipEdge(g.id, c.id, "facilitator"), membershipEdge(m.id, c.id)];
    expect(membersOf(c.id, edges).map((x) => x.role)).toEqual(["facilitator", "member"]);
    expect(circlesOf(m.id, edges)).toHaveLength(1);
  });
});

describe("a GitHub handle on a person (#170)", () => {
  it("is accepted without its @, written to metadata and read back", async () => {
    const { NewPersonSchema } = await import("../src/community-identity/src/index");
    const input = NewPersonSchema.parse({ name: "Mia", role: "ceremony_facilitator", github_handle: " @miadisabelle " });
    expect(input.github_handle).toBe("miadisabelle");
    const node = personNode(input);
    expect(node.metadata?.github_handle).toBe("miadisabelle");
    expect(personFromNode(node)?.github_handle).toBe("miadisabelle");
    expect(personFromNode(personNode({ name: "Iris", role: "participant" }))).not.toHaveProperty("github_handle");
  });

  it("refuses what GitHub would not accept as a login", async () => {
    const { NewPersonSchema, normalizeGithubHandle } = await import("../src/community-identity/src/index");
    for (const bad of ["", "-lead", "trail-", "two--hyphens", "has space", "a".repeat(40), "https://github.com/x"]) {
      expect(normalizeGithubHandle(bad)).toBeNull();
    }
    expect(normalizeGithubHandle("tushellframe")).toBe("tushellframe");
    expect(normalizeGithubHandle("a".repeat(39))).toBe("a".repeat(39));
    expect(NewPersonSchema.safeParse({ name: "X", role: "participant", github_handle: "no way" }).success).toBe(false);
  });

  it("is set, replaced and removed by githubHandlePatch, keeping the rest of the metadata", async () => {
    const { githubHandlePatch } = await import("../src/community-identity/src/index");
    const meta = { kind: "person", role: "admin", email: "g@example.org" };
    const set = githubHandlePatch("@guillaumedescoteauxisabelle", meta);
    expect(set).toEqual({ ...meta, github_handle: "guillaumedescoteauxisabelle" });
    expect(githubHandlePatch("jgwill", set).github_handle).toBe("jgwill");
    expect(githubHandlePatch(null, set)).toEqual(meta);
    expect(() => githubHandlePatch("not a handle", meta)).toThrow(/not a GitHub handle/);
  });
});

describe("local accounts on a person, and what an invitation was proposed with (#172)", () => {
  it("records the accounts that act for a person, normalised and without repeats", async () => {
    const { NewPersonSchema, localAccountsPatch, normalizeLocalAccount } = await import("../src/community-identity/src/index");
    const input = NewPersonSchema.parse({ name: "Ava", role: "companion_ai", local_accounts: [{ host: " Gaia ", user: "ava" }, { host: "gaia", user: "ava" }] });
    expect(input.local_accounts).toEqual([{ host: "gaia", user: "ava" }]);
    const node = personNode(input);
    expect(personFromNode(node)?.local_accounts).toEqual([{ host: "gaia", user: "ava" }]);
    expect(NewPersonSchema.safeParse({ name: "X", role: "participant", local_accounts: [{ host: "gaia", user: "Not Valid" }] }).success).toBe(false);
    expect(normalizeLocalAccount({ host: "ilex.tail3b11eb.ts.net", user: "u0_a123" })).toEqual({ host: "ilex.tail3b11eb.ts.net", user: "u0_a123" });
    expect(normalizeLocalAccount({ host: "-bad", user: "ava" })).toBeNull();

    const meta = { kind: "person", role: "admin" };
    const set = localAccountsPatch([{ host: "gaia", user: "guillaume" }, { host: "gaia", user: "jgi" }], meta);
    expect(set.local_accounts).toEqual([{ host: "gaia", user: "guillaume" }, { host: "gaia", user: "jgi" }]);
    expect(localAccountsPatch(null, set)).toEqual(meta);
    expect(localAccountsPatch([], set)).toEqual(meta);
    expect(() => localAccountsPatch([{ host: "gaia", user: "root user" }], meta)).toThrow(/not a local account/);
    // A stored entry that is not an account is not read back.
    expect(personFromNode({ ...node, metadata: { ...node.metadata, local_accounts: [{ host: "gaia" }, "x"] } })).not.toHaveProperty("local_accounts");
  });

  it("keeps the handle, the local account and the role an invitation was proposed with, out of the public view", async () => {
    const { publicInvitation } = await import("../src/community-identity/src/index");
    const store = new JsonlInvitationStore(path.join(tempDir, "inv.jsonl"));
    const inv = await store.create({ circle_id: "circle:1", invited_by: "node:human:1", intended_for: "Jerry", intended_email: "g@example.org", intended_github_handle: "Gerico1007", intended_local_account: { host: "gaia", user: "gmusic" }, person_role: "participant" });
    expect(await store.get(inv.code)).toMatchObject({ intended_github_handle: "Gerico1007", intended_local_account: { host: "gaia", user: "gmusic" }, person_role: "participant" });
    const view = publicInvitation(inv, { circle_name: "C" });
    expect(view).not.toHaveProperty("intended_github_handle");
    expect(view).not.toHaveProperty("intended_local_account");
    expect(view).not.toHaveProperty("person_role");
  });
});

describe("credentials (never on the wheel)", () => {
  it("issues a token once, verifies by hash, lists without the hash, revokes", async () => {
    const store = new JsonlCredentialStore(path.join(tempDir, "creds.jsonl"));
    const { token, record } = await store.issue("node:human:g", "laptop");
    expect(token.startsWith(TOKEN_PREFIX)).toBe(true);
    expect(record.token_hash).not.toContain(token);
    expect(await store.verify(token)).toMatchObject({ id: record.id, person_id: "node:human:g" });
    expect(await store.verify("mwt_nope")).toBeNull();
    expect(await store.verify("")).toBeNull();
    const listed = await store.list("node:human:g");
    expect(listed).toHaveLength(1);
    expect(listed[0].last_used_at).toBeDefined();
    expect(publicCredential(listed[0])).not.toHaveProperty("token_hash");
    expect(await store.revoke(record.id, "node:human:other")).toBe(false);
    expect(await store.revoke(record.id, "node:human:g")).toBe(true);
    expect(await store.verify(token)).toBeNull();
    expect((fs.statSync(path.join(tempDir, "creds.jsonl")).mode & 0o077)).toBe(0);
  });
});

describe("invitations (the door into a circle)", () => {
  it("mints a code, accepts once per person, honours max_uses, expiry and revocation", async () => {
    const store = new JsonlInvitationStore(path.join(tempDir, "invites.jsonl"));
    const inv = await store.create({ circle_id: "circle:1", invited_by: "node:human:g", max_uses: 2 });
    expect(inv.code).toHaveLength(8);
    expect(invitationState(inv)).toBe("open");
    expect((await store.accept(inv.code.toLowerCase(), "node:human:m")).ok).toBe(true);
    expect(await store.accept(inv.code, "node:human:m")).toEqual({ ok: false, reason: "already" });
    expect((await store.accept(inv.code, "node:human:a")).ok).toBe(true);
    expect(await store.accept(inv.code, "node:human:z")).toEqual({ ok: false, reason: "exhausted" });
    expect(await store.accept("NOPE1234", "x")).toEqual({ ok: false, reason: "unknown" });

    const expired = await store.create({ circle_id: "circle:1", invited_by: "g", expires_at: new Date(Date.now() - 1000).toISOString() });
    expect(await store.accept(expired.code, "x")).toEqual({ ok: false, reason: "expired" });
    const revoked = await store.create({ circle_id: "circle:1", invited_by: "g" });
    expect(await store.revoke(revoked.code)).toBe(true);
    expect(await store.accept(revoked.code, "x")).toEqual({ ok: false, reason: "revoked" });
    expect(await store.listForCircle("circle:1")).toHaveLength(3);
  });

  it("a code minted without an expiry lives DEFAULT_INVITATION_TTL_HOURS; the address stays out of the public view", async () => {
    const { DEFAULT_INVITATION_TTL_HOURS, publicInvitation } = await import("../src/community-identity/src/index");
    const store = new JsonlInvitationStore(path.join(tempDir, "invites-ttl.jsonl"));
    const before = Date.now();
    const inv = await store.create({ circle_id: "circle:1", invited_by: "g", intended_for: "Jane", intended_email: " Jane@Example.org " });
    expect(DEFAULT_INVITATION_TTL_HOURS).toBe(96);
    const ttl = Date.parse(inv.expires_at!) - before;
    expect(ttl).toBeGreaterThanOrEqual(96 * 3600_000 - 1000);
    expect(ttl).toBeLessThanOrEqual(96 * 3600_000 + 1000);
    expect(inv.intended_email).toBe("jane@example.org");
    expect(invitationState(inv, before + 97 * 3600_000)).toBe("expired");

    const view = publicInvitation(inv, { circle_name: "Fire circle", invited_by_name: "G" });
    expect(view).toEqual({ code: inv.code, role: "member", state: "open", circle_name: "Fire circle", invited_by_name: "G", intended_for: "Jane", expires_at: inv.expires_at, has_email: true });
    expect(JSON.stringify(view)).not.toContain("example.org");
    expect(view).not.toHaveProperty("accepted_by");

    const explicit = await store.create({ circle_id: "circle:1", invited_by: "g", expires_at: "2030-01-01T00:00:00.000Z" });
    expect(explicit.expires_at).toBe("2030-01-01T00:00:00.000Z");
    expect(publicInvitation(explicit, { circle_name: "C" }).has_email).toBe(false);
  });

  it("one code opens several circles: circle_id first, then circle_ids, found from any of them (0.17.5)", async () => {
    const { invitationCircles, publicInvitation } = await import("../src/community-identity/src/index");
    const store = new JsonlInvitationStore(path.join(tempDir, "invites-many.jsonl"));
    const inv = await store.create({ circle_id: "circle:a", circle_ids: ["circle:b", "circle:a", "circle:c", "circle:b"], invited_by: "g" });
    expect(inv.circle_id).toBe("circle:a");
    expect(inv.circle_ids).toEqual(["circle:b", "circle:c"]);
    expect(invitationCircles(inv)).toEqual(["circle:a", "circle:b", "circle:c"]);
    expect((await store.listForCircle("circle:c")).map((r) => r.code)).toEqual([inv.code]);

    const single = await store.create({ circle_id: "circle:a", invited_by: "g", circle_ids: [] });
    expect(single).not.toHaveProperty("circle_ids");
    expect(invitationCircles(single)).toEqual(["circle:a"]);
    expect(await store.listForCircle("circle:a")).toHaveLength(2);

    expect(publicInvitation(inv, { circle_name: "A", circle_names: ["A", "B", "C"] }).circle_names).toEqual(["A", "B", "C"]);
    expect(publicInvitation(single, { circle_name: "A", circle_names: ["A"] })).not.toHaveProperty("circle_names");
  });
});

describe("status, circle fields, audit and config (0.14.1)", () => {
  it("a person can be deactivated and reactivated through metadata patches", async () => {
    const { personNode, personFromNode, deactivatePatch, reactivatePatch } = await import("../src/community-identity/src/index");
    const g = personNode({ name: "G", role: "admin" });
    expect(personFromNode(g)!.status).toBe("active");
    const off = { ...g, metadata: deactivatePatch(g.metadata) };
    expect(personFromNode(off)!.status).toBe("deactivated");
    const on = { ...off, metadata: reactivatePatch(off.metadata) };
    expect(personFromNode(on)!.status).toBe("active");
    expect(on.metadata.deactivated_at).toBeUndefined();
  });
  it("a circle has a type, visibility and status, and a patch applies to its node", async () => {
    const { circleNode, circleFromNode, circleNodePatch, CirclePatchSchema } = await import("../src/community-identity/src/index");
    const c = circleNode({ name: "C", intention: "i", facilitator_id: "g" });
    const circle = circleFromNode(c)!;
    expect(circle).toMatchObject({ circle_type: "ongoing", is_public: false, active: true });
    const patch = CirclePatchSchema.parse({ active: false, capacity: 12, is_public: true, circle_type: "seasonal", container: { hide_engagement_metrics: false } });
    const np = circleNodePatch(c, patch);
    const after = circleFromNode({ ...c, metadata: np.metadata })!;
    expect(after).toMatchObject({ active: false, capacity: 12, is_public: true, circle_type: "seasonal" });
    expect(after.container.hide_engagement_metrics).toBe(false);
    expect(after.container.private_by_default).toBe(true);
    expect(() => CirclePatchSchema.parse({ nope: 1 })).toThrow();
  });
  it("a circle opened for an episode carries its folder name, and a patch binds or releases it", async () => {
    const { circleNode, circleFromNode, circleNodePatch, CirclePatchSchema, NewCircleSchema } = await import("../src/community-identity/src/index");
    const ep = "2026-07-30-episode-303-state-diagrams-as-the-design-surface";
    const input = NewCircleSchema.parse({ name: "Diagrams", intention: "draw together", facilitator_id: "g", episode_path: ` ${ep} ` });
    const c = circleNode(input);
    expect(c.metadata!.episode_path).toBe(ep);
    expect(circleFromNode(c)!.episode_path).toBe(ep);
    expect(circleFromNode(circleNode({ name: "Free", intention: "i", facilitator_id: "g" }))!.episode_path).toBeUndefined();
    const released = circleFromNode({ ...c, metadata: circleNodePatch(c, CirclePatchSchema.parse({ episode_path: null })).metadata })!;
    expect(released.episode_path).toBeUndefined();
    const rebound = circleFromNode({ ...c, metadata: circleNodePatch(c, CirclePatchSchema.parse({ episode_path: "2026-09-17-episode-349-x" })).metadata })!;
    expect(rebound.episode_path).toBe("2026-09-17-episode-349-x");
  });
  it("the audit store appends, queries newest first with filters, and counts since", async () => {
    const { JsonlAuditStore } = await import("../src/community-identity/src/index");
    const store = new JsonlAuditStore(path.join(tempDir, "audit.jsonl"));
    await store.log({ actor_id: "g", action: "person.created", entity_type: "person", entity_id: "m", at: "2026-09-18T01:00:00.000Z" });
    await store.log({ actor_id: "g", action: "token.issued", entity_type: "token", entity_id: "t1", at: "2026-09-18T02:00:00.000Z" });
    await store.log({ actor_id: "m", action: "turn.spoken", entity_type: "beat", entity_id: "b1", at: "2026-09-18T03:00:00.000Z" });
    const all = await store.query();
    expect(all.total).toBe(3);
    expect(all.records[0].action).toBe("turn.spoken");
    expect((await store.query({ actor_id: "g" })).total).toBe(2);
    expect((await store.query({ action: ["token.issued", "turn.spoken"], since: "2026-09-18T02:30:00.000Z" })).records.map((r) => r.action)).toEqual(["turn.spoken"]);
    expect((await store.query({ limit: 1 })).truncated).toBe(true);
    expect(await store.countSince("2026-09-18T01:30:00.000Z")).toEqual({ "token.issued": 1, "turn.spoken": 1 });
  });
  it("the config store validates, applies grants to permissions, and keeps who changed it", async () => {
    const { JsonConfigStore, DEFAULT_CONFIG, validateConfigPatch, mayDo, permissionsFor } = await import("../src/community-identity/src/index");
    const store = new JsonConfigStore(path.join(tempDir, "config.json"));
    expect(await store.get()).toEqual(DEFAULT_CONFIG);
    const { patch, errors } = validateConfigPatch({ registration: "open", default_role: "emerging_guide", role_grants: { participant: ["witness"] }, site_notice: "hello", bogus: 1 });
    expect(errors).toEqual([]);
    const saved = await store.set(patch, "g");
    expect(saved).toMatchObject({ registration: "open", default_role: "emerging_guide", updated_by: "g", site_notice: "hello" });
    expect(mayDo("participant", "witness", saved)).toBe(true);
    expect(mayDo("participant", "witness")).toBe(false);
    expect(permissionsFor("participant", saved)).toContain("witness");
    expect(validateConfigPatch({ registration: "sometimes" }).errors.length).toBe(1);
    expect(validateConfigPatch({ role_grants: { participant: ["fly"] } }).errors.length).toBe(1);
    const cleared = await store.set({ site_notice: undefined }, "g");
    expect(cleared.site_notice).toBeUndefined();
  });
  it("API access is off until granted; the config may grant it to newcomers", async () => {
    const { personNode, personFromNode, apiAccessPatch, DEFAULT_CONFIG, validateConfigPatch } = await import("../src/community-identity/src/index");
    const p = personNode({ name: "P", role: "participant" });
    expect(personFromNode(p)!.api_access).toBe(false);
    expect(personFromNode({ ...p, metadata: apiAccessPatch(true, p.metadata) })!.api_access).toBe(true);
    expect(personFromNode(personNode({ name: "Q", role: "participant", api_access: true }))!.api_access).toBe(true);
    expect(DEFAULT_CONFIG.default_api_access).toBe(false);
    expect(validateConfigPatch({ default_api_access: true }).patch.default_api_access).toBe(true);
    expect(validateConfigPatch({ default_api_access: "yes" }).errors.length).toBe(1);
  });
});

describe("an episode's main circle and ceremony (0.26.1, #168)", () => {
  const ep = "2026-10-25-episode-563-an-episode-is-born-with-its-talking-circle";
  const episode = { path: ep, number: 563, title: "An episode is born with its talking circle" };

  it("names the main circle by default and offers distinct variations, the default first", async () => {
    const { episodeCircleNames } = await import("../src/community-identity/src/index");
    expect(episodeCircleNames(episode)).toEqual([
      { key: "root", name: "Episode 563 Root Circle" },
      { key: "plain", name: "Episode 563 circle" },
      { key: "main", name: "Episode 563 main circle" },
      { key: "talking", name: "Episode 563 talking circle" },
      { key: "titled", name: "Episode 563 · An episode is born with its talking circle" },
    ]);
    expect(episodeCircleNames(episode, { first: "main" }).map((n) => n.key)).toEqual(["main", "root", "plain", "talking", "titled"]);
    expect(episodeCircleNames({ path: ep }).map((n) => n.name)).toEqual([`${ep} Root Circle`, `${ep} circle`, `${ep} main circle`, `${ep} talking circle`]);
    expect(episodeCircleNames({ path: ep, number: 60 })[0].name).toBe("Episode 60 Root Circle");
    const long = episodeCircleNames({ path: ep, number: 7, title: "a ".repeat(50) + "end" }).find((n) => n.key === "titled")!.name;
    expect(long.length).toBeLessThanOrEqual("Episode 7 · ".length + 61);
    expect(long.endsWith("…")).toBe(true);
  });

  it("a main circle is typed on its node, read back, and a patch can release it", async () => {
    const { circleNode, circleFromNode, circleNodePatch, CirclePatchSchema, NewCircleSchema, episodeMainCircle } = await import("../src/community-identity/src/index");
    const input = NewCircleSchema.parse(episodeMainCircle(episode, "g"));
    expect(input).toMatchObject({ name: "Episode 563 Root Circle", episode_path: ep, episode_role: "main", direction: "east", circle_type: "ongoing" });
    expect(input.intention).toContain("Episode 563");
    const c = circleNode(input);
    expect(c.metadata!.episode_role).toBe("main");
    expect(circleFromNode(c)!.episode_role).toBe("main");
    expect(circleFromNode({ ...c, metadata: { ...c.metadata, episode_role: "other" } })!.episode_role).toBeUndefined();
    const released = circleFromNode({ ...c, metadata: circleNodePatch(c, CirclePatchSchema.parse({ episode_role: null })).metadata })!;
    expect(released.episode_role).toBeUndefined();
    expect(released.episode_path).toBe(ep);
    expect(() => NewCircleSchema.parse({ ...input, episode_role: "side" })).toThrow();
    expect(episodeMainCircle(episode, "g", { name: " Our circle ", first: "talking" }).name).toBe("Our circle");
    expect(episodeMainCircle(episode, "g", { first: "talking" }).name).toBe("Episode 563 talking circle");
  });

  it("finds the episode's one active main circle, the earliest when there are several", async () => {
    const { circleNode, circleFromNode, mainCircleOf } = await import("../src/community-identity/src/index");
    const at = (iso: string, meta: Record<string, unknown>, id: string) =>
      circleFromNode({ ...circleNode({ id, name: id, intention: "i", facilitator_id: "g", episode_path: ep }, iso), metadata: { ...circleNode({ id, name: id, intention: "i", facilitator_id: "g", episode_path: ep }, iso).metadata, ...meta } })!;
    const review = at("2026-10-25T01:00:00.000Z", {}, "circle:review");
    const later = at("2026-10-25T03:00:00.000Z", { episode_role: "main" }, "circle:later");
    const first = at("2026-10-25T02:00:00.000Z", { episode_role: "main" }, "circle:first");
    const closed = at("2026-10-25T00:00:00.000Z", { episode_role: "main", active: false }, "circle:closed");
    expect(mainCircleOf(ep, [review, later, first, closed])!.id).toBe("circle:first");
    expect(mainCircleOf(ep, [review])).toBeNull();
    expect(mainCircleOf("2026-01-01-episode-001-x", [first])).toBeNull();
  });

  it("the main ceremony is the open talking circle held about the episode in its main circle", async () => {
    const { mainCeremonyOf, episodeSubjectId } = await import("../src/community-identity/src/index");
    expect(episodeSubjectId(ep)).toBe(`chronicle:${ep}`);
    expect(episodeSubjectId(`chronicle:${ep}`)).toBe(`chronicle:${ep}`);
    expect(() => episodeSubjectId(" ")).toThrow();
    const subject = `chronicle:${ep}`;
    const records = [
      { id: "review", type: "talking_circle" as const, timestamp: "2026-10-25T01:00:00Z", circle_id: "c", subject_id: "review:abc" },
      { id: "old", type: "talking_circle" as const, timestamp: "2026-10-25T02:00:00Z", circle_id: "c", subject_id: subject },
      { id: "closing-old", type: "closing" as const, timestamp: "2026-10-25T02:30:00Z", circle_id: "c", closes: "old" },
      { id: "main", type: "talking_circle" as const, timestamp: "2026-10-25T03:00:00Z", circle_id: "c", subject_id: subject },
      { id: "elsewhere", type: "talking_circle" as const, timestamp: "2026-10-25T00:00:00Z", circle_id: "other", subject_id: subject },
    ];
    expect(mainCeremonyOf(records, { episode_path: ep, circle_id: "c" })!.id).toBe("main");
    expect(mainCeremonyOf(records.slice(0, 1), { episode_path: ep, circle_id: "c" })).toBeNull();
  });
});

describe("the language answers are written in (#175)", () => {
  it("normalises tags and refuses what is not one", async () => {
    const { normalizeLanguageTag, normalizeLanguageList, languageName } = await import("../src/community-identity/src/index");
    expect(normalizeLanguageTag(" EN ")).toBe("en");
    expect(normalizeLanguageTag("fr-ca")).toBe("fr-CA");
    expect(normalizeLanguageTag("not a tag")).toBeNull();
    expect(normalizeLanguageTag(42)).toBeNull();
    expect(normalizeLanguageList(["fr", "FR", "en"])).toEqual(["fr", "en"]);
    expect(normalizeLanguageList(["fr", "?"])).toBeNull();
    expect(languageName("fr")).toEqual({ tag: "fr", name: "French", native: "français" });
  });

  it("is read from a person's node, and set or removed by outputLanguagePatch", async () => {
    const { NewPersonSchema, outputLanguagePatch } = await import("../src/community-identity/src/index");
    const node = personNode(NewPersonSchema.parse({ name: "Iris", role: "participant", output_language: "fr-ca" }));
    expect(node.metadata?.output_language).toBe("fr-CA");
    expect(personFromNode(node)!.output_language).toBe("fr-CA");
    const agent = personNode(NewPersonSchema.parse({ name: "Mia", role: "companion_ai", agent: true }));
    expect(personFromNode(agent)!.output_language).toBeUndefined();
    const meta = { kind: "person", role: "companion_ai", api_access: false };
    const set = outputLanguagePatch("EN", meta);
    expect(set.output_language).toBe("en");
    expect(personFromNode({ ...agent, metadata: set })!.output_language).toBe("en");
    expect(outputLanguagePatch(null, set)).toEqual(meta);
    expect(() => outputLanguagePatch("??", meta)).toThrow(/not a language tag/);
    expect(personFromNode({ ...agent, metadata: { ...meta, output_language: "??" } })!.output_language).toBeUndefined();
    expect(() => NewPersonSchema.parse({ name: "X", role: "participant", output_language: "??" })).toThrow();
  });

  it("is chosen from what was asked, then the profile, then the platform, within the languages offered", async () => {
    const { outputLanguageFor, offeredLanguages, offeredLanguage } = await import("../src/community-identity/src/index");
    const config = { output_languages: ["en", "fr", "es"], default_output_language: "fr" };
    expect(outputLanguageFor({ asked: "ES", person: { output_language: "en" }, config })).toEqual({ tag: "es", source: "asked" });
    expect(outputLanguageFor({ asked: "de", person: { output_language: "en" }, config })).toEqual({ tag: "en", source: "profile" });
    expect(outputLanguageFor({ person: { output_language: "de" }, config })).toEqual({ tag: "fr", source: "platform" });
    expect(outputLanguageFor({})).toEqual({ tag: "en", source: "platform" });
    expect(offeredLanguages({ output_languages: ["es"], default_output_language: "fr" })).toEqual({ languages: ["es"], default: "es" });
    expect(offeredLanguage("FR", config)).toBe("fr");
    expect(offeredLanguage("de", config)).toBeNull();
  });

  it("is offered by the community config, which keeps its default among its languages", async () => {
    const { JsonConfigStore, DEFAULT_CONFIG, validateConfigPatch } = await import("../src/community-identity/src/index");
    const store = new JsonConfigStore(path.join(tempDir, "config.json"));
    expect((await store.get()).output_languages).toEqual(["en", "fr"]);
    expect((await store.get()).default_output_language).toBe("en");
    expect(validateConfigPatch({ output_languages: ["EN", "es"], default_output_language: "es" })).toEqual({ patch: { output_languages: ["en", "es"], default_output_language: "es" }, errors: [] });
    expect(validateConfigPatch({ output_languages: [] }).errors).toEqual(["output_languages names at least one language"]);
    expect(validateConfigPatch({ output_languages: ["en", "??"] }).errors).toHaveLength(1);
    expect(validateConfigPatch({ output_languages: ["en"], default_output_language: "fr" }).errors).toEqual(["default_output_language must be one of output_languages"]);

    // A default named alone joins the languages; a list without the default gives its first.
    expect(await store.set({ default_output_language: "es" }, "admin")).toMatchObject({ output_languages: ["es", "en", "fr"], default_output_language: "es" });
    expect(await store.set({ output_languages: ["fr", "en"] }, "admin")).toMatchObject({ output_languages: ["fr", "en"], default_output_language: "fr" });
    expect(await store.get()).toMatchObject({ output_languages: ["fr", "en"], default_output_language: "fr" });
    expect(DEFAULT_CONFIG.output_languages).toEqual(["en", "fr"]);
  });
});

describe("from (host, user) to the person (#190)", () => {
  async function load() {
    return await import("../src/community-identity/src/index");
  }
  function seat(name: string, accounts: Array<{ host: string; user: string }>, extra: Record<string, unknown> = {}) {
    const node = personNode({ name, role: "participant", local_accounts: accounts });
    return { ...node, metadata: { ...node.metadata, ...extra } };
  }

  it("names the person who holds a known account, whichever of their accounts is asked", async () => {
    const { personByLocalAccount } = await load();
    const guillaume = seat("Guillaume", [{ host: "gaia", user: "guillaume" }, { host: "gaia", user: "jgi" }]);
    const ava = seat("Ava", [{ host: "gaia", user: "ava" }]);
    const mia = seat("Mia", [{ host: "gaia", user: "mia" }, { host: "ilex", user: "mia" }]);
    const nodes = [guillaume, ava, mia];

    for (const [account, who] of [
      [{ host: "gaia", user: "guillaume" }, guillaume],
      [{ host: "gaia", user: "jgi" }, guillaume],
      [{ host: "gaia", user: "ava" }, ava],
      [{ host: "gaia", user: "mia" }, mia],
      [{ host: "ilex", user: "mia" }, mia],
    ] as const) {
      const answer = personByLocalAccount(nodes, account);
      expect(answer.found).toBe("person");
      if (answer.found === "person") {
        expect(answer.person.id).toBe(who.id);
        expect(answer.person.name).toBe(who.name);
        expect(answer.account).toEqual(account);
      }
    }
  });

  it("asks in the stored form: the host is lower-cased and both parts are trimmed", async () => {
    const { personByLocalAccount } = await load();
    const ava = seat("Ava", [{ host: "gaia", user: "ava" }]);
    const answer = personByLocalAccount([ava], { host: " Gaia ", user: " ava " });
    expect(answer).toMatchObject({ found: "person", account: { host: "gaia", user: "ava" }, person: { id: ava.id } });
  });

  it("answers 'no person holds this account' for an unknown pair, and never a near match", async () => {
    const { personByLocalAccount } = await load();
    const nodes = [seat("Mia", [{ host: "gaia", user: "mia" }]), seat("Ava", [{ host: "ilex", user: "ava" }])];

    expect(personByLocalAccount(nodes, { host: "gaia", user: "tushell" })).toEqual({
      found: "none",
      account: { host: "gaia", user: "tushell" },
      message: "no person holds tushell@gaia",
    });
    // The same user on another host, another user on the same host, the fully qualified name of the host:
    // each is a different account, so each is answered as unheld.
    expect(personByLocalAccount(nodes, { host: "ilex", user: "mia" }).found).toBe("none");
    expect(personByLocalAccount(nodes, { host: "gaia", user: "ava" }).found).toBe("none");
    expect(personByLocalAccount(nodes, { host: "gaia.tail3b11eb.ts.net", user: "mia" }).found).toBe("none");
    expect(personByLocalAccount([], { host: "gaia", user: "mia" }).found).toBe("none");
  });

  it("reads only seat-holders: a human node this package does not govern holds nothing", async () => {
    const { personByLocalAccount } = await load();
    const ungoverned = { id: "node:human:1:old", name: "Old", type: "human" as const, metadata: { local_accounts: [{ host: "gaia", user: "mia" }] }, created_at: "", updated_at: "" };
    expect(personByLocalAccount([ungoverned, null, undefined], { host: "gaia", user: "mia" }).found).toBe("none");
  });

  it("names nobody when two people list the same account, and says who they are", async () => {
    const { personByLocalAccount } = await load();
    const a = seat("A", [{ host: "gaia", user: "shared" }]);
    const b = seat("B", [{ host: "gaia", user: "shared" }]);
    const answer = personByLocalAccount([a, b, a], { host: "gaia", user: "shared" });
    expect(answer.found).toBe("several");
    expect(answer).not.toHaveProperty("person");
    if (answer.found === "several") {
      expect(answer.person_ids).toEqual([a.id, b.id]);
      expect(answer.message).toContain("shared@gaia");
    }
  });

  it("leaves out the person named by exceptId, for the check made before an account is written", async () => {
    const { personByLocalAccount } = await load();
    const a = seat("A", [{ host: "gaia", user: "ava" }]);
    const b = seat("B", [{ host: "gaia", user: "ava" }]);
    expect(personByLocalAccount([a], { host: "gaia", user: "ava" }, { exceptId: a.id }).found).toBe("none");
    expect(personByLocalAccount([a, b], { host: "gaia", user: "ava" }, { exceptId: a.id })).toMatchObject({ found: "person", person: { id: b.id } });
  });

  it("returns a deactivated holder with its status, for the consumer to decide", async () => {
    const { personByLocalAccount } = await load();
    const gone = seat("Gone", [{ host: "gaia", user: "old" }], { status: "deactivated" });
    expect(personByLocalAccount([gone], { host: "gaia", user: "old" })).toMatchObject({ found: "person", person: { id: gone.id, status: "deactivated" } });
  });

  it("refuses what is not an account instead of searching for it", async () => {
    const { personByLocalAccount } = await load();
    const nodes = [seat("Mia", [{ host: "gaia", user: "mia" }])];
    for (const bad of [{ host: "gaia", user: "Not Valid" }, { host: "-bad", user: "mia" }, { host: "gaia" }, {}, { host: 1, user: "mia" }]) {
      const answer = personByLocalAccount(nodes, bad as { host?: unknown; user?: unknown });
      expect(answer.found).toBe("not_an_account");
      expect(answer).not.toHaveProperty("person");
    }
  });

  it("writes an account as <user>@<host>", async () => {
    const { localAccountAddress } = await load();
    expect(localAccountAddress({ host: "gaia", user: "mia" })).toBe("mia@gaia");
  });
});
