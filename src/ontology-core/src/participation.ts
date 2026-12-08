/**
 * @medicine-wheel/ontology-core — Participation
 *
 * A session's participation in a ceremony, as a record. A session is not a
 * node: the agent is the being, and it already has a node of type `agent`.
 * A session is one stretch of an agent's work, and its taking part in a
 * ceremony is an act the wheel keeps as a record, the way it keeps a ceremony
 * log or a diary entry. Design: Miadi chronicle Episode 592,
 * `specs/session-participation-on-the-wheel.spec.md`, drawn from Episode 583's
 * Participation record (jgwill/medicine-wheel#198).
 *
 * The record keeps five rules:
 *
 * 1. A session has at least one participation from its start: in the ceremony
 *    its launch names, else in its person's private default ceremony.
 * 2. A move writes a new participation with `origin: 'moved'` and
 *    `moved_from`. The participation it was moved from is never rewritten.
 * 3. A session's ceremonies are read from the participations with its
 *    `session.session_id`, and a ceremony's sessions from the participations
 *    with its `ceremony_id`. Neither direction needs an edge.
 * 4. A participation in a private default ceremony is read only by its person
 *    and the agents they serve.
 * 5. The ceremony's kind of work (`work_kind`) is kept on the ceremony. A
 *    participation never repeats it.
 *
 * The roles and the origins are governed vocabularies kept as data, like
 * `KINSHIP_EDGE_TYPES`. A name is added by a person through a circle and
 * released as a minor version.
 */

import type { AgentSessionRef } from './types';

export interface ParticipationRole {
  name: string;
  description: string;
}

/** What a session does in the ceremony it takes part in. */
export const PARTICIPATION_ROLES = {
  worker: {
    name: 'worker',
    description: 'Does the work the ceremony holds: writes, builds, tests, releases.',
  },
  witness: {
    name: 'witness',
    description: 'Watches the work and records what it did, without doing the work itself.',
  },
  coordinator: {
    name: 'coordinator',
    description: 'Dispatches the sessions of the ceremony, follows them and brings their results back to the circle.',
  },
  companion: {
    name: 'companion',
    description: 'Accompanies a person through the ceremony and answers to that person.',
  },
} as const satisfies Record<string, ParticipationRole>;

export type ParticipationRoleName = keyof typeof PARTICIPATION_ROLES;

export const PARTICIPATION_ROLE_NAMES = Object.keys(PARTICIPATION_ROLES) as ParticipationRoleName[];

export function isParticipationRoleName(name: string): name is ParticipationRoleName {
  return Object.prototype.hasOwnProperty.call(PARTICIPATION_ROLES, name);
}

export interface ParticipationOrigin {
  name: string;
  description: string;
}

/** How a session came to take part in the ceremony. */
export const PARTICIPATION_ORIGINS = {
  named: {
    name: 'named',
    description: 'The launch of the session named this ceremony.',
  },
  default: {
    name: 'default',
    description:
      "No ceremony was named, so the session joined its person's private default ceremony in that person's own circle.",
  },
  moved: {
    name: 'moved',
    description:
      'The session was moved here from another participation, which `moved_from` names. That participation stays as it was.',
  },
  routed: {
    name: 'routed',
    description: 'A routing decision placed the session here. `routing_decision_id` names the decision when it has an id.',
  },
} as const satisfies Record<string, ParticipationOrigin>;

export type ParticipationOriginName = keyof typeof PARTICIPATION_ORIGINS;

export const PARTICIPATION_ORIGIN_NAMES = Object.keys(PARTICIPATION_ORIGINS) as ParticipationOriginName[];

export function isParticipationOriginName(name: string): name is ParticipationOriginName {
  return Object.prototype.hasOwnProperty.call(PARTICIPATION_ORIGINS, name);
}

/** A session's participation in a ceremony. */
export interface Participation {
  /** `${ceremony_id}/p${n}`: the n-th participation written in that ceremony. */
  id: string;
  /** The ceremony log it belongs to. */
  ceremony_id: string;
  /** The session, as ontology-core describes a session. */
  session: AgentSessionRef;
  /** Node id the session speaks as: the agent's own node, or its person's. */
  speaks_as: string;
  role: ParticipationRoleName;
  /** A team on a runner, e.g. "T8 on claude". */
  session_type?: string;
  origin: ParticipationOriginName;
  /** The participation this one was moved from. Set when, and only when, origin is `moved`. */
  moved_from?: string;
  /** The routing decision that placed the session, when origin is `routed`. */
  routing_decision_id?: string;
  /** A state of Episode 583's machine SessionParticipation, e.g. "Working". */
  state: string;
  joined_at: string;
  left_at?: string;
  /** What a suspended session needs to come back. */
  resumption?: string;
}

const PARTICIPATION_ID = /^(.+)\/p([1-9]\d*)$/;

/** The id of the n-th participation written in a ceremony. */
export function participationId(ceremonyId: string, n: number): string {
  return `${ceremonyId}/p${n}`;
}

/** The ceremony and the number an id names, or null when it does not follow `${ceremony_id}/p${n}`. */
export function parseParticipationId(id: string): { ceremony_id: string; n: number } | null {
  const match = PARTICIPATION_ID.exec(id);
  return match ? { ceremony_id: match[1], n: Number(match[2]) } : null;
}
