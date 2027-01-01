# @medicine-wheel/ontology-core

Foundational ontology layer for the Medicine Wheel Developer Suite — unified types, RDF vocabulary, Zod schemas, constants, and semantic query helpers grounded in Indigenous relational ontology.

> [!WARNING]
> **Experimental alpha.** Part of the Medicine Wheel Developer Suite, which is
> under active development. APIs change between patch versions and all packages
> move in lockstep — pin exact versions. See
> [ALPHA.md](https://github.com/jgwill/medicine-wheel/blob/main/ALPHA.md).

## Overview

This package is the **single source of truth** for the Medicine Wheel data model, consumed by both `mcp-medicine-wheel` (server) and `mcp-medicine-wheel-ui` (client).

### What it provides

| Module | Description |
|--------|-------------|
| `types` | TypeScript type definitions for all entities (nodes, relations, ceremonies, beats, cycles) |
| `kinship` | **Named kinship-edge vocabulary** — governed, directional edges (`tends-to`, `speaks-with`, `holds-responsibility-for`, `co-emerges-with` + RSIS verbs) |
| `vocabulary` | Medicine Wheel domain namespaces + label constants (`mw:`, `ids:`, `ocap:`, `rel:`, `cer:`, `beat:`) |
| `rdf-interop` | **Optional** RDF/OWL adapter — standard namespaces + IRI utilities for serializing OUT to the semantic web (not the backbone) |
| `schemas` | Zod validation schemas for runtime data integrity |
| `constants` | Direction definitions, color maps, icons, Ojibwe names, act mappings |
| `queries` | Semantic query helpers — traversal, Wilson alignment, OCAP® compliance |
| `stc-contract` | The shared structural tension chart contract: COAIA Narrative's chart records, their schemas, and the wheel's chart document mapped onto them (0.31.0); a chart's steward and its Missions (0.32.0), on the wheel's document too (0.34.0) |

## Installation

```bash
npm install @medicine-wheel/ontology-core
```

Or link locally:
```bash
npm link ../medicine-wheel/src/ontology-core
```

## Usage

```typescript
import {
  // Types
  type RelationalNode, type Relation, type DirectionName,

  // Constants
  DIRECTIONS, DIRECTION_COLORS, NODE_TYPE_COLORS,

  // RDF Vocabulary
  MW, CER, OCAP, REL,

  // Zod Schemas
  RelationalNodeSchema, RelationSchema,

  // Query Helpers
  computeWilsonAlignment, checkOcapCompliance, traverseRelationalWeb,
} from '@medicine-wheel/ontology-core';
```

## Key Concepts

### Relational-First Schema

In Indigenous relational ontology, relationships are not just labeled edges — they are beings with their own lifecycles, obligations, protocols, and accountability. The `Relation` type reflects this:

```typescript
interface Relation {
  id: string;
  from_id: string;
  to_id: string;
  relationship_type: string;   // free-string, kept for back-compat
  kinship_type?: KinshipEdgeName; // governed named edge (kinship vocabulary)
  strength: number;            // 0–1
  direction?: DirectionName;
  ceremony_context?: { ... };  // Ceremony linkage
  obligations: RelationalObligation[];
  ocap: OcapFlags;             // OCAP® governance
  accountability: AccountabilityTracking; // respect, reciprocity, responsibility (Wilson 2008, p. 99)
  context?: RelationContext;   // who authorized it, in which circle it holds
}
```

### Named Kinship Edges

The kinship vocabulary replaces the free-string edge with governed, directional
edges expressed as **data, not a class tree** — no edge type is a subclass of another.

```typescript
import { KINSHIP_EDGE_TYPES, inverseEdge, isKinshipEdgeName } from '@medicine-wheel/ontology-core';

inverseEdge('holds-responsibility-for'); // 'in-care-of'  (asymmetric)
inverseEdge('co-emerges-with');          // 'co-emerges-with' (symmetric)
isKinshipEdgeName('speaks-with');        // true
```

### Kinds of work and participations (0.28.0)

A ceremony's `type` names its form. Its optional `work_kind` names the kind of
work it holds, from `WORK_KINDS`, a governed vocabulary shaped like the kinship
edges. It holds `software_development`. A kind is added by a person through a
circle and released as a minor version.

A session's taking part in a ceremony is a `Participation` record: the session
(an `AgentSessionRef`: its id, and the `host`, local `account` and `tmux` name
that together find it), the node it speaks as, its role (`PARTICIPATION_ROLES`:
worker, witness, coordinator, companion), its origin (`PARTICIPATION_ORIGINS`:
named, default, moved, routed) and its state. Its id is `<ceremony_id>/p<n>`.
A move is a new participation with `origin: 'moved'` and `moved_from`, and the
first is never rewritten. `ParticipationSchema` validates a stored record and
`NewParticipationSchema` one a writer sends without `id` and `joined_at`.

```typescript
import { WORK_KINDS, NewParticipationSchema } from '@medicine-wheel/ontology-core';
import workKinds from '@medicine-wheel/ontology-core/vocabularies/work-kinds.json';
```

The four vocabularies are also published as JSON for consumers that do not build
TypeScript: `vocabularies/ceremony-forms.json`, `work-kinds.json`,
`participation-roles.json` and `participation-origins.json`. The build writes
them from the TypeScript source with the package's version, and a test fails when
a copy differs from it.

A turn (`NarrativeBeat`) may name the participation that wrote it in
`participation_id` (0.30.0, #202): when two sessions speak as one voice in a
ceremony, the turn says which one spoke. `ParticipationIdSchema` checks the
form `<ceremony_id>/p<n>`. A diary entry carries the same field
(`@medicine-wheel/storage-provider`'s `DiaryEntryRecord`).

A turn and a diary entry may also name the films, music or other files they speak
about in `media` (0.35.0, #212), a list of `{ address, title? }`, at most twelve.
`isMediaAddress` and `MediaMentionsSchema` check the form of an address. The wheel
keeps it and does not read it: what the file is, and who may open it, is known by
the door in front of the wheel.

### Corrections (#200)

A `Correction` repairs a record that should not have been written as it was:
`replace` sets named fields, `retract` withdraws the record, `restore` undoes a
retraction. It names who made it (`by`), on which standing (`admin` or
`writer`), why (`reason`) and, optionally, the ruling it follows (`ruling_ref`).
`CORRECTION_POLICIES` says, per kind (participation, diary, node, edge,
ceremony), which fields a correction sets, which name the record and are never
replaced, whose voice the record carries and which fields are that voice's
words. `correctionStanding()` answers who may make a correction, and
`foldCorrections()` reads a record with its corrections applied. Spec:
`rispecs/record-corrections.spec.md`.

### Shared structural tension chart contract (0.31.0, #199)

One chart contract for Medicine Wheel, COAIA Narrative, Asterion and the factory.
It is COAIA Narrative's working schema (avadisabelle/coaia-narrative at `618016b`,
read contract version 2), published here as it is: a chart store is JSONL, a
chart is a set of entity records (`structural_tension_chart`, `desired_outcome`,
`current_reality`, `action_step`) joined by the naming scheme `<chartId>_chart`,
`<chartId>_desired_outcome`, `<chartId>_current_reality`, by metadata
(`chartId`, `dueDate`, `completionStatus`, `parentChart`, `parentActionStep`,
`level`, `delayedResolution`) and by relation records (`contains`,
`creates_tension_with`, `advances_toward`). `STC_CONTRACT_VERSION` is 2 since
0.32.0, which added the steward and the Mission.

```typescript
import { parseStore, getWork, checkChartStore } from '@medicine-wheel/ontology-core/stc-contract';
// or, from the package root: import { stc } from '@medicine-wheel/ontology-core'; stc.parseStore(...)

const store = parseStore(jsonl);          // tolerant: a bad line is skipped and counted
const work = getWork(store, chartId);     // flat steps and telescoped children, each counted once
const check = checkChartStore(store);     // every chart has its parts, every record its schema
```

- **Records and reading** (`stc-records`): entity kinds, relation types, the naming
  scheme, classification (the legacy top-level `type:"narrative_beat"` dialect
  included), `parseStore`, and the selectors that say what a chart holds:
  `getFlatActionSteps`, `getChildCharts`, `getTelescopedSteps`, `getWork`,
  `isChartComplete`, `getMmotEvaluations`, `getMmotBeats`.
- **Lifecycle**: `CREATING_PHASES` (germination, assimilation, completion),
  `MMOT_PHASES`, `stepStatusOf` (the wheel's four step words, derived from the
  shared fields first), `derivedPhase`, `openDelayOf`, `DELAY_OUTCOMES`.
- **The steward and the Mission** (0.32.0, contract version 2): the intention is
  the chart, held by its steward (`metadata.steward`, with `metadata.coStewards`),
  and only the steward says it is fulfilled (`completionStatus`). A Mission is one
  attempt at the chart's action steps: `metadata.mission` is the live one, with the
  session doing it (`session`) and the run it came from (`run`). When it ends,
  `closed` or `declined` (`MISSION_ENDINGS`), it moves to `metadata.missionHistory`,
  oldest first, never overwritten, and the chart is free for a new Mission. Sent
  back for revision, it stays the same live Mission. Readers: `stewardsOf`,
  `liveMissionOf`, `missionHistoryOf`, `missionsOfChart`, `missionProblems`. Pure
  transitions: `beginMission` (refused while one is live) and `endMission`.
  `checkChartStore` reports a live Mission that has ended, an ended one with no
  ending, a history out of order, and a Mission on two charts. Two charts carried
  together are children of a parent chart, which completes through them
  (`getWork`, `isChartComplete`).
- **Schemas** (`stc-schemas`): one Zod schema per chart entity kind, the delay,
  session, follow-up prompt, steward and Mission records, and `checkChartStore`. Every object schema
  passes unknown keys through, so a record parses to itself.
- **Extension points**: metadata is open. COAIA's narrative beat metadata
  (`NarrativeBeatExtension`) and MMOT trail (`mmotEvaluations`) are named and kept,
  never interpreted. The wheel's own fields with no COAIA counterpart (direction,
  ceremonies_linked, progress, a step's current reality…) live under
  `metadata.medicineWheel`.
- **The wheel's chart document** (`stc-wheel`): `wheelChartToRecords` and
  `wheelChartsToStore` map what `/api/charts` and the MCP's structural tension
  tools persist onto the records; `wheelChartFromStore` and `wheelChartsFromStore`
  map back. Wheel → records → wheel returns the same document. A COAIA chart read
  in the wheel's shape passes `StructuralTensionChartSchema`; what that shape
  cannot hold (narrative beats, the MMOT trail, a step's progress observations)
  stays in the records. The field-by-field table is at the top of `src/stc-wheel.ts`.
  `delayedResolutionToRecord` and `delayedResolutionFromRecord` convert the delay
  between the wheel's snake_case and the records' camelCase, exactly.
- **The steward and the Missions on the document** (0.34.0): `steward`,
  `co_stewards`, `mission` and `mission_history`, converted by `stewardToRecord`,
  `stewardFromRecord`, `missionToRecord` and `missionFromRecord`.
  `settleStewardship(stored, sent, others)` says what a saved chart keeps of them
  or why the save is refused, and `beginChartMission` and `endChartMission` apply
  it to a chart in hand. `/api/charts` and the MCP tools use it. Contract:
  `rispecs/chart-stewardship.spec.md`.

Nothing in it does I/O or imports a runtime. The dependency runs COAIA →
ontology-core.

Fixtures ship with the package: `fixtures/stc/coaia-store.jsonl` (a COAIA store
with nested charts, flat steps, a legacy beat, delays, MMOT and unknown metadata),
`fixtures/stc/wheel-charts.json` (three wheel charts, a legacy one included)
and `fixtures/stc/missions.jsonl` (a parent chart and two children carried together,
with a steward, a co-steward, a live Mission and ended ones),
importable as `@medicine-wheel/ontology-core/fixtures/stc/<file>`.

### The forms of a decomposition (`@medicine-wheel/ontology-core/decomposition-forms`)

The form of each of our prototypes of decomposition, as it was made: the site
(Etuaptmumk), the factory (`@miadi/pde-core`), the episode (a `.pde/` folder) and
`mia-co`. None is the default. The wheel's own form stays in
`@medicine-wheel/prompt-decomposition`, and `DECOMPOSITION_FORMS.wheel` says where.

```typescript
import { DECOMPOSITION_FORMS, TRANSLATION_LOSSES, siteToMiaco } from '@medicine-wheel/ontology-core/decomposition-forms';

const { record, lost, changed, filled } = siteToMiaco(saved);
```

A translation names what it leaves behind, what it changes and what it has to fill.
What is not read is reported, so nothing is dropped silently. This entry is not
exported from the package root. To start:
[Five Forms of a Decomposition](../../docs/codedocs/guides/five-forms-of-a-decomposition.md).
Specification: `rispecs/decomposition-forms.spec.md` (jgwill/medicine-wheel#221).
Examples: `fixtures/decomposition/`.

### Design systems and drawings

`DESIGN_ENTITY_BINDING` places both `system` and `diagram` on `knowledge`
nodes with `metadata.kind` set to the corresponding value. Each node's
direction is optional and remains open for a knowledge holder to name.
A `member-of` edge goes from a drawing to the system listing it. A
`drawn-by` edge goes from a capability to the system describing it.

### Edge Context

A relation may carry the context that authorizes and bounds it — consumed by the
protocol-guard stack in `@medicine-wheel/relational-query`:

```typescript
relation.context = {
  authorized_by: 'elder-council',
  active_context: 'talking_circle:open',
  authorized_kin: ['agent-mia', 'agent-ava'],
};
```

### Direction Vocabularies

The suite describes the four directions in several ways that disagree (for example, reflection is west in the life-cycle teachings and north in the RSIS focus labels). `DIRECTION_VOCABULARIES` names each one, says where it is used, and records its provenance. None is the default: name the one you mean.

```typescript
import { directionMeaning, DIRECTION_VOCABULARIES } from '@medicine-wheel/ontology-core';

directionMeaning('rsis-focus', 'north');            // 'Reflection, integration, wisdom'
directionMeaning('life-cycle-teachings', 'west');   // 'Fall: Reflection, Truth, Introspection, Emotional processing'
DIRECTION_VOCABULARIES['narrative-cadence'].phases; // { east: 'opening', south: 'deepening', west: 'integrating', north: 'closing' }
```

All five are `unattributed` until a knowledge holder records a source (jgwill/medicine-wheel#113, #125).

### OCAP® Governance

Every relation carries `OcapFlags` (Ownership, Control, Access, Possession) — the First Nations principles of data sovereignty.

### Wilson Alignment

Respect, reciprocity and responsibility, which Shawn Wilson names as features of relational accountability (*Research Is Ceremony*, 2008, p. 77; p. 99), are tracked per relation and aggregated across cycles. The 0–1 scores and their aggregation are this library's construct, not Wilson's. Use `computeWilsonAlignment()` and `findAccountabilityGaps()` to monitor relational health.

### RDF Interop Adapter (optional)

The kinship graph is primary. RDF/OWL is an **optional** adapter (`rdfInterop`) for
serializing OUT to triple stores — not the ontology backbone. Domain labels stay in
`vocabulary`; standard namespaces + IRI utilities live in the adapter:

```typescript
MW.Direction  // domain label: https://ontology.medicine-wheel.dev/mw#Direction

import { rdfInterop } from '@medicine-wheel/ontology-core';
rdfInterop.expandIRI('mw:Direction'); // → full IRI
// Back-compat: prefixed/expandIRI/compactIRI/PREFIXES also remain at the package root.
```

## License

MIT — IAIP Collaborative, Shawinigan, QC

