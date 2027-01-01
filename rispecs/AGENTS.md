# AGENTS — rispecs/

Read @llms/llms-rise-framework.txt to understand the form of these RISE specifications.

This folder contains RISE framework specifications for Medicine Wheel packages, capabilities, registries, and cross-package contracts.

## Specification Index

| File | Package / boundary | Description |
|------|--------------------|-------------|
| `medicine-wheel.spec.md` | System | Current workspace architecture, canonical seams, and parity law |
| `ontology-core.spec.md` | ontology-core | Closed node ontology, first-class relations, kinship, schemas, additive domain kinds |
| `storage-provider.spec.md` | storage-provider | Canonical persistence contract, JSONL/Neon parity, typed relational refusals, registries |
| `data-store.spec.md` | data-store | Redis-specific data access; explicitly not the canonical provider boundary |
| `data-store-postgres.spec.md` | data-store-postgres | Minimal `pg` scaffold; explicitly not a competing provider architecture |
| `ceremony-protocol.spec.md` | ceremony-protocol | Ceremony state, phases, governance |
| `narrative-engine.spec.md` | narrative-engine | Beat sequencing, arc validation, timeline, cycle |
| `graph-viz.spec.md` | graph-viz | Circular layout, SVG paths, data converters |
| `relational-query.spec.md` | relational-query | Query, traversal, audit, Cypher |
| `prompt-decomposition.spec.md` | prompt-decomposition | Intent extraction, Four Directions PDE |
| `decomposition-strategies.spec.md` | prompt-decomposition capability | Depth-on-demand strategies over the deterministic foundation |
| `decomposition-forms.spec.md` | ontology-core + prompt-decomposition | Draft: the form of each of our five prototypes of decomposition as it was made, and the twenty translations between them with what each loses (jgwill/medicine-wheel#221) |
| `ui-components.spec.md` | ui-components | React components |
| `delayed-resolution.spec.md` (+ `.kin.md`) | mcp + ontology-core + app | A step records a chosen delay of its resolution, the session to rehydrate with its LLMOps `trace` and `rehydrate_with`, and the follow-up prompt composed when it was chosen (0.26.0); chart read-back, step due dates, coaia-narrative chart parity, the 21 structural tension tools at 4.26.0, `mw chart` output (F1 fixed) (Episode 297) |
| `chart-stewardship.spec.md` (+ `.kin.md`) | ontology-core + app + mcp | A chart names its steward, its co-stewards, its one live Mission and the Missions that ended; the route and the tools `set_chart_steward`, `begin_mission` and `end_mission` apply one rule, and a second live Mission is answered 409 (0.34.0, jgwill/medicine-wheel#206) |
| `independence/` (spec, kin, STATUS) | proposed, not started | The wheel does delayed resolution with its own prompts, prompt versions and traces behind a provider-free identity, consumed by `@miadi/llmops`; coaia-narrative and coaiajs stay lineages it learned from (William, Episode 297 screenwalk 2610221013, 09:25 and 20:54) |
| `capture-registry.spec.md` | storage-provider + app | Capture records + URIs, canonical `/api/captures`, deprecated `/api/recordings` alias |
| `agent-kinship.spec.md` | ontology-core + storage-provider + community-identity + app + client + mcp | A person and the agents they gave rise to: whom an agent comes from, who holds responsibility for it, whom it serves and what that person gives it, which agents speak with each other. An edge that names a kinship type is identified by its pair and that name |
| `record-corrections.spec.md` | ontology-core + storage-provider + community-identity + app + client + mcp | An administrator, or a record's writer, corrects or retracts a wheel record through `POST /api/corrections`; the correction is kept beside the original with who, when and why, and the history stays readable (#200) |
| `reading-layer.spec.md` | unassigned | Standings registry, read-time composition, refusal as return type, read-as-event |
| `council-record.spec.md` | unassigned | Contributions on a matter, recognized patterns, advance-with-divergence |
| `developer-suite/repository-mapping/` | capabilities + developer-repository-mapping | Owner hubs of repository rows, lifecycle vs git, meta mapping, capabilities layer, `mw-repomap` |

> **This table is intentionally not exhaustive.** `rispecs/` contains package specs, capability specs, registry specs, proposals, and records. Search the directory before concluding that a subject is unspecified.

## How to Read

Start with `medicine-wheel.spec.md` for the current system seams, then read the package or capability spec that owns the behavior.

A RISE spec is intended to be re-implementable from its conceptual contract. Current repository paths may therefore appear in an **Implementation Evidence Appendix** for parity checking without turning incidental file layout into the normative design.

## Code-Parity Law

Do **not** treat a spec as current merely because its language remains philosophically aligned with RISE.

Before using a spec as implementation authority, check:

1. **Release line** — compare the spec version/date with the package or workspace that currently ships.
2. **Exports** — verify types, schemas, functions, commands, and provider operations that materially define behavior.
3. **Canonical seam** — identify which package now owns the cross-package contract; historical packages may remain real without remaining authoritative.
4. **Implemented vs deferred** — a named provider, route, skill, or phase is not necessarily implemented.
5. **Serving surfaces** — REST, CLI, MCP, and UI behavior belongs in parity when users or agents depend on it.
6. **Load-bearing semantics** — paging vs totals, filtering, refusal/errors, merge/upsert rules, aliases, migrations, provenance, and consent state must be represented when they affect observable behavior.
7. **Vocabulary changes** — distinguish a canonical rename from a compatibility alias; never infer drift from a filename alone.
8. **Recent commits** — read commit intent when a change altered an invariant without changing the package name.

When code and an old rispec disagree about **what currently exists**, current shipped behavior is the evidence baseline and the rispec should be revised. When they disagree about **what ought to exist**, preserve the desired outcome as desired state and state what the implementation does today as current reality, instead of rewriting aspiration into false present tense.

## Parity Baseline — 2026-08-19

The current baseline repair establishes these boundaries:

- root suite and workspace line: `0.6.3`;
- MCP line: `4.6.3`;
- root topology: 27 ordered workspaces plus the root app;
- `ontology-core`: closed `NodeType` (six values at this 2026-08-19 baseline; eight since `circle` 0.14.0 and `agent` 0.17.0), governed kinship edges, relation authorization context, consent state, narrative provenance/telescoping, epistemic/axiological dimensions, and additive production/infra/academic kinds;
- `storage-provider`: canonical JSONL + Neon contract; Redis is a named but unimplemented canonical backend;
- `data-store`: Redis-specific package, not the owner of JSONL/provider parity;
- `capture-registry`: capture vocabulary is canonical; `/api/recordings` is a deprecated compatibility alias, not evidence that capture naming is stale.

Use `rise-alignment-review.md` as the dated parity ledger for what has and has not been revalidated.
