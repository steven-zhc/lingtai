# #1657: labelling a ticket `spec` or `brief` at `admit`

## What is already on the branch, and what that changes

- **The `verify:` key exists, so the answered question needs no schema change.** #1644 added `verify: VerifyBlock.optional()` to `Recipe` at `packages/recipe/src/recipe.ts:3494-3498`, with the comment *"**Optional and never defaulted** … `verifyOf` applies the defaults."* The answer asked for *an optional `verify:` key with no default*, and that is what is there. Do not add a second one.
- **#1644 added no presence accessor.** `verifyOf` (`packages/recipe/src/settings.ts:196-210`) always returns defaults (`scripts: recipe.verify?.scripts ?? DEFAULT_SCRIPTS`), so it cannot answer whether the block is there. The ticket's fallback applies:
  - Add `acceptanceOn(recipe: Recipe): boolean` (`recipe.verify !== undefined`) beside `verifyOf` in `settings.ts`, with a unit test in `packages/recipe/unit/verify-block.test.ts` next to the `bare.recipe.verify` case at `:62`.
  - `conduct.ts:2480` reads `recipe.verify` raw for #1647's script check. Leave it alone; it reads the *recorded* recipe and is not this question.

## Where the code goes

**The admit body, behind a port.** `admit` has no code of its own today: `admit: () => Effect.succeed<StepPassed>({ ending: 'passed' })` (`packages/conductor/src/attempt-steps.ts:710`). Its doc says *"the loop has run [the `worktree:` action] by the time this is called"* (`:686-690`). So the body runs after the cut, which is where the ticket wants the write.

- Add an optional port to `AttemptPorts` (`attempt-steps.ts:507`), for example `admitMode?(): Effect.Effect<void>`.
- The `admit` body calls it when it is present and returns `passed` whatever happens. A step that cannot refuse (the same doc: *"`admit` is not one of `REFUSING_STEPS`"*) must not be failed by a label.
- Build the live port in `conduct.ts`'s `ports` object (`:5979-5984`). It needs these things in scope there:
  - `recipe`
  - the claimed ticket
  - `options.client`
  - `appendNow`, which is `emit`'s append onto `runId` at `:5082`, so the pass stream already takes events during the walk

**`admit` reads the ticket as it is, and does not use the claim's snapshot.** A person may label the ticket while the worktree is made, and a decision from the claim's labels would add a label over theirs. Do not delete the read as redundant.

- `admitAcceptanceEffect` (`tell.ts`) calls `getIssue`, then decides from `kind`, the live `body` and the live labels. 0132 §8's *"read again at every `admit`"* is this read.
- A continuation that skips `admit` labels nothing. That is correct: its attempt already decided.
- A read that fails is recorded, not skipped: `AcceptanceModeDecided` with `by: 'unread'`, `mode: null` and the error. The step still passes, and the next attempt's `admit` asks again.

**The rule is a pure function in `packages/conductor/src/labels.ts`.** Put it beside `HOLD_LABEL` (`:32-33`), whose comment is the precedent: *"Not in `OWN_LABELS`: it is never computed."*

- Add `SPEC_LABEL` and `BRIEF_LABEL`, both using `LINGTAI_LABEL_PREFIX`, each with the same *Not in `OWN_LABELS`* line.
- Add `acceptanceModeOf({ kind, body, labels })`. It returns the mode, who chose it, the mode labels found, and the reason the rule gave.
- Compare labels and kind case-insensitively. `normaliseLabel` is private to `discover.ts:158`; export it rather than writing a second one.
- A use-cases section is a line matching `^##\s+use cases\s*$` (multiline, case-insensitive). A `###` heading or an indented example does not count.
- `OWN_LABELS` (`:66-70`) is derived from `labelsFor`, so the two labels stay out of it as long as `labelsFor` never returns them. `foreignLabels` (`:73-75`) then keeps them through every `setLabels` in `tell.ts:235-245`. Pin that with a test in `conductor/unit/labels.test.ts`.

## How the label is written

**`Tickets` has no additive verb, and that is the trap.** `ticket-store.ts:62-66` says so on purpose: *"GitHub's additive label write is `GitHubClient.addLabels`, and has no equivalent here."*

- `TicketedClient` is `Omit<GitHubClient, keyof Tickets> & Tickets` (`:320`), and `ticketedClientOf` spreads `...client` (`:336-349`).
- So for a `tickets: db` project (`ticketsForEffect`, `:277`), calling `options.client.addLabels` sends the write to GitHub for an issue that lives in the database.
- The fix: add `addLabels` to `Tickets`, map it in `ticketedClientOf`, and implement it in `db-tickets.ts` as a union over the stored set, beside its `setLabels` at `:472`. Rewrite the `:62-66` comment to match.
- `pnpm typecheck` will list every fake `Tickets` that has to grow the method.

**Record the write as a new change kind, `labels-added`, not `labels`.** Reusing `labels` would be wrong in two places:

1. The ticket fold sets `github.labels`, meaning *what Lingtai last wrote of its own*, from any `IssueUpdated` whose change is `labels` (`packages/domain/src/ticket.ts:683`). A `lingtai:spec` there would make `converge.ts`'s `stale` check true (`converge.ts:418`) and read the issue at every start.
2. `converge.ts` retries a failed `labels` change with `setLabels` (`:546`). Any change value it does not recognise falls through to `client.closeIssue` (`:548-553`).

So:

- Add `'labels-added'` to the `change` enum of both `IssueUpdated` (`events.ts:2122`) and `IssueUpdateFailed` (`:2149`).
- Exclude it in converge's `failed` predicate, the way `comment-edited` is excluded (`converge.ts:392-393`). A failed add is never converged: the next `admit` reads that the label is missing and adds it again.
- Without that exclusion, an item that never comes back to `admit` keeps `outstanding` true (`:412`) and costs a `getIssue` at every daemon start.
- Do not widen the `Divergence.change` union at `:278`.

**Keep the add out of `tellGitHubEffect`.** `IssueChannel` is a `Pick<Tickets, …>` (`tell.ts:42`). Widening it would make `discuss.ts` and the board supply a method they never call, which is the cost the comment at `tell.ts:114-121` names.

- Add a sibling in `tell.ts`, `addLabelsEffect`, that takes `Pick<Tickets, 'addLabels'>`.
- It records through the same `recordIssueUpdate` with `change: 'labels-added'` and `detail` set to the labels it added, never throws, and returns `{ recorded }` like `tellGitHubEffect`.
- Add `'admit'` to the `IssueUpdated` and `IssueUpdateFailed` rows of the `At` map (`events.ts:3497-3498`).

## The event

Add a new event, for example `AcceptanceModeDecided`, on the pass stream (`runId`), with `At: ['admit']`. Proposed fields:

| field | values |
|---|---|
| `mode` | `'spec' \| 'brief'`; `null` when `by: 'unread'` |
| `by` | `'label' \| 'rule' \| 'unread'` |
| `found` | the mode labels on the issue, `[]` when none |
| `reason` | for the rule: `'bug' \| 'no-use-cases' \| 'use-cases'`; for a label: `null` |
| `write` | `'added' \| 'failed' \| 'unrecorded' \| null` (`null` when `by` is `'label'` or `'unread'`); `unrecorded` is a label on the issue whose `IssueUpdated` append did not land |
| `error` | optional: the read, write or append that went wrong |

**`by` is `'label'`, not `'person'`.** GitHub cannot tell a person's label from one Lingtai added on an earlier attempt. 0132 §8 treats both the same way, since Lingtai never removes either, so the event names what it can actually observe. Its doc says *a label is a person's, or an earlier attempt's that nobody removed*.

The order within the port is:

1. Decide.
2. If `by: 'rule'`, call `addLabelsEffect`.
3. Append the event with the write's outcome.

A board formatter in `apps/board/src/lib/history.ts` is optional: `FORMAT` is a `Partial`.

## The edges the ticket did not decide

- **Restart between the add and the append:** the label is on the issue and the event is not. The next attempt's `admit` reads the label, records `by: 'label'`, and reaches the same mode. Nothing repairs the gap.
- **The event append fails:** `appendNow` is `remembered` (`conduct.ts:937-938`), so the pass's existing *store refused its own append* handling covers it. Add nothing here.
- **A whole-set write races the add:** `tell.ts:237-244` reads the labels, then calls `setLabels`. Inside the conductor that cannot race the add, because the claim's write at `:3462` finishes before the walk reaches `admit`. Another process writing from an older read could drop the label, as it could drop `lingtai:hold` today. The next `admit` adds it again by rule.
- **`kind` is null** (`TicketClaimed.kind` is nullable, `events.ts:252`): it is not `bug`, so the section decides.

## `lingtai add` and kinds

- In `labelNames` (`apps/cli/src/add-labels.ts:33-44`), add both labels only when `acceptanceOn(recipe)` is true. Otherwise a project with acceptance off would still get the labels, against the *never sees any of it* edge.
- `discover.ts`'s `kindLabelOf` (`:136-145`) matches only the names in the recipe's `kinds`, so these labels are not kinds unless a recipe lists them. Pin that in the discover unit test: an issue labelled `bug` and `lingtai:spec` has kind `bug`; an issue labelled only `lingtai:spec` has kind `null`.

## The design document

`doc/design/zh/e2e-acceptance.md:45` cites `packages/domain/src/events.ts:3397`. Point it at the `admit` body in `packages/conductor/src/attempt-steps.ts`, with the line number from after this change. Change only the citation: the bullet list under it differs from 0132 §8, but the ticket asks for the citation alone. There is no English copy under `doc/design/`.

## What the unit tests check

Nothing here needs `pnpm test:integration`. These unit tests carry the ticket's claims:

- **`labels.test.ts`:**
  - the rule's three reasons
  - a label wins over the rule
  - when both labels are present, `spec` wins and `found` lists both
  - `foreignLabels` keeps both labels
- **`attempt-steps` unit test:** `admit` passes when the port's write failed.
- **A case in `conductor/unit/conduct-a-whole-pass.test.ts`:**
  - with no `verify:` block, there is no `addLabels` call and no new event
  - with a block and a `bug` ticket, `addLabels([BRIEF_LABEL])` is called and the event records `by: 'rule'`
  - with a block and a ticket carrying `lingtai:spec`, there is no write and the event records `by: 'label'`
- **Converge unit test:** an `IssueUpdateFailed` with `change: 'labels-added'` produces no divergence and no request.

In the log, the outcome is settled by `AcceptanceModeDecided.by` and `.write` on the pass stream, together with `IssueUpdated` or `IssueUpdateFailed` where `change: 'labels-added'` on the ticket stream.
