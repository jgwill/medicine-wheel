/**
 * What one person holds toward another person's sessions
 * (jgwill/medicine-wheel#193, designed in jgwill/Miadi#1164).
 *
 * One relation for each ordered pair of persons, from the holder to the
 * target, kept as the governed edge `reaches-sessions-of`. Its grants say what
 * the holder may do and how far: witness or full, over all of the target's
 * sessions or over one of them. A pair related both ways holds two relations,
 * each said on its own.
 *
 * No relation, no reach. Nothing here presumes a grant: a relation that is not
 * active, a grant of a kind or a scope this file does not know, and a relation
 * with no grant all answer nothing.
 *
 * A relation names no account and no host. It is between persons and covers
 * every account the target holds. Who holds an account is `personByLocalAccount`.
 *
 * Every function here is pure and reads the edges it is given. The wheel's
 * door checks the two nodes and the names. Who is speaking is checked by the
 * door of the consumer that writes, as for an agent's relations.
 */

import type { KinshipEdgeName, RelationContext, RelationState } from '@medicine-wheel/ontology-core';
import { z } from 'zod';
import { AGENT_RESPONSIBILITY_EDGE, type KinshipEdge } from './agent-kinship.js';

/** The holder reaches the target's sessions: an edge from the holder to the target. */
export const SESSION_REACH_EDGE = 'reaches-sessions-of' as const satisfies KinshipEdgeName;

/** See a session and read it. Nothing that writes to it. */
export const SESSION_WITNESS = 'session_witness' as const;
/** Every act on a session: full trust at the scope of all sessions, full control at the scope of one. */
export const SESSION_FULL = 'session_full' as const;
export const SESSION_GRANT_KINDS = [SESSION_WITNESS, SESSION_FULL] as const;
export type SessionGrantKind = (typeof SESSION_GRANT_KINDS)[number];

/** Every session, in every account of the target. */
export const SESSION_SCOPE_ALL = 'all' as const;
const SESSION_SCOPE = /^(?:all|session:[^\s/@]+@[^\s/@]+\/\S+)$/;

/** The scope of one session: `session:<user>@<host>/<session identity>`. */
export function sessionScope(session_key: string): string {
  return `session:${session_key}`;
}

/** One capability at one scope, on a relation, with who gave it and since when. */
export interface SessionGrant {
  kind: SessionGrantKind;
  scope: string;
  granted_by?: string;
  since?: string;
}

export const SessionGrantSchema = z
  .object({
    kind: z.enum(SESSION_GRANT_KINDS),
    scope: z.string().trim().regex(SESSION_SCOPE, 'all, or session:<user>@<host>/<session identity>'),
    granted_by: z.string().trim().min(1).optional(),
    since: z.string().trim().min(1).optional(),
  })
  .strict();

/**
 * The session grants of a relation's context. One grant for each scope: the
 * first one written holds. A kind or a scope this file does not know is left
 * out, never guessed.
 */
export function sessionGrantsOf(context: RelationContext | null | undefined): SessionGrant[] {
  const grants: SessionGrant[] = [];
  for (const raw of context?.grants ?? []) {
    const parsed = SessionGrantSchema.safeParse(raw);
    if (parsed.success && !grants.some((g) => g.scope === parsed.data.scope)) grants.push(parsed.data);
  }
  return grants;
}

/** One relation as it is read back. */
export interface SessionReach {
  /** The person who sees or steers. */
  holder_id: string;
  /** The person whose sessions are reached. */
  target_id: string;
  grants: SessionGrant[];
  /** Only `active` gives anything. A relation written with no state reads `proposed`. */
  state: RelationState;
  /** The relation in the words of the one who said it. */
  words?: string;
  stated_by?: string;
  state_set_by?: string;
  /** When it was first said. */
  since: string;
}

/** The relation an edge holds, or null when the edge is of another kind. */
export function sessionReachFromEdge(edge: KinshipEdge): SessionReach | null {
  if (edge.kinship_type !== SESSION_REACH_EDGE) return null;
  return {
    holder_id: edge.from_id,
    target_id: edge.to_id,
    grants: sessionGrantsOf(edge.context),
    state: edge.context?.state ?? 'proposed',
    ...(edge.description ? { words: edge.description } : {}),
    ...(edge.context?.stated_by ? { stated_by: edge.context.stated_by } : {}),
    ...(edge.context?.state_set_by ? { state_set_by: edge.context.state_set_by } : {}),
    since: edge.created_at,
  };
}

/** Both directions for one person: whose sessions they reach, and who reaches theirs. Every state is read back. */
export function sessionReachOf(edges: readonly KinshipEdge[], person_id: string): { reaches: SessionReach[]; reached_by: SessionReach[] } {
  const out = { reaches: [] as SessionReach[], reached_by: [] as SessionReach[] };
  for (const edge of edges) {
    const reach = sessionReachFromEdge(edge);
    if (!reach) continue;
    if (reach.holder_id === person_id) out.reaches.push(reach);
    if (reach.target_id === person_id) out.reached_by.push(reach);
  }
  return out;
}

/**
 * The grant that answers for one session. Only an active relation answers.
 * A grant at the scope of this session governs it; otherwise the grant at the
 * scope `all` answers; otherwise nothing.
 */
export function sessionGrantFor(reach: SessionReach | null | undefined, session_key?: string): SessionGrant | undefined {
  if (!reach || reach.state !== 'active') return undefined;
  const one = session_key ? reach.grants.find((g) => g.scope === sessionScope(session_key)) : undefined;
  return one ?? reach.grants.find((g) => g.scope === SESSION_SCOPE_ALL);
}

/**
 * Who may say that someone reaches the target's sessions: the target, or a
 * person the wheel records as holding responsibility for the target. Nobody
 * else, whatever their role.
 */
export function maySayWhoReaches(edges: readonly KinshipEdge[], said_by: string, target_id: string): boolean {
  if (said_by === target_id) return true;
  return edges.some((e) => e.kinship_type === AGENT_RESPONSIBILITY_EDGE && e.from_id === said_by && e.to_id === target_id);
}

// ── What a person says: the input ───────────────────────────────────────────

const NodeId = z.string().trim().min(1);

/** The states a statement can move a relation to. `proposed` is not said here: a relation said by the target holds at once. */
export const SESSION_REACH_STATES = ['active', 'paused', 'ended'] as const;
export type SessionReachState = (typeof SESSION_REACH_STATES)[number];

/**
 * One statement about one relation.
 *
 * `active` with a grant gives that capability at that scope, in place of the
 * grant the relation held at the same scope. `paused` and `ended` move the
 * relation's state and leave its grants and its words as they were.
 */
export const SessionReachInputSchema = z
  .object({
    holder_id: NodeId,
    target_id: NodeId,
    state: z.enum(SESSION_REACH_STATES).default('active'),
    grant: z
      .object({ kind: z.enum(SESSION_GRANT_KINDS), scope: z.string().trim().regex(SESSION_SCOPE).default(SESSION_SCOPE_ALL) })
      .strict()
      .optional(),
    /** The relation in the speaker's words. Asked for when the relation is said or said again. */
    words: z.string().trim().min(1).max(2000).optional(),
    said_by: NodeId,
  })
  .strict();
export type SessionReachInput = z.input<typeof SessionReachInputSchema>;

export type SessionReachPlan =
  | { ok: true; edge: KinshipEdge; replaced: boolean }
  | { ok: false; status: 400 | 403 | 404; error: string };

/**
 * The edge a statement becomes, or why it is refused.
 *
 * `held.edges` are the edges that touch the target: the relation as the wheel
 * holds it now, and the responsibility edges that say who answers for the target.
 */
export function planSessionReach(input: SessionReachInput, held: { edges: readonly KinshipEdge[]; now?: string }): SessionReachPlan {
  const parsed = SessionReachInputSchema.safeParse(input);
  if (!parsed.success) return { ok: false, status: 400, error: parsed.error.issues.map((i) => `${i.path.join('.') || 'statement'}: ${i.message}`).join('; ') };
  const said = parsed.data;
  if (said.holder_id === said.target_id) return { ok: false, status: 400, error: "A person's own sessions are their own seat: no relation says it." };

  const now = held.now ?? new Date().toISOString();
  const before = held.edges.find((e) => e.kinship_type === SESSION_REACH_EDGE && e.from_id === said.holder_id && e.to_id === said.target_id) ?? null;
  const forTarget = maySayWhoReaches(held.edges, said.said_by, said.target_id);

  if (said.state === 'active') {
    if (!forTarget) return { ok: false, status: 403, error: 'Only the person whose sessions are reached, or the one who answers for them, says who reaches them.' };
    if (!said.grant) return { ok: false, status: 400, error: 'An active relation names what it gives: grant.kind, and grant.scope when it is not all.' };
    if (!said.words) return { ok: false, status: 400, error: 'A relation is said in the words of the one who says it: words is required.' };
    const kept = sessionGrantsOf(before?.context);
    const same = kept.find((g) => g.scope === said.grant!.scope && g.kind === said.grant!.kind);
    const grant: SessionGrant = same ?? { kind: said.grant.kind, scope: said.grant.scope, granted_by: said.said_by, since: now };
    const grants = [...kept.filter((g) => g.scope !== grant.scope), grant];
    return { ok: true, replaced: Boolean(before), edge: reachEdge(said.holder_id, said.target_id, said.words, { state: 'active', stated_by: said.said_by, state_set_by: said.said_by, grants }, now, before) };
  }

  if (!before) return { ok: false, status: 404, error: 'No such relation is held: nothing to pause or end.' };
  // The holder may leave a relation they hold. Pausing it stays with the target's side.
  const leaving = said.state === 'ended' && said.said_by === said.holder_id;
  if (!forTarget && !leaving) return { ok: false, status: 403, error: 'Only the person whose sessions are reached, the one who answers for them, or the holder who leaves, ends this relation.' };
  const context: RelationContext = { ...(before.context ?? {}), state: said.state, state_set_by: said.said_by };
  return { ok: true, replaced: true, edge: reachEdge(said.holder_id, said.target_id, before.description, context, now, before) };
}

/** The governed edge, keeping from the relation as it was held the date it was first said and what ceremonies wrote on it. */
function reachEdge(holder_id: string, target_id: string, words: string | undefined, context: RelationContext, now: string, before: KinshipEdge | null): KinshipEdge {
  return {
    from_id: holder_id,
    to_id: target_id,
    relationship_type: SESSION_REACH_EDGE,
    kinship_type: SESSION_REACH_EDGE,
    strength: before?.strength ?? 1,
    ceremony_honored: before?.ceremony_honored ?? false,
    obligations: before?.obligations ?? [],
    ...(before?.last_ceremony ? { last_ceremony: before.last_ceremony } : {}),
    ...(before?.ceremony_id ? { ceremony_id: before.ceremony_id } : {}),
    ...(words ? { description: words } : {}),
    context,
    created_at: before?.created_at ?? now,
  };
}
