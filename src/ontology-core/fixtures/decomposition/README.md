# One prompt, in the forms of our prototypes

Example records for `@medicine-wheel/ontology-core/decomposition-forms` (jgwill/medicine-wheel#221).
The prompt and every answer are invented. Nothing comes from a person's prompt.

Each record was written on 2027-01-01 by the code of the prototype it is an example of:

| file | written by |
|---|---|
| `miaco.json` | mia-co 0.23.0: `normalizeResult`, `attachSourceSpans`, `saveDecomposition`, then one run of `applySettlement` and one of `applyMemoryResolution`. It is the child of another decomposition |
| `miaco-meta.json` | the `meta.json` that `saveDecomposition` wrote beside it. The account, the machine and the commit are invented |
| `factory.json` | `normalizeDecomposition` of `@miadi/pde-core` 0.1.1, on `miaco.json` |
| `episode.json` | `readEpisodePdeFolder` of `@miadi/inquiry-weave` 0.22.12, on a folder holding `miaco.json` |
| `episode-entry.json` | `toEpisodePdeEntry` of `@miadi/episodic-memory-schema` 0.22.0 |
| `site.json` | put together as the site's two storage routes do, with its own `parsePDENamespace` and `resultToMarkdown`. The site itself was not run |

The engine's answer is written by hand, and it is the same one for `site.json` and `miaco.json`.
The wheel's own example is `@medicine-wheel/prompt-decomposition/fixtures/wheel.json`, where its
program reads the same prompt by itself.

The package ships these files: `@medicine-wheel/ontology-core/fixtures/decomposition/<file>`.
