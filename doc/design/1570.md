## Design note — #1570

**Where the change goes.** Make one change in `runSetupList`'s asker branch and set one flag in `runProjectList`. Change neither CLI caller and no asker world.

- **The flag.** Add an optional field to `SetupInput` (`packages/setup/src/setup-list.ts:191–202`), for example `answersAreDefaults?: boolean`. Document it on the field: *the asker stands in for a person and returns the default; what it answers counts as not asked*. Today the asker branch ends with `asked = true` (`setup-list.ts:409`). Write `asked = input.answersAreDefaults !== true` instead. The local value already feeds both `q.write(answer, inForce, ctx, { asked, flag: flag !== null })` (`:414`) and the entry (`:421`), so the one assignment covers both.
- **Where it is set.** Set it inside `runProjectList`, where the preview is walked. That line is now `runSetupList(previewList, { ...previewInput, log: () => {} }, fork)` (`packages/setup/src/project-preview.ts:33`); add `answersAreDefaults: true` beside `log`. Do not set it in `add-github.ts:639–646` or `first-project.ts:758–763`. The function already overrides `log` there for every caller, and setting the flag in the same spread is what makes "one place, every caller fixed" literally true. A third caller then cannot forget it.

**Why marking the preview entries "not asked" is safe.** `runProjectList` reads only `preview.refused` and `preview.failedId` (`project-preview.ts:48–55`). The entries it returns are `prefix.entries` and `choice.entries` (`:59`), never the preview's. So nothing outside the fork sees the preview entries.

**The *use this setup?* question and the *no* path still count as asked.** The flag is never on the live `input`:

- The defaults switch is walked with `input` (`project-preview.ts:58`).
- The *no* path re-asks the writer question on the live walk. There the asker branch still sets `asked = true`, so the guard at `project-list.ts:1134` keeps ① out. That is the second Done-when test.

**Confirmations are unaffected.** The flag changes no branch condition, so which branch a question takes is unchanged. A `confirm` question in the configuration reaches the asker under `interactive: true` exactly as it does today (`setup-list.ts:361` sends it elsewhere only under `defaults || !interactive`). Its answer is never adopted unless *yes* is answered, and the live walk still asks it. This is why the ticket's "not by `defaults: true`" holds: under `defaults: true`, `:361–363` would answer the confirmation `yes` with nobody asked.

**The third `how.asked` reader is out of reach.** The trial's `write` reads `how.asked || how.flag ? 'declined' : 'defaults'` (`project-list.ts:1527`). The trial is filtered out of the configuration (`project-preview.ts:31`), and on *yes* it is walked with the live `input` and `defaults: true` (`:79–83`). The flag never reaches it, so it needs no change and no test.

**Why it stayed hidden, and where the test goes.**

- The only `#1554` test uses `--defaults` (`project-list.test.ts:1414–1437`).
- The existing preview test builds its preview input as `{ ...input(), interactive: false, defaults: true }` (`packages/setup/unit/project-preview.test.ts:76`), which takes the fallback branch at `setup-list.ts:378` and never the asker branch.

Put the new tests in `project-preview.test.ts`:

1. **Preview, then *yes*.** Use a preview input with `interactive: true, defaults: false` and askers that return `default` unchanged, mirroring `acceptingDefaults` (`apps/cli/src/question.ts:135–145`; it answers `''`, which the CLI turns into the default). Use fake runtimes with claude-code installed and signed out, and codex signed in. Assert ① under the writer row in two places: the rows handed to `draw`, and `setupRows(list, ctx)` after the switch is answered `yes`.
2. **Preview, then *no*.** The same walk, answering `no` and then `codex` at the writer question. Assert no ① in `ctx`'s rows.

Leave `previewInput` at `:76` as it is, so the existing tests keep their path.

**Goldens.** Run `pnpm test` before and after. If `init-golden.fixture.json` changes, its world has a signed-out runtime: update the fixture to carry ① in this diff, and do not loosen the comparison.

**What closes it.** Unit-level checks are enough here; `pnpm test:integration` is not needed. The visual check (`lingtai add --local`) is the operator's, after the merge.

**ADRs.** No ADR is contradicted: this implements 0125 §9's rule as #1554 wrote it.
