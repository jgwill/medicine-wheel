/**
 * The write rule for a turn or a diary entry that names the participation that
 * wrote it (0.30.0, jgwill/medicine-wheel#202). Shared by the beats door and
 * the diary door.
 *
 * A record names a participation when:
 * - the id is `<ceremony_id>/p<n>`;
 * - that ceremony is the record's own: one of a turn's `ceremonies`, or a
 *   diary entry's `ceremony_id`;
 * - the participation is stored on this wheel;
 * - it is not retracted (a correction, #200).
 *
 * The wheel does not check that the turn's speaker is the participation's
 * `speaks_as`: who may write in whose voice is the door in front's rule.
 */

import { parseParticipationId } from "@medicine-wheel/ontology-core";
import { participationStore, type StorageProvider } from "@medicine-wheel/storage-provider";

export interface ParticipationRefRefusal {
  status: 400 | 404 | 409;
  error: string;
}

/** Null when the record may name this participation, else the refusal. */
export async function participationRefRefusal(
  store: StorageProvider,
  participationId: unknown,
  ceremonies: readonly string[],
  what: "turn" | "diary entry",
): Promise<ParticipationRefRefusal | null> {
  if (typeof participationId !== "string" || !parseParticipationId(participationId)) {
    return { status: 400, error: `participation_id is <ceremony_id>/p<n>, got ${JSON.stringify(participationId)}` };
  }
  const ceremony = parseParticipationId(participationId)!.ceremony_id;
  if (!ceremonies.includes(ceremony)) {
    return {
      status: 400,
      error: ceremonies.length
        ? `${participationId} is a participation in ceremony ${ceremony}, and this ${what} is in ${ceremonies.join(", ")}`
        : `A ${what} that names a participation names its ceremony (${ceremony})`,
    };
  }
  const participation = await participationStore(store).get(participationId);
  if (!participation) return { status: 404, error: `No participation ${participationId} on this wheel` };
  if (participation.correction?.retracted) {
    return { status: 409, error: `${participationId} is retracted, and a ${what} names a participation that stands` };
  }
  return null;
}
