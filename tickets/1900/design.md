# Design: #1900 — `doc/upgrading-to-0.17.md`

The ticket already sets out the page's shape and content. This note covers three things the ticket does not settle: a contradiction about step 1, the tests that pin `docs.ts`, and a cost the ticket's step 6 leaves out.

## Step 1: the body wins over the `Done when` checkbox

The ticket gives two instructions about step 1 that cannot both be met:
- The body and the `Watch out` row say no machine has 0.16's service installed (*"operator, 2026-12-20"*). So the step is written from the code, and the page says in one line that it was not tried.
- The second `Done when` box says step 1's commands were run on such a machine.

**Follow the body.** It is dated and from the operator, and the box is out of date. Then:
- The PR description says plainly that step 1 was **not** tried on a 0.16 installation, and why: none exists.
- Treat that sentence as what closes the second box. Do not report the box as met.

The `Watch out` row asks for every other command to be tried on 0.16. In practice that covers nothing else:
- The only command a reader runs *while still on 0.16* is `lingtai service uninstall`, which is in step 1.
- Step 2 is GitHub's settings pages, and step 3 is a hand edit.
- `lingtai doctor`, `lingtai status`, `lingtai verify …` and `lingtai seed write` are 0.17 commands, run after the upgrade.

For those 0.17 commands, check each name and flag the page prints against `pnpm lingtai <command> --help` in this worktree. Do not run `doctor` or `status` against the conducting machine to get example output, and say in the PR description how each was checked.

Step 1's facts, checked against today's code:
- `LAUNCHD_LABEL = 'lingtai.daemon'` (`apps/cli/src/service.ts:140`)
- `BOARD_LAUNCHD_LABEL = 'lingtai.board'` (`:144`)
- `BOARD_SYSTEMD_UNIT = 'lingtai-board.service'` (`:145`), unchanged, which is why the step is macOS-only.

Order the step as **uninstall with 0.16 first; the `launchctl bootout` and `rm` commands are the fallback for anyone who already upgraded; then `lingtai service install`**. The fallback is the untried half, so the "not tried" line sits on that block. The danger behind it is in the ticket: nothing migrates the old jobs, so a wrong command leaves two daemons fighting for one lock.

## Step 6: settle the claim from the code and the unit test, not a live landing

The ticket says to confirm that a landing under a 0.16 recipe (no `ticket:`) writes `TICKET.md`. A pass can do this without a 0.16 machine:
- `land` builds the file on every landing, with no condition: `const file = yield* ticketFileFor(on.onSha)` (`packages/conductor/src/conduct.ts:4661`).
- The path comes from `ticketFilePathOf(recorded ?? recipe)` (`:4713`).
- That falls back to `DEFAULT_TICKET_FOLDER = 'tickets/{{issue}}'` when `steps.design` has no `ticket:` entry (`packages/recipe/src/ticket-folder.ts:13,30-40`).
- `packages/conductor/unit/conduct-a-whole-attempt.test.ts:2697-2772` (*"a landing's TICKET.md (#1724)"*) lands with the default fixture recipe and asserts `file.path` is `'tickets/7/TICKET.md'`.

Before writing step 6, confirm that this fixture recipe has no `ticket:` action. Cite that test in the PR as the evidence.

On a real landing, two log events settle it: the attempt's `StepsResolved.recipe` (no `ticket:` under `steps.design`), then `TicketLanded` on the merge commit that carries `tickets/<n>/TICKET.md`. Name those in the PR rather than claiming a landing you did not watch.

**Two facts the ticket's step 6 leaves out, which belong on the page:**
- **A small paid model call on every landing, with or without acceptance.** The summary is one Haiku call (`TICKET_FILE_MODEL`, `conduct.ts:148`) capped by `limits: { wallMs: 120_000, usd: 0.5 }` (`:4861`). It is billed as a `RunSpent` before the landing. The comment above `askTicketFileModel` says: *"Anything but an answer inside the schema is `written: false` and the landing goes on."*
- **A landing whose facts cannot be read does not happen.** If `ticketFileFor` returns `failed`, `land` returns `notMerged: { reason: 'unexpected' }` (`:4662`). The next visit to `merge` tries again (the comment at `:4683-4686`). Say this in one sentence; it is the one way step 6 can stop a 0.16 project.

Do not say what the file's `mode:` field means for a project without acceptance. With no `AcceptanceModeDecided`, it reads `spec` (`conduct.ts:4706-4708`), which a reader would take as a claim that acceptance ran.

## `docs.ts` and the tests that pin it

Edits to `apps/site/src/lib/docs.ts`:
- `PUBLIC_SLUGS`: add the new slug right after `'upgrading-to-0.16'` (`:94`).
- `isBilingual` (`:115`), and its doc comment's list (`:106`).
- Reference section (`:225-226`): add the file after `upgrading-to-0.16.md`; the note becomes *"…and moving a project to 0.16 or 0.17."*
- The long comment at `:69`: add a sentence for `upgrading-to-0.17` (#1900), in the style of the 0.16 one.

Three unit tests pin these and will go red until updated, in the same commit:
- `apps/site/unit/page.test.tsx:148-170` asserts `PUBLIC_SLUGS` exactly, in order.
- `apps/site/unit/page.test.tsx:113-127`: the Docs-menu test filters out slugs that are not in the bar. Add `s !== 'upgrading-to-0.17'` and append *"#1900: and upgrading-to-0.17"* to its comment. The page is reached from Reference and from the 0.16 page, not from the menu, so `DOCS_MENU` does not change.
- `apps/site/unit/zh.test.tsx:144`: add the slug to the `isBilingual(...) === true` list.

A bilingual slug with no `doc/zh/` file is allowed. The zh route builds the English slugs (`zh.test.tsx:40-43`), the page shows the pending line, and `scripts/zh-status.ts` reports it as *missing* and exits 0. The twin ticket brings the Chinese page.

`pnpm lint` is oxlint and `pnpm fmt:check` does not cover `.md` (`package.json:12-14`). For the new page, the checks that matter are the site's unit tests above. Every relative link on the page must name a file that exists:
- `upgrading-to-0.16.md`
- `team.md#when-ci-is-red` (the heading is at `doc/team.md:44`)
- `acceptance.md`, `seeds.md`, `safety.md`
- `plugins/verify.md`, `plugins/acceptance.md`

## Links for the last section

The ticket says *"chapters 9–11"*. In `BOOK` (`docs.ts:175-177`) those are `acceptance.md`, `seeds.md` and `safety.md`. Link 9 and 10 from the acceptance section. Link 11 (*Safety*, whose *"What the sandbox does not cover"* is at `doc/safety.md:38`) from step 4 instead, since that is the step about the sandbox. Writing the chapter number next to each link is optional.

## Edges

- **A daemon still on 0.16 while the recipe is edited:** the page puts *restart onto 0.17* ahead of steps 3 and the acceptance section, as 0.16's page did for its spellings (`upgrading-to-0.16.md:63-67`).
- **A retry:** step 1 is safe to repeat. If `bootout` is run against a job that is not loaded, the page says the error that results is harmless, and that `rm -f` on missing plists does nothing. Do not quote `launchctl`'s exact message, since it was not tried.
- **Every later change:** each test touched here pins slugs by name, which is the existing cost of adding a page to these lists. There is nothing new to add.

No seed directory changes.
