# record-corrections — RISE Specification

> An administrator can fix a wheel record that should not have been written, through the wheel's API.
> The writer of a record can fix their own. Every fix is a correction kept beside the record it
> corrects, with who made it, when and why, and the original stays readable.

**Version:** 0.1.1, on branch `feat/200-record-corrections-261208`, built there, not released. 0.1.1 corrects D3, D8, D10 and the quality criteria against what was built
**Package boundary:** `@medicine-wheel/ontology-core` (the record and its rules), `@medicine-wheel/storage-provider` (the store, JSONL and Neon), `@medicine-wheel/community-identity` (the audit action), `@medicine-wheel/app` (the API), `@medicine-wheel/client`, `@medicine-wheel/mcp`
**Document ID:** rispec-record-corrections-v1
**Last Updated:** 2026-12-08
**Issue:** jgwill/medicine-wheel#200
**Builds on:** the survey and the proposed shape that Mia on eury posted on jgwill/medicine-wheel#200 at 18:31Z (step 1). This spec keeps that shape and its names (`Correction`, `corrections.jsonl`, `POST /api/corrections`, `reason`, `ruling_ref`, `replace`, `retract`) and settles what that comment left open.
**Circle:** Factory Orchestration and Capability Evolution (miadi-circle://circle:1796746978480:n0tlrx), ceremony miadi-ceremony://9ab33130-dc84-4505-9c7f-51436a0c6644. At 18:35Z the ceremony held no turns and no diary entries. Every decision below is a proposal to that circle and to Guillaume.
**Prompted by:** Guillaume, Episode 587 (miadi-chronicle://587), take 261208131917, in substance: records get written that should not have been, and the wheel needs administrative action so they can be fixed.

---

## Desired Outcome

For every record kind named in the table of kinds below, including participations:

1. An administrator corrects or retracts a record through `POST /api/corrections`, and the writer of a record can do the same for their own.
2. The correction is a record of its own. It names who made it, when, why, and optionally the ruling it follows.
3. A reader of the record gets the corrected version. A retracted record leaves the lists it appeared in.
4. The original record and every correction to it can be read in order, at `GET /api/corrections`.
5. A retraction made by mistake can be undone by a later correction (`restore`), which is kept as well.

When a wrong write can be repaired this way, the possibility of a wrong write is no longer a reason to hold
a write for a person.

## Creative Intent

**What this enables.** A seat writes the participations, diary entries and relations its work calls for.
If one is wrong, an administrator or its writer repairs it through the wheel's API. The repair is visible,
attributed and explained. No one edits the JSONL by hand.

**What it does not do.** A correction does not erase anything. The original stays readable through the
history door, and so does every intermediate version. A correction also does not let one person put words
in another's mouth (D6).

**Structural tension.** Current reality: many seats write records every day. Participations cannot be
changed through any door. The kinds the provider rewrites keep no trace of who changed them or why. The only
repair for a participation is a hand edit of `mw-data`. So Episode 592 held five participations for a person
on 2026-12-08. Desired outcome: an administrator or the writer repairs any of these records through the API,
and the original and the repair both remain readable. The steps between the two are the sections below.

---

## Current reality

### What the provider can change, per kind

Mia's survey on jgwill/medicine-wheel#200 (provider at `db66ea0`, snapshot `8c047f6`) is the baseline. This
spec re-read the same source and the routes. It corrects four of the survey's rows (marked †): ceremonies,
diary entries, captures, inquiry weaves and plan perspectives are rewritten today by a write that repeats a
known id.

| kind | file | change today | remove today | history kept |
|---|---|---|---|---|
| node | `nodes.jsonl` | `PATCH /api/nodes/{id}` → `updateNode`, rewrites the line | `DELETE`, refused while edges hold it | event `node.amended` (names the changed fields, not their values), git snapshot |
| edge | `edges.jsonl` | `PATCH /api/edges` → `updateEdge`; `POST` replaces the edge with the same identity | `DELETE /api/edges` | event `relation.amended` (no values) |
| ceremony † | `ceremonies.jsonl` | `POST /api/ceremonies` with a known `id` replaces the whole record (`upsertById`; event `ceremony.amended`) | `DELETE /api/ceremonies/{id}`, refused while a closing, a turn or a diary entry names it | event, no values |
| diary entry † | `diary-entries.jsonl` | `POST /api/diary` with a known `id` replaces it (event `diary.amended`) | `DELETE /api/diary/{id}` | event, no values |
| participation | `participations.jsonl` | none: append only, a move is a new record | none | the line itself |
| turn (beat) | `beats.jsonl`, written by the app's own `lib/jsonl-store.ts` | `PATCH /api/narrative/beats/{id}` adds witnesses or names a missing speaker, nothing else | none | event `beat.witnessed` |
| captures, inquiry weaves, plan perspectives † | their files | a write with a known id merges into the record | none | none |
| memory conversations | `memory-conversations.jsonl` | `PATCH` | `DELETE` | none |
| events | `events.jsonl` | none | none | it is the history |

Every change rewrites or removes the line. The earlier version survives only in `mw-data`'s git history,
which records no actor and no reason. Two survey facts stand as written: `charts.jsonl` is the one file that
appends a line per change, and ilex's `participations.jsonl` held five lines at 18:25Z (ceremony `f584400b`,
p1 to p5, all `origin: routed`), untracked in `mw-data`.

### Who the wheel knows

- The wheel's HTTP API authenticates no caller. `/api/participations`, `/api/diary` and the rest trust their
  callers. Authentication is the job of the door in front: jgwill/Miadi's `requireIdentity` checks a person's
  credential and then calls the wheel.
- The wheel does hold each person's role: a node with `metadata.kind = 'person'` and `metadata.role`
  (`community-identity`, `personFromNode`). On ilex at 18:35Z, ten person nodes held `admin`, among them
  Guillaume, Mia, Ava, Kherix, Iris, Iggy and Jerry.
- A record's writer is not stored. What a record does store is whose voice it carries: a participation's
  `speaks_as`, a diary entry's `participant`, a turn's `speaker`. In Miadi's participations door, naming a
  `speaks_as` other than the caller is an administrator's act.

## Decisions

**D1. One record: the Correction, kept beside the original.** Every fix is a `Correction` appended to
`corrections.jsonl` (Neon: a `corrections` table created on first use). Nothing rewrites or removes a stored
correction.

```ts
interface Correction {
  id: string;            // `${kind}:${target_id}/c${n}`, the n-th correction of that record
  kind: CorrectableKind; // 'participation' | 'diary' | 'node' | 'edge' | 'ceremony'
  target_id: string;     // the record's id; an edge is `${from_id}->${to_id}`, plus `#${kinship_type}` when it has one
  action: 'replace' | 'retract' | 'restore';
  replacement?: Record<string, unknown>; // replace: the fields and their new values; null removes an optional field
  before?: Record<string, unknown>;      // replace: those fields as they were; retract of a rewritten kind: the whole record
  restores?: string;     // restore: the id of the retraction it undoes
  by: string;            // the person node that made it
  standing: 'admin' | 'writer';
  reason: string;        // required, never empty
  ruling_ref?: string;   // the word or ruling it follows, e.g. miadi-chronicle://587 take 261208131917
  at: string;            // ISO 8601
}
```

**D2. Three actions.** `replace` changes named fields. `retract` withdraws a record that should not have
been written. `restore` undoes a retraction. Mia's comment proposed the first two. Without the third, a
mistaken retraction would be the same unrepairable write this issue exists to end.

**D3. How a correction takes effect depends on how the kind is stored.** The correction record is the same
for every kind. Only its application differs.

- **Append-only kinds (participations).** The stored line is never touched. Every read folds the record's
  corrections over it, in order. This is the rule participations already keep: a move is a new record, and
  the first one stays.
- **Kinds the provider already rewrites (node, edge, ceremony, diary entry).** The correction is applied
  through the provider's own write or removal, and the correction keeps `before`. All existing reads,
  filters, counts and MCP tools then see the corrected record with no change. (Honcho is fed when a
  record is written through its own door, so a corrected diary entry is not projected again: see Not built.)

Mia's comment weighed "an edit with history" and set it aside because it breaks the append-only reading the
provider and the git snapshot rely on. For these four kinds, that reading does not exist today: their lines
are already rewritten by `PATCH`, and by `POST` with a known id. An overlay on them would have three costs:

1. Every read path would have to fold corrections. For nodes alone that means `getAllNodes`,
   `getNodesByType`, search, the relational web, counts, the MCP's own JSONL store and the Neon SQL. A filter
   would run on the uncorrected value, so a node whose `type` was corrected would still be listed under the
   old type.
2. An overlay would mask every later ordinary write. A `replace` of a node's `name`, folded at read time,
   would hide the next `PATCH` of that name.
3. The file would hold two truths that compete: the line, rewritten by ordinary doors, and the overlay.

With D3, `corrections.jsonl` stays append-only for every kind. The rewritten kinds keep one truth, and the
original stays readable through `before`.

**D4. Identity is never replaced.** A record whose identity is wrong is retracted, and the right record is
written. Identity fields:

- participation: `id`, `ceremony_id`, `session.session_id`, because the id is numbered within its ceremony
  (`<ceremony>/p<n>`) and reads filter on both;
- diary entry, node, ceremony: `id`;
- edge: `from_id`, `to_id` and `kinship_type`.

**D5. Which kinds allow which.**

| kind | replace: fields | retract | restore | voice field | words |
|---|---|---|---|---|---|
| participation | `speaks_as`, `role`, `origin`, `moved_from`, `routing_decision_id`, `session_type`, `state`, `joined_at`, `left_at`, `resumption`, `session` (merged, except `session_id`) | the line stays; reads mark it retracted and lists leave it out | yes | `speaks_as` | none |
| diary entry | `participant`, `content`, `phase`, `entryType`, `metadata`, `chronicle`, `agent`, `timestamp` | removed through the provider; the whole entry kept in `before` | written back from `before` | `participant` | `content` |
| node | `name`, `type`, `description`, `direction`, `metadata` (whole, as `PATCH` does) | removed, refused while relations hold it (as `DELETE`) | written back | none | none |
| edge | `relationship_type`, `strength`, `ceremony_honored`, `obligations`, `description`, `context` | removed | written back | none | none |
| ceremony | `type`, `direction`, `participants`, `medicines_used`, `intentions`, `timestamp`, `research_context`, `episode_path`, `episode_number`, `circle_id`, `subject_id`, `work_kind`, `closes`, `relations_honored`, `ocap` | removed, refused while a closing, a turn, a diary entry or a participation names it | written back | none | none |

A corrected record must still pass its kind's rules: a participation as a whole through
`ParticipationSchema` (so `origin: 'moved'` still requires `moved_from`, and nothing else allows it), the
other kinds field by field through their ontology-core schema or the vocabularies their door uses.
A restore is refused when a record with that identity exists again.

Not correctable in this version: turns (beats), because they are stored by the app's `lib/jsonl-store.ts` and
not by the provider. Also not correctable: captures, inquiry weaves and plan perspectives, which are
registries a writer corrects by registering again. Memory conversations belong to their person. `events.jsonl`
is never correctable: it is the history.

**D6. Who may correct.** `by` must name an active person node on this wheel (`personFromNode`, status not
`deactivated`). Then:

- **An administrator** (`metadata.role = 'admin'`) may correct any record of every kind in D5, with one
  exception: the words.
- **The writer** may correct a record whose voice field names `by`: the participation that speaks as them,
  the diary entry they wrote. Kinds without a voice field (node, edge, ceremony) are corrected only by an
  administrator.
- **The voice field is replaced only by an administrator.** Re-attributing a record says whose voice it
  carries, and that is already an administrator's act in Miadi's participations door.
- **The words are replaced only by their voice.** An administrator does not rewrite what another person
  wrote: a diary entry's `content` is replaced only by its `participant`. An administrator who finds the
  words wrong retracts the record.
- **Retract**: an administrator, or the writer for their own record. **Restore**: an administrator, or the
  writer who made the retraction.

`standing` records which rule allowed the correction. When `by` is both an administrator and the writer,
it is `writer`.

**D7. The wheel checks standing, the door proves identity.** The wheel reads the role and the voice field it
holds. It does not prove that the caller is `by`, exactly as it does not prove who writes a participation
today. Miadi's door authenticates the person and sends their node id as `by`. Anyone who can reach :8040 can
already write any record, and can therefore claim any `by`. This spec does not change that boundary. It
names it.

**D8. What a read returns.**

- `GET /api/participations` returns every participation corrected. A participation that has corrections
  carries `correction: { count, last_at, last_by, retracted }`. Lists by `ceremony_id` or `session_id` leave
  out retracted participations, unless `include_retracted=1`. A read by `id` returns a retracted
  participation with `correction.retracted: true`, so a link to it still resolves.
- A move (`origin: 'moved'`) from a retracted participation is refused with 409.
- Node, edge, ceremony and diary reads return the stored record, which is already corrected (D3).
- `GET /api/corrections?kind=&target_id=` returns `{ original, current, retracted, corrections }`, oldest
  correction first. For a participation, `original` is the stored line. For a rewritten kind, it is the
  current record with each correction undone, newest first. A change that another door made is not a
  correction, so it is not undone. `GET /api/corrections` with only `kind`, `by` or `action` lists
  corrections, newest first.

**D9. The audit.** `community-identity` gains the audit action `record.corrected`, as Mia's comment asks,
and the entity types `participation`, `node` and `edge`. The consumer (Miadi) logs one entry per correction,
with `{ action, kind, target_id, correction_id }` in its metadata. The wheel keeps the correction itself,
so the history does not depend on the consumer's audit.

**D10. Events.** A correction applied through the provider records the event the ordinary write records:
the node family's `*.amended` and `*.removed` (`node.`, `circle.`, …), `relation.amended`,
`relation.removed`, `ceremony.amended`, `ceremony.removed`, `diary.amended`, `diary.removed`, and on
restore the event of a first write (`*.created`, `relation.made`, `ceremony.opened`, `diary.written`). No event is added to the catalog. Participations record
no event today, so a correction of a participation records none either. Giving participations and
corrections their own events is a catalog change (version 0.4.0) for a later issue.

**D11. The doors.**

| door | what |
|---|---|
| `POST /api/corrections` | `{ kind, target_id, action, replacement?, by, reason, ruling_ref? }` → 201 `{ correction, current }`. 400 for a malformed request, an identity field, a field outside D5, or a corrected record that breaks its kind's rules. 403 for a `by` that is not an active person or lacks standing. 404 for an unknown target. 409 to retract what is retracted, restore what is not, a retraction the holders refuse, a restore onto a taken identity, and a replace that changes nothing. |
| `GET /api/corrections` | the history (D8) |
| `@medicine-wheel/client` | `wheel.corrections.create(input)`, `.history(kind, target_id)`, `.list(filters)` |
| `@medicine-wheel/mcp` | `correct_record` and `read_record_history`, through `MW_API_URL`. Without it, they answer with the reason: the MCP's local store keeps no participations and no corrections. |
| jgwill/Miadi | an admin door that authenticates, then calls the client with `by` set to the caller (issue #200, last action step; not in this repository) |

## Creative Advancement Scenarios

**S1. A participation written with the wrong origin.** Current reality: `f584400b/p3` says `origin: routed`,
and the ruling says it was `moved` from `home/p1`. Natural progression: Guillaume (admin) posts
`replace { origin: 'moved', moved_from: 'home/p1', routing_decision_id: null }` with the reason and the
ruling. Resolution: every read of `f584400b/p3` shows the move. The line in `participations.jsonl` is
unchanged, and the history shows the line, the correction and the result.

**S2. A participation that should not exist.** Natural progression: an administrator retracts it.
Resolution: the ceremony's list no longer shows it. A read by id shows it as retracted, with who and why.
Its number is never reused.

**S3. A diary entry in the wrong ceremony.** Natural progression: its participant replaces
`metadata.ceremony_id`. Resolution: the entry reads under the right ceremony. `before` holds the old
metadata.

**S4. An administrator wants different words in someone's entry.** Natural progression: the wheel answers
403 and names the rule (D6). The administrator retracts the entry or asks its participant.

## Not decided

**Q1.** Should an agent that serves a person (jgwill/medicine-wheel#197) have the writer's standing for
records that speak as that person, by the person's choice?

**Q2. Redaction.** A secret written into a record stays readable in the history after a correction. Removing
it needs a separate procedure, against a frozen store, outside this door.

**Q3.** Should the ordinary `PATCH` and `DELETE` doors also leave a correction (without a reason), so every
in-place change keeps its `before`?

**Q4. `written_by`.** The writer is read from the voice field because records do not store their writer. When
an administrator writes a record in another person's name, nothing names the administrator.

**Q5.** Participation rule 1 (a session has a participation from its start) is not enforced on retraction,
just as it is not enforced on writing.

## Not built

- The admin door in jgwill/Miadi (issue #200, last action step): it authenticates, sends the caller as `by`,
  and logs `record.corrected` in its audit.
- Turns (beats), captures, inquiry weaves, plan perspectives, charts and cycles (D5).
- Events for participations and for corrections (D10).
- A corrected or restored diary entry is not projected to Honcho again, and a participation index kept
  elsewhere (`@medicine-wheel/data-store`'s `indexParticipation`) is not told of a correction.
- Single-record reads of nodes, edges, ceremonies and diary entries do not say that a record has
  corrections. Its history is at `GET /api/corrections`.

## Findings outside this spec

**F1.** `DELETE /api/ceremonies/{id}` counts closings, turns and diary entries as holders, but not
participations (0.28.0). A ceremony that sessions take part in can be removed, which leaves their
participations naming nothing. The retraction in D5 counts them. The `DELETE` route is unchanged here.

**F2.** The survey's rows for ceremonies, diary entries, captures, inquiry weaves and plan perspectives say
"change: none". They are rewritten or merged by a write that repeats a known id (see the table above).

## Quality Criteria

- A corrected participation reads corrected through `/api/participations` by id, by ceremony and by session,
  and `participations.jsonl` is byte-identical before and after the correction.
- `GET /api/corrections` returns the original, each correction in order, and the current record, for every
  kind in D5.
- Each refusal in D6 and D11 has a test that shows its status and its reason.
- JSONL and Neon keep the same correction records. The repository has no Neon database in its tests, so the
  Neon provider is tested against a stand-in for its query function: numbering, no replacement, filters.
- No change to `participations.jsonl`'s append-only contract, the `NodeType` union, or the event catalog.

## Implementation Evidence Appendix

Phase 2 of jgwill/medicine-wheel#200, on the branch named above. The paths are the parity evidence:

- `src/ontology-core/src/corrections.ts`: kinds, fields, identity, voice and words (`CORRECTION_POLICIES`), `CorrectionRequestSchema`, `replacementProblems`, `correctionStanding`, `foldCorrections`, edge target ids
- `src/storage-provider/src/correction-records.ts`, `jsonl.ts`, `neon.ts`, `interface.ts`: `appendCorrection`, `listCorrections`, `correctionStore()`, `CorrectionExistsError`, `CorrectionsUnavailableError`
- `src/storage-provider/src/participation-records.ts`: `participationStore()` folds corrections, `include_retracted`, `stored()`
- `src/community-identity/src/audit.ts`: `record.corrected`; entity types `participation`, `node`, `edge`
- `lib/corrections.ts`, `app/api/corrections/route.ts`, `app/api/participations/route.ts`
- `src/client/src/index.ts`: `wheel.corrections.create`, `.history`, `.list`
- `mcp/src/tools/corrections.ts`: `correct_record`, `read_record_history`
- `tests/corrections-door.test.ts` (8), `tests/corrections-rules.test.ts` (6), `mcp/tests/correction-tools.test.ts` (4)
