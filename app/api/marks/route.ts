import { NextResponse } from "next/server";
import { parseLimit } from "@/lib/api-paging";
import { createProvider, detectProvider, markStore } from "@medicine-wheel/storage-provider";
import { MARK_ROLES, MARK_STATUSES, MarkRequestSchema, markWaitsOn, type MarkRole, type MarkStatus } from "@medicine-wheel/ontology-core";

/**
 * The marks door (jgwill/medicine-wheel#218). Spec: rispecs/wheel-marks.spec.md.
 *
 * POST `{ author, text, kind?, elements?, region?, level? }` leaves a mark.
 * POST `{ act: "reply", mark_id, author, text }` answers in its thread, and
 * `{ act: "resolve" | "reopen", mark_id, author }` closes or opens it. Each is
 * one appended entry. The answer is the thread as it reads after it.
 *
 * GET lists the marks, oldest first. `?status=` keeps open, answered or
 * resolved ones, `?waiting_on=agent|person` those that wait on that side,
 * `?element=being:<id>` those about that element, and `?id=` one mark.
 *
 * Whoever can open this wheel reads its marks. The wheel does not prove that
 * the caller is `author`: the application in front of it does, when there is one.
 */

function failure(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  const message = error instanceof Error ? error.message : String(error);
  if (code === "MARK_NOT_FOUND") return NextResponse.json({ error: message }, { status: 404 });
  if (code === "MARKS_UNAVAILABLE") {
    const { provider, reason } = error as { provider?: string; reason?: string };
    return NextResponse.json({ error: message, provider, reason }, { status: 503 });
  }
  return NextResponse.json({ error: message }, { status: 500 });
}

const unknownValue = (name: string, value: string, allowed: readonly string[]) =>
  NextResponse.json({ error: `Not a ${name}: ${value}`, hint: allowed.join(", ") }, { status: 400 });

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const limit = parseLimit(searchParams.get("limit"));
    if (limit instanceof NextResponse) return limit;
    const status = searchParams.get("status");
    const waitingOn = searchParams.get("waiting_on");
    const element = searchParams.get("element");
    const id = searchParams.get("id");
    if (status && !(MARK_STATUSES as readonly string[]).includes(status)) return unknownValue("mark status", status, MARK_STATUSES);
    if (waitingOn && !(MARK_ROLES as readonly string[]).includes(waitingOn)) return unknownValue("side a mark waits on", waitingOn, MARK_ROLES);

    const marks = markStore(await createProvider());
    const all = id ? [await marks.get(id)].filter((mark) => mark !== null) : await marks.list();
    const matched = all.filter(
      (mark) =>
        (!status || mark.status === (status as MarkStatus)) &&
        (!waitingOn || markWaitsOn(mark, waitingOn as MarkRole)) &&
        (!element || (mark.elements ?? []).includes(element)),
    );
    const page = limit !== null && matched.length > limit ? matched.slice(0, limit) : matched;
    return NextResponse.json(
      { marks: page, provider: detectProvider(), count: page.length, matched: matched.length, truncated: page.length < matched.length },
      { headers: { "cache-control": "no-store" } },
    );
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
    const parsed = MarkRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Not a mark", issues: parsed.error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message })) },
        { status: 400 },
      );
    }
    const mark = await markStore(await createProvider()).write(parsed.data);
    return NextResponse.json({ success: true, mark, provider: detectProvider() }, { status: 201 });
  } catch (error: unknown) {
    return failure(error);
  }
}
