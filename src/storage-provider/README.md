# @medicine-wheel/storage-provider

Abstract storage layer for Medicine Wheel data with JSONL and Neon backends, plus a future Redis path.

> [!WARNING]
> **Experimental alpha.** Part of the Medicine Wheel Developer Suite, which is
> under active development. APIs change between patch versions and all packages
> move in lockstep — pin exact versions. See
> [ALPHA.md](https://github.com/jgwill/medicine-wheel/blob/main/ALPHA.md).

## Install

```bash
npm install @medicine-wheel/storage-provider
```

## Usage

```ts
import { createProvider } from '@medicine-wheel/storage-provider';

const store = await createProvider();
```

## Participations (0.28.0)

Each provider stores a session's participations in ceremonies (ontology-core's
`Participation`), append-only: the jsonl provider in `participations.jsonl`,
the neon provider in a `participations` table it creates on first use. A
participation is never rewritten. A move is a new record with `origin: 'moved'`
and `moved_from`.

```ts
import { createProvider, participationStore } from '@medicine-wheel/storage-provider';

const participations = participationStore(await createProvider());
const p = await participations.append({ ceremony_id, session: { session_id }, speaks_as, role: 'worker', origin: 'named', state: 'Working', joined_at });
p.id;                                            // '<ceremony_id>/p1'
await participations.list({ ceremony_id });      // the sessions of a ceremony
await participations.list({ session_id });       // the ceremonies of a session
```

The methods are optional on `StorageProvider`, so a provider written elsewhere
keeps compiling. `participationStore()` throws `ParticipationsUnavailableError`
naming the provider and the reason when it has none, and an id already stored
throws `ParticipationExistsError`.

## Corrections (#200)

A correction repairs a record beside it (ontology-core's `Correction`): the
jsonl provider keeps them in `corrections.jsonl`, the neon provider in a
`corrections` table it creates on first use. Both are append-only. A
correction is numbered per record, `<kind>:<target_id>/c<n>`.

`participationStore()` folds a participation's corrections over it on every
read: `get(id)` and `list(filters)` return the corrected record with
`correction: { count, last_at, last_by, retracted }`, `list` leaves retracted
participations out unless `{ include_retracted: true }`, and `stored(id)` returns
the line as written. The rules (who may correct what) are in ontology-core; the
wheel's door applies them (`POST /api/corrections`, rispecs/record-corrections.spec.md).

```ts
import { correctionStore } from '@medicine-wheel/storage-provider';

const corrections = correctionStore(await createProvider());
await corrections.list({ kind: 'participation', target_id: 'cer/p1' });  // oldest first
```

**On Postgres, a ceremony's `work_kind` needs `scripts/006-ceremonies-work-kind.sql`.**
Until it has run, a ceremony that names a kind of work is refused with that
instruction and nothing is written. A ceremony that names none is written as before.

## Marks (#218)

What a person or an agent said about a place on the wheel (ontology-core's `Mark`), kept as
append-only entries: `marks.jsonl`, or a `mark_entries` table the neon provider creates on
first use. `markStore()` folds a mark's entries into its thread on every read
(`rispecs/wheel-marks.spec.md`).

```ts
import { createProvider, markStore } from '@medicine-wheel/storage-provider';

const marks = markStore(await createProvider());
const mark = await marks.write({ act: 'mark', author, text: 'Why here?', kind: 'question', elements: ['being:x'] });
await marks.write({ act: 'reply', mark_id: mark.id, author: agent, text: 'It began there.' });
await marks.list();                               // the threads, oldest first
```

## Before you upgrade a store to the version that brings governed edges

An edge may name a governed kinship type (`kinship_type`) and keep the context that bounds it. Such an edge is identified by its two nodes and that name, so one pair of nodes can hold several of them. Two things follow for whoever runs a wheel. The reasons are in `rispecs/agent-kinship.spec.md`.

**On Postgres, run `scripts/005-edges-kinship.sql` before you start the upgraded wheel.** The provider reads and writes a `kinship_type` column and the edge key `(from_id, to_id, kinship_type)`. `connect()` creates some tables when they are missing and never creates or alters `nodes`, `edges` or `ceremonies`. Until the script has run on an existing database, every edge operation fails. Stop the wheel, run the script, start the upgraded wheel. A database created from the current `scripts/001-create-medicine-wheel-tables.sql` needs nothing more. Neither the script nor the Postgres code of this change was run against a database by its author: try both on a copy first.

**Once a store holds a governed edge, earlier code must not write to it, and going back takes a step first.** Code from before this change knows one edge per ordered pair. Its write on a pair removes the governed edges of that pair, and an earlier MCP server opened on the store's files reads one edge of a pair and drops the others on its next write. So upgrade every process that opens the files before the first governed edge is written. An earlier MCP server that reaches the wheel over HTTP is safe. To go back to earlier code: with the current wheel still running, read every edge that has a `kinship_type` (`GET /api/edges?limit=all`), keep that list outside the store, and release each one (`DELETE /api/edges?from=&to=&kinship_type=`). A store with no governed edge is read and written by earlier code as before.

A governed edge keeps the date it was first written through every write.

