# Marks kept on the wheel

A person points at a place on the wheel and says something. It waits there, and whoever can answer it answers there (jgwill/medicine-wheel#218).

## Desired outcome

1. A person leaves a mark under the name they give, and finds it again on any device that opens that wheel.
2. An agent reads the marks that wait on it and answers in the same thread. The person finds the answer where they asked.
3. Nothing a person says goes to the wheel before they have said where their marks are kept.
4. Nothing said is lost, and no entry is rewritten.

A mark never changes the record it is about.

## The record

A mark is kept as entries (`MarkEntry`, `@medicine-wheel/ontology-core`), one per thing said or done:

| `act` | holds | effect on the thread |
|---|---|---|
| `mark` | `text`, `kind`, and the place: `elements`, `region`, `level` | begins it, `open` |
| `reply` | `text` | `answered` when the other side speaks, `open` when the side that made it does |
| `resolve` | | `resolved`, until reopened |
| `reopen` | | `open` |

- The two sides are `person` and `agent` (`author.role`).
- An entry's id is `<mark id>/e<n>`. A mark's id is `mark:<time><random>`, so ids sort by when they were made.
- `foldMark` reads the entries as a thread (`Mark`). Its shape and its reply rule are stateloom's (jgwill/smcraft, `rispecs/83-stage-and-marks.spec.md`), so a thread made on one surface reads on the other.
- An element is `being:<node id>`, `kind:<direction>/<kind>` or `direction:<name>`. A mark about a being follows it into every level. An area alone belongs to the level it was drawn on.
- The JSONL provider keeps `marks.jsonl` beside the store. The Neon provider keeps the table `mark_entries`, created on first use. A provider with neither answers `MarksUnavailableError`.

## The doors

- `POST /api/marks`: one entry. `act` is `mark` when left out. It answers the thread as it reads after it. `400` with the issues when it is malformed, `404` when the mark it names is not there.
- `GET /api/marks`: the threads, oldest first. `status`, `waiting_on` (`agent` or `person`), `element`, `id` and `limit` narrow it.
- `createMedicineWheelClient().marks`: `list`, `get`, `leave`, `reply`, `resolve`, `reopen`.
- MCP: `read_wheel_marks` (by default what waits on an agent), `answer_wheel_mark`, `leave_wheel_mark`. They write with the role `agent`, through `MW_API_URL`.

A mark waits on the other side while it is open, and on the side that made it once it is answered.

## The graph page

- The first mark asks where marks are kept: on the wheel under a name, or in this browser. The answer is remembered, and changed from the panel.
- Leaving the question without an answer keeps that mark in the browser.
- Answering a mark that is on the wheel needs a name. Giving it there does not decide where new marks go.
- Marks kept in a browser before this stay there. "Put my earlier marks on the wheel" moves the unresolved ones, with their replies and dates. A move that stops halfway continues where it stopped.
- When the wheel does not answer, a new mark is kept in the browser, and the words of a reply are shown again.
- The wheel's marks are read when the page opens, when it is seen again, and every 30 seconds while it is in view.

## Who can read and write

Whoever can open the wheel reads its marks, as they read its other records. The wheel has no sign-in, so a name is as given: `author.id` is `graph-page` for a name typed on that page. An application with a sign-in in front of the wheel proves the author before it writes.

## Left open

- A wake: no event is recorded when a mark is left, so an agent reads marks when it looks.
- Withdrawing a mark. Resolving it takes its pin off the canvas, and its words stay in the store.
- Marks are not a kind that `/api/corrections` repairs.
