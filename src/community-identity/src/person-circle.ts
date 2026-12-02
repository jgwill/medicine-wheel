/**
 * A person's own circle and its first ceremony (jgwill/medicine-wheel#189).
 *
 * A person keeps one circle of their own, inside their own account: the
 * circle that belongs to them (`person_id`) with `person_role: 'main'`. In it
 * the person and the agents that serve them talk. Its main ceremony is the
 * `talking_circle` held there about the person: its `subject_id` is the
 * person's own node id, the way an episode's main ceremony names
 * `chronicle:<folder>` (`episode-circle.ts`, #168, the pattern this follows).
 *
 * These are the shapes and the finders. Opening is the consumer's act: when a
 * person's circle is opened (at registration, or on first arrival at a page of
 * their own) is the consumer's decision, not the wheel's.
 */

import type { CeremonyLog } from '@medicine-wheel/ontology-core';
import type { Circle, NewCircle } from './circles.js';

/** A person as these functions need them: their node id and their name. */
export interface PersonRef {
  id: string;
  name: string;
}

/** "Guillaume's circle": the name a person's own circle carries when the opener gives none. */
export function personCircleName(person: Pick<PersonRef, 'name'>): string {
  const name = person.name.trim();
  if (!name) throw new TypeError('personCircleName needs the person\'s name');
  return `${name}'s circle`;
}

/** What a person's own circle holds when the opener writes no intention. */
export function personCircleIntention(person: Pick<PersonRef, 'name'>): string {
  const name = person.name.trim();
  return `Hold the conversation between ${name} and the agents that serve ${name}`;
}

/**
 * The circle to open as a person's own: belonging to the person
 * (`person_id`, `person_role: 'main'`), facilitated by them, ongoing, in the
 * east, private (the default container).
 */
export function personMainCircle(person: PersonRef, options: { name?: string; intention?: string } = {}): NewCircle {
  const id = person.id.trim();
  if (!id) throw new TypeError('personMainCircle needs the person\'s node id');
  return {
    name: options.name?.trim() || personCircleName(person),
    intention: options.intention?.trim() || personCircleIntention(person),
    facilitator_id: id,
    direction: 'east',
    circle_type: 'ongoing',
    person_id: id,
    person_role: 'main',
  };
}

/** A person's own circle: the active circle that belongs to them with `person_role: 'main'`, the earliest when there are several. */
export function personCircleOf(person_id: string, circles: readonly Circle[]): Circle | null {
  return (
    circles
      .filter((c) => c.active && c.person_id === person_id && c.person_role === 'main')
      .sort((a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id))[0] ?? null
  );
}

type CeremonyFields = Pick<CeremonyLog, 'id' | 'type' | 'timestamp' | 'circle_id' | 'subject_id' | 'closes'>;

/**
 * The main ceremony in a person's own circle: the earliest `talking_circle`
 * held in `circle_id` about the person (`subject_id` is their node id) that
 * no closing names. A closed one is not answered, so the next one can open.
 */
export function personMainCeremonyOf<T extends CeremonyFields>(
  records: readonly T[],
  where: { person_id: string; circle_id: string },
): T | null {
  const closed = new Set(records.map((r) => r.closes).filter((id): id is string => typeof id === 'string' && id.length > 0));
  return (
    records
      .filter((r) => r.type === 'talking_circle' && r.circle_id === where.circle_id && r.subject_id === where.person_id && !closed.has(r.id))
      .sort((a, b) => (a.timestamp ?? '').localeCompare(b.timestamp ?? '') || a.id.localeCompare(b.id))[0] ?? null
  );
}
