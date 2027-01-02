/**
 * @medicine-wheel/ontology-core — Corrections
 *
 * A correction repairs a wheel record that should not have been written as it
 * was. It is a record of its own, kept beside the one it corrects, with who
 * made it, when and why: the original stays readable. Spec:
 * rispecs/record-corrections.spec.md (jgwill/medicine-wheel#200).
 *
 * This module holds the rules and no store: which kinds can be corrected,
 * which fields, whose voice a record carries, who may correct it, and how a
 * participation reads once its corrections are folded over it.
 */

import { z } from 'zod';
import {
  AgentSessionRefSchema,
  CeremonyLogSchema,
  KinshipEdgeNameSchema,
  ParticipationOriginSchema,
  ParticipationRoleSchema,
  RelationalEdgeSchema,
  RelationalNodeSchema,
} from './schemas';

/** `replace` changes named fields, `retract` withdraws the record, `restore` undoes a retraction. */
export const CORRECTION_ACTIONS = ['replace', 'retract', 'restore'] as const;
export type CorrectionAction = (typeof CORRECTION_ACTIONS)[number];

export const CORRECTABLE_KINDS = ['participation', 'diary', 'node', 'edge', 'ceremony'] as const;
export type CorrectableKind = (typeof CORRECTABLE_KINDS)[number];

/** Which rule allowed the correction (D6). */
export type CorrectionStanding = 'admin' | 'writer';

export interface Correction {
  /** `${kind}:${target_id}/c${n}`: the n-th correction of that record. */
  id: string;
  kind: CorrectableKind;
  /** The record's id. An edge is `${from_id}->${to_id}`, with `#${kinship_type}` when it has one. */
  target_id: string;
  action: CorrectionAction;
  /** replace: the fields and their new values. `null` removes an optional field. */
  replacement?: Record<string, unknown>;
  /** replace: those fields as they were (`null` when absent). Retract of a rewritten kind: the whole record. */
  before?: Record<string, unknown>;
  /** restore: the retraction it undoes. */
  restores?: string;
  /** The person node that made it. */
  by: string;
  standing: CorrectionStanding;
  reason: string;
  /** The word or ruling the correction follows, e.g. `miadi-chronicle://587 take 261208131917`. */
  ruling_ref?: string;
  at: string;
}

export interface CorrectionPolicy {
  /**
   * `folded`: the stored record is never touched, and reads fold its
   * corrections over it (append-only kinds). `rewritten`: the correction is
   * applied through the provider's own update, and keeps `before`.
   */
  applied: 'folded' | 'rewritten';
  /** Fields that name the record. They are never replaced: a record with a wrong identity is retracted and written again. */
  identity: readonly string[];
  /** The fields a `replace` may set, each with the schema its new value must pass. */
  fields: Readonly<Record<string, z.ZodTypeAny>>;
  /** Fields a `replace` may remove with `null`. */
  removable: readonly string[];
  /** The field that names whose voice the record carries. Replaced only by an administrator. */
  voice?: string;
  /** The voice's own words. Replaced only by that voice. */
  words?: readonly string[];
}

const text = z.string().trim().min(1);

/** The diary's two vocabularies, as `@medicine-wheel/storage-provider` types them (`CeremonialPhase`, `DiaryEntryType`). */
export const DIARY_PHASES = ['miigwechiwendam', 'nindokendaan', 'ningwaab', 'nindoodam', 'migwech'] as const;
export const DIARY_ENTRY_TYPES = ['intention', 'observation', 'hypothesis', 'data', 'synthesis', 'action', 'reflection', 'learning'] as const;

const node = RelationalNodeSchema.shape;
const edge = RelationalEdgeSchema.shape;
const ceremony = CeremonyLogSchema.shape;

export const CORRECTION_POLICIES: Readonly<Record<CorrectableKind, CorrectionPolicy>> = {
  participation: {
    applied: 'folded',
    identity: ['id', 'ceremony_id', 'session.session_id'],
    fields: {
      speaks_as: text,
      role: ParticipationRoleSchema,
      origin: ParticipationOriginSchema,
      moved_from: text,
      routing_decision_id: text,
      session_type: text,
      state: text,
      joined_at: text,
      left_at: text,
      resumption: text,
      // Merged into the stored session; its session_id is identity.
      session: AgentSessionRefSchema.omit({ session_id: true }).partial().strict(),
    },
    removable: ['moved_from', 'routing_decision_id', 'session_type', 'left_at', 'resumption'],
    voice: 'speaks_as',
  },
  diary: {
    applied: 'rewritten',
    identity: ['id'],
    fields: {
      participant: text,
      content: z.string().refine((value) => value.trim().length > 0, 'content is never empty'),
      phase: z.enum(DIARY_PHASES),
      entryType: z.enum(DIARY_ENTRY_TYPES),
      metadata: z.record(z.string(), z.unknown()),
      chronicle: text,
      agent: text,
      timestamp: text,
    },
    removable: ['chronicle', 'agent'],
    voice: 'participant',
    words: ['content'],
  },
  node: {
    applied: 'rewritten',
    identity: ['id'],
    fields: {
      name: text,
      type: node.type,
      description: z.string(),
      direction: node.direction.unwrap(),
      metadata: node.metadata,
    },
    removable: ['direction', 'description'],
  },
  edge: {
    applied: 'rewritten',
    identity: ['from_id', 'to_id', 'kinship_type'],
    fields: {
      relationship_type: text,
      strength: edge.strength,
      ceremony_honored: edge.ceremony_honored,
      obligations: edge.obligations,
      description: z.string(),
      context: edge.context.unwrap(),
    },
    removable: ['description', 'context'],
  },
  ceremony: {
    applied: 'rewritten',
    identity: ['id'],
    fields: {
      type: ceremony.type,
      direction: ceremony.direction,
      participants: ceremony.participants,
      medicines_used: ceremony.medicines_used,
      intentions: ceremony.intentions,
      timestamp: text,
      research_context: z.string(),
      episode_path: text,
      episode_number: ceremony.episode_number.unwrap(),
      circle_id: text,
      subject_id: text,
      work_kind: ceremony.work_kind.unwrap(),
      closes: text,
      relations_honored: ceremony.relations_honored.unwrap(),
      ocap: ceremony.ocap.unwrap(),
    },
    removable: ['research_context', 'episode_path', 'episode_number', 'circle_id', 'subject_id', 'work_kind', 'closes', 'relations_honored', 'ocap'],
  },
};

export function isCorrectableKind(value: unknown): value is CorrectableKind {
  return typeof value === 'string' && (CORRECTABLE_KINDS as readonly string[]).includes(value);
}

/** A correction as a caller asks for it. The wheel adds the id, `before`, `restores`, the standing and the time. */
export const CorrectionRequestSchema = z
  .object({
    kind: z.enum(CORRECTABLE_KINDS),
    target_id: text,
    action: z.enum(CORRECTION_ACTIONS),
    replacement: z.record(z.string(), z.unknown()).optional(),
    by: text,
    reason: text,
    ruling_ref: text.optional(),
  })
  .strict()
  .superRefine((request, ctx) => {
    const has = request.replacement !== undefined && Object.keys(request.replacement).length > 0;
    if (request.action === 'replace' && !has) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['replacement'], message: 'A replace names the fields it sets.' });
    }
    if (request.action !== 'replace' && request.replacement !== undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['replacement'], message: `A ${request.action} sets no fields.` });
    }
  });

export type CorrectionRequest = z.infer<typeof CorrectionRequestSchema>;

/**
 * Checks a replacement against its kind's policy: no identity field, only the
 * kind's fields, each value valid, `null` only on a removable field. Answers
 * the problems, one per field, or an empty list.
 */
export function replacementProblems(kind: CorrectableKind, replacement: Record<string, unknown>): string[] {
  const policy = CORRECTION_POLICIES[kind];
  const problems: string[] = [];
  for (const [field, value] of Object.entries(replacement)) {
    if (policy.identity.includes(field)) {
      problems.push(`${field} names the ${kind}, and is never replaced: retract the record and write the right one`);
      continue;
    }
    const schema = policy.fields[field];
    if (!schema) {
      problems.push(`${field} is not a field a correction of a ${kind} sets (${Object.keys(policy.fields).join(', ')})`);
      continue;
    }
    if (value === null) {
      if (!policy.removable.includes(field)) problems.push(`${field} is required on a ${kind} and cannot be removed`);
      continue;
    }
    if (field === 'session' && value && typeof value === 'object' && 'session_id' in value) {
      problems.push('session.session_id names the participation, and is never replaced: retract the record and write the right one');
      continue;
    }
    const parsed = schema.safeParse(value);
    if (!parsed.success) problems.push(`${field}: ${parsed.error.issues.map((issue) => issue.message).join('; ')}`);
  }
  return problems;
}

/** Applies a replacement to a record: `null` removes a field, `session` is merged. Returns a new record. */
export function applyReplacement<T extends Record<string, unknown>>(record: T, replacement: Record<string, unknown>): T {
  const next: Record<string, unknown> = { ...record };
  for (const [field, value] of Object.entries(replacement)) {
    if (value === null) delete next[field];
    else if (field === 'session' && value && typeof value === 'object') {
      next.session = { ...(record.session as Record<string, unknown> | undefined), ...(value as Record<string, unknown>) };
    } else next[field] = value;
  }
  return next as T;
}

/** The replaced fields as they were before, `null` for a field the record did not have. */
export function fieldsBefore(record: Record<string, unknown>, replacement: Record<string, unknown>): Record<string, unknown> {
  const before: Record<string, unknown> = {};
  for (const field of Object.keys(replacement)) before[field] = record[field] === undefined ? null : record[field];
  return before;
}

/** True when the replacement would leave the record as it is. */
export function changesNothing(record: Record<string, unknown>, replacement: Record<string, unknown>): boolean {
  const next = applyReplacement(record, replacement);
  return Object.keys(replacement).every((field) => JSON.stringify(next[field]) === JSON.stringify(record[field]));
}

// ── Who may correct (D6) ────────────────────────────────────────────────────

/** What the wheel knows about the person a correction names as `by`. */
export interface CorrectorSeat {
  id: string;
  role: string;
  active: boolean;
}

export type StandingAnswer =
  | { ok: true; standing: CorrectionStanding }
  | { ok: false; reason: string };

/**
 * May this person make this correction of this record? The writer is the
 * voice the record names; an administrator may correct any record, except
 * another voice's words; the voice field is replaced only by an
 * administrator; a restore is made by an administrator or by the writer who
 * retracted.
 */
export function correctionStanding(input: {
  kind: CorrectableKind;
  action: CorrectionAction;
  replacement?: Record<string, unknown>;
  /** The record as it reads now: corrected, for a folded kind. */
  record: Record<string, unknown>;
  seat: CorrectorSeat | null;
  /** restore: who made the retraction it undoes. */
  retractedBy?: string;
}): StandingAnswer {
  const { kind, action, record, seat } = input;
  if (!seat) return { ok: false, reason: 'by names no person on this wheel' };
  if (!seat.active) return { ok: false, reason: `${seat.id} is deactivated` };

  const policy = CORRECTION_POLICIES[kind];
  const isAdmin = seat.role === 'admin';
  const isWriter = policy.voice !== undefined && record[policy.voice] === seat.id;
  const fields = Object.keys(input.replacement ?? {});

  if (!isAdmin && !isWriter) {
    return {
      ok: false,
      reason: policy.voice
        ? `Only an administrator or the ${kind}'s own voice (${policy.voice}) corrects it`
        : `Only an administrator corrects a ${kind}`,
    };
  }
  if (action === 'replace') {
    if (!isAdmin && policy.voice && fields.includes(policy.voice)) {
      return { ok: false, reason: `Only an administrator replaces ${policy.voice}: it says whose voice the record carries` };
    }
    const words = (policy.words ?? []).filter((field) => fields.includes(field));
    if (words.length && !isWriter) {
      return { ok: false, reason: `${words.join(', ')} is the words of ${String(record[policy.voice!])}, replaced only by them. An administrator retracts the record instead.` };
    }
  }
  if (action === 'restore' && !isAdmin && input.retractedBy !== seat.id) {
    return { ok: false, reason: 'A retraction is undone by an administrator, or by the writer who made it' };
  }
  return { ok: true, standing: isWriter ? 'writer' : 'admin' };
}

// ── Ids and the fold ────────────────────────────────────────────────────────

export function correctionId(kind: CorrectableKind, targetId: string, n: number): string {
  return `${kind}:${targetId}/c${n}`;
}

const CORRECTION_NUMBER = /\/c([1-9]\d*)$/;

/** The number at the end of a correction id, or 0. */
export function correctionNumber(id: string): number {
  const match = CORRECTION_NUMBER.exec(id);
  return match ? Number(match[1]) : 0;
}

/** The target id of an edge: its two ends, and its kinship type when it has one. */
export function edgeTargetId(edge: { from_id: string; to_id: string; kinship_type?: string }): string {
  return `${edge.from_id}->${edge.to_id}${edge.kinship_type ? `#${edge.kinship_type}` : ''}`;
}

/** The ends and kinship type an edge target id names, or null when it names no pair. */
export function parseEdgeTargetId(id: string): { from_id: string; to_id: string; kinship_type?: string } | null {
  let pair = id;
  let kinship_type: string | undefined;
  const hash = id.lastIndexOf('#');
  if (hash > 0 && KinshipEdgeNameSchema.safeParse(id.slice(hash + 1)).success) {
    pair = id.slice(0, hash);
    kinship_type = id.slice(hash + 1);
  }
  const arrow = pair.indexOf('->');
  if (arrow <= 0 || arrow + 2 >= pair.length) return null;
  return { from_id: pair.slice(0, arrow), to_id: pair.slice(arrow + 2), ...(kinship_type ? { kinship_type } : {}) };
}

/** What a reader sees of a record's corrections. */
export interface CorrectionSummary {
  count: number;
  last_at: string;
  last_by: string;
  retracted: boolean;
}

/** The record with its corrections applied in order, whether it stands retracted, and the summary. */
export function foldCorrections<T extends Record<string, unknown>>(
  record: T,
  corrections: readonly Correction[],
): { record: T; retracted: boolean; summary?: CorrectionSummary } {
  let current = record;
  let retracted = false;
  for (const correction of orderCorrections(corrections)) {
    if (correction.action === 'replace' && correction.replacement) current = applyReplacement(current, correction.replacement);
    else if (correction.action === 'retract') retracted = true;
    else if (correction.action === 'restore') retracted = false;
  }
  if (!corrections.length) return { record: current, retracted };
  const last = orderCorrections(corrections)[corrections.length - 1];
  return { record: current, retracted, summary: { count: corrections.length, last_at: last.at, last_by: last.by, retracted } };
}

/** Oldest first, by number within a record. */
export function orderCorrections(corrections: readonly Correction[]): Correction[] {
  return [...corrections].sort((left, right) => {
    const byTime = Date.parse(left.at) - Date.parse(right.at);
    if (Number.isFinite(byTime) && byTime !== 0) return byTime;
    return correctionNumber(left.id) - correctionNumber(right.id);
  });
}
