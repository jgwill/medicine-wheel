import { NextResponse } from "next/server";
import { parseLimit } from "@/lib/api-paging";
import { createProvider, detectProvider, participationStore } from "@medicine-wheel/storage-provider";
import type { ParticipationFilters } from "@medicine-wheel/storage-provider";
import { NewParticipationSchema } from "@medicine-wheel/ontology-core";

/**
 * The participations door (0.28.0, jgwill/medicine-wheel#198).
 *
 * A session's participation in a ceremony is a record (ontology-core's
 * `Participation`): which session, speaking as which node, in which role, how
 * it came to the ceremony, and its state. The store keeps the records
 * append-only. A move is a new participation with `origin: 'moved'` and
 * `moved_from`, and the participation it was moved from is never rewritten.
 *
 * Write rule, as on the diary door: a participation is written only into a
 * ceremony that exists. A move names a stored participation of the same session.
 *
 * Reads: `?ceremony_id=` for the sessions of a ceremony, `?session_id=` for the
 * ceremonies of a session, `?id=` for one participation. One of them is required.
 *
 * Corrections (#200): every participation reads corrected, and one that has
 * corrections carries `correction: { count, last_at, last_by, retracted }`.
 * Lists leave out a retracted participation unless `include_retracted=1`; a
 * read by `id` returns it, marked. Its history is at /api/corrections.
 */

function failure(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  const message = error instanceof Error ? error.message : String(error);
  if (code === "PARTICIPATIONS_UNAVAILABLE") {
    const { provider, reason } = error as { provider?: string; reason?: string };
    return NextResponse.json({ error: message, provider, reason }, { status: 503 });
  }
  if (code === "PARTICIPATION_EXISTS") {
    return NextResponse.json({ error: message }, { status: 409 });
  }
  return NextResponse.json({ error: message }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const limit = parseLimit(searchParams.get("limit"));
    if (limit instanceof NextResponse) return limit;

    const filters: ParticipationFilters = {};
    for (const key of ["ceremony_id", "session_id", "id"] as const) {
      const value = searchParams.get(key);
      if (value) filters[key] = value;
    }
    if (!filters.ceremony_id && !filters.session_id && !filters.id) {
      return NextResponse.json(
        { error: "Name what to read: ceremony_id, session_id or id", hint: "/api/participations?ceremony_id=<ceremony id>" },
        { status: 400 },
      );
    }

    const includeRetracted = Boolean(filters.id) || ["1", "true"].includes(searchParams.get("include_retracted") ?? "");
    const participations = participationStore(await createProvider());
    const matchedRecords = await participations.list(filters, { include_retracted: includeRetracted });
    const page = limit !== null && matchedRecords.length > limit ? matchedRecords.slice(0, limit) : matchedRecords;
    return NextResponse.json({
      participations: page,
      provider: detectProvider(),
      count: page.length,
      matched: matchedRecords.length,
      truncated: page.length < matchedRecords.length,
    });
  } catch (error: unknown) {
    return failure(error);
  }
}

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
    }
    const parsed = NewParticipationSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: "Not a participation",
          issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })),
        },
        { status: 400 },
      );
    }
    const input = parsed.data;

    const store = await createProvider();
    const participations = participationStore(store);
    if (!(await store.getCeremony(input.ceremony_id))) {
      return NextResponse.json(
        { error: `Cannot take part in a ceremony that does not exist: ${input.ceremony_id}` },
        { status: 404 },
      );
    }
    if (input.moved_from) {
      const from = await participations.get(input.moved_from);
      if (!from) {
        return NextResponse.json(
          { error: `Cannot move from a participation that does not exist: ${input.moved_from}` },
          { status: 404 },
        );
      }
      if (from.correction?.retracted) {
        return NextResponse.json(
          { error: `${input.moved_from} is retracted, and a move names a participation that stands`, history: `/api/corrections?kind=participation&target_id=${encodeURIComponent(input.moved_from)}` },
          { status: 409 },
        );
      }
      if (from.session.session_id !== input.session.session_id) {
        return NextResponse.json(
          { error: `${input.moved_from} is a participation of session ${from.session.session_id}, not of ${input.session.session_id}` },
          { status: 400 },
        );
      }
    }

    const participation = await participations.append({
      ...input,
      joined_at: input.joined_at ?? new Date().toISOString(),
    });
    return NextResponse.json({ success: true, participation, provider: detectProvider() }, { status: 201 });
  } catch (error: unknown) {
    return failure(error);
  }
}
