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
(an `AgentSessionRef`), the node it speaks as, its role (`PARTICIPATION_ROLES`:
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

