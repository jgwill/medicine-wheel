import { NextResponse } from "next/server";
import { getAllBeats, getBeat, createBeat } from "@/lib/store";
import { projectBeat } from "@medicine-wheel/honcho";
import { projectAfterWrite } from "@/lib/honcho-projection";
import { beatWritten } from "@medicine-wheel/events";
import { recordEvent } from "@/lib/event-log";
import { createProvider } from "@medicine-wheel/storage-provider";
import { MediaMentionsSchema, isMediaAddress, mentionsMedia, parseParticipationId } from "@medicine-wheel/ontology-core";
import { participationRefRefusal } from "@/lib/participation-ref";

/**
 * The beats door. GET answers every beat, as a bare array. With
 * `?participation_id=<ceremony_id>/p<n>` (0.30.0, #202) it answers the turns
 * that participation wrote, still as an array. With `?media=<address>` (0.35.0,
 * #212) it answers the turns whose `media` names that address.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const participationId = searchParams.get("participation_id");
    const media = searchParams.get("media");
    if (media !== null && !isMediaAddress(media)) {
      return NextResponse.json({ error: `media is an address, <scheme>:<path>, got ${JSON.stringify(media)}` }, { status: 400 });
    }
    const beats = media === null ? getAllBeats() : getAllBeats().filter((beat) => mentionsMedia(beat, media));
    if (participationId === null) return NextResponse.json(beats);
    if (!parseParticipationId(participationId)) {
      return NextResponse.json({ error: `participation_id is <ceremony_id>/p<n>, got ${JSON.stringify(participationId)}` }, { status: 400 });
    }
    return NextResponse.json(beats.filter((beat) => beat.participation_id === participationId));
  } catch (error: any) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const before = typeof body.id === "string" && body.id ? getBeat(body.id) : undefined;
    // A turn may name the participation that wrote it (#202): a participation
    // in one of its ceremonies, stored here and not retracted.
    if (body.participation_id !== undefined) {
      const ceremonies = Array.isArray(body.ceremonies) ? body.ceremonies.filter((c: unknown): c is string => typeof c === "string") : [];
      const refusal = await participationRefRefusal(await createProvider(), body.participation_id, ceremonies, "turn");
      if (refusal) return NextResponse.json({ error: refusal.error }, { status: refusal.status });
    }
    // A turn may name the files it speaks about (#212), each by its address.
    const media = body.media === undefined ? undefined : MediaMentionsSchema.safeParse(body.media);
    if (media && !media.success) {
      return NextResponse.json({ error: "media is a list of { address, title? }", issues: media.error.issues }, { status: 400 });
    }
    // Pass the caller's id and timestamp through when supplied. A client that
    // authored a beat holds its id and will look it up again — minting a fresh
    // one here hands back a beat the caller can never find.
    const { beat, warnings } = createBeat({
      id: body.id,
      timestamp: body.timestamp,
      direction: body.direction,
      title: body.title,
      description: body.description,
      prose: body.prose,
      ceremonies: body.ceremonies ?? [],
      learnings: body.learnings ?? [],
      act: body.act,
      relations_honored: body.relations_honored ?? [],
      cycle_id: body.cycle_id,
      parent_beat_id: body.parent_beat_id,
      sub_beats: body.sub_beats,
      origin: body.origin,
      speaker: body.speaker,
      witnesses: Array.isArray(body.witnesses) ? body.witnesses : undefined,
      participation_id: body.participation_id,
      media: media?.data,
    });
    // The river: a stored beat leaves for Honcho in the background when
    // HONCHO_URL is set. Never awaited — the wheel answers on its own clock.
    projectAfterWrite({ kind: "beat", id: beat.id }, () => projectBeat(beat));
    // The event log (#164): a new beat is recorded; a known one is amended
    // only in what moved — re-posting a beat as it stands is not an occurrence.
    // Read back through the same normalization as `before`, so a field the
    // reader fills in is not mistaken for one the write moved.
    recordEvent(beatWritten(before, before ? getBeat(beat.id) ?? beat : beat));
    // Warnings ride on the created beat rather than replacing it, so clients
    // that read the beat back by id keep working while advisory findings stop
    // being computed-and-discarded.
    return NextResponse.json(warnings.length ? { ...beat, warnings } : beat, { status: 201 });
  } catch (error: any) {
    // An invalid draft is the caller's error, not the server's. Reporting it
    // as a 500 would read as "we broke" when the truth is "this beat does not
    // satisfy the wheel's laws and was not stored".
    const invalid = /^Invalid beat draft/.test(error?.message ?? '');
    return NextResponse.json({ error: error.message }, { status: invalid ? 400 : 500 });
  }
}
