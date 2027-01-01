# The forms of a decomposition

Draft, 2027-01-01, for Guillaume to read before it enters the wheel (jgwill/medicine-wheel#221).

## In plain words

A decomposition takes a prompt apart: what is asked, what was only implied, what the four directions show in it, what to do and in which order, and what is unclear.

We made five prototypes that write one. Each was made for a different moment, and each writes its own form:

- **The site, Etuaptmumk**: a person decomposes a prompt on the web and keeps it under their own sign-in.
- **The factory**: a page shows a decomposition to a person, whatever version wrote it.
- **The episode**: a story says that it holds a decomposition, and where.
- **mia-co**: an agent or a person in a terminal makes one, continues it, checks it and settles it.
- **The medicine wheel**: a prompt is read as relations, with what each part owes and whether ceremony comes first.

**Why five forms are kept.** The wheel holds the form of each one as it was made. This is a way to respect what was made. No form is the default, none is called old or wrong, and none is changed to fit another.

**How a record goes from one to another.** By a translation. It gives the record in the other form and says what it left behind, what it changed, and what it had to fill because the other form requires it. Nothing is dropped without being named.

## Desired outcome

1. A person or an agent can read what each form holds, and where it comes from, in one place.
2. A record goes from any form to any other, and the one who moves it sees what is lost before they move it and after.
3. Each prototype stays free to change its own form.

Today the five forms are written in three other repositories and in this one. `@medicine-wheel/ontology-core` names the directions they sort by and holds none of them. Moving a record by hand loses parts of it without saying so.

## What each form holds that the others do not

| form | what only it holds |
|---|---|
| site | a title the person gives, the date of the last change, and the page to read, kept with the record |
| factory | almost nothing is required: a record with no date, no prompt and no engine is still a record |
| episode | the place of the folder in the episode. In the list `pdes:` of `episode.yaml`: what the episode does with the decomposition, the issue that follows it, the commit, and since when |
| mia-co | the words of the prompt each part comes from, looked up and checked. A guessed intention that a source contradicted. What was asked of the engine. Beside the record, in `meta.json`: the account, the machine, the session, the children, and whether a person or an agent ran the command |
| wheel | obligations, whether ceremony comes first and how to open it, the kind of knowing an action comes from, respect, reciprocity and responsibility as one number, the balance of the directions, and each action as a moment of a story |

Some places are shared by two forms or three. The factory and mia-co both hold the answers found for a question, what they rest on, the questions only a person can answer, and the decomposition another one comes from.

### Places that exist and are filled with the same words

A place in a form does not say that someone thought about it. In the wheel's own form, read in its program:

- **Obligations**: one sentence for each direction, the same for every prompt. In the east it is always "Clarify vision and intention".
- **Ceremony guidance**: the opening practice and the protocol are the same for every prompt. Only the list of directions that hold few insights changes.
- **Respect, reciprocity and responsibility**: 0.5, until a graph of relations is given to the enricher.
- **The kind of knowing**: the place exists, and the program never writes in it.
- **The tools needed**: always an empty list.

In the episode's form, the relation is `is-decomposed-in` when nobody said another.

In all the forms that carry a number for confidence, the tool gives that number to itself.

## From one form to another

Five forms make twenty pairs, and there is one translation for each. None passes through a form in the middle, because that form would become the default.

A translation answers with the record and three lists:

| list | what is in it |
|---|---|
| `lost` | what the other form has no place for, with its value and why. `copy` marks what the record says elsewhere |
| `changed` | what is carried under another shape or another word |
| `filled` | what the other form requires and this record does not say, with why this value |

What was not read is reported, so a key that no form names is reported too, with its value. A caller can keep the three lists beside the new record.

A translation refuses a record when no honest value would make it fit: no prompt or no date where the other form requires one, or a name that holds no uuid. The caller can give what is missing.

### What is lost

| from ↓ to → | site | factory | mia-co | episode | wheel |
|---|---|---|---|---|---|
| **site** | | the site's own | the site's own | the site's own, the file | the site's own, loose words |
| **factory** | the engine, the family, the settling | | a kind of child mia-co does not name | the file | the engine, the family, the settling, loose words |
| **mia-co** | the checking, the engine, the family, the settling | the checking | | the file | the checking, the engine, the family, the settling, loose words |
| **episode**, with its file | the place, then as mia-co | the place, then as mia-co | the place | | the place, then as mia-co |
| **wheel** | the relations | the relations | the relations | the relations, the file | |

What each name covers. A path without its beginning is inside `result`.

- **The site's own**: `meta.title`, `meta.updatedAt`.
- **The engine**: `engine`, `model`.
- **The family**: `parent_pde_id` and `child_kind`, the decomposition this one comes from.
- **The settling**: `settlement`, `memory`, `actionStack[].evidence`, `ambiguities[].owner`, `ambiguities[].question`.
- **The checking**: `primary.source`, `secondary[].source`, `actionStack[].source`, `source_spans`, `secondary[].refuted`, `options`, `fallback`, and two paths that mean something on one machine only, `pde_dir` and `markdownPath`.
- **Loose words**: `secondary[].dependency` and `actionStack[].dependency`, when the words name no intention or no action of the record. The wheel names what comes first by its id. This is frequent. In the 78 records the chronicle's episodes hold, 933 of the 1109 actions that depend on something name an action of the record word for word. Among intentions it is 24 of 771: the others describe what comes first in a sentence of their own. A translation does not guess which intention a sentence means.
- **The place**: `path`, and `parent` where the other form has no family.
- **Names written another way**, in any pair: `folder_name` when it is not a date and the record's uuid, `parent_pde_id` when it is not a uuid, and the episode's `parent` when the file names another one. The table leaves them out: none of the 78 records has one.
- **The relations**: `directions.*.obligations`, `directions.*.ceremonyRecommended`, `secondary[].obligations`, `secondary[].direction`, `secondary[].wilsonAlignment`, `secondary[].id`, `actionStack[].id`, `actionStack[].confidence`, `actionStack[].implicit`, `actionStack[].epistemicSource`, `actionStack[].epistemicWeight`, `ceremonyRequired`, `ceremonyGuidance`, `wilsonAlignment`, `narrativeBeats`. Three more are counted from the directions and can be counted again: `balance`, `leadDirection`, `neglectedDirections`. Its `markdownPath` stays too, for the same reason as mia-co's.
- **The file**: the episode's form says where a decomposition is and not what it says. `prompt`, `primary.urgency`, `primary.confidence`, `secondary`, `context`, `outputs`, `directions`, `actionStack`, `completedActions`, `ambiguities` and the rest stay in the file of the folder, in mia-co's form. So a record enters an episode in two steps: to mia-co's form, which someone writes as a file, then to the episode's.

`meta.json` and the `pdes:` list have schemas here and no translation. They stay where they are.

**The loss to know first.** mia-co marks a guessed intention that a source contradicted (`refuted`). No other form has a place for that mark, so in the three others that hold intentions, this one reads as if it still stood.

### What is changed

- The name. The site puts the date and the uuid in one name, the wheel writes `mw-pde-` before the uuid, and the episode and mia-co want the uuid alone.
- Finished actions. The site keeps a list of numbers, and the others say it on each action.
- What comes first. The wheel names it by an id, and the others by its words.
- Urgency. The wheel has four words and the site and mia-co have three. `sprint` and `ongoing` become `persistent`, and `persistent` becomes `ongoing`. The factory takes any word.

### What is filled

- **Toward mia-co**: the engine becomes `unknown`, and the options become mia-co's default values. mia-co 0.23.0 reads `unknown` as its default engine, and says so, when it continues the decomposition.
- **Toward the site**: a title, which is the one the site writes when a person gives none, the date of the last change, and an empty page.
- **Toward the episode**: the place where the folder would be. No folder is written.
- **Toward the site and the wheel**: an action whose record does not say if it is finished reads as not finished.
- **Toward the wheel**: obligations, ceremony guidance and the story are left empty. Writing the program's own sentences there would say that someone had thought about them. The balance of the directions, and whether ceremony comes first, are counted as the wheel's program counts them. Each intention gets `north`, which is what that program writes for a word it does not know, and it says nothing about the intention.

## Where it lives

- `@medicine-wheel/ontology-core/decomposition-forms` holds the schemas of the site, the factory, the episode and mia-co, the twelve translations between them, and for each of the five forms its purpose, its source, what only it holds and what is always the same.
- **The wheel's own form stays in `@medicine-wheel/prompt-decomposition`**, unchanged. That package gains an entry, `/forms`, with its schema and its eight translations. `ontology-core` is built first and imports nothing from it, so a schema there would have been a copy. The build stops if the schema and the types of that form no longer say the same thing.
- No package of the wheel depends on a Miadi package. Each form names its source, and nothing checks by itself that the source has moved on. A new version of a form is read again and added here.
- Every object keeps the keys it does not know.

```typescript
import { DECOMPOSITION_FORMS, TRANSLATION_LOSSES, siteToMiaco } from '@medicine-wheel/ontology-core/decomposition-forms';
import { miacoToWheel } from '@medicine-wheel/prompt-decomposition/forms';

TRANSLATION_LOSSES['site>miaco'];                       // what can be lost, before
const { record, lost, changed, filled } = siteToMiaco(saved);
```

### Where each was read, on 2027-01-01

| form | repository | files | version | commit |
|---|---|---|---|---|
| site | miadisabelle/Etuaptmumk-RSM | `lib/pde/types.ts`, `app/api/pde/storage/` | none published | c061304 |
| factory | jgwill/Miadi | `packages/pde-core/src/index.ts` | `@miadi/pde-core` 0.1.1 | 728568a3 |
| episode | jgwill/Miadi | `packages/inquiry-weave/src/pde.ts`, `packages/episodic-memory-schema/src/episode-pde.ts` | 0.22.12 and 0.22.0 | 367a3173 |
| mia-co | jgwill/mia-code | `miaco/src/decompose.ts`, `settle.ts`, `source-spans.ts`, `pde-metadata.ts`, `pde-origin.ts`, `commands/memory.ts` | `mia-co` 0.23.0 | f8dddf4 |
| wheel | jgwill/medicine-wheel | `src/prompt-decomposition/src/types.ts`, `decomposer.ts` | 0.37.0 | b277af6 |

The commit is the last one that changed those files. One example of each form, from one invented prompt, is in `fixtures/decomposition/` of `ontology-core` and in `fixtures/` of `prompt-decomposition`.

The factory has one more form, the one its webhook receives (`lib/pde-types.ts` in jgwill/Miadi). It is the site's result with `completed` on each action, and it is not held here.

## Open: what a person could do and no form allows today

1. **Take back an intention that was only guessed, and keep their answer.** mia-co marks a guessed intention when the wheel's memory or a file contradicts it. Its settling asks about what is unclear and about actions, never about an intention. So a person who says "I did not mean that" has no place for it, nor for their words or the date. Among the 78 records the chronicle's episodes hold, one has a key `correction` that no form names.
2. **Say who asked, and for whom.** mia-co's `meta.json` names the account and says whether a person or an agent ran the command. The site knows who signed in, and does not write it in the record it gives back.
3. **Say who may read it, and withdraw it.** No form has a place for either.
4. **Say what they owe in their own words.** The wheel's form has the place. Nothing in it tells a sentence a person wrote from one the program wrote.
5. **Say which description of the four directions sorted their words.** The five programs sort by vision, analysis, validation and action. The wheel holds four other descriptions, and no record says which one was used.
6. **Know which version of a form a record follows.** Only mia-co's `meta.json` has a version number, and it is the version of that file.

These are left open on purpose. Each would change a form, and a form belongs to the prototype that made it.

## Related

- `docs/codedocs/guides/five-forms-of-a-decomposition.md`: the short page to start from, with what to do when this continues
- `rispecs/prompt-decomposition.spec.md`: the wheel's own decomposition
- `rispecs/ontology-core.spec.md` § Core Directions: the five descriptions of the directions (jgwill/medicine-wheel#113, jgwill/medicine-wheel#125)
- `@medicine-wheel/ontology-core/stc-contract`: the chart contract, the first form held this way (jgwill/medicine-wheel#199)
