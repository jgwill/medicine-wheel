# chart-stewardship - RISE Specification

> A structural tension chart stored by the wheel names the person who holds it, those who hold it with them, the one Mission live on it, and the Missions that ended. The chart route and the MCP tools apply one rule to every change, so no save drops a steward, overwrites an ended Mission, or begins a second Mission while one is live.

**Version:** 0.34.0 (`@medicine-wheel/mcp` 4.34.0).
**Package boundary:** `@medicine-wheel/ontology-core` (types, schemas, the mapping and the rule, in `stc-contract`), `@medicine-wheel/app` (`/api/charts`), `@medicine-wheel/mcp` (tools, HTTP store).
**Origin:** jgwill/medicine-wheel#206, after stc contract version 2 (jgwill/medicine-wheel#199). Recommendations W1 to W3 of Miadi Chronicle Episode 595 (`miadi-chronicle://595`), `stc-mission-record-261213.md`.
**Relational context:** `chart-stewardship.kin.md` beside this file.

---

## Reverse Engineering

### Current Reality (before 0.34.0)

- Contract version 2 (0.32.0) put the steward and the Missions on a chart's records as `metadata.steward`, `metadata.coStewards`, `metadata.mission` and `metadata.missionHistory`, with `beginMission`, `endMission` and `missionProblems`.
- The wheel's own chart document kept none of them. `POST /api/charts` builds the stored chart from a fixed list of fields and drops the rest.
- The mapping between the document and the records placed any field it did not name under `metadata.medicineWheel`, where `stewardsOf` and `liveMissionOf` never look.
- No MCP tool began or ended a Mission.

### Structural Tension

**Current Reality:** the wheel publishes the contract that says who holds a chart and which Mission works on it, and its own document drops both.

**Desired State:** a chart written through the wheel shows the same steward and the same Missions to every reader of the contract, and the rules that protect them hold at the store, whoever writes.

---

## Intent

A chart is an intention a person holds. A Mission is one attempt at its action steps, carried by an agent session. They are different relations: the steward stays while Missions begin and end, and only the steward says the chart is fulfilled. The wheel records both. It starts no work and decides nothing about a Mission; the system that requested it does.

---

## Creative Advancement Scenarios

**Creative Advancement Scenario**: A chart names who holds it and who works on it

**User Intent**: A person wants anyone reading a chart to see that they hold it and which agent session is working on it.
**Current Reality**: The chart has its outcome, its reality and its steps. Nothing on it names a person or a session.
**Natural Progression Steps**:
  1. `set_chart_steward` names the person, and their co-stewards when there are some.
  2. The Mission is approved where Missions are requested. `begin_mission` records its id, who asked for it, its run and its session.
  3. `get_chart`, `get_chart_progress` and `list_structural_tension_charts` show the steward and the live Mission.
  4. The Mission's result is accepted. `end_mission` with `closed` moves it to the history, and the chart is free for the next one.
**Achieved Outcome**: The chart says who holds it, what is being attempted, and everything attempted before, oldest first.

**Creative Advancement Scenario**: A writer that knows nothing about Missions saves the chart

**User Intent**: An agent on an older client updates a chart's current reality.
**Current Reality**: Its copy of the chart has no steward and no Mission fields.
**Natural Progression Steps**:
  1. It saves its copy through `POST /api/charts`.
  2. The route keeps the stored steward, co-stewards, live Mission and history, because the copy did not name them.
**Achieved Outcome**: The reality moved and nothing else changed.

---

## Specifications

### The four fields, on `StructuralTensionChart`

| field | shape | meaning |
|---|---|---|
| `steward` | `ChartSteward { person_id, name?, since? }` | The person who holds the chart. `person_id` is stored as given. |
| `co_stewards` | `ChartSteward[]` | Those who hold it with the steward. |
| `mission` | `ChartMission { mission_id, started_at, started_by?, run?, session? }` | The one live Mission. `session` is the wheel's `AgentSessionRef`. |
| `mission_history` | `ChartMission[]`, each with `ending`, `ended_at`, and `ended_by?`, `end_note?` | The Missions that ended, oldest first. `ending` is `closed` or `declined`. |

Keys are snake_case on the document and camelCase on the records. `stewardToRecord`, `stewardFromRecord`, `missionToRecord` and `missionFromRecord` rename keys only, so a conversion is exact both ways and unknown keys pass through. The fields are never written under `metadata.medicineWheel`.

### The rule: `settleStewardship(stored, sent, others)`

Pure, in `stc-contract`. It compares the copy sent with the chart stored and returns the four fields to keep, or `{ refused, kind, live_mission? }`.

1. A field that was not sent keeps its stored value. `steward: null` and `co_stewards: null` remove them.
2. A second live Mission is refused while one is live, in `beginMission`'s words.
3. A Mission ends by moving from `mission` to `mission_history` with its ending. An end is refused when no Mission is live, and when it names another than the live one. `mission: null` without an ending is refused.
4. An ended Mission is never overwritten or removed. The whole record is compared, whatever the order of its keys.
5. The live Mission may end and another begin in the same save.
6. A Mission that sits on another chart cannot begin here.
7. The result passes `missionProblems`.
8. A chart saved for the first time may arrive with its history.

`kind` is `invalid` when a field has the wrong shape and `conflict` when a rule refuses it. `beginChartMission` and `endChartMission` apply the same rule to a chart in hand.

### The route

`POST /api/charts` settles the body against the newest stored copy of that id and against every other chart. A conflict is answered `409 { error, live_mission? }`, a wrong shape `400 { error }`, and nothing is stored in either case. `GET` is unchanged: it returns every stored copy.

### The tools (`@medicine-wheel/mcp`)

| tool | arguments | refusals |
|---|---|---|
| `set_chart_steward` | `chart_id`, `steward` (a person id, or the object), `co_stewards?` (the whole list) | `steward_missing`, `steward_invalid` |
| `begin_mission` | `chart_id`, `mission_id`, `started_by?`, `started_at?`, `run?`, `session?` | `mission_live` with `live_mission`, `mission_refused`, `mission_id_missing`, `started_at_invalid`, `session_invalid` |
| `end_mission` | `chart_id`, `ending`, `ended_by`, `mission_id?`, `ended_at?`, `end_note?` | `no_live_mission`, `mission_mismatch`, `ending_invalid`, `ended_by_missing`, `ended_at_invalid` |

- The three read the chart back after saving. They answer `not_persisted` when the app serving `/api/charts` is older than 0.34.0 and dropped the fields.
- A `409` from the route, when another writer came between the read and the save, is answered as `store_refused` with the route's words.
- `get_chart` returns the chart whole. `get_chart_progress` adds the four fields. `list_structural_tension_charts` adds `steward`, `mission` and `missions_ended`.
- The tool set holds 24 structural tension tools at 4.34.0.

### What it does not do

- It completes no action step when a Mission ends, and fulfils no chart.
- It checks no identity: `person_id` and `mission_id` are stored as given, and the wheel resolves neither.
- `sent back for revision` is not an ending. The Mission stays live.

---

## Exportation

- A consumer with its own store imports the rule: `import { settleStewardship, beginChartMission, endChartMission } from '@medicine-wheel/ontology-core/stc-contract'`.
- A consumer that holds records instead of documents keeps using `beginMission` and `endMission` on the chart's metadata.
- The storage providers (`@medicine-wheel/storage-provider`, JSONL and Neon) hold no charts. The chart store is the app's `charts.jsonl`, and the MCP server's local `charts.jsonl` when no wheel URL is set.

## Implementation Evidence Appendix

| contract | where |
|---|---|
| types, schemas | `src/ontology-core/src/types.ts`, `src/ontology-core/src/schemas.ts` |
| mapping and rule | `src/ontology-core/src/stc-records.ts`, `src/ontology-core/src/stc-wheel.ts` |
| route | `app/api/charts/route.ts` |
| tools | `mcp/src/tools/structural-tension.ts` |
| tests | `tests/stc-contract.test.ts` (round trip of `fixtures/stc/missions.jsonl`, every refusal), `tests/charts-route.test.ts`, `mcp/tests/chart-stewardship.test.ts` (the tools on the local store, and over HTTP against the real route) |
