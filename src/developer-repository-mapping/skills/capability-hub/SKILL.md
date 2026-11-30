---
name: capability-hub
description: Keep an owner's hub, the folder .miadi/repository-mapping/ in the repository named after the owner, so other members of a community see what each of the owner's repositories is and what it provides, with no service between them. Use when asked to index, publish or share an owner's capabilities, or to read another owner's.
---

# Capability hub: an owner says what their repositories are and provide

A hub is a folder of JSON Lines files in the repository named after its owner,
`<owner>/<owner>` on GitHub. It says what each of the owner's repositories is and what
each provides. It is plain files in git: publishing is `git push`, and anyone reads it
from the repository, with this tool or without it. No account, registry or server stands
between two members of a community.

```
<owner>/<owner>/.miadi/repository-mapping/
  manifest.json        what the folder is: owner, hub, kind (owner | meta)
  repositories.jsonl   each repository: lifecycle, purpose in at most 55 words, git reading
  provided.jsonl       what each repository provides, copied from its own capability file
  relations.jsonl      forked-from, grew-into, consumes, provides, realizes, field-aligns-with
  features.jsonl       features a reader observed in a repository
  capabilities.jsonl   platform capabilities, usually in a meta hub
  owners.jsonl         meta hub only: the other owners' hubs it reads
```

The tool is `mw-repomap` (`mw-repomap --version`, 0.27.20 or later for `provided.jsonl`).
Each repository's own file is written with the `capability-mapping` skill
(`mw-repomap skill show capability-mapping`). Do that first: the hub repeats what a
repository said of itself and never writes a reading of its own in a repository's name.

## Make a hub

```bash
git clone git@github.com:<owner>/<owner>.git
mw-repomap init <owner> --owner <owner>          # an empty .miadi/repository-mapping/ in that clone
```

Add one line per repository to `repositories.jsonl`. The purpose is at most 55 words, and
`statedBy` is who wrote the row: an agent's model id or a person's name.

```json
{"nodeId":"repository:<owner>/<name>","origin":"own","lifecycle":"unclassified","purpose":"<what it is and has done>","status":"clear","fields":[],"prototypes":[],"statedBy":"<who>","statedAt":"2026-11-30T12:00:00Z","grounding":["https://github.com/<owner>/<name>"],"revision":"pending"}
```

```bash
mw-repomap observe <clone>... --dir <owner> --write               # each clone's git reading, stored on its row
mw-repomap move <owner>/<name> explore <owner> --by <who>         # its lifecycle: explore, implement, concretize, release, archive, reopen
mw-repomap validate <owner> --local                               # 0 errors before every commit
```

## Index what the repositories provide

1. In each repository, write and push its own `.miadi/capabilities.jsonl`
   (`capability-mapping`).
2. Fetch the clones, then copy their rows into the hub:

```bash
mw-repomap capabilities index <owner> <clone>... --write          # or --root <folder of clones>, or --list <file>
mw-repomap validate <owner> --local
git -C <owner> add .miadi/repository-mapping/provided.jsonl
git -C <owner> commit -m "what <owner>'s repositories provide" && git -C <owner> push
```

Each row names the commit it was read at. Rows of repositories that were not read this
time stay as they are. `mw-repomap capabilities index <owner> <clone>... --check` exits 1
when the index is behind.

## A public hub and a private repository

The index writes rows only for repositories the hub lists, read from clones whose
committed capability file exists.

- A public hub lists public repositories only. A private repository has no row there, so
  nothing it provides is written into the hub, whatever clones are given. The command
  says "is not a repository this hub lists" and moves on.
- `validate` refuses a `provided.jsonl` row whose repository the hub does not list, so a
  hand edit cannot add one either.
- A package published from a private repository is public on its registry and absent
  from a public hub by this rule. Whether and how to list it is the owner's decision.
  The tool does not make it.

## Read another owner's hub

```bash
mw-repomap show <owner>/<name> <hub clone>    # one repository: what it is, its relations, what it provides
mw-repomap list <hub clone>                   # every repository with its lifecycle and git reading
mw-repomap serve <hub clone>                  # a read-only page at http://127.0.0.1:3967/
```

A meta hub reads other owners' hubs where they live, without copying them. It registers
each one with a line in its `owners.jsonl`, and reads the hub from GitHub unless `source`
names a local path or another URL:

```json
{"owner":"<login>","hub":"<login>/<login>","registeredBy":"<who>","registeredAt":"2026-11-30T12:00:00Z"}
```

```bash
mw-repomap hub <meta hub clone>               # every registered hub, read or not
```

Each owner speaks for their own repositories: a row about someone else's repository in
your hub is skipped and reported.

The format and its rules:
https://github.com/jgwill/medicine-wheel/tree/main/rispecs/developer-suite/repository-mapping
