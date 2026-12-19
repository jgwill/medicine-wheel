# chart-stewardship: kin

Who and what `chart-stewardship.spec.md` is in relationship with, where each relative lives, and what each relationship asks of the medicine wheel. Written 2026-12-19 for 0.34.0.

## Came from

| relative | where | what it asks |
|---|---|---|
| stc contract version 2 | jgwill/medicine-wheel#199, `src/ontology-core/src/stc-records.ts` | One meaning of steward and Mission. The document renames keys and adds no meaning of its own. |
| Recommendations W1 to W3 | Episode 595 (`miadi-chronicle://595`), `stc-mission-record-261213.md` | The wheel keeps the fields, refuses a second live Mission, and has tools that begin and end one. |
| `delayed-resolution.spec.md` | this folder | The precedent: snake_case on the document, camelCase on the records, renamed exactly both ways, read back after saving. |

## Walks beside

| relative | where | what it asks |
|---|---|---|
| The factory's chart map | jgwill/Miadi `rispecs/factory-charts/` | It names every store that keeps charts and which reader uses the contract. A change here is told there. |
| The Miadi connector | jgwill/Miadi `packages/connector` | It writes an intention's steward and reads its Missions through the contract, on its own store. It does not write here. |
| coaia-narrative | avadisabelle/coaia-narrative | It re-exports the contract's readers. A separate store. |

## Relies on us

| relative | where | what it asks |
|---|---|---|
| The live chronicle wheel | `MIADI_CHRONICLE_MW_URL` | An app older than 0.34.0 drops the fields, and the tools answer `not_persisted`. |
| Clients that rebuild a chart before saving it | any writer of `POST /api/charts` | A field they do not send is kept, so they need no change. |
| Asterion | miadisabelle/asterion | Its mapper reads the steward and the Missions from a chart's records. It is the next reader to move. |

## Holds a decision

| decision | keeper |
|---|---|
| Whether a Mission begins or ends | The person who decides it where it was requested. The wheel records the answer. |
| Whether a chart is fulfilled | Its steward. |
