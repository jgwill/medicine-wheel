import { NextResponse } from "next/server";
import { parseLimit } from "@/lib/api-paging";
import { detectProvider } from "@medicine-wheel/storage-provider";
import type { CorrectionFilters } from "@medicine-wheel/storage-provider";
import { CORRECTION_ACTIONS, CORRECTABLE_KINDS, isCorrectableKind, type CorrectionAction } from "@medicine-wheel/ontology-core";
import { CorrectionRefused, correct, correctionHistory, listCorrections, parseCorrectionRequest } from "@/lib/corrections";

/**
 * The corrections door (jgwill/medicine-wheel#200). Spec:
 * rispecs/record-corrections.spec.md.
 *
 * POST `{ kind, target_id, action, replacement?, by, reason, ruling_ref? }`
 * corrects (`replace`), retracts (`retract`) or restores (`restore`) one
 * record. The correction is kept beside the record with who, when and why, and
 * the original stays readable. An administrator corrects any record; the
 * writer, the records that speak as them; the voice field only an
 * administrator, the words only their voice.
 *
 * GET `?kind=&target_id=` is a record's history: the original, each correction
 * oldest first, and the record as it reads now. GET with `kind`, `by` or
 * `action` alone lists corrections, newest first.
 *
 * The wheel checks the standing of `by`. It does not prove that the caller is
 * `by`: the application in front of the wheel does.
 */

function failure(error: unknown) {
  if (error instanceof CorrectionRefused) {
    return NextResponse.json({ error: error.message, ...(error.issues ? { issues: error.issues } : {}) }, { status: error.status });
  }
  const code = (error as { code?: unknown } | null)?.code;
  const message = error instanceof Error ? error.message : String(error);
  if (code === "CORRECTIONS_UNAVAILABLE" || code === "PARTICIPATIONS_UNAVAILABLE") {
    const { provider, reason } = error as { provider?: string; reason?: string };
    return NextResponse.json({ error: message, provider, reason }, { status: 503 });
  }
  if (code === "NODE_HAS_RELATIONS") return NextResponse.json({ error: message }, { status: 409 });
  return NextResponse.json({ error: message }, { status: 500 });
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const kind = searchParams.get("kind") ?? undefined;
    const targetId = searchParams.get("target_id") ?? undefined;
    const by = searchParams.get("by") ?? undefined;
    const action = searchParams.get("action") ?? undefined;

    if (kind !== undefined && !isCorrectableKind(kind)) {
      return NextResponse.json({ error: `Not a kind a correction names: ${kind}`, hint: CORRECTABLE_KINDS.join(", ") }, { status: 400 });
    }
    if (action !== undefined && !(CORRECTION_ACTIONS as readonly string[]).includes(action)) {
      return NextResponse.json({ error: `Not a correction action: ${action}`, hint: CORRECTION_ACTIONS.join(", ") }, { status: 400 });
    }
    if (targetId !== undefined) {
      if (!kind) return NextResponse.json({ error: "A record's history names its kind and its target_id" }, { status: 400 });
      const history = await correctionHistory(kind as never, targetId);
      return NextResponse.json({ ...history, provider: detectProvider() }, { headers: { "cache-control": "no-store" } });
    }

    const limit = parseLimit(searchParams.get("limit"));
    if (limit instanceof NextResponse) return limit;
    const filters: CorrectionFilters = {
      ...(kind ? { kind: kind as never } : {}),
      ...(by ? { by } : {}),
      ...(action ? { action: action as CorrectionAction } : {}),
    };
    const matched = await listCorrections(filters);
    const page = limit !== null && matched.length > limit ? matched.slice(0, limit) : matched;
    return NextResponse.json({
      corrections: page,
      provider: detectProvider(),
      count: page.length,
      matched: matched.length,
      truncated: page.length < matched.length,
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
    const result = await correct(parseCorrectionRequest(body));
    return NextResponse.json({ success: true, ...result, provider: detectProvider() }, { status: 201 });
  } catch (error: unknown) {
    return failure(error);
  }
}
