/**
 * Corrections (jgwill/medicine-wheel#200): the door's work, between a request
 * and the store. Spec: rispecs/record-corrections.spec.md.
 *
 * A correction is always one new line in the corrections store. How it takes
 * effect depends on how its kind is stored (D3):
 *
 * - a participation is never rewritten: its corrections are folded over it on
 *   every read (`participationStore`), so writing the correction is the fix;
 * - a node, an edge, a ceremony or a diary entry is already rewritten in place
 *   by its own doors: the fix goes through the provider's own update or
 *   removal, and the correction keeps `before`, so every existing read sees
 *   the fixed record and the original stays readable.
 *
 * The wheel checks the standing it holds (the role on `by`'s person node, and
 * the record's voice field). It does not prove that the caller is `by`: the
 * application in front of the wheel does (D7).
 */

import {
  CORRECTION_POLICIES,
  CorrectionRequestSchema,
  ParticipationSchema,
  applyReplacement,
  changesNothing,
  correctionStanding,
  fieldsBefore,
  orderCorrections,
  parseEdgeTargetId,
  replacementProblems,
  type CorrectableKind,
  type Correction,
  type CorrectionRequest,
  type CorrectorSeat,
} from "@medicine-wheel/ontology-core";
import {
  correctionStore,
  createProvider,
  participationStore,
  type CorrectionFilters,
  type DiaryEntryRecord,
  type RelationalEdge,
  type StorageProvider,
} from "@medicine-wheel/storage-provider";
import { personFromNode } from "@medicine-wheel/community-identity";
import {
  ceremonyRemoved,
  ceremonyWritten,
  diaryRemoved,
  diaryWritten,
  nodeRemoved,
  nodeWritten,
  relationRemoved,
  relationWritten,
  type WheelEventInput,
} from "@medicine-wheel/events";
import { getAllBeats } from "@/lib/store";
import { recordEvent } from "@/lib/event-log";

type Rec = Record<string, unknown>;

/** A refusal with the status the door answers with. */
export class CorrectionRefused extends Error {
  constructor(
    readonly status: 400 | 403 | 404 | 409,
    message: string,
    readonly issues?: string[],
  ) {
    super(message);
    this.name = "CorrectionRefused";
  }
}

/** How a rewritten kind is read, written back, removed, and which events its own doors record. */
interface RewrittenKind {
  read(): Promise<Rec | null>;
  /** Writes the whole record, replacing the stored one. */
  write(record: Rec, existed: boolean, before: Rec | null): Promise<void>;
  /** Removes the record, or refuses with a CorrectionRefused naming what holds it. */
  remove(record: Rec): Promise<void>;
}

function rewritten(store: StorageProvider, kind: Exclude<CorrectableKind, "participation">, targetId: string): RewrittenKind {
  switch (kind) {
    case "diary":
      return {
        read: async () => (await store.getDiaryEntry(targetId)) as Rec | null,
        write: async (record, existed) => {
          await store.registerDiaryEntry(record as DiaryEntryRecord);
          recordEvent(diaryWritten(existed, record as unknown as DiaryEntryRecord));
        },
        remove: async (record) => {
          await store.deleteDiaryEntry(targetId);
          recordEvent(diaryRemoved(record as unknown as DiaryEntryRecord));
        },
      };
    case "node":
      return {
        read: async () => (await store.getNode(targetId)) as unknown as Rec | null,
        write: async (record, _existed, before) => {
          const next = { ...record, updated_at: new Date().toISOString() };
          await store.createNode(next as never);
          recordEvent(nodeWritten(before as never, next as never));
        },
        remove: async (record) => {
          const relations = (await store.getRelatedNodes(targetId)).length;
          if (relations > 0) {
            throw new CorrectionRefused(409, `This node holds ${relations} relation${relations === 1 ? "" : "s"}: correct or retract them first, then retract the node`);
          }
          await store.deleteNode(targetId);
          recordEvent(nodeRemoved(record as never));
        },
      };
    case "edge": {
      const ends = parseEdgeTargetId(targetId);
      if (!ends) throw new CorrectionRefused(400, `An edge is named <from_id>-><to_id>, with #<kinship_type> when it has one; got ${targetId}`);
      const nodeEnds = async () => ({
        from: (await store.getNode(ends.from_id)) ?? undefined,
        to: (await store.getNode(ends.to_id)) ?? undefined,
      });
      return {
        read: async () => (await store.getEdge(ends.from_id, ends.to_id, ends.kinship_type)) as unknown as Rec | null,
        write: async (record, _existed, before) => {
          // The provider names an edge without a stored id `from:to[:kinship]`
          // on read; that name is not written back as if it had been stored.
          const { id, ...rest } = record;
          const named = [ends.from_id, ends.to_id, ...(ends.kinship_type ? [ends.kinship_type] : [])].join(":");
          await store.createEdge((id === named ? rest : record) as unknown as RelationalEdge);
          recordEvent(relationWritten(before as never, record as never, (await nodeEnds()) as never));
        },
        remove: async (record) => {
          await store.deleteEdge(ends.from_id, ends.to_id, ends.kinship_type);
          recordEvent(relationRemoved(record as never, (await nodeEnds()) as never));
        },
      };
    }
    case "ceremony":
      return {
        read: async () => (await store.getCeremony(targetId)) as unknown as Rec | null,
        write: async (record, existed) => {
          await store.logCeremony(record as never);
          recordEvent(ceremonyWritten(existed, record as never));
        },
        remove: async (record) => {
          // The ceremony door's holders (DELETE /api/ceremonies/{id}), and the
          // participations that name it (F1 of the spec).
          const closings = (await store.getAllCeremonies(Number.MAX_SAFE_INTEGER)).filter((c) => c.closes === targetId).length;
          const turns = getAllBeats().filter((b) => Array.isArray(b.ceremonies) && b.ceremonies.includes(targetId)).length;
          const diary = (await store.listDiaryEntries()).filter((e) => e.metadata?.ceremony_id === targetId).length;
          const participations = store.listParticipations
            ? (await participationStore(store).list({ ceremony_id: targetId })).length
            : 0;
          if (closings + turns + diary + participations > 0) {
            throw new CorrectionRefused(
              409,
              `Ceremony ${targetId} is held by ${closings} closing(s), ${turns} turn(s), ${diary} diary entr${diary === 1 ? "y" : "ies"} and ${participations} participation(s): nothing was retracted`,
            );
          }
          await store.deleteCeremony(targetId);
          recordEvent(ceremonyRemoved(record as never));
        },
      };
  }
}

/** The person `by` names, as the wheel holds them, or null. */
async function seatOf(store: StorageProvider, by: string): Promise<CorrectorSeat | null> {
  const person = personFromNode(await store.getNode(by));
  return person ? { id: person.id, role: person.role, active: person.status !== "deactivated" } : null;
}

/** The last correction of a record that is a retraction not yet undone, or undefined. */
function standingRetraction(corrections: readonly Correction[]): Correction | undefined {
  const last = [...corrections].reverse().find((c) => c.action === "retract" || c.action === "restore");
  return last?.action === "retract" ? last : undefined;
}

function withoutSummary(record: Rec): Rec {
  const { correction: _summary, ...rest } = record;
  return rest;
}

/** Parses a request body into a CorrectionRequest, or refuses with 400. */
export function parseCorrectionRequest(body: unknown): CorrectionRequest {
  const parsed = CorrectionRequestSchema.safeParse(body);
  if (!parsed.success) {
    throw new CorrectionRefused(
      400,
      "Not a correction",
      parsed.error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`),
    );
  }
  if (parsed.data.replacement) {
    const problems = replacementProblems(parsed.data.kind, parsed.data.replacement);
    if (problems.length) throw new CorrectionRefused(400, "The replacement is not one this kind takes", problems);
  }
  return parsed.data;
}

export interface CorrectionResult {
  correction: Correction;
  /** The record as it reads now; null when it stands retracted on a rewritten kind. */
  current: Rec | null;
  retracted: boolean;
}

/** Makes one correction: checks it, applies it, keeps it. */
export async function correct(request: CorrectionRequest, store?: StorageProvider): Promise<CorrectionResult> {
  const provider = store ?? (await createProvider());
  const corrections = correctionStore(provider);
  const { kind, target_id: targetId, action } = request;
  const previous = await corrections.list({ kind, target_id: targetId });
  const retraction = standingRetraction(previous);
  const seat = await seatOf(provider, request.by);
  const at = new Date().toISOString();

  const keep = (fields: Partial<Correction>) =>
    corrections.append({
      kind,
      target_id: targetId,
      action,
      by: request.by,
      standing: fields.standing!,
      reason: request.reason,
      ...(request.ruling_ref ? { ruling_ref: request.ruling_ref } : {}),
      at,
      ...fields,
    });

  const allowed = (record: Rec) => {
    const answer = correctionStanding({
      kind,
      action,
      replacement: request.replacement,
      record,
      seat,
      retractedBy: retraction?.by,
    });
    if (!answer.ok) throw new CorrectionRefused(403, answer.reason);
    return answer.standing;
  };

  // ── A participation: the line stays, the correction is the fix ──
  if (kind === "participation") {
    const participations = participationStore(provider);
    const read = await participations.get(targetId);
    if (!read) throw new CorrectionRefused(404, `No participation ${targetId}`);
    const current = withoutSummary(read as unknown as Rec);
    const isRetracted = Boolean(retraction);

    if (action === "retract" && isRetracted) throw new CorrectionRefused(409, `${targetId} is retracted already (${retraction!.id})`);
    if (action === "restore" && !isRetracted) throw new CorrectionRefused(409, `${targetId} is not retracted`);
    if (action === "replace" && isRetracted) throw new CorrectionRefused(409, `${targetId} is retracted: restore it before correcting it`);

    const standing = allowed(current);
    if (action === "replace") {
      const replacement = request.replacement!;
      if (changesNothing(current, replacement)) throw new CorrectionRefused(409, "The replacement changes nothing");
      const next = applyReplacement(current, replacement);
      const valid = ParticipationSchema.safeParse(next);
      if (!valid.success) {
        throw new CorrectionRefused(400, "The corrected participation breaks its rules", valid.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
      }
      if (typeof replacement.moved_from === "string") await checkMove(participations, targetId, next);
      const correction = await keep({ standing, replacement, before: fieldsBefore(current, replacement) });
      return { correction, current: (await participations.get(targetId)) as unknown as Rec, retracted: false };
    }
    const correction = await keep({ standing, ...(action === "restore" ? { restores: retraction!.id } : {}) });
    return { correction, current: (await participations.get(targetId)) as unknown as Rec, retracted: action === "retract" };
  }

  // ── A rewritten kind: the provider applies the fix, the correction keeps `before` ──
  const target = rewritten(provider, kind, targetId);
  const current = await target.read();

  if (action === "restore") {
    if (!retraction) throw new CorrectionRefused(409, `${kind} ${targetId} is not retracted`);
    if (current) throw new CorrectionRefused(409, `A ${kind} ${targetId} exists again: nothing to restore it onto`);
    const record = retraction.before as Rec;
    const standing = allowed(record);
    await target.write(record, false, null);
    try {
      const correction = await keep({ standing, restores: retraction.id });
      return { correction, current: await target.read(), retracted: false };
    } catch (error) {
      await target.remove(record).catch(() => undefined);
      throw error;
    }
  }

  if (!current) {
    if (retraction) throw new CorrectionRefused(409, `${kind} ${targetId} is retracted (${retraction.id})${action === "replace" ? ": restore it before correcting it" : ""}`);
    throw new CorrectionRefused(404, `No ${kind} ${targetId}`);
  }
  const standing = allowed(current);

  if (action === "retract") {
    await target.remove(current);
    try {
      const correction = await keep({ standing, before: current });
      return { correction, current: null, retracted: true };
    } catch (error) {
      await target.write(current, false, null).catch(() => undefined);
      throw error;
    }
  }

  const replacement = request.replacement!;
  if (changesNothing(current, replacement)) throw new CorrectionRefused(409, "The replacement changes nothing");
  const next = applyReplacement(current, replacement);
  await target.write(next, true, current);
  try {
    const correction = await keep({ standing, replacement, before: fieldsBefore(current, replacement) });
    return { correction, current: await target.read(), retracted: false };
  } catch (error) {
    await target.write(current, true, next).catch(() => undefined);
    throw error;
  }
}

/** A corrected move names a participation of the same session that stands, and not itself. */
async function checkMove(participations: ReturnType<typeof participationStore>, targetId: string, next: Rec): Promise<void> {
  const movedFrom = String(next.moved_from);
  if (movedFrom === targetId) throw new CorrectionRefused(400, "A participation is not moved from itself");
  const from = await participations.get(movedFrom);
  if (!from) throw new CorrectionRefused(404, `Cannot move from a participation that does not exist: ${movedFrom}`);
  if (from.correction?.retracted) throw new CorrectionRefused(409, `${movedFrom} is retracted, and a move names one that stands`);
  const session = (next.session as { session_id?: string } | undefined)?.session_id;
  if (from.session.session_id !== session) {
    throw new CorrectionRefused(400, `${movedFrom} is a participation of session ${from.session.session_id}, not of ${session}`);
  }
}

export interface CorrectionHistory {
  kind: CorrectableKind;
  target_id: string;
  /** The record as first written: the stored line of a participation; for a rewritten kind, the current record with each correction undone. */
  original: Rec | null;
  current: Rec | null;
  retracted: boolean;
  /** Oldest first. */
  corrections: Correction[];
}

/** A record's history: the original, each correction in order, and the record as it reads now. */
export async function correctionHistory(kind: CorrectableKind, targetId: string, store?: StorageProvider): Promise<CorrectionHistory> {
  const provider = store ?? (await createProvider());
  const corrections = orderCorrections(await correctionStore(provider).list({ kind, target_id: targetId }));
  const retracted = Boolean(standingRetraction(corrections));

  if (kind === "participation") {
    const participations = participationStore(provider);
    const original = (await participations.stored(targetId)) as unknown as Rec | null;
    const current = (await participations.get(targetId)) as unknown as Rec | null;
    if (!original) throw new CorrectionRefused(404, `No participation ${targetId}`);
    return { kind, target_id: targetId, original, current, retracted, corrections };
  }

  const current = await rewritten(provider, kind, targetId).read();
  if (!current && !corrections.length) throw new CorrectionRefused(404, `No ${kind} ${targetId}`);
  // Undo each correction, newest first. A change another door made is not a
  // correction and is not undone.
  let state: Rec | null = current;
  for (const correction of [...corrections].reverse()) {
    if (correction.action === "replace" && state && correction.before) state = applyReplacement(state, correction.before);
    else if (correction.action === "retract") state = (correction.before as Rec) ?? null;
    else if (correction.action === "restore") state = null;
  }
  return { kind, target_id: targetId, original: state, current, retracted, corrections };
}

/** Corrections across records, newest first. */
export async function listCorrections(filters: CorrectionFilters, store?: StorageProvider): Promise<Correction[]> {
  const provider = store ?? (await createProvider());
  return orderCorrections(await correctionStore(provider).list(filters)).reverse();
}

export { CORRECTION_POLICIES };
export type { WheelEventInput };
