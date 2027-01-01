---
title: "Five Forms of a Decomposition"
description: "What our five prototypes write when they take a prompt apart, how to read one of their records, how to translate it to another form, and what it loses on the way."
---

A decomposition takes a prompt apart: what is asked, what was only implied, what the four directions show in it, what to do and in which order, and what is unclear. We made five prototypes that write one, each for a different moment, so there are five forms. The medicine wheel holds each one as it was made. None is the default.

## The five, and where each schema is

| form | made for | schema | package |
|---|---|---|---|
| the site, Etuaptmumk | a person who decomposes a prompt on the web and keeps it | `SiteDecompositionSchema` | `@medicine-wheel/ontology-core/decomposition-forms` |
| the factory, `@miadi/pde-core` | showing a decomposition, whatever version wrote it | `FactoryDecompositionSchema` | the same |
| the episode | a story that says it holds a decomposition, and where | `EpisodeDecompositionSchema` | the same |
| `mia-co` | making one in a terminal, checking it and settling it | `MiacoDecompositionSchema` | the same |
| the wheel | reading a prompt as relations, with what each part owes | `WheelDecompositionSchema` | `@medicine-wheel/prompt-decomposition/forms` |

`DECOMPOSITION_FORMS`, in the first package, says for each form where it was read, what only it holds, and which of its places are always filled with the same words.

## Read a record, and translate it

This reads the example of `mia-co` and gives it in the wheel's form.

```ts
import saved from '@medicine-wheel/ontology-core/fixtures/decomposition/miaco.json' with { type: 'json' };
import { MiacoDecompositionSchema } from '@medicine-wheel/ontology-core/decomposition-forms';
import { miacoToWheel } from '@medicine-wheel/prompt-decomposition/forms';

const decomposition = MiacoDecompositionSchema.parse(saved);
const { record, lost, changed, filled } = miacoToWheel(decomposition);

for (const l of lost) if (!l.copy) console.log(l.path, '-', l.why);
// result.secondary[3].refuted - This form cannot say that a guessed intention was contradicted. Here it reads as if it still stood.
// … and 23 more lines
```

- `record` is the decomposition in the other form.
- `lost` is what the other form has no place for, with its value. `copy` marks what the record says elsewhere.
- `changed` is what is carried under another shape or another word.
- `filled` is what the other form requires and the record does not say. Read it before you trust a value: an empty list of obligations there means that the record does not say what is owed, not that nothing is.

The functions are named `<from>To<To>`, for every pair. From an episode, give its reading and the file of its folder: `episodeToSite(reading, file)`. A translation throws `TranslationRefused` when the record has no prompt, no date or no uuid and the other form requires it. You can give what is missing: `factoryToSite(record, { prompt })`.

## What each translation loses

| from | what stays behind |
|---|---|
| the site | the title the person gave, and the date of the last change |
| the factory | toward the site and the wheel: what made it, the decomposition it comes from, and the answers that were found |
| the episode | the place of the folder, then what `mia-co` loses, because the file of the folder has that form |
| `mia-co` | the words of the prompt each part comes from, and the mark on a contradicted intention. Toward the site and the wheel: also what the factory loses |
| the wheel | obligations, ceremony, the kind of knowing, and the story |
| any form, to the episode | everything but the place, the title and what made it. The rest has to be in the file of the folder |
| any other form, to the wheel | what comes first, when it is said in words that name no other part |

`TRANSLATION_LOSSES['miaco>site']`, and `WHEEL_TRANSLATION_LOSSES['miaco>wheel']` for the wheel's, give the exact list before you translate. The whole table is in [the specification](../../../rispecs/decomposition-forms.spec.md).

## When we continue

These are open. Nothing is built for them.

1. **Take back a guessed intention, with the person's own words.** A person who says "I did not mean that" has no place for it today, in any of the five forms.
2. **Who asked, and for whom.**
3. **Who may read it, and how it is withdrawn.**
4. **What a person owes, in their own words**, told apart from a sentence a program wrote.
5. **Which description of the four directions** sorted the words.
6. **Which version of its form** a record follows.
7. **The command line `miaco`**, which makes the decompositions of `mia-co`, has no relation with these forms yet. It reads the wheel's memory, and that is all. It could give a saved decomposition in the form a person names and show what is lost before writing it. Its tests could also read one of its own records with the schema the wheel holds, so that a change in its form is seen on the day it is made. `mia-co` would depend on the wheel's packages, and never the reverse.

The first six are explained at the end of [the specification](../../../rispecs/decomposition-forms.spec.md).
