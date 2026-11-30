/**
 * Zod schemas for capability rows and for the attribution every row carries.
 *
 * These exist for the boundary where a model's reading of a repository becomes
 * a row someone else will trust. The parse is where an over-long statement, a
 * row with no evidence, or an `affirmed` row that names no person gets caught.
 * Objects are strict: in a dataset written by models, an unknown key is far
 * more often a misspelling than a new field.
 */

import { z } from 'zod';
import { MetisHoldSchema } from '@medicine-wheel/infra';
import { checkStatement } from './statement';
import { STATEMENT_WORD_LIMIT } from './types';

export const StatementStatusSchema = z.enum(['clear', 'unclear', 'undefinable', 'needs-resolution']);

export const RevisionStateSchema = z.enum(['pending', 'revised', 'affirmed']);

/** ISO 8601 with a zone: '2026-10-18T21:56:00Z', or git's '2026-10-14T22:28:46-04:00'. */
export const TimestampSchema = z.string().datetime({ offset: true });

/** A statement of at least one word and at most {@link STATEMENT_WORD_LIMIT}. */
export const StatementSchema = z.string().superRefine((text, ctx) => {
  const { words, fits } = checkStatement(text);
  if (fits) return;
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    message:
      words === 0
        ? 'a statement needs at least one word'
        : `${words} words, the limit is ${STATEMENT_WORD_LIMIT}: record the row as needs-resolution without a statement and move to the next one`,
  });
});

/** The attribution fields, as a shape other row schemas spread into their own. */
export const attributionShape = {
  statedBy: z.string().min(1),
  statedAt: TimestampSchema,
  grounding: z.array(z.string().min(1)).min(1),
  revision: RevisionStateSchema,
  revisedBy: z.string().min(1).optional(),
  revisedAt: TimestampSchema.optional(),
};

/** A `revised` or `affirmed` row names who revised it and when. */
export function refineAttribution(
  row: { revision: string; revisedBy?: string; revisedAt?: string },
  ctx: z.RefinementCtx,
): void {
  if (row.revision === 'pending') return;
  if (!row.revisedBy) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['revisedBy'], message: `a ${row.revision} row names who revised it` });
  }
  if (!row.revisedAt) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['revisedAt'], message: `a ${row.revision} row says when it was revised` });
  }
}

/** A `clear` or `unclear` row carries its statement; the other two may not have one. */
export function refineStatementPresence(
  status: string,
  statement: string | undefined,
  field: string,
  ctx: z.RefinementCtx,
): void {
  if ((status === 'clear' || status === 'unclear') && !statement) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: [field], message: `a ${status} row carries its ${field}` });
  }
}

export const CapabilityNodeIdSchema = z
  .string()
  .regex(/^capability:[a-z0-9]+(?:-[a-z0-9]+)*$/, 'a capability id is capability:<kebab-case-slug>');

export const CapabilityStageSchema = z.enum(['specified', 'prototype', 'implementation', 'released', 'retired']);

/** What a capability achieves, at most {@link STATEMENT_WORD_LIMIT} words, and who said so. */
export const CapabilityAchievesSchema = z
  .object({
    statement: StatementSchema,
    statedBy: z.string().min(1),
    statedAt: TimestampSchema,
  })
  .strict();

/** Where a capability stands, who said so, when, and from at least one piece of evidence. */
export const CapabilityStageReadingSchema = z
  .object({
    stage: CapabilityStageSchema,
    statedBy: z.string().min(1),
    statedAt: TimestampSchema,
    grounding: z.array(z.string().min(1)).min(1),
  })
  .strict();

/** `rise://<owner>/<repo>/<path>[@<commit>]`, the reference grammar's specification address. */
export const RISE_ADDRESS = /^rise:\/\/[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*\/[^\s]+$/;

/** A specification: its `rise://` address, or an `https://` URL. */
export const SpecificationRefSchema = z
  .string()
  .refine((s) => RISE_ADDRESS.test(s) || /^https:\/\/[^\s]+$/.test(s), 'a specification is rise://<owner>/<repo>/<path> or an https:// URL');

// These addresses are stored in repository files and followed by readers.
// Match repository and path segments explicitly so dots inside names work
// without accepting a traversal, an absolute path or a URL fragment.
const REPOSITORY = '[A-Za-z0-9][A-Za-z0-9._-]{0,99}/(?![^/]*\\.git/)[A-Za-z0-9][A-Za-z0-9._-]{0,99}';
const SYSTEM_SEGMENT_START = '[A-Za-z0-9_~-]';
const SYSTEM_SEGMENT_REST = '[A-Za-z0-9._~-]';
const CAPABILITY_SEGMENT = '(?!\\.{1,2}(?:/|$))[A-Za-z0-9_@.~+-]{1,214}';

export const SystemRefSchema = z.string().max(1024).regex(
  // Match the RISE resolver's segment and revision limits. The file extension
  // occupies 11 of the filename's 128 characters.
  new RegExp(`^rise://(?!(?:[^/]+/)?[^/]*\\.\\.[^/]*/)${REPOSITORY}/(?:${SYSTEM_SEGMENT_START}${SYSTEM_SEGMENT_REST}{0,127}/){0,16}${SYSTEM_SEGMENT_START}${SYSTEM_SEGMENT_REST}{0,116}\\.sysdf\\.json(?:@[A-Za-z0-9._/-]{1,80})?$(?![\\s\\S])`),
  'a system is rise://<owner>/<repo>/<path>.sysdf.json with an optional @revision',
);

export const ComponentRefSchema = z.string().max(419).regex(
  new RegExp(`^miadi-capability://${REPOSITORY}/(?:skill|agent|command|hook|mcp-server)/(?:${CAPABILITY_SEGMENT}/)*${CAPABILITY_SEGMENT}$(?![\\s\\S])`),
  'a component is a miadi-capability:// address for a skill, agent, command, hook or MCP server',
);

export const PluginRefSchema = z.string().max(419).regex(
  new RegExp(`^miadi-capability://${REPOSITORY}/plugin/(?:${CAPABILITY_SEGMENT}/)*${CAPABILITY_SEGMENT}$(?![\\s\\S])`),
  'a plugin is a miadi-capability://<owner>/<repo>/plugin/<name> address',
);

/** The CLI that carries a command: `miadi-capability://<owner>/<repo>/cli/<name>`. */
export const CliRefSchema = z.string().max(419).regex(
  new RegExp(`^miadi-capability://${REPOSITORY}/cli/${CAPABILITY_SEGMENT}$(?![\\s\\S])`),
  'a CLI is a miadi-capability://<owner>/<repo>/cli/<name> address',
);

/** A command a CLI carries: `miadi-capability://<owner>/<repo>/command/<cli>/<command>`. */
export const CommandRefSchema = z.string().max(419).regex(
  new RegExp(`^miadi-capability://${REPOSITORY}/command/(?:${CAPABILITY_SEGMENT}/)+${CAPABILITY_SEGMENT}$(?![\\s\\S])`),
  'a command of a CLI is a miadi-capability://<owner>/<repo>/command/<cli>/<command> address',
);

export const CommandRefsSchema = z.array(CommandRefSchema).min(1)
  .refine((refs) => new Set(refs).size === refs.length, 'commands must be distinct');

/** Any capability's address: `miadi-capability://<owner>/<repo>/<kind>/<name>`, the name of one or more segments. */
export const CAPABILITY_ADDRESS = new RegExp(
  `^miadi-capability://${REPOSITORY}/[a-z][a-z0-9-]{0,39}/(?:${CAPABILITY_SEGMENT}/)*${CAPABILITY_SEGMENT}$(?![\\s\\S])`,
);

/** What reads a capability: another capability's address, or an `https://` URL. */
export const ConsumerRefSchema = z
  .string()
  .max(1024)
  .refine((s) => CAPABILITY_ADDRESS.test(s) || /^https:\/\/[^\s]+$/.test(s), 'a consumer is a miadi-capability:// address or an https:// URL');

/** One consumer of a capability, what it reads in at most {@link STATEMENT_WORD_LIMIT} words, and who said so. */
export const CapabilityConsumerSchema = z
  .object({
    consumer: ConsumerRefSchema,
    reads: StatementSchema.optional(),
    statedBy: z.string().min(1),
    statedAt: TimestampSchema,
  })
  .strict();

export const CapabilityConsumersSchema = z.array(CapabilityConsumerSchema).min(1).max(32)
  .refine((rows) => new Set(rows.map((r) => r.consumer)).size === rows.length, 'each consumer is named once');

export const SystemRefsSchema = z.array(SystemRefSchema).min(1).max(32)
  .refine((refs) => new Set(refs).size === refs.length, 'systems must be distinct');

export const ComponentRefsSchema = z.array(ComponentRefSchema).min(1)
  .refine((refs) => new Set(refs).size === refs.length, 'components must be distinct');

/** `owner/repo#n`, never a bare `#n`: a bare number links to the wrong repository wherever it is read. */
export const ISSUE_REF = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*#[1-9][0-9]*$/;

export const IssueRefSchema = z.string().regex(ISSUE_REF, 'an issue is owner/repo#n');

/**
 * Where work in progress is: a branch or a commit of a repository,
 * `owner/repo@<branch>`. With {@link ISSUE_REF} (an issue or a pull request),
 * the two forms that ground a capability still being built.
 */
export const BRANCH_REF = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*@[A-Za-z0-9][A-Za-z0-9._\/-]{0,199}$/;

/** True for what says where a capability is being built: `owner/repo#n` or `owner/repo@<branch>`. */
export function isWorkReference(text: string): boolean {
  return ISSUE_REF.test(text) || BRANCH_REF.test(text);
}

/** `miadi-chronicle:<n>` or `miadi-chronicle:<folder>`, `//` after the scheme accepted. */
export const EPISODE_REF = /^miadi-chronicle:(?:\/\/)?[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;

export const EpisodeRefSchema = z.string().regex(EPISODE_REF, 'an episode is miadi-chronicle://<n>');

/** Where people open it or services call it. */
export const HOSTING_URL = /^https?:\/\/[^\s]+$/;

/** Where a capability runs, who deploys it, where its code is written, how a change reaches it, and from what. */
export const CapabilityHostingSchema = z
  .object({
    urls: z.array(z.string().regex(HOSTING_URL, 'a hosting address is an http:// or https:// URL')).min(1).optional(),
    deployedBy: z.string().min(1),
    authoredIn: z.string().min(1).optional(),
    change: StatementSchema.optional(),
    statedBy: z.string().min(1),
    statedAt: TimestampSchema,
    grounding: z.array(z.string().min(1)).min(1),
  })
  .strict();

export const CapabilityFacetSchema = z
  .object({
    nodeId: CapabilityNodeIdSchema,
    name: z.string().min(1),
    statement: StatementSchema.optional(),
    status: StatementStatusSchema,
    providedBy: z.array(z.string().min(1)),
    metis: MetisHoldSchema.optional(),
    achieves: CapabilityAchievesSchema.optional(),
    stage: CapabilityStageReadingSchema.optional(),
    specifications: z.array(SpecificationRefSchema).min(1).optional(),
    issues: z.array(IssueRefSchema).min(1).optional(),
    hosting: CapabilityHostingSchema.optional(),
    episodes: z.array(EpisodeRefSchema).min(1).optional(),
    systems: SystemRefsSchema.optional(),
    components: ComponentRefsSchema.optional(),
    plugin: PluginRefSchema.optional(),
    cli: CliRefSchema.optional(),
    commands: CommandRefsSchema.optional(),
    consumers: CapabilityConsumersSchema.optional(),
    ...attributionShape,
  })
  .strict()
  .superRefine((row, ctx) => {
    refineAttribution(row, ctx);
    refineStatementPresence(row.status, row.statement, 'statement', ctx);
  });

// Named `Validated*` to match the convention infra and consent-lifecycle use.
export type ValidatedCapabilityFacet = z.infer<typeof CapabilityFacetSchema>;
