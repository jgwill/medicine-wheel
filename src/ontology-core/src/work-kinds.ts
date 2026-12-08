/**
 * @medicine-wheel/ontology-core — Kinds of Work
 *
 * A governed vocabulary of the kinds of work a ceremony holds, kept as data
 * the way `KINSHIP_EDGE_TYPES` keeps the kinship edges. A ceremony's `type`
 * names its form (smudging, talking_circle, spirit_feeding, opening,
 * closing). Its optional `work_kind` names what the ceremony is for, from
 * this registry. Keeping the two apart lets a kind of work be added without
 * revising the forms (Miadi chronicle Episode 592, recommendation K3;
 * jgwill/medicine-wheel#198).
 *
 * How a kind is added: a person proposes it through a circle, and the
 * addition is released as a minor version of the suite. A kind is never a
 * free string written at runtime.
 *
 * Each kind names the forms it is usually held in and the roles it seats.
 * Both describe what is usual. They do not refuse a ceremony of another form
 * or a participation of another role.
 */

import type { CeremonyType } from './types';
import type { ParticipationRoleName } from './participation';

export interface WorkKind {
  /** Canonical name (snake_case, like the ceremony forms). */
  name: string;
  description: string;
  /** The ceremony forms this kind of work is usually held in. */
  forms: readonly CeremonyType[];
  /** The participation roles this kind of work seats. */
  roles: readonly ParticipationRoleName[];
}

export const WORK_KINDS = {
  // Seeded 2026-12-08, the one kind confirmed in Episode 592's circle.
  // forms: the three forms the chronicle wheel's 624 ceremonies use, measured
  // that day (opening 492, talking_circle 118, closing 14).
  // roles: the coordinator and the workers of ceremony
  // f584400b-71d8-415f-a3ea-61064bdee6d4, and the witness seat Guillaume
  // placed in its questions section.
  software_development: {
    name: 'software_development',
    description:
      'Writing, testing, releasing and deploying software. Guillaume, 2026-12-08, Episode 592: ' +
      '"right now it\'s probably easy to identify that we\'re doing some software development".',
    forms: ['opening', 'talking_circle', 'closing'],
    roles: ['worker', 'witness', 'coordinator'],
  },
} as const satisfies Record<string, WorkKind>;

/** Union of governed kind-of-work names: the value stored on `CeremonyLog.work_kind`. */
export type WorkKindName = keyof typeof WORK_KINDS;

/** All registered kind-of-work names. */
export const WORK_KIND_NAMES = Object.keys(WORK_KINDS) as WorkKindName[];

export function getWorkKind(name: string): WorkKind | undefined {
  return (WORK_KINDS as Record<string, WorkKind>)[name];
}

export function isWorkKindName(name: string): name is WorkKindName {
  return Object.prototype.hasOwnProperty.call(WORK_KINDS, name);
}
