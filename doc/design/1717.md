The build is right and the test is out of date. Change the test, not `build.ts`.

## Where it goes

Change one file: `apps/release/integration/build.test.ts`. Leave `apps/release/src/build.ts` and `release.yml` alone.

## The decision: the extra `apps` in `dist/` is intended

The ticket leaves open which side is wrong: the build gained a directory, or the test's list is stale. The code answers it:

- `apps/release/src/build.ts:74-76` copies the skill on purpose. The comment there says: *"The skill, at the relative path `verify seed new` reads it from under `repoRoot()`, which is `dist/` once bundled."* That path is `WRITE_SEED_SKILL = 'apps/cli/assets/skills/write-seed/SKILL.md'` (`apps/cli/src/write-seed-skill.ts:6`).
- The layout comment at the top of the same file lists it: `apps/cli/assets/skills/write-seed/  the skill `verify seed new` briefs its agent with (#1705)` (`build.ts:10`).
- `apps/release/src/binary.ts:10` lists it too: `apps/  the skill … where repoRoot() finds it`.
- `db741c7dc` added `apps` to what a release ships: `tar -czf … -C dist apps lingtai packages prompts vendor` in `.github/workflows/release.yml`.

The copy came in with `f04a99eb6`, which is where `-S WRITE_SEED_SKILL` first appears on `build.ts`. That commit did not update the test's top-level listing. The test still reads `expect(readdirSync(first).sort()).toEqual(['board', 'lingtai.cjs', 'package.json', 'packages', 'prompts', 'vendor'])` at `build.test.ts:83`. Removing the copy would break `verify seed new` from an installed binary, so change the expectation.

## The change

- At `build.test.ts:83`, add `'apps'` to the sorted list. It sorts first.
- Next to the existing `existsSync` checks for the board's `server.js` and `prompts/ticket.md` (`:84`, `:89`), add an assertion that `join(first, WRITE_SEED_SKILL)` exists. Import `WRITE_SEED_SKILL` from `../../cli/src/write-seed-skill.ts`, as `build.ts:24` does. Without this, the listing check would pass on an empty `apps/` directory, and the skill file is the thing the directory exists to hold.
- Optionally, in the same commit, update `binary.ts:13`, which still says *"the binary finds all three resource directories"*. There are four now (`packages/hook`, `prompts`, `apps`, `vendor`). It is a comment only and does not affect CI.

## Out of scope: the test's own tarball

`build.test.ts:203` builds its install tarball from `['lingtai', 'packages', 'prompts']`. That has drifted from `release.yml`, which also packs `apps` and `vendor`. That test is green, and adding `apps` there changes what the install test checks, which goes beyond getting CI green. Leave it, and mention it in the PR body as a backlog item. Do not fix it here.

## Edges

- **A read that fails, restart halfway, two runs at once, pause, retry, null or unknown value:** none apply. This is a test expectation that runs against a build made in a temp directory.
- **Cost to every later change:** the listing is an exact match on purpose, so the next resource directory added to `dist/` will turn it red again. That is the test doing its job; do not weaken it to `arrayContaining`.

## How it is checked

**Only `pnpm test:integration` checks this, and nothing can run it before the merge.** It is the Next build in `apps/release/integration/`, which takes 803 seconds, longer than a pass can wait. No unit test lists `dist/`: `apps/release/unit/` holds only `decisions-changed`, `tickets-changed` and `vendor`.

What stands in for it:

- `pnpm typecheck` covers the new import.
- `pnpm fmt:check` and `pnpm lint` cover the edited line.
- The claim that the listing now equals `['apps', 'board', 'lingtai.cjs', 'package.json', 'packages', 'prompts', 'vendor']` rests on reading `build.ts:44-81`. Those lines write `lingtai.cjs`, `package.json`, `board/`, `packages/hook/`, `vendor/`, `apps/…` and `prompts/` into `out`, and nothing else.

The final check is the `integration (sqlite)` and `integration (postgres)` legs on the PR's next head.
