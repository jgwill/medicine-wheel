---
name: capability-mapping
description: Write and keep a repository's own capability file, .miadi/capabilities.jsonl, with mw-repomap, so whoever clones it knows what it provides - packages, command lines and their commands, skills, apps and plugins, each with its stage, its issues and who reads it. Use when asked to inventory or map what a repository or a package provides.
---

# Capability mapping: a repository says what it provides

A repository keeps what it provides in one file committed with its code,
`.miadi/capabilities.jsonl`. Whoever clones it, a person or an agent, knows what it
offers with no registry, no account and no service. Each line is one capability: its
kind, its name, its address (`miadi-capability://<owner>/<repo>/<kind>/<name>`), what it
is in at most 55 words, and who said so.

The tool is `mw-repomap`, shipped by `@medicine-wheel/developer-repository-mapping`, the
package this skill came with. This text describes that version:

```bash
mw-repomap --version            # the installed version; this skill needs 0.27.20 or later
mw-repomap capabilities --help  # the tool decides when it and this text disagree
```

Without a global install, write `npx -y @medicine-wheel/developer-repository-mapping` in
place of `mw-repomap`.

## The file is the repository's

An ask that names one package ("inventory what <package> provides") is answered by the
whole repository's file, with that package's rows stated. There is one file per
repository, at its root.

## The loop

1. **Commit first.** The scan reads a commit (`HEAD`) from git objects, never the working
   tree. A package or a skill that is not committed is not seen.
2. `mw-repomap capabilities scan <clone> --check`. Exit 1 means the file is behind the
   code, or does not exist yet.
3. `mw-repomap capabilities scan <clone> --write`. It writes the file in the working tree
   and commits nothing.
4. **Read what it found before stating anything**, and read its warnings. The shapes
   below say what to do when something is missing.
5. State what only a person or an agent can say (next section).
6. `scan --check` again: it must say the file is up to date.
7. Commit `.miadi/capabilities.jsonl` alone, by path, and push.

A rescan keeps everything a person or an agent stated, and changes nothing when the
repository did not change.

## What the scan finds, and what it needs to be told

| What | Found by the scan when | Otherwise |
|---|---|---|
| a package | its `package.json` is the root's, or in a folder the root `workspaces` or `pnpm-workspace.yaml` lists | declare its folder (below) |
| a command line | a package read above has a `bin` | nothing to do |
| a skill | a `SKILL.md` is committed, outside `node_modules`, `dist` and archives | make it a file (below) |
| a command of a command line | someone enrolled it by naming its file | enroll it (below) |
| an app, a plugin | someone named its folder | `--path <folder>` (below) |

**Packages no workspace joins.** A repository whose packages sit in folders with no
workspace declaration, or whose workspace leaves some out, declares those folders in the
file's own header. The scan warns with the exact command when it sees a `package.json`
it did not read:

```bash
mw-repomap capabilities scan <clone> --write --package-folders cli,server,tools/*
```

`dir` is one folder and `dir/*` each folder under it. The root package is always read.
`--package-folders .` removes the declaration. No file for a package manager is needed.
A package marked `"private": true` is read for what consumes what and never listed.

**A skill shipped inside a package.** When a `SKILL.md` sits in a package's folder and
the package's `files` list ships it, its row names that package, and it is read at that
package's stage until someone states a stage for it. A skill whose text lives in code is
not seen: move the text to `<package>/skills/<name>/SKILL.md`, list `skills` in the
package's `files`, and have the code read the file.

**The commands of a command line.** Each command people use by name gets its own row,
kind `command`, named `<cli>/<command>`. Enroll it by naming the file that defines it,
with what it does in at most 55 words. Flags go in the statement:

```bash
mw-repomap capabilities state command/acme/deploy "Deploys the build to a named target. --dry-run prints the plan." \
  --path src/commands/deploy.ts --by <who> --clone <clone>
mw-repomap capabilities scan <clone> --write    # the command line's row now lists its commands
```

Every scan confirms that file and that command line in the commit it reads. A command
whose file is gone is reported and no longer read. A command is read at its command
line's stage until someone states its own.

**An app or a plugin** is never guessed:
`mw-repomap capabilities state app/<name> --path <folder> --by <who>`, or
`plugin/<name> --path <folder>`, then rescan.

## What only a person or an agent says

The scan never says any of these. Each is signed with `--by` and kept through every
rescan.

```bash
# what it is, when its own description is over 55 words (the row says needs-resolution)
mw-repomap capabilities state skill/<name> "<at most 55 words>" --by <who>

# where it stands, from evidence, and what it is for
mw-repomap capabilities state package/<name> --stage released --stage-grounding npm:<name>@<version> \
  --achieves "<at most 55 words: what someone can do because it exists>" --issue <owner>/<repo>#<n> --by <who>

# written down, not built yet
mw-repomap capabilities state command/<cli>/<command> "<statement>" --stage specified \
  --specification <path|rise://…|https://…> --by <who>

# being built somewhere else than this commit: a pull request, an issue, a branch
mw-repomap capabilities state command/<cli>/<command> "<statement>" --stage implementation \
  --stage-grounding <owner>/<repo>#<n> --by <who>
mw-repomap capabilities state skill/<name> "<statement>" --stage prototype \
  --stage-grounding <owner>/<repo>@<branch> --by <who>

# who reads it, where no package.json says so
mw-repomap capabilities state cli/<name> --consumer miadi-capability://<owner>/<repo>/package/<package> \
  --reads "<at most 55 words: what it reads>" --by <who>
```

Stages are `specified`, `prototype`, `implementation`, `released` and `retired`. A row
the commit does not provide is read only at `specified` or `retired`, or at `prototype`
or `implementation` when its stage is grounded in `owner/repo#n` or
`owner/repo@<branch>`. Any other row the commit does not provide is the file's claim:
reported, never read.

A consumer is a capability address or an `https://` URL. Name it when something reads
what a capability produces without depending on its package, such as a page that reads
the folders a command writes. A dependency declared in a `package.json` needs no
statement: `capabilities map` reads it.

Also available: `--realizes capability:<slug>`, `--episode miadi-chronicle://<n>`,
`--system rise://…sysdf.json`, and for an app `--deployed-by` with `--hosting-grounding`.

## Signing

`--by` names who said it. An agent signs with its model id, a person with their name.
Every row starts `pending`. A row becomes `affirmed` only when a person read it:
`mw-repomap capabilities state <kind>/<name> --by <person>` with nothing else affirms
what is there. An agent never records that for a person.

## What the scan never does

It never commits or pushes. It never guesses an app, a plugin or a command. It never
lists a private package. It never writes a version or a commit into the file: a reader
takes those from the commit it reads, so a release does not change the file.

## Reading

```bash
mw-repomap capabilities show <clone>           # the repository's own file first, with what the commit says beside it
mw-repomap capabilities map <clone>... --json  # several clones as one map: who provides what, who consumes what
```

"it holds no capability file" means nobody wrote one yet. To let other members of a
community see what an owner's repositories provide, see the `capability-hub` skill
(`mw-repomap skill show capability-hub`).

The format and its rules:
https://github.com/jgwill/medicine-wheel/blob/main/rispecs/developer-suite/repository-mapping/capabilities.spec.md
