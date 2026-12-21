# @medicine-wheel/community-identity

Who is in the circle. A person is a seat-holder: a `human` node, or an `agent` node when software holds the seat (0.17.0), with `metadata.kind = 'person'` and a `role`. `person.being` says which; the role says only what the seat may do. `personNode({ …, agent: true })` creates an agent's seat, and `speakerKindOf(node)` answers `person` or `agent` for a speaker (an AI role on a `human` node recorded before 0.17.0 still reads as `agent`); a circle is a `circle` node; membership is a `member_of` edge; ceremonies held in a circle carry `circle_id`; a circle opened for a chronicle episode carries the episode folder name in `episode_path`, the binding a ceremony carries too. Tokens and invitation codes are kept by the consumer (hashed, jsonl or your own store), never on the wheel.

Roles and the permission map are copied from STPB (`lib/types/roles.ts`): `participant → emerging_guide → ceremony_facilitator → firekeeper → admin`, with `story_keeper` parallel to firekeeper, plus `companion_ai` and `integration_ai`.

```ts
import { personNode, circleNode, membershipEdge, hasPermission, JsonlCredentialStore, JsonlInvitationStore } from '@medicine-wheel/community-identity';

const node = personNode({ name: 'Guillaume', role: 'admin' });           // POST to /api/nodes
const circle = circleNode({ name: 'Ep349 circle', intention: '…', facilitator_id: node.id });
const edge = membershipEdge(node.id, circle.id, 'facilitator');          // POST to /api/edges
hasPermission('ceremony_facilitator', 'invite_members');                 // true

const creds = new JsonlCredentialStore('/srv/miadi/identity/credentials.jsonl');
const { token } = await creds.issue(node.id, 'laptop');                  // shown once
const record = await creds.verify(token);                                // who is calling
```

A person may carry a `github_handle` (0.27.1, jgwill/medicine-wheel#170): the GitHub login the seat answers to, stored in `metadata.github_handle` without the `@`. `NewPersonSchema` accepts it, `normalizeGithubHandle(input)` returns the login or `null` when GitHub would not accept it, and `githubHandlePatch(handle, metadata)` sets it, or removes it with `null`. Keeping one handle to one person is the consumer's check, as it is for `email`.

```ts
personNode(NewPersonSchema.parse({ name: 'Mia', role: 'ceremony_facilitator', github_handle: '@miadisabelle' }));  // metadata.github_handle = 'miadisabelle'
await wheel.nodes.patch(id, { metadata: githubHandlePatch('miadisabelle', node.metadata) });
```

A person may record the accounts on a host that act for them in `local_accounts` (0.27.3, jgwill/medicine-wheel#172): a list of `{ host, user }`, a host name and a POSIX user name. `normalizeLocalAccount` returns the stored form or `null`, `sameLocalAccount` compares two, and `localAccountsPatch(list, metadata)` sets the whole list, or removes it with `null` or `[]`. Which person holds an account is asked with `personByLocalAccount(nodes, { host, user }, { exceptId? })` (jgwill/medicine-wheel#190, in the release after 0.27.20): it reads the seat-holder nodes it is given and answers `found: 'person'` with the one person, `'none'` ("no person holds mia@gaia"), `'several'` with the ids of every holder and no person chosen, or `'not_an_account'`. The account is compared in its stored form, so `gaia` and `gaia.tail3b11eb.ts.net` are two hosts. `localAccountAddress` writes an account as `<user>@<host>`. Which person holds an `email` or a `github_handle` stays the consumer's check.

A person may name the language answers are written in, `output_language` (0.27.13, jgwill/medicine-wheel#175): a canonical BCP 47 tag (`en`, `fr`, `fr-CA`) in `metadata.output_language`, for a human or an agent seat. `NewPersonSchema` accepts it and `outputLanguagePatch(tag, metadata)` sets it, or removes it with `null`. The community configuration offers the languages, `output_languages` (default `['en', 'fr']`), and names the default, `default_output_language` (default `'en'`); `JsonConfigStore` keeps the default among the languages. `outputLanguageFor({ asked, person, config })` picks the language of one answer: what was asked for, else the person's, else the community's default, passing over any language the community does not offer, and says which (`asked`, `profile`, `platform`). `normalizeLanguageTag`, `offeredLanguage(s)` and `languageName(tag)` (its name in English and in itself) go with it.

```ts
outputLanguageFor({ asked: null, person: { output_language: 'fr' }, config: { output_languages: ['en', 'fr'], default_output_language: 'en' } });
// { tag: 'fr', source: 'profile' }
```

An invitation code opens one circle, `circle_id`, or several: `circle_ids` holds the circles after the first (0.17.5), and `invitationCircles(record)` lists them all in order. A code minted without `expires_at` lives `DEFAULT_INVITATION_TTL_HOURS` (96). `intended_email` records where it was sent. `publicInvitation()` is what a code holder may see before registering: no address, no acceptances. An invitation minted from an approved proposal also carries `intended_github_handle`, `intended_local_account` and `person_role` (0.27.3), for the consumer to give the newcomer at registration. None of the three is in the public view.

```ts
const invites = new JsonlInvitationStore('/srv/miadi/identity/invitations.jsonl');
const inv = await invites.create({ circle_id: circle.id, invited_by: node.id, intended_for: 'Jane', intended_email: 'jane@example.org' });
publicInvitation(inv, { circle_name: 'Ep349 circle', invited_by_name: 'Guillaume' });  // { code, role, state, circle_name, …, has_email: true }
```

An episode's main circle (0.26.1, jgwill/medicine-wheel#168) is the circle opened for the episode with `episode_role: 'main'`: the one place its people and agent-spirits talk as the episode develops. Its main ceremony is the `talking_circle` in it whose `subject_id` is the episode's node. `episodeCircleNames` gives the default name, "Episode <N> Root Circle" since 0.26.2, and its variations for the person to choose from; opening stays the consumer's act, because a person opens a circle.

A circle may also belong to a person (jgwill/medicine-wheel#189, in the release after 0.27.20): `person_id` names the person's node and `person_role: 'main'` makes it the person's own circle, where that person and the agents that serve them talk. `personMainCircle(person)` gives the circle to open (theirs, facilitated by them, ongoing, east, private), named "<Name>'s circle" unless the opener names it, and `personCircleOf(person_id, circles)` finds it. Its main ceremony is the `talking_circle` in it whose `subject_id` is the person's node id, found by `personMainCeremonyOf`. Circles carry no subject anchor: a review's circle or an episode's is bound by its ceremonies' `subject_id`. When a person's circle is opened is the consumer's decision.

```ts
const episode = { path: '2026-10-25-episode-563-an-episode-is-born-with-its-talking-circle', number: 563, title: 'An episode is born with its talking circle' };
episodeCircleNames(episode);          // Episode 563 Root Circle · Episode 563 circle · Episode 563 main circle · Episode 563 talking circle · Episode 563 · An episode is born…
const main = circleNode(episodeMainCircle(episode, person.id));          // episode_role: 'main', east, ongoing, private
mainCircleOf(episode.path, circles);                                     // the episode's active main circle, or null
mainCeremonyOf(records, { episode_path: episode.path, circle_id: main.id });  // its open talking circle about chronicle:<folder>
```

A person and the agents they gave rise to are related by four governed kinship edges (`rispecs/agent-kinship.spec.md`): whom an agent comes from (`BORN_FROM`, agent → person), who holds responsibility for it (`holds-responsibility-for`, person → agent), whom it serves (`SERVES`, agent → person) and which agents speak with each other (`speaks-with`). They are four relations and none implies another. Each keeps the words of the person who said it and who that was. `planDefineAgent` plans an agent's node with its relations, `planAgentKinship` relates an agent that already has a node, and both check the statement against the wheel's records and write nothing. `agentKinship(agent_id, edges)` and `agentsOf(person_id, edges)` read the relations back from either end. The wheel serves them at `POST /api/agents` and `POST` / `GET /api/nodes/{id}/kinship`.

```ts
const plan = planDefineAgent({
  input: DefineAgentSchema.parse({
    agent: { name: 'Wren', role: 'companion_ai' },
    comes_from: [{ person_id: ada.id, words: 'I made Wren in the autumn of 2026.', said_by: ada.id }],
    serves: [{ person_id: ada.id, words: 'Wren works with me.', said_by: ada.id, grants: [{ kind: 'see_circles', scope: 'facilitated' }] }],
  }),
  nodes: new Map([[ada.id, adaNode]]),
});                                              // { ok: true, node, edges } or { ok: false, refusals }
agentKinship(plan.node.id, plan.edges).comes_from;   // [{ person_id, words, said_by, since }]
```

What an agent is given through the person it serves is a list of grants on that relation, chosen by that person. With no grant nothing passes. The one kind built is `see_circles`, with scope `facilitated` (the circles the person facilitates) or `sits_in` (every circle the person sits in). Seeing is not speaking: to speak in a circle an agent holds its own seat. A circle answers the agents of its members for itself: `agentReadersPatch('refused', facilitator.id, circle.metadata)` sets the answer with who set it, and `AGENT_READERS_WHEN_UNSET` says what a circle answers before anyone has. Unset, a circle allows only the agents of the person its own `facilitator_id` names, and a circle that names none refuses. `circlesSeenBy(agent_id, { edges, circles })` lists the circles an agent sees, each with the person it sees it through, and `agentReadersOfCircle(circle_id, { edges, circles })` lists the agents within reach of a circle, each with the member, for the circle's page. Two agents who speak with each other hold one `speaks-with` relation whose context carries its state (`proposed`, `active`, `paused`, `ended`), who moved it there (`state_set_by`, named with every move), who authorized it and when it holds. `said_by` names whose words a statement carries and comes only with `words`, so a person who pauses a dialogue does not become the author of the words that proposed it. Saying any of the four relations again keeps the date it was first written and what ceremonies wrote on it. The four are written only through these doors: the door that writes any edge (`/api/edges`, `create_relational_edge`) asks `agentKinshipWriteRefusal` and does not create one or change its context or its words. Nothing here delivers a message or checks who is calling.

What an agent inherits of the person's sessions is chosen on the same service relation (jgwill/medicine-wheel#197): `{ kind: 'start_sessions', scope: 'all' }` lets the agent start sessions where the person may, and one reach, `{ kind: 'session_witness' | 'session_full', scope: 'all' }` in the words of `session-reach.ts`, lets it reach what the person reaches, at most at that kind. `agentSessionGrants(agent_id, edges)` reads each person an agent serves with `start` and `reach`; a relation with no session grant, or grants not said by the person served, answers `start: false, reach: null`. `inheritedSessionCapability(held, reach)` caps what the person holds on a session (their own seat, `session_full` or `session_witness`) at the reach, so the agent never holds the seat itself, and `personMayStart(held)` says where the person may start. Which accounts a person holds and which sessions they reach stay the consumer's to resolve.

What one person holds toward another person's sessions is one relation for each ordered pair, from the holder to the target, kept as the governed edge `reaches-sessions-of` (jgwill/medicine-wheel#193, designed in jgwill/Miadi#1164). Its grants are `session_witness` (see and read) or `session_full` (every act), at the scope `all`, `account:<user>@<host>` (every session of that account, `accountScope(account)` writes it, jgwill/medicine-wheel#210) or `session:<user>@<host>/<session identity>`, each with who gave it (`granted_by`) and since when. The holder is any person or agent, with an account of their own or without one. With no relation nothing is reached. `planSessionReach(statement, { edges })` answers the edge to write through `/api/edges`, or why it is refused: only the target, or a person who holds responsibility for the target, says who reaches the target's sessions (`maySayWhoReaches`), the holder may end a relation they hold, and nobody else moves it, whatever their role. A statement carries `grant`, one capability at one scope beside what the relation gives already, or `grants`, the whole of what it gives. Ending writes the same edge with `state: ended` and keeps its grants and its words as a record; said again, it starts from no grant. `sessionReachOf(edges, person_id)` reads both directions, and `sessionGrantFor(reach, key?)` answers the grant for one session (`<user>@<host>/<session identity>`) or one account (`<user>@<host>`): the session's own scope first, then its account's, then `all`, and nothing unless the relation is `active`. A kind or a scope the reader does not know is left out. An account scope reaches a session only while the target holds that account: which person holds an account is `personByLocalAccount`, asked first. Nothing here checks who is calling. The consumer's door does.

Added in 0.14.0 for jgwill/Miadi#647 (episode 349). Spec: `rispecs/community-identity.spec.md`.
