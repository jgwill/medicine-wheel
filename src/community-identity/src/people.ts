/**
 * A person is a seat-holder: a node on the wheel of type `human`, or of type
 * `agent` when software holds the seat (ontology revision 0.17.0,
 * jgwill/medicine-wheel#152), whose metadata says so. "Person" names the seat,
 * not what holds it: `being` says that, and the role says only what the seat
 * may do.
 *
 * The wheel had `human` nodes long before this package (participants in
 * ceremonies were written as `node:human:<ts>:<rand>`); what it could not do
 * was tell two of them apart or say what either may do. `metadata.kind =
 * 'person'` and `metadata.role` are the two facts this package adds. The
 * secret that proves a person is who they say (a token) never goes on the
 * wheel; see `credentials.ts`.
 */

import type { DirectionName, RelationalNode } from '@medicine-wheel/ontology-core';
import { z } from 'zod';
import { normalizeLanguageTag } from './language.js';
import { isRole, type Role } from './roles.js';

export const PERSON_KIND = 'person' as const;

export type PersonStatus = 'active' | 'deactivated';

/** What holds a seat: a human being, or an agent (software speaking in ceremony). */
export type Being = 'human' | 'agent';

/** Roles that only an AI account holds. An agent recorded as `human` before 0.17.0 is still recognised by them. */
export const AI_ROLES: readonly Role[] = ['companion_ai', 'integration_ai'];

export interface Person {
  /** The node id on the wheel. */
  id: string;
  name: string;
  role: Role;
  /** What holds the seat, read from the node type. */
  being: Being;
  /** A deactivated person keeps their node and history but cannot sign in. Default `active`. */
  status: PersonStatus;
  /** May this person issue their own tokens? An admin turns it on (STPB's `api_access_enabled`). Default off. */
  api_access: boolean;
  email?: string;
  /** The GitHub login this seat answers to, without the `@`. */
  github_handle?: string;
  /** The accounts on a host that act for this seat (0.27.3, #172). */
  local_accounts?: LocalAccount[];
  /** The language this seat prefers answers in, a canonical BCP 47 tag (#175). */
  output_language?: string;
  direction?: DirectionName;
  created_at: string;
  updated_at: string;
}

export const NewPersonSchema = z.object({
  id: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1),
  role: z.string().refine(isRole, 'unknown role'),
  email: z.string().trim().email().optional(),
  github_handle: z
    .string()
    .transform((value, ctx) => {
      const handle = normalizeGithubHandle(value);
      if (handle === null) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'not a GitHub handle' });
      return handle ?? '';
    })
    .optional(),
  local_accounts: z
    .array(z.object({ host: z.string(), user: z.string() }))
    .transform((list, ctx) => {
      const accounts = list.map(normalizeLocalAccount);
      if (accounts.some((a) => a === null)) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'not a local account (host name and POSIX user name)' });
      return uniqueAccounts(accounts.filter((a): a is LocalAccount => a !== null));
    })
    .optional(),
  output_language: z
    .string()
    .transform((value, ctx) => {
      const tag = normalizeLanguageTag(value);
      if (tag === null) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'not a language tag' });
      return tag ?? '';
    })
    .optional(),
  direction: z.enum(['east', 'south', 'west', 'north']).optional(),
  api_access: z.boolean().optional(),
  /** Software holds this seat: the node is created as an `agent`. */
  agent: z.boolean().optional(),
});

export type NewPerson = z.infer<typeof NewPersonSchema>;

/** A GitHub login: letters, digits and single hyphens inside, at most 39 characters. */
const GITHUB_HANDLE = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;

/** The handle as stored, without a leading `@`, or null when GitHub would not accept it as a login. */
export function normalizeGithubHandle(input: string): string | null {
  const handle = input.trim().replace(/^@/, '');
  return GITHUB_HANDLE.test(handle) ? handle : null;
}

/** An account on a host that acts for a person: the Unix user `user` on `host`. */
export interface LocalAccount {
  host: string;
  user: string;
}

/** A POSIX user name as useradd takes it. */
const POSIX_USER = /^[a-z_][a-z0-9_-]{0,31}$/;
/** A host name: labels of letters, digits and inner hyphens, joined by dots. */
const HOST_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*$/;

/** The account in its stored form (lower-case host, trimmed user), or null when either part is not a name. */
export function normalizeLocalAccount(input: { host?: unknown; user?: unknown }): LocalAccount | null {
  const host = typeof input.host === 'string' ? input.host.trim().toLowerCase() : '';
  const user = typeof input.user === 'string' ? input.user.trim() : '';
  return HOST_NAME.test(host) && POSIX_USER.test(user) ? { host, user } : null;
}

/** Same host and same user. */
export function sameLocalAccount(a: LocalAccount, b: LocalAccount): boolean {
  return a.host === b.host && a.user === b.user;
}

function uniqueAccounts(list: LocalAccount[]): LocalAccount[] {
  return list.filter((a, i) => list.findIndex((b) => sameLocalAccount(a, b)) === i);
}

/** An account written as `<user>@<host>`, the way a person and a session record name it. */
export function localAccountAddress(account: LocalAccount): string {
  return `${account.user}@${account.host}`;
}

/**
 * Who holds an account, as `personByLocalAccount` answers it (#190). Each
 * answer that names no person says why, so a consumer never has to guess:
 *
 * - `person`: exactly one seat-holder lists the account in `local_accounts`.
 * - `none`: no seat-holder lists it.
 * - `several`: more than one lists it. The wheel does not choose between
 *   them; `person_ids` names them for whoever must settle it.
 * - `not_an_account`: the host or the user is not a name
 *   (`normalizeLocalAccount` returned null).
 */
export type LocalAccountHolder =
  | { found: 'person'; account: LocalAccount; person: Person }
  | { found: 'none'; account: LocalAccount; message: string }
  | { found: 'several'; account: LocalAccount; person_ids: string[]; message: string }
  | { found: 'not_an_account'; message: string };

/**
 * The reverse of `local_accounts`: given a host and a Unix user, the person
 * that account acts for (#190). It reads the nodes it is given (a consumer
 * passes its `human` and `agent` nodes) and calls nothing.
 *
 * The account is normalised as it is stored (lower-case host, trimmed user)
 * and then compared exactly. A short host name and a fully qualified one are
 * two different hosts here, as they are in storage: the account shape is
 * `{host: <hostname -s>, user: <id -un>}`. A deactivated person still holds
 * their accounts and is returned with `status: 'deactivated'`; whether that
 * person may act is the consumer's decision. `exceptId` leaves one person out,
 * for the check "does anyone else hold this account?" made before writing it.
 *
 * This is the lookup jgwill/Miadi ran in `lib/account-proposals.ts` as
 * `personByLocalAccount(account, exceptId?)`, moved here so every consumer
 * asks the same question the same way.
 */
export function personByLocalAccount(
  nodes: Iterable<RelationalNode | null | undefined>,
  account: { host?: unknown; user?: unknown },
  options: { exceptId?: string } = {},
): LocalAccountHolder {
  const wanted = normalizeLocalAccount(account ?? {});
  if (!wanted) {
    return { found: 'not_an_account', message: `not a local account: ${JSON.stringify({ host: account?.host, user: account?.user })}` };
  }
  const holders: Person[] = [];
  for (const node of nodes) {
    const person = personFromNode(node);
    if (!person || person.id === options.exceptId) continue;
    if (holders.some((p) => p.id === person.id)) continue;
    if (person.local_accounts?.some((a) => sameLocalAccount(a, wanted))) holders.push(person);
  }
  const address = localAccountAddress(wanted);
  if (holders.length === 1) return { found: 'person', account: wanted, person: holders[0] };
  if (holders.length === 0) return { found: 'none', account: wanted, message: `no person holds ${address}` };
  const person_ids = holders.map((p) => p.id);
  return { found: 'several', account: wanted, person_ids, message: `${holders.length} people hold ${address} (${person_ids.join(', ')}); the wheel names none of them` };
}

export function personNodeId(being: Being = 'human'): string {
  return `node:${being}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
}

/** The node to create on the wheel for a new person. */
export function personNode(input: NewPerson, now = new Date().toISOString()): RelationalNode {
  return {
    id: input.id ?? personNodeId(input.agent ? 'agent' : 'human'),
    name: input.name,
    type: input.agent ? 'agent' : 'human',
    ...(input.direction ? { direction: input.direction } : {}),
    metadata: {
      kind: PERSON_KIND,
      role: input.role,
      api_access: input.api_access === true,
      ...(input.email ? { email: input.email } : {}),
      ...(input.github_handle ? { github_handle: input.github_handle } : {}),
      ...(input.local_accounts?.length ? { local_accounts: input.local_accounts } : {}),
      ...(input.output_language ? { output_language: input.output_language } : {}),
    },
    created_at: now,
    updated_at: now,
  };
}

/** Read a person back from a node; null when the node is a human that this package does not govern. */
export function personFromNode(node: RelationalNode | null | undefined): Person | null {
  if (!node || (node.type !== 'human' && node.type !== 'agent')) return null;
  const meta = node.metadata ?? {};
  if (meta.kind !== PERSON_KIND || !isRole(meta.role)) return null;
  return {
    id: node.id,
    name: node.name,
    role: meta.role,
    being: node.type === 'agent' ? 'agent' : 'human',
    status: meta.status === 'deactivated' ? 'deactivated' : 'active',
    api_access: meta.api_access === true,
    ...(typeof meta.email === 'string' ? { email: meta.email } : {}),
    ...(typeof meta.github_handle === 'string' ? { github_handle: meta.github_handle } : {}),
    ...localAccountsOf(meta),
    ...outputLanguageOf(meta),
    ...(node.direction ? { direction: node.direction } : {}),
    created_at: node.created_at,
    updated_at: node.updated_at,
  };
}

/** The metadata patch that grants (or changes) a person's role. */
export function roleGrant(role: Role, current: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...current, kind: PERSON_KIND, role };
}

/** The metadata patch that deactivates a person: they stay on the wheel, they cannot sign in. */
export function deactivatePatch(current: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...current, status: 'deactivated', deactivated_at: new Date().toISOString() };
}

/** The metadata patch that lets a deactivated person back in. */
export function reactivatePatch(current: Record<string, unknown> = {}): Record<string, unknown> {
  const { deactivated_at: _gone, ...rest } = current;
  return { ...rest, status: 'active' };
}

/** The metadata patch that grants or withdraws API access (the right to issue one's own tokens). */
export function apiAccessPatch(enabled: boolean, current: Record<string, unknown> = {}): Record<string, unknown> {
  return { ...current, api_access: enabled };
}

function localAccountsOf(meta: Record<string, unknown>): { local_accounts?: LocalAccount[] } {
  if (!Array.isArray(meta.local_accounts)) return {};
  const accounts = uniqueAccounts(meta.local_accounts.map((a) => normalizeLocalAccount(a ?? {})).filter((a): a is LocalAccount => a !== null));
  return accounts.length ? { local_accounts: accounts } : {};
}

/** The metadata patch that sets a person's local accounts (the whole list), or removes them with null or an empty list. */
export function localAccountsPatch(accounts: Array<{ host: string; user: string }> | null, current: Record<string, unknown> = {}): Record<string, unknown> {
  const { local_accounts: _gone, ...rest } = current;
  if (accounts === null || accounts.length === 0) return rest;
  const normalized = accounts.map(normalizeLocalAccount);
  const bad = accounts.find((_, i) => normalized[i] === null);
  if (bad) throw new Error(`not a local account: ${JSON.stringify(bad)}`);
  return { ...rest, local_accounts: uniqueAccounts(normalized as LocalAccount[]) };
}

/** The metadata patch that sets a person's GitHub handle, or removes it with null. The handle is normalised first. */
export function githubHandlePatch(handle: string | null, current: Record<string, unknown> = {}): Record<string, unknown> {
  const { github_handle: _gone, ...rest } = current;
  if (handle === null) return rest;
  const normalized = normalizeGithubHandle(handle);
  if (normalized === null) throw new Error(`not a GitHub handle: ${handle}`);
  return { ...rest, github_handle: normalized };
}

function outputLanguageOf(meta: Record<string, unknown>): { output_language?: string } {
  const tag = normalizeLanguageTag(meta.output_language);
  return tag ? { output_language: tag } : {};
}

/** The metadata patch that sets the language a person prefers answers in, or removes it with null. The tag is normalised first. */
export function outputLanguagePatch(tag: string | null, current: Record<string, unknown> = {}): Record<string, unknown> {
  const { output_language: _gone, ...rest } = current;
  if (tag === null) return rest;
  const normalized = normalizeLanguageTag(tag);
  if (normalized === null) throw new Error(`not a language tag: ${tag}`);
  return { ...rest, output_language: normalized };
}

/**
 * Whose words these are, from the node that spoke them: `agent` for an agent
 * node, or for a `human` node holding an AI role (recorded before 0.17.0);
 * `person` for any other `human` node; undefined for anything else.
 */
export function speakerKindOf(node: RelationalNode | null | undefined): 'person' | 'agent' | undefined {
  if (!node) return undefined;
  if (node.type === 'agent') return 'agent';
  if (node.type !== 'human') return undefined;
  const role = node.metadata?.role;
  return typeof role === 'string' && (AI_ROLES as readonly string[]).includes(role) ? 'agent' : 'person';
}
