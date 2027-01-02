/**
 * The forms of a decomposition, each as it was made (jgwill/medicine-wheel#221).
 *
 * A decomposition is a prompt read into intents, the four directions, actions and
 * ambiguities. We made five prototypes that write one, and each writes its own form. This
 * module holds four of them as schemas and says where the fifth, the wheel's own, is held.
 *
 * - No form is the default, and none is changed to fit another.
 * - Every object keeps the keys it does not know, so a record a newer writer made parses
 *   to itself.
 * - Nothing here imports the package that made a form. Each form names its source, and the
 *   source stays free to change.
 */
import { z } from 'zod';
import type { DirectionVocabularyId } from './direction-vocabularies';

/** An object schema that keeps the keys it does not name. */
const open = <S extends z.ZodRawShape>(shape: S) => z.object(shape).passthrough();

/** A schema's type with its named keys only. */
export type Known<T> = T extends (infer U)[]
  ? Known<U>[]
  : T extends object
    ? { [K in keyof T as string extends K ? never : K]: Known<T[K]> }
    : T;

// ---------------------------------------------------------------------------
// Words several forms share, because they came from the same prompt decomposer
// ---------------------------------------------------------------------------

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const uuid = z.string().regex(new RegExp(`^${UUID}$`));
const direction = z.enum(['east', 'south', 'west', 'north']);
const urgency = z.enum(['immediate', 'session', 'persistent']);
const strings = z.array(z.string());

const context = open({ files_needed: strings, tools_required: strings, assumptions: strings });
const outputs = open({ artifacts: strings, updates: strings, communications: strings });
const byDirection = <T extends z.ZodTypeAny>(item: T) =>
  open({ east: z.array(item), south: z.array(item), west: z.array(item), north: z.array(item) });

// ---------------------------------------------------------------------------
// The site (Etuaptmumk)
// ---------------------------------------------------------------------------

export const SiteDecompositionResultSchema = open({
  primary: open({ action: z.string(), target: z.string(), urgency, confidence: z.number() }),
  secondary: z.array(open({
    action: z.string(), target: z.string(), implicit: z.boolean(), dependency: z.string().nullable(), confidence: z.number(),
  })),
  context,
  outputs,
  directions: byDirection(open({ text: z.string(), confidence: z.number(), implicit: z.boolean() })),
  actionStack: z.array(open({ text: z.string(), direction, dependency: z.string().nullable() })),
  ambiguities: z.array(open({ text: z.string(), suggestion: z.string() })),
  /** The site writes the numbers of the finished actions here too, beside the record's own. */
  completedActions: z.array(z.number().int().nonnegative()).optional(),
});

/** A saved decomposition, as the site gives it back to the person who saved it. */
export const SiteDecompositionSchema = open({
  meta: open({
    /** The date in 12 digits (or 10, which the site also reads), then a uuid. */
    namespace: z.string().regex(new RegExp(`^(\\d{10}|\\d{12})--${UUID}$`)),
    title: z.string(),
    createdAt: z.string(),
    updatedAt: z.string(),
    promptSnippet: z.string(),
    primaryAction: z.string(),
    primaryTarget: z.string(),
    /** How many actions are finished. The record's own `completedActions` says which. */
    completedActions: z.number(),
    totalActions: z.number(),
  }),
  prompt: z.string(),
  result: SiteDecompositionResultSchema,
  /** The places in `actionStack` of the actions a person marked as finished. */
  completedActions: z.array(z.number().int().nonnegative()),
  markdown: z.string(),
});
export type SiteDecomposition = Known<z.infer<typeof SiteDecompositionSchema>>;

// ---------------------------------------------------------------------------
// The settle pass: written by mia-co, read by the factory
// ---------------------------------------------------------------------------

const settlement = open({
  runs: strings,
  settled_at: z.string(),
  counts: open({ settled: z.number(), author: z.number(), open: z.number() }),
  items: z.array(open({
    ref: z.string(),
    section: z.enum(['ambiguity', 'action']),
    text: z.string(),
    /** settled: evidence answers it. author: only a person can. open: neither. */
    status: z.enum(['settled', 'author', 'open']),
    answer: z.string().optional(),
    question: z.string().optional(),
    evidence: strings,
  })),
});

// ---------------------------------------------------------------------------
// The factory (@miadi/pde-core)
// ---------------------------------------------------------------------------

/** A decomposition as the factory reads it for a person. Almost everything around the result is optional. */
export const FactoryDecompositionSchema = open({
  id: z.string(),
  timestamp: z.string().optional(),
  engine: z.string().optional(),
  model: z.string().optional(),
  prompt: z.string().optional(),
  result: open({
    /** Any word: the factory reads what every writer wrote. */
    primary: open({ action: z.string(), target: z.string(), urgency: z.string(), confidence: z.number() }),
    secondary: z.array(open({
      action: z.string(), target: z.string(), implicit: z.boolean(), dependency: z.string().nullable(), confidence: z.number(),
    })),
    context,
    outputs,
    directions: byDirection(open({ text: z.string(), confidence: z.number(), implicit: z.boolean() })),
    actionStack: z.array(open({
      text: z.string(), direction, dependency: z.string().nullable(), completed: z.boolean().optional(), evidence: strings.optional(),
    })),
    ambiguities: z.array(open({
      text: z.string(), suggestion: z.string(), owner: z.literal('author').optional(), question: z.string().optional(),
    })),
  }),
  parent_pde_id: z.string().optional(),
  child_kind: z.string().optional(),
  folder_name: z.string().optional(),
  settlement: settlement.optional(),
  /** Read through as it is. The factory does not say what it holds. */
  memory: z.unknown().optional(),
});
export type FactoryDecomposition = Known<z.infer<typeof FactoryDecompositionSchema>>;

// ---------------------------------------------------------------------------
// The episode (a .pde/ folder as an episode reads it)
// ---------------------------------------------------------------------------

/**
 * A decomposition an episode holds in its own `.pde/` folder. It says where the
 * decomposition is and what it is about. The decomposition itself stays in the folder, in
 * the file `pde-<uuid>.json`, which has mia-co's form.
 */
export const EpisodeDecompositionSchema = open({
  uuid,
  /** The folder's date, YYMMDDHHmm. */
  stamp: z.string().regex(/^\d{10}$/),
  /** The folder, from the episode's own folder. A child is inside its parent's. */
  path: z.string(),
  parent: uuid.optional(),
  title: z.string().optional(),
  engine: z.string().optional(),
  model: z.string().optional(),
  /** When the decomposition was made. */
  made: z.string().optional(),
});
export type EpisodeDecomposition = Known<z.infer<typeof EpisodeDecompositionSchema>>;

/** One line of the `pdes:` list in `episode.yaml`: a decomposition kept elsewhere, or one the episode says more about. */
export const EpisodeDecompositionEntrySchema = open({
  uuid,
  title: z.string().optional(),
  repo: z.string().optional(),
  path: z.string().optional(),
  commit: z.string().optional(),
  engine: z.string().optional(),
  model: z.string().optional(),
  session: z.string().optional(),
  issue: z.string().optional(),
  /** What the episode does with it. `is-decomposed-in` when nobody said. */
  relation: z.string().optional(),
  /** When it entered the episode. */
  added: z.string().optional(),
});
export type EpisodeDecompositionEntry = Known<z.infer<typeof EpisodeDecompositionEntrySchema>>;

// ---------------------------------------------------------------------------
// mia-co
// ---------------------------------------------------------------------------

/** The engines mia-co 0.23.0 names. A record that came from elsewhere may name none of them. */
export const MIACO_ENGINES = ['gemini', 'claude', 'copilot', 'codex', 'pi', 'pva', 'hermes', 'ollama', 'opencode'] as const;
export const MIACO_CHILD_KINDS = [
  'milestone', 'issue', 'sub-task', 'follow-up', 'refinement', 'sibling', 'screenwalk-review', 'point', 'lane',
] as const;

const confidence = z.number().min(0).max(1);

/** The words of the prompt a part comes from. mia-co looks each quote up and says whether it is there. */
const source = z.union([
  open({
    quote: z.string(), verified: z.literal(true),
    start: z.number(), end: z.number(), byte_start: z.number(), byte_end: z.number(), line: z.number(),
  }),
  open({ quote: z.string(), verified: z.literal(false) }),
]);

const fallback = open({
  reason: z.string(),
  from_engine: z.string(),
  to_engine: z.string(),
  attempts: z.array(open({ engine: z.string(), model: z.string().optional(), ok: z.boolean(), error: z.string().optional() })),
  triggered_at: z.string(),
});

const memorySection = z.enum(['ambiguity', 'action', 'output', 'still_open', 'assumption', 'implicit']);

const memory = open({
  resolution: z.string(),
  resolution_generated_at: z.string(),
  routing: z.string().optional(),
  routed_at: z.string().optional(),
  settlement: z.string().optional(),
  settled_at: z.string().optional(),
  applied_at: z.string(),
  scope: open({
    ceremonies: strings.optional(), subject_id: strings.optional(), circle_id: strings.optional(),
    episode_path: strings.optional(), participant: z.string().optional(), exclude_ceremonies: strings.optional(),
  }),
  counts: open({ settled: z.number(), to_confirm: z.number(), open: z.number() }),
  /** What the decomposition took for granted and a source contradicted. */
  premise_changes: z.array(open({
    ref: z.string(), section: z.enum(['assumption', 'implicit']), was: z.string(), now: z.string().nullable(), evidence: strings,
  })).optional(),
  items: z.array(open({
    ref: z.string(), section: memorySection, text: z.string(), status: z.enum(['settled', 'to_confirm', 'open']),
    answer: z.string().optional(), sources: strings, routed_to: z.string().optional(),
    verdict: z.enum(['holds', 'contradicted']).optional(), correction: z.string().optional(), note: z.string().optional(),
  })),
});

/** `pde-<uuid>.json`, the record mia-co writes. */
export const MiacoDecompositionSchema = open({
  id: uuid,
  timestamp: z.string(),
  engine: z.string(),
  model: z.string().optional(),
  prompt: z.string(),
  result: open({
    primary: open({ action: z.string(), target: z.string(), urgency, confidence, source: source.optional() }),
    secondary: z.array(open({
      action: z.string(), target: z.string(), implicit: z.boolean(), dependency: z.string().nullable(), confidence,
      /** A source in the wheel's memory, or in the files, contradicted this intention that was only guessed. */
      refuted: z.boolean().optional(),
      source: source.optional(),
    })),
    context,
    outputs,
    directions: byDirection(open({ text: z.string(), confidence, implicit: z.boolean() })),
    actionStack: z.array(open({
      text: z.string(), direction, dependency: z.string().nullable(), completed: z.boolean().optional(),
      evidence: strings.optional(), source: source.optional(),
    })),
    ambiguities: z.array(open({
      text: z.string(), suggestion: z.string(), owner: z.literal('author').optional(), question: z.string().optional(),
    })),
  }),
  options: open({ extractImplicit: z.boolean(), mapDependencies: z.boolean() }),
  markdownPath: z.string().optional(),
  parent_pde_id: z.string().optional(),
  folder_name: z.string().optional(),
  /** The folder's whole path on the machine that made it. */
  pde_dir: z.string().optional(),
  child_kind: z.enum(MIACO_CHILD_KINDS).optional(),
  fallback: fallback.optional(),
  memory: memory.optional(),
  settlement: settlement.optional(),
  source_spans: open({
    items: z.number(), cited: z.number(), verified: z.number(), unverified: z.number(), uncited: z.number(),
  }).optional(),
});
export type MiacoDecomposition = Known<z.infer<typeof MiacoDecompositionSchema>>;

/** `meta.json`, which mia-co writes beside the record: where it was made, by which session, and its children. */
export const MiacoTreeMetaSchema = open({
  schema_version: z.number(),
  root_pde_id: z.string(),
  parent_pde_id: z.string().optional(),
  parent_pde_dir: z.string().optional(),
  child_kind: z.enum(MIACO_CHILD_KINDS).optional(),
  children: z.array(open({ uuid: z.string(), kind: z.enum(MIACO_CHILD_KINDS), created_at: z.string() })).optional(),
  provenance: z.record(z.string(), z.unknown()).optional(),
  /** The account and the machine, and whether a person or an agent ran the command. It does not say who asked. */
  origin: open({
    user: z.string(),
    host: z.string(),
    platform: z.string(),
    miaco_version: z.string().optional(),
    container: open({ runtime: z.enum(['docker', 'podman', 'kubernetes', 'container']), id: z.string().optional(), image: z.string().optional() }).optional(),
    git: open({ commit: z.string(), branch: z.string().optional(), dirty: z.boolean() }).optional(),
    invoked_by: open({ kind: z.enum(['human', 'agent', 'unknown']), evidence: strings }).optional(),
  }).optional(),
  engine: z.string(),
  model: z.string().optional(),
  pi_provider: z.string().optional(),
  pi_thinking: z.string().optional(),
  pva_provider: z.string().optional(),
  pva_thinking: z.string().optional(),
  hermes_provider: z.string().optional(),
  add_dirs: strings.optional(),
  memory_within: strings.optional(),
  fallback: fallback.optional(),
  session_id: z.string().optional(),
  session_id_source: z.enum(['engine', 'manual', 'inherited', 'unknown', 'pending_upstream']).optional(),
  session_not_inherited: open({
    reason: z.enum(['engine-differs', 'resume-failed']), parent_session_id: z.string(),
    parent_engine: z.string(), engine: z.string(), error: z.string().optional(),
  }).optional(),
  strategy: z.string().optional(),
  strategy_pass_count: z.number().optional(),
  strategy_merge_approach: z.string().optional(),
  strategy_warnings: strings.optional(),
  created_at: z.string(),
  updated_at: z.string(),
});
export type MiacoTreeMeta = Known<z.infer<typeof MiacoTreeMetaSchema>>;

// ---------------------------------------------------------------------------
// The five forms, and where each comes from
// ---------------------------------------------------------------------------

/** In alphabetical order. The order says nothing about the forms. */
export const DECOMPOSITION_FORM_IDS = ['episode', 'factory', 'miaco', 'site', 'wheel'] as const;
export type DecompositionFormId = (typeof DECOMPOSITION_FORM_IDS)[number];

export interface DecompositionForm {
  id: DecompositionFormId;
  name: string;
  /** What this form is for, in one sentence. */
  purpose: string;
  /** Where it was read. */
  source: {
    repository: string;
    files: readonly string[];
    /** The published package and its version, when there is one. */
    package?: string;
    /** The last commit that changed those files when they were read. */
    commit: string;
    read: string;
  };
  /** The module and the name its schema is exported under. */
  schema: { from: string; name: string };
  /** The places this form has and the four others do not. */
  only: readonly string[];
  /** Places its program fills with the same words or value, whatever the prompt says. */
  fixed: readonly string[];
  /** The description of the four directions its program sorts by. No record says it. */
  directions: DirectionVocabularyId;
}

const HERE = '@medicine-wheel/ontology-core/decomposition-forms';

export const DECOMPOSITION_FORMS: Readonly<Record<DecompositionFormId, DecompositionForm>> = {
  episode: {
    id: 'episode',
    name: 'The episode',
    purpose: 'Says that an episode holds a decomposition, and where.',
    source: {
      repository: 'jgwill/Miadi',
      files: ['packages/inquiry-weave/src/pde.ts', 'packages/episodic-memory-schema/src/episode-pde.ts'],
      package: '@miadi/inquiry-weave@0.22.12, @miadi/episodic-memory-schema@0.22.0',
      commit: '367a3173',
      read: '2027-01-01',
    },
    schema: { from: HERE, name: 'EpisodeDecompositionSchema' },
    only: [
      'path: the place of the folder inside the episode',
      'relation, issue, commit and added, in the `pdes:` list: what the episode does with the decomposition, and since when',
    ],
    fixed: ['relation: `is-decomposed-in` when nobody said another'],
    directions: 'decomposition',
  },
  factory: {
    id: 'factory',
    name: 'The factory',
    purpose: 'Reads a decomposition from any version of mia-co so that a page can show it to a person.',
    source: {
      repository: 'jgwill/Miadi',
      files: ['packages/pde-core/src/index.ts'],
      package: '@miadi/pde-core@0.1.1',
      commit: '728568a3',
      read: '2027-01-01',
    },
    schema: { from: HERE, name: 'FactoryDecompositionSchema' },
    only: ['a record with no date, no prompt and no engine is still a record'],
    fixed: [],
    directions: 'decomposition',
  },
  miaco: {
    id: 'miaco',
    name: 'mia-co',
    purpose: 'Keeps a decomposition made in a terminal with everything needed to continue it, check it and settle it.',
    source: {
      repository: 'jgwill/mia-code',
      files: [
        'miaco/src/decompose.ts', 'miaco/src/settle.ts', 'miaco/src/source-spans.ts',
        'miaco/src/pde-metadata.ts', 'miaco/src/pde-origin.ts', 'miaco/src/commands/memory.ts',
      ],
      package: 'mia-co@0.23.0',
      commit: 'f8dddf4',
      read: '2027-01-01',
    },
    schema: { from: HERE, name: 'MiacoDecompositionSchema' },
    only: [
      'source and source_spans: the words of the prompt each part comes from, looked up and checked',
      'refuted: a guessed intention that a source contradicted',
      'options: whether guessed intentions and dependencies were asked for',
      'fallback: the engine that failed before this one answered',
      'meta.json: the account, the machine, the session, the children, and whether a person or an agent ran the command',
    ],
    fixed: [],
    directions: 'decomposition',
  },
  site: {
    id: 'site',
    name: 'The site, Etuaptmumk',
    purpose: 'Keeps a decomposition a person made on the web, under that person\'s own sign-in.',
    source: {
      repository: 'miadisabelle/Etuaptmumk-RSM',
      files: ['lib/pde/types.ts', 'app/api/pde/storage/route.ts', 'app/api/pde/storage/[namespace]/route.ts'],
      commit: 'c061304',
      read: '2027-01-01',
    },
    schema: { from: HERE, name: 'SiteDecompositionSchema' },
    only: [
      'title: a name the person can give',
      'updatedAt: when the person last changed it',
      'markdown: the page to read, kept with the record',
    ],
    fixed: [],
    directions: 'decomposition',
  },
  wheel: {
    id: 'wheel',
    name: 'The medicine wheel\'s own',
    purpose: 'Reads a prompt as relations: what each part owes, and whether ceremony comes first.',
    source: {
      repository: 'jgwill/medicine-wheel',
      files: ['src/prompt-decomposition/src/types.ts', 'src/prompt-decomposition/src/decomposer.ts'],
      package: '@medicine-wheel/prompt-decomposition@0.37.0',
      commit: 'b277af6',
      read: '2027-01-01',
    },
    schema: { from: '@medicine-wheel/prompt-decomposition/forms', name: 'WheelDecompositionSchema' },
    only: [
      'obligations, on each direction and each intention',
      'ceremonyRequired and ceremonyGuidance: whether ceremony comes first, and how to open it',
      'epistemicSource: the kind of knowing an action comes from (land, dream, code or vision)',
      'wilsonAlignment: respect, reciprocity and responsibility, as one number',
      'balance, leadDirection and neglectedDirections: how the directions stand beside each other',
      'narrativeBeats: each action as a moment of a story',
      'a direction for each intention, and the Ojibwe name, the season and the act of each direction',
    ],
    fixed: [
      'obligations: one sentence for each direction, the same for every prompt',
      'ceremonyGuidance: the opening practice and the protocol are the same for every prompt',
      'wilsonAlignment: 0.5 until a graph of relations is given to the enricher',
      'epistemicSource and epistemicWeight: never written by the program',
      'toolsRequired: always empty',
    ],
    directions: 'decomposition',
  },
};
