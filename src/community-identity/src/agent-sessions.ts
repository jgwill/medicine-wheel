/**
 * What an agent inherits of the sessions of the persons it serves
 * (jgwill/medicine-wheel#197, for jgwill/Miadi#1203).
 *
 * The person chooses it, on the service relation (`SERVES`, agent → person),
 * as grants beside `see_circles`: `start_sessions`, and a reach in the words
 * of `session-reach.ts`, `session_witness` or `session_full`, each at the
 * scope `all`. Nothing else gives it. A service
 * relation with no session grant answers `start: false, reach: null`, so
 * defining an agent, or saying it serves someone, gives nothing by itself.
 *
 * The agent inherits the person's whole trust (Guillaume, 2026-12-06): it
 * reaches the person's own sessions and every session the person reaches
 * through an active `reaches-sessions-of` relation, at most at the
 * capability the person chose, and starts wherever the person may start. It
 * inherits from the person, not from another agent: what the person holds
 * as somebody's agent does not pass on.
 *
 * Everything here is pure and reads the edges it is given. Which accounts a
 * person holds, and what a session belongs to, is the consumer's to resolve
 * (`personByLocalAccount`, `sessionGrantFor`).
 */

import {
  AGENT_SERVICE_EDGE,
  START_SESSIONS,
  isReachGrant,
  serviceGrantsOf,
  type AgentSessionCapability,
  type KinshipEdge,
} from './agent-kinship.js';

/** What one agent inherits through one person it serves. */
export interface AgentSessionGrants {
  agent_id: string;
  /** The person served: whose sessions are inherited. */
  person_id: string;
  /** The agent may start sessions where the person may. */
  start: boolean;
  /** The most the agent holds on what the person reaches. Null: nothing. */
  reach: AgentSessionCapability | null;
  /** The words of the service relation, and who said them. */
  words?: string;
  said_by?: string;
  since: string;
}

/**
 * Each person the agent serves, with what it inherits there. Only a service
 * relation that names its `kinship_type` is read, and only grants said by the
 * person served count: what an agent is given through a person is chosen by
 * that person (`AgentServiceSchema`). Every other relation answers start
 * false and reach null.
 */
export function agentSessionGrants(agent_id: string, edges: readonly KinshipEdge[]): AgentSessionGrants[] {
  const out: AgentSessionGrants[] = [];
  for (const edge of edges) {
    if (edge.from_id !== agent_id || edge.kinship_type !== AGENT_SERVICE_EDGE) continue;
    if (out.some((g) => g.person_id === edge.to_id)) continue;
    const chosen = edge.context?.stated_by === edge.to_id;
    const grants = chosen ? serviceGrantsOf(edge.context) : [];
    const reach = grants.find(isReachGrant);
    out.push({
      agent_id,
      person_id: edge.to_id,
      start: grants.some((g) => g.kind === START_SESSIONS),
      reach: reach ? reach.kind : null,
      ...(edge.description ? { words: edge.description } : {}),
      ...(edge.context?.stated_by ? { said_by: edge.context.stated_by } : {}),
      since: edge.created_at,
    });
  }
  return out;
}

/** What the person holds on one session: their own seat, a capability, or nothing. */
export type PersonSessionHold = 'own' | AgentSessionCapability | null;

/**
 * What the agent holds on a session, from what the person holds on it and
 * the reach the person chose. The own seat becomes the chosen capability. A
 * capability is never raised: witness stays witness under a full reach.
 */
export function inheritedSessionCapability(held: PersonSessionHold, reach: AgentSessionCapability | null): AgentSessionCapability | null {
  if (!held || !reach) return null;
  if (held === 'own' || held === 'session_full') return reach;
  return 'session_witness';
}

/**
 * Whether the person may start a session where they hold this: their own
 * seat, or full trust. A witness starts nothing.
 */
export function personMayStart(held: PersonSessionHold): boolean {
  return held === 'own' || held === 'session_full';
}

