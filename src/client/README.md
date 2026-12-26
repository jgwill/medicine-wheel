# @medicine-wheel/client

The door to a Medicine Wheel over HTTP: nodes, edges, ceremonies, beats and the ceremonial diary, typed against `@medicine-wheel/ontology-core`, with the wheel's paging honesty (`count`, `total`, `matched`, `truncated`) carried through and fail-fast errors that name the status.

```ts
import { createMedicineWheelClient, wheelUrlFromEnv } from '@medicine-wheel/client';

const wheel = createMedicineWheelClient(wheelUrlFromEnv() ?? 'http://127.0.0.1:8040');
const page = await wheel.ceremonies.list({ episode_path: '2026-09-17-episode-349-…', limit: 'all' });
const opened = await wheel.ceremonies.create({ type: 'talking_circle', direction: 'east', participants: [], medicines_used: [], intentions: ['…'], circle_id: 'circle:…' });
const turn = await wheel.beats.create({ direction: 'east', title: 'Guillaume speaks', description: '…', ceremonies: [opened.id], speaker: 'node:human:…' });
await wheel.beats.witness(turn.id, { witnesses: ['node:human:…'] });
```

One chronicle episode, read whole: its registered node (`null` before registration, not an error) and every ceremony bound to it, closings included. `circlesHeldIn` names the circles those ceremonies were held in, most recently active first, with how many are still open.

```ts
import { circlesHeldIn, episodeNodeId } from '@medicine-wheel/client';

const ep = await wheel.episodes.get('2026-09-17-episode-349-…');   // or 'chronicle:2026-09-17-…'
ep.node_id;                  // 'chronicle:2026-09-17-episode-349-…' — episodeNodeId() spells it
ep.node === null;            // true when the episode was never registered on this wheel
circlesHeldIn(ep.ceremonies); // [{ circle_id, ceremonies, open, last }, …]
```

A ceremony gathered around something names that node in `subject_id` (0.15.5): a review's talking circle carries `subject_id: 'review:<uuid>'`, and `wheel.ceremonies.list({ subject_id: 'review:<uuid>' })` finds it from the review. The wheel refuses a `subject_id` whose node does not exist. `wheel.ceremonies.remove(id)` (0.15.6) removes a ceremony nobody entered; the wheel refuses (409) while a closing, a turn or a diary entry holds it. One version of a media plan is named the same way, `media-plan:<card uuid>` (`rispecs/media-plan.spec.md`).

A ceremony names the kind of work it holds in `work_kind` (0.28.0), from ontology-core's `WORK_KINDS`; `type` stays its form. A session's participation in a ceremony is read and written through `wheel.participations` (0.28.0): `list({ ceremony_id })` for the sessions of a ceremony, `list({ session_id })` for the ceremonies of a session, `get(id)` and `create(input)`. The wheel numbers a participation `<ceremony_id>/p<n>` and refuses one in a ceremony that does not exist. A move is a new participation with `origin: 'moved'` and `moved_from`. A participation reads corrected, with `correction` when it has corrections, and `list({ ..., include_retracted: true })` keeps retracted ones. A turn and a diary entry may name the participation that wrote it (`participation_id`, 0.30.0, #202): `beats.create` and `diary.create` pass it, and `beats.list({ participation_id })` and `diary.list({ participation_id })` read what that participation wrote. The wheel refuses a participation outside the record's ceremony, unknown, or retracted. A turn and a diary entry may name the files they speak about (`media`, 0.35.0, #212), a list of `{ address, title? }`: `create` passes it, and `beats.list({ media })` and `diary.list({ media })` read what names one address. `wheel.corrections` (#200): `create({ kind, target_id, action, replacement?, by, reason, ruling_ref? })` corrects, retracts or restores a record, `history(kind, target_id)` returns the original, each correction and the record now, and `list({ kind, by, action })` lists corrections newest first.

The wheel's memory (0.16.0) is asked through the wheel, never through its provider:

```ts
const answer = await wheel.memory.ask({
  question: 'What is still unresolved?',
  scope: { ceremonies: ceremoniesThisPersonMayRead },   // or subject_id, circle_id, episode_path, participant
});
answer.mode;      // 'dialectic' | 'search' | 'matched' | 'empty'
answer.sources;   // wheel records: { provider, wheel_kind, wheel_id, ceremony_id, speaker_name, excerpt, at }
await wheel.memory.search({ query: 'lantern', scope: { circle_id: 'circle:…' } });
await wheel.memory.about({ person: 'node:human:…', scope: { participant: 'node:human:…' } });
await wheel.memory.status();
```

The wheel keeps an answer inside the scope; deciding which scope a reader may name stays with the caller. Memory calls wait up to 90 seconds, since a provider's reasoning takes seconds. Shapes: `@medicine-wheel/memory`.

A consumer that filters ceremonies per reader passes only the visible ones to `circlesHeldIn`, so a circle is never named to someone who cannot read what it held.

A person and the agents they gave rise to (`rispecs/agent-kinship.spec.md`): `wheel.kinship` writes and reads whom an agent comes from, who holds responsibility for it, whom it serves and what that person gives it, and which agents it speaks with. The wheel checks a statement against its records and writes all of it or none. Who may make the statement stays with the caller.

```ts
const { node, kinship } = await wheel.kinship.defineAgent({
  agent: { name: 'Wren', role: 'companion_ai' },
  comes_from: [{ person_id: ada, words: 'I made Wren in the autumn of 2026.', said_by: ada }],
});                                                        // a person defines an agent they made
await wheel.kinship.relate(sol, { responsibility_held_by: [{ person_id: noor, words: 'I answer for Sol.', said_by: noor }] });   // an agent that already has a node
await wheel.kinship.of(sol);                               // the readings for one person, or null
await wheel.kinship.readersOf('circle:…');                 // the agents that read a circle through a member, or null
```

`wheel.edges.list({ from, to, kinship_type, limit })` answers only the edges that match every filter given, and `limit` counts after them: `wheel.edges.list({ to: circleId, limit: 'all' })` reads the relations arriving at one circle. With no filter it answers every edge. Wheels older than 0.30.1 ignore the three filters and answer every edge, so a caller that must be exact filters what it receives as well.

An edge may name a governed `kinship_type` and carry a `context`. It is then identified by its two ends and that name, so `wheel.edges.remove(from, to, 'SERVES')` reaches that relation and `wheel.edges.remove(from, to)` the one the pair holds without a kinship type.

No retry: an unreachable wheel throws `MedicineWheelClientError` with status 502; a refusal carries the wheel's status and body. `limit: 'all'` asks for the whole store.

Extracted in 0.14.0 from the MCP's `http-store.ts` and Miadi's `lib/chronicle-wheel.ts` (jgwill/Miadi#647). Spec: `rispecs/client.spec.md`.
