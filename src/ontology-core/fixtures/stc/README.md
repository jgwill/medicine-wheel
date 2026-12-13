# Structural tension chart contract fixtures

Sanitized records for the shared chart contract (`@medicine-wheel/ontology-core/stc-contract`,
jgwill/medicine-wheel#199). No content comes from a private store: every text is written for
the fixture, every id keeps the shape the writers produce.

- `coaia-store.jsonl` is a COAIA Narrative store (the dialect at avadisabelle/coaia-narrative
  618016b): a top-level chart with four flat steps (one complete, one telescoped into a child
  chart that names its step, one with an open delay and an ended one, one with a progress
  observation), a child chart made without a step whose desired outcome is complete, the MMOT
  trail and an MMOT beat, a beat in the legacy top-level `type:"narrative_beat"` dialect, unknown
  metadata keys, and a relation type outside the contract's list.
- `wheel-charts.json` is three charts as the wheel's `/api/charts` keeps them (newest copy per
  id), shaped on the ten charts the Chronicle wheel held on 2026-12-09: a top-level chart with
  each step status, a telescoped step, a delay with its history, a due-date history and a GitHub
  issue; its sub-chart; and a legacy chart whose steps carry `completed` and no status, with the
  phase `current_reality` the chart API writes by default.

- `missions.jsonl` (contract version 2) is a parent chart whose two steps telescope into two
  child charts carried together. The parent names a steward and a co-steward. The first child
  has a declined Mission and one closed by its final report in `missionHistory`, oldest first,
  and a live `mission` with the session doing it and the run it came from. The second child's
  one Mission closed and its steward marked it fulfilled. An unknown key rides on the live Mission.

The package ships them, so a consumer can test against the same files:
`@medicine-wheel/ontology-core/fixtures/stc/<file>`.
