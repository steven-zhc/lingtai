# 0108 — Failure and recovery: a rule answers first, a judge or triage names the cause and the system acts on it, and a person is the floor

**Status** accepted · 2026-10-01 · amended 2026-11-13 · amended 2026-12-06: a flaky red need not have failed on the base before (§17) · amended 2026-11-18: a red base is the project's, lifted by a commit and fixed by one ticket Lingtai opens · rewritten 2026-11-17: nine named actions with one bound each, committed work kept on the branch, a step redone whole from its head, implement's five outcomes, a judge or triage answers a cause and the system acts on it, and a person only for a spent bound, an unclear requirement or a broken environment · amended 2026-11-30: Lingtai's own IO is retried by its port, by the kind of failure, within a bound (§24) · amended 2026-12-16: a red acceptance is judged line by line, as the code's, the cases', the tooling's or a flake (§25); a seed the ticket's design names may be changed by the implementer (§21)

A failure is answered in three layers. A **rule** answers what is mechanical or
transient, costs nothing and runs no agent. What a rule cannot answer is a
**judgement**: an agent names its cause — a **judge** declared at `proposed`
while the attempt is within its bounds, **triage** where a wait would
otherwise open — and the system, not the agent, chooses the action from that
cause and carries it out. A **person** is reached for three things only: a
bound that is spent, a requirement only a person can settle, and an
environment only a person can repair. Every automatic path has a bound,
counted on the log, so every loop ends and says which bound ended it.

Work that was committed is never thrown away on a failure; work that was not
committed is expected to be lost, with one exception — the code an
implementing agent left when it was cut off, which Lingtai commits for it.
Only an approach judged wrong starts over from the base. Lingtai's own
failures never reach an agent at all.

How a split is written and how a parent ticket is closed after one is
[0118](0118-a-hold-explains-itself.md) §12. The design discussion is
[doc/design/failure-handling.md](../design/failure-handling.md).

## Context

An attempt can end badly in unlike ways: a judgement about the diff, a check
that went red, an account that will not run an agent, an agent that died
mid-run, a ticket that is too big or unclear, a landing the remote refused.
They cost different money. A loop that re-buys agents without a bound never
errors, it only spends; an account-wide quota answered item by item walks the
whole queue into the same wall; a crash recorded as a refusal pays a fixer to
answer a question nobody asked. And a person asked about something a machine
could have answered is the expensive default this decision removes: the
person clicked the button triage recommended, so the system now does.

*Where* a refusal goes next (the router at `proposed`, `judge:`, the offered
set) is the pipeline's, ADR [0103](0103-a-pass-is-ten-fixed-steps.md); this ADR
fixes the actions, their bounds and the endings that router works inside.

## Decision

1. **Lingtai's own failures never reach an agent.** A recipe that will not
   resolve, a missing GitHub App or env value, no hook binary, an unreachable
   database: nothing in the repository is broken, so nothing an agent could do
   would help. `conduct.ts` answers these before it claims (for example
   `stage: "recipe"`), and `whoseFailure` in `packages/domain/src/failure/explain.ts`
   names the owner on the card (`lingtai` or `repository`). The owner decides the
   sentence a person reads, never a purchase. A failure of Lingtai's own IO is
   first retried by the port that met it (§24).

2. **The worktree is the whole of an attempt.** It is cut `--force --detach` at the
   base's sha from the mirror `~/.lingtai/repos/<project>.git` into
   `~/.lingtai/worktrees/<project>/<runId>` (`provisionWorktree`,
   `packages/repo/src/worktree.ts`), and its scope encloses the merge lane.
   Detached is what makes that possible: no worktree has `agent/<n>` checked out,
   so the lane can fetch and update it. Every refusal therefore happens while the
   work is still on disk, and a new attempt is the answer only to an attempt
   that ended.

3. **`fixRefusal` answers a refusal in that worktree, carrying its evidence.**
   It is `implement` again with `fixBrief` (`packages/conductor/src/fix.ts`)
   instead of the ticket prompt, on the current head, then the attempt walks
   forward through `build`, `review` and `proposed` again. The evidence is one
   argument with two shapes: the reviewer's findings, or a command's output
   (both ends, clipped to `runtime.budget.evidence`). A merge conflict is not a
   `fixRefusal`; it is `resolveConflict` (§8), with the conflicting paths as
   its evidence. The route that bought it is `ProposalRouted{next: FixRefusal}`.

4. **Only a refusal with a criterion buys an agent.** A finding counts only if it
   carries a `failureScenario`; a command's refusal only if it printed something.
   Each is an acceptance test the fixer did not write: the scenario still happens
   or it does not, and green is green. A refusal with neither, or a reviewer answer
   that would not parse, buys no `fixRefusal` (an unparsed answer is redone,
   §12). A step before any agent has run (`prepared`) cannot offer `implement`.

5. **The fixer gets the findings, the diff and the ticket, not the reasoning,
   and may dispute.** Each `failureScenario` is passed verbatim with the diff
   (clipped at `runtime.budget.diff`) and the ticket's body as it reads at the
   fix (what the cold reviewer held the change to — context, and the findings
   stay the criterion). No plan, transcript or session of the implementer's.
   The re-review is handed the same findings (`ActionContext.recheck`) and
   asked whether those sequences still happen, so silencing a finding does not
   pass. A fixer that holds a finding wrong says so and declares `Disputed`
   (§21), naming each finding it disputes by its number: the router hears
   `fixer-disagrees`, and the reviewer and the fixer are ruled between.
   - **The reviewer right:** another `fixRefusal`, carrying the reason.
   - **The fixer right:** the findings it named are void. Each is filed to the
     backlog (§9) and leaves `recheck`, so no later review is handed it again.
     If they were every `blocker` and `major` of the refusal, the attempt goes
     on at `proposed` on the same head, and neither `implement` nor `review`
     runs again: nothing is left for either to change or to find. If any
     undisputed one remains, the answer is `fixRefusal` on those alone.
   - **A person rules for the fixer**, with `Approve` on the
     `FixerDisagrees` wait (0118 §1); a judge may rule only for the reviewer.
     Ruling is never a question the person answers in prose: an answer
     continues the step that asked (§22), and a re-run `implement` with
     nothing left to change can only declare `Implemented` on an unmoved head,
     which §21 reads as `AgentFailed`.

6. **A judge answers within the bounds; triage answers where a wait would
   open; both name a cause, and the system chooses the action.**
   - A red check (`red`) and a re-verify that went red on a moved base
     (`verify-failed`) need no judgement: the built-in `same-worktree` judge
     sends them to `fixRefusal` while the bound allows (§17 first runs the
     check twice). A red acceptance is neither: it is
     `acceptance-red`, judged line by line (§25).
   - A judgement within the bounds — `findings`, `fixer-disagrees`,
     `already-done` — goes to a **judge** the recipe declares at `proposed` for
     that `when:`. It reads only the step's own evidence (the findings, the
     fixer's objection, the implementer's per-item evidence), so it is cheap
     and is the usual path; this repository declares `judge: claude-code` at
     `findings`. Where no judge is declared, triage answers instead, except
     on `fixer-disagrees`, where it explains and the ruling is a person's
     (§5). An answer
     the system cannot read is asked for once more, in a new session, with that
     answer and why it was not read, before a person is; a second one that cannot
     be read goes to a person, and a refused answer is not asked again.
   - Where a wait would otherwise open — a run that met `run.turns` or
     `run.wall`, a diff too large to review (§14), a setup that failed for a
     reason no rule knows, a bound
     that is spent — **triage** ([0118](0118-a-hold-explains-itself.md) §3)
     reads the ticket, the diff and the code.
   - **Both answer one type: a cause and the parts that cause carries**, never
     an action. The causes are `FixableLines` (the lines to change),
     `WrongApproach` (one sentence on what was wrong, for the next attempt's
     brief), `ConflictingHunks` (each hunk: a resolution, *the two sides
     contradict*, or a question only a person can answer), `TicketTooBig` (a
     split plan, or where the run spent its turns), `SetupBroken` (what is
     broken and how to repair it), `UndecidedQuestion` (§22's questions) and
     `Unfinished` (the step only did not finish; optionally a sentence for the
     body).
   - **The action is the system's, from one table in `respond`** (§19):

     | Cause | Action | While | Otherwise |
     | --- | --- | --- | --- |
     | `FixableLines` | `fixRefusal` | `refusalFixes` left | `askPerson(limit)` |
     | `WrongApproach` | `startNewAttempt` | `newAttempts` left | `askPerson(limit)` |
     | `TicketTooBig` with a plan | `splitTicket` (0118 §12) | `ticketSplits` left | `askPerson(limit)` |
     | `TicketTooBig` without a plan, from `run.turns`/`run.wall` | write where the turns went into the body, then `redoStep` | `stepRedos` left | `askPerson(limit)` |
     | `TicketTooBig` without a plan, from §14 | `askPerson(limit)`: redoing does not make a diff smaller | — | — |
     | `Unfinished` | `redoStep` | `stepRedos` left | `askPerson(limit)` |
     | `ConflictingHunks` | a hunk only a person can answer → `askPerson(unclear)`; else contradicting sides → `startNewAttempt`; else `resolveConflict` | that action's bound left | `askPerson(limit)` |
     | `SetupBroken` | `askPerson(environment)` | — | — |
     | `UndecidedQuestion` | `askPerson(unclear)` | `personAsks` left | `askPerson(limit)` |

     `Approve` (land past a refusal) and `Close` are never in it: they are a
     person's (0118 §11). `limit` is the system's, never an agent's, and names
     the bound and how many times it was used.
   - **Acting on an answer follows one protocol**, the same one a person's
     resolution follows, because the world may have moved while the agent
     thought — a person closed the ticket, edited the body, or the head is no
     longer the one read. (1) The answer is bound to what it read: for triage
     the `waitId`, the attempt, the head and the ticket's version when it
     started; for a judge the route it answers. (2) Before acting, the system
     checks that the wait is still current, the ticket's version unchanged —
     `finishTriageTransition`'s `ifVersion` is required, not optional — and
     the bound left. Any check that fails acts on nothing: the agent is asked
     once more (`triageRetries`), and failing again is `askPerson`. (3) The
     answer, the action chosen and the bound it spends are appended in one
     append at the read version, before any effect. (4) The conductor then
     carries out the action from the log, as it carries out a person's
     resolution; a restart midway continues from the log, and the effect is
     keyed by its `waitId` or route so doing it twice does it once. Every such
     action is recorded `by: triage` or `by: judge`.

7. **`startNewAttempt` starts the ticket over from the base, and only a judged
   approach or a lost head earns one.** It is the action for `WrongApproach`,
   for a conflict whose sides contradict, and for a head that can no longer be
   continued (§15). A red check or a resolvable conflict never starts over,
   whatever a recipe or a judge says, because their work is still there. The
   approach being abandoned is pushed to its arm `agent/<n>-attempt-<k>` first;
   then the attempt's record (arm, head sha, every finding, the cause's
   sentence) goes on the ticket's stream; then the claim is released
   `TicketReleased{cause: NewAttempt}`. If the arm is not on origin, no
   `newAttempts` is spent and the attempt ends `failed`. The next attempt
   carries no work from the old one: its brief quotes why the old approach was
   wrong. A ticket so released waits out `source.backoff` like any release. A
   person's `StartNewAttempt` resolution (0118 §7) is a decision outside the
   automatic bound and neither spends nor refunds `newAttempts`.

8. **Every action has one bound, named after it, counted on the log.** Each
   bound counts one thing in one scope; two things that mean differently have
   two names even where their values agree. No counter is reset inside its
   scope — not by a restart of the daemon, not by a release and a re-claim,
   not by a person's resolution — and each starts at zero only with a new
   scope.

   | Action | What it does | Starts from | Bound | Scope | Value | Where |
   | --- | --- | --- | --- | --- | --- | --- |
   | `redoStep` | the step again, whole, after it did not finish (§12) | the head | `stepRedos` | attempt | 3, after 1, 5, 15 minutes (`stepRedoWaits`) | constant |
   | `rerunCommand` | a check that went red, once more on the same commit (§17) | the same commit | `commandReruns` | each red | 1 | constant |
   | `fixRefusal` | `implement` on the head with a refusal's evidence (§3) | the head | `refusalFixes` | attempt | 6 | recipe |
   | `resolveConflict` | `implement` on the head, merging the base and resolving the hunks | the head | `conflictResolutions` | attempt — or, for a team project's PR, one `main` commit being merged into its branch ([0130](0130-a-project-is-solo-or-team.md) §6) | 6 | recipe |
   | `mergeBaseBranch` | the moved base merged in by the system, no agent (§13) | the head | `baseBranchMerges` | attempt | 10 | constant |
   | `retryLanding` | the same head landed again after a transient refusal (§15) | the head | `landingRetries` | attempt | 3 | constant |
   | `startNewAttempt` | a new attempt from the base (§7) | the base | `newAttempts` | ticket | 2 | recipe |
   | `splitTicket` | children opened, the parent requeued behind them (0118 §12) | the base | `ticketSplits` | root ticket and its children | 1 | constant |
   | `askPerson` | a wait for a person: `unclear`, `environment` or `limit` | — | `personAsks` counts `unclear` | ticket | 5 | constant |

   A run is bounded by `run.turns` (350), `run.wall` (75m) and, where declared,
   `run.usd`; meeting one is not an action but sends the step to triage
   (§12). One triage call is bounded by `triage.turns`, `triage.wall` and
   `triage.usd`, and an unusable answer is asked again `triageRetries` (1)
   times. A merge conflict is resolved by rule — `resolveConflict` while
   `conflictResolutions` is left — without a judge or triage, whatever its size. The recipe groups its bounds by scope:

   ```yaml
   runtime:
     limits:
       run:     { turns: 350, wall: 75m }
       attempt: { refusalFixes: 6, conflictResolutions: 6 }
       ticket:  { newAttempts: 2 }
   ```

   The old names — `rounds`, `restarts`, and `turns`/`wall`/`usd` directly
   under `limits` — are refused by name when the recipe resolves, and the
   refusal names the new key and where it goes. `refusalFixes`,
   `conflictResolutions` and `newAttempts` written inside a dispatch's own
   `limits:` are refused by name, as `rounds` was. The constants live in
   `packages/domain/src/failure/respond.ts`, are never written in a recipe,
   and exist to stop a loop.

   **`attemptCeiling` (`packages/conductor/src/ceiling.ts`) says what the
   bounds buy, and says which runs it counts.** `implement` runs at most
   `(newAttempts + 1) × (1 + refusalFixes + conflictResolutions + stepRedos) + personAsks`
   times a ticket, each within `run.wall` and, where declared, `run.usd`. That
   is `implement` alone, not every run a ticket makes: `design`, `review`, a
   judge and triage each run agents too, each a bounded number of times
   (`review` once after each `implement`, and once more after a
   `mergeBaseBranch` that touched the branch's files), and the ceiling lists
   them by step rather than summing them into one figure. `landingRetries`,
   `baseBranchMerges` and `commandReruns` run no agent. The day's spend
   ceiling (0126) stops new attempts and is no substitute for any of these.

9. **A minor finding does not refuse; it is filed.** `verdictFor`
   (`packages/actions/src/agent-action.ts`) refuses on a `blocker` or `major` and
   passes on `minor`. A passing step's findings ride on `StepPassed.findings` and
   collect in the `finding_backlog` projection. A person decides one entry at a
   time with `lingtai backlog` or the board's backlog page; nothing is decided by
   rule. Accepting appends `FindingAccepted` on `bkl-<project>-<key>`, then the
   `TicketStore` opens the issue (`FindingProposed`); declining appends
   `FindingDeclined` (`packages/conductor/src/backlog.ts`). A finding voided
   on a fixer's dispute (§5) is filed the same way.

10. **"Never started" is three facts, never the message.** A receipt is
    `never-started` when it is an error, took at most one turn and cost nothing
    (`neverStarted`, `packages/agent/src/runtime.ts`; for Codex, a `turn.failed`
    with no agent message). The runtime's prose is kept whole as `detail` and is
    never read to classify, and the name is not a guessed cause such as a quota.

11. **An agent that never started locks its runtime's account, not the item.**
    Wherever it happens — the implementer, a design agent, a reviewer, a fixer,
    a judge — the step ends `never-ran` (`StepNeverRan`) and the attempt
    stops: no action, no judge, no question for a person. The attempt appends
    `AccountLimitReached` on `acct-{runtime}`, for the runtime that agent ran on,
    with an `until` ([0126](0126-a-stop-is-a-lock-and-an-unlock.md) §2);
    `standDown` (`packages/domain/src/failure/respond.ts`) reads a reset time out
    of the message (an ISO instant, a dated clock, or a wall clock, at most a week
    out) and falls back to `source.backoff`. A lock already holding is left alone.
    The lock holds every project whose recipe uses that runtime, is lifted by the
    guard once `until` has passed or by a person (0126 §7), and names which agent
    met the wall. **A run that started and met the account's limit locks the
    account the same way** — a crash whose detail is the runtime's own
    account-limit sentence (`wallOf`: Claude Code's *You've hit your … limit*,
    Codex's *You have hit your usage limit*) appends the same
    `AccountLimitReached`, and if it was `implement` its WIP is committed
    first (§20). Then the ticket is released `AccountLimit{ runId, step,
    runtime }` — the lock first, so nothing claims it into the wall — and no
    wait is written. **The first claim after the lock lifts continues the same
    attempt**: the worktree is re-cut at the saved head and the cut-off step is
    redone there, as `redoStep` does it (§12), but without spending
    `stepRedos`. This path has no count: waiting costs nothing and runs no
    agent, and a limit with no reset — a monthly spend — is lifted by a person.
    Where the saved head cannot be continued, the attempt starts over if
    `newAttempts` is left (§7), and is `askPerson(limit)` otherwise. A
    person's moves on the queued ticket are `lingtai close` and
    `lingtai account lift`.

12. **A step that did not finish is redone whole, from its head: `redoStep`.**
    A crash, a missing receipt, an answer that could not be read, or a run
    that met `run.turns` or `run.wall` ends the step `did-not-finish`
    (`StepDidNotFinish`). It judged nothing, buys no `fixRefusal`, and does not
    pause the conductor, because a crash is local.
    - **Which rule answers it.** A transient API error, a crash no rule
      recognises, a missing receipt and an unreadable answer are each
      `redoStep` by rule. A run that met `run.turns` or `run.wall` goes to
      triage, which answers `Unfinished` (`redoStep`) or `TicketTooBig` (§6).
      A crash that is the account's limit is §11.
    - **What it does.** The worktree is reset to the attempt's head — which
      includes the WIP Lingtai committed for a cut-off `implement` (§20) —
      and whatever else was uncommitted is dropped. The step runs again from
      its first action, never from the action that was cut off. An agent's
      brief opens with one paragraph, after the lines naming how it ends and ahead of anything long (#1404): *this step was interrupted (why); it began
      at `<sha>` and is committed to `<head>`, including any unfinished work
      Lingtai saved for you; carry on, and do not redo what is committed.* A
      `review` redone gets no such paragraph: it reads only what is
      committed, so nothing of it was lost.
    - **Where.** `redoStep` is used at `prepared`, `design`, `implement` and
      `review`. `merge` has `retryLanding` (§15); `end`'s actions keep their
      completion records (§23).
    - **Waits and bound.** Each redo waits 1, 5 and then 15 minutes and spends
      one `stepRedos`, counted over the whole attempt rather than over
      consecutive failures; with none left, the next one is
      `askPerson(limit)`. Continuing a step after a person answered its
      question (§22) is done the same way but spends `personAsks`, not
      `stepRedos`. A person's `RedoStep` resolution (the CLI's and the
      board's move to redo the step on the saved work, #1218, #1219) is a decision outside the
      automatic bound and spends nothing.
    - **Which sentences are transient** is a row of the failure module's
      table (§19), matched on the runtime's own words. The list's evidence is
      [doc/design/platform-errors.md](../design/platform-errors.md), and it
      holds two rules from there: the edge's refusal page is matched on its
      title, never as *a 403*, because every 403 either API documents is
      repeatable; and a 429 that names a spend or billing limit — Anthropic's
      `enforced_spend_limit_reached` (sent with no `retry-after`), OpenAI's
      billing `error.code`s — is not transient, since it fails until a person
      or the month changes it. A runtime's sentence for an error is listed
      only once a run has printed it. A crash not on the list is still
      `redoStep`; the list decides only whether the redo is expected to work.
    - A step that stopped to ask a question is a different ending
      (`StepAsked`) and goes to the router (§22).

13. **A refusal the base shares buys nothing.** Before a `build` refusal buys a
    `fixRefusal`, the refused command is run on the attempt's base commit. A red
    acceptance script is not: it was written for this ticket, so it is red on the
    base by design ([0132](0132-a-ticket-is-accepted-by-cases-written-from-it.md) §7). If it
    fails there too, the refusal is not about the diff: nothing is bought, and
    the attempt stops without a wait: its branch is published at its head, and
    the item goes back to the queue keeping its place and that head. A fix
    agent does not fix what it did not break, and a person has nothing to
    decide about this ticket. The base's result is recorded on the log, keyed
    by the base commit, the command and the boundary it ran under
    (`unsandboxed`, or a fingerprint of the sandbox policy; 0127 §15) — an
    answer under one boundary never answers a question under another.

    **A red base is a fact about the project's base commit, not about a
    ticket.** Leaving flakes aside (§17 runs a red base check twice), a base
    turns green only when a commit lands on it, so *is it green yet* is *has
    the base's head moved* — a comparison of two shas, never a watch. Every
    rule below follows from that:

    - **The queue passes the project's tickets over as `base-red` while the
      last recorded result is red and the base's head is still the commit it
      was recorded on.** The queue reads the base's head only when the last
      result is red, so a green base costs it nothing. The board and
      `lingtai status` show the count with the check that is red, the same way
      they show `blocked-by`. No ticket carries a hold of its own: a ticket
      released for a red base is a queued ticket that comes back by itself
      (#1837), in two ways. The base moves, which is the comparison of two shas
      above. Or the recipe's build command changes: a red recorded for a command
      the recipe no longer runs counts as not red (`packages/domain/src/integration.ts:191`).
      A person's commands do not bring it back: `requeue` and
      `start-new-attempt` refuse it as `not-blocked`, because the ticket is
      queued, not blocked (`packages/conductor/src/approve.ts:404`,
      `apps/cli/src/start-new-attempt.ts:91`), and `now` passes it over as the
      queue does (`passOverForRedBase`, `packages/conductor/src/base-red.ts`).
      Every sentence about the red base names the fix(base) ticket, or says
      Lingtai opens one (`baseFixText`, `packages/domain/src/wait-words.ts:177`).
    - **When the head has moved, the next claimed attempt checks the base
      first.** An attempt whose project's last base result is red asks the
      base check on its own base commit before anything else runs — before an
      agent is paid. Green, it goes on. Red, it is released as above, having
      spent the check's time and no agent. Nothing checks the base in the
      background, so there is nothing for a drain, a pause or a recipe change
      to stop or lift.
    - **Someone has to make it green, and that is a ticket.** When an
      attempt's base check is red twice, Lingtai opens one ticket for it — the
      recipe's first `source.kinds` kind, carrying the commit, the command and
      the failing tests — through the ticket store's one door, keyed by the
      first red commit since the last green one, so a red base opens one
      ticket however many attempts meet it. That ticket alone is not passed
      over as `base-red`, and the base-check guard above does not apply to
      it: a red base is what it is for. If it cannot make the base green, it
      fails as any ticket does, and a person is the floor.

    **Taken again, it continues
    from its saved head, not from the base**: the new base is merged in by
    `mergeBaseBranch` and `build` runs again, then `review` and `proposed` as
    after any base merge; nothing is implemented again, and it is the same
    attempt continued, so its counters stand. Only a head that can no longer
    be continued starts over from the base (§7).

    **A base that moved is merged in by the system: `mergeBaseBranch`.** When
    the base moved on files the branch also changed, the system merges it in
    itself — no agent — and the attempt builds and reviews again; when it
    moved only elsewhere, the merged tree is built again and the review
    stands (#1210). That is a choice about cost, not a guarantee: files that
    do not overlap can still disagree in behaviour (a base that changed an
    API's default, a branch that changed a caller in another file), and then
    `build` is the only check. A review carried across a move is bound to the
    head, the base and the checks it read. At most `baseBranchMerges` times
    an attempt; then `askPerson(limit)`.

    **A person's approval carries across any clean base merge (#1279).**
    `build` runs again on the merge commit and `review` is not visited; a red
    `build` is never waived and buys a round as ever. The approval follows
    only the system's own merges, never an agent's commit. After a conflict
    the review is scoped to the resolution, measured from the approved head
    with no overlap path kept open, so a finding outside it is a `minor`.
    Only an `Approve` carries it: a retry or an answer at the same step is not
    an approval. A continuation after the carry rebuilds it from the log (the
    last approval's head, with no `implement` since) and keeps the approved head
    as the baseline.

14. **A diff the reviewer cannot read whole buys no reviewer.** Before
    `review`, the diff the reviewer would be handed is measured the way it is
    clipped, against `runtime.budget.diff`. When it is longer, no reviewer and
    no judge is paid, and no `fixRefusal` is offered, because a fixer cannot
    make a change smaller without dropping what the ticket asked for. Triage
    answers instead: `TicketTooBig` with a plan is `splitTicket`, and anything
    else is `askPerson(limit)` naming the size and the limit (`DiffTooLarge`).
    The person may `Approve`, which runs the review on the clipped diff and
    records that the reviewer read only the first part, so the summary and the
    task page say so.

15. **A landing the remote refused for a transient reason is retried from its
    saved head, not built again: `retryLanding`.** The lane already retries a
    push that GitHub answered with a 5xx in place (`remote-error`, #1125). When
    those retries are spent too, the work is finished and only the landing is
    owed: the branch is published at its head, and after a wait that grows (as
    in §12) the rule continues the attempt into the merge lane from that
    recorded head — the same continuation a person's `Approve` makes (0118 §11),
    with the recorded head as its `onSha` — spending one `landingRetries`, a
    count of its own and never `stepRedos`. Nothing is implemented, built or
    reviewed again unless the base moved meanwhile, and then the lane's own
    rules apply: a clean move is `mergeBaseBranch`, a conflict is
    `resolveConflict`. **Only when the head cannot be continued** — the branch
    is gone or no longer at the recorded sha — does the ticket start over from
    the base (§7). A refusal the remote will repeat — a 4xx, a protected branch
    (`GH006`, `GH013`), push protection, a declined pre-receive hook, a file or
    a push over GitHub's size limits — is `askPerson(environment)` at once,
    because retrying it buys nothing
    ([doc/design/platform-errors.md](../design/platform-errors.md) §2). git's
    *the remote end hung up unexpectedly* is both a dropped connection and
    GitHub's sign of a push over 2 GiB, so it is retried as transient, and the
    wait that follows its spent retries names both causes rather than only
    *origin could not be reached*.

16. **A rule comes before a judgement, and an agent names a cause but never
    acts.** What is only mechanical or only transient (§11, §12, §13, §15,
    §17) is answered by a rule, which costs nothing and runs no agent, and no
    judge or triage is asked about it. What needs a judgement is a judge's or
    triage's cause (§6), and what the system does with it is the table's, not
    the agent's. A person is asked only where the table ends in `askPerson`:
    `limit`, `unclear` or `environment` (0118 §1). Whatever the system did
    instead of asking is still shown: the card or the task page carries one
    line — what was done and why — and the answer it acted on.

17. **A red check is run twice before it is believed, and a flaky red that is
    not this diff's does not stop it: `rerunCommand`.** When a check refuses —
    `build`, a declared check (`check-refused`), or the base check (§13) — the
    same command runs once more on the same commit, at once. Red twice is red,
    and goes where red goes. Red then green is flaky, and it lets the attempt
    go on when both hold: (1) the second run is green; (2) no failing test's
    file is in this ticket's diff. Whether that test has failed before does
    not matter: the first time a flake shows itself it is let through like
    every later time. Then the attempt continues, and the flaky test is
    recorded as a backlog finding (§9) for a person to decide; Lingtai opens
    no ticket for it. If either fails, or the failing test cannot be named
    from the command's output, it is red: a test this diff added or touched
    is this diff's until shown otherwise. On
    the base check, red then green is green. The rerun runs no agent; it costs
    the check's time once. A check that did not run to an exit code — killed,
    timed out — did not finish, and is `redoStep` (§12).

18. **Every reason the router hears has its answer written down.**

    | Reason | What it means | Answered by |
    | --- | --- | --- |
    | `red`, `verify-failed` | A check refused, twice (§17) | The built-in judge: `fixRefusal` |
    | `acceptance-red` | A ticket's cases were red at `build` ([0132](0132-a-ticket-is-accepted-by-cases-written-from-it.md) §7), a seed that did not take included | A declared judge, line by line (§25); where none is declared, as `red` |
    | `environment` | The environment a `verify:` declared did not start (0132 §6); a seed that ran and did not take is `acceptance-red` | `askPerson(environment)`: no round is bought, since no diff can fix it |
    | `findings` | The reviewer refused with findings | A declared judge (§6); triage where none is declared |
    | `fixer-disagrees` | A fixer declared `Disputed` (§5) | A declared judge, which may only send it back to `fixRefusal`; otherwise a person, who may void the findings (§5). Triage explains it and asks nothing |
    | `implementer-disagrees`, `cases-disagrees` | After `acceptance-red`, the agent a line was given to declared it not its own (§25) | The same judge once more, with the objection; still split, a person |
    | `already-done` | `implement` declared `AlreadyDone` (§21) | `review` checks the evidence (§21) |
    | `conflict` | The lane could not merge | A rule: `resolveConflict` while `conflictResolutions` is left; a person once spent |
    | `setup-refused` | `prepared` failed before any agent ran | A rule: a transient error in the failure table (a registry's 5xx) is `redoStep`; anything else is triage, usually `SetupBroken` |
    | `check-refused` | A check declared at `proposed` or before the lane refused | A rule: run twice (§17); red with output is answered as `red` |
    | `answer-unreadable` | An agent answered and the machine could not read it | A rule: `redoStep` (§12) |
    | `needs-input` | A step asked a question only a person can answer (§22) | `askPerson(unclear)`, within `personAsks` |

19. **Every failure rule lives in one module, as tables.** `packages/domain/src/failure/`
    holds three pure steps and nothing that does IO: **classify** turns what a
    platform, a tool or one of Lingtai's own ports (§24) said — a timeout or a
    kill, an exit code, an `errno`, a status, a header, git's stderr, a
    runtime's sentence, the signal before the words — into a failure kind, by the error table (platform, match,
    transient / repeatable / account limit, where the wait is read from, and
    the documented source); **respond** turns a failure kind, or a judge's or
    triage's cause, and the attempt's counters into one action from §8's
    table, by §6's table; and **explain** gives the sentence and the move a
    person reads when the action is `askPerson`, and the one line shown when
    it is not. The packages that meet a failure only hand what they saw to
    *classify* and carry out what *respond* says; none keeps a rule of its own.
    The tables are the source of
    [doc/design/platform-errors.md](../design/platform-errors.md) and of this
    ADR's routing, both generated, and a test fails when a generated file is
    stale. A new rule is a row, a test that feeds the row the platform's own
    words, and a regeneration — nothing else.

20. **Committed work is kept; uncommitted work is not, except the code a cut-off
    `implement` left, which Lingtai commits.**
    - A failure never throws away a commit. Only `startNewAttempt` leaves the
      head behind, and it pushes it to an arm first (§7).
    - What was not committed is expected to be lost, and no rule exists to
      keep it: a redo from the head costs at most what the step had not yet
      committed. `implement`'s brief asks the agent to commit each piece that
      works as it finishes it, so an interruption loses little.
    - **The one exception is WIP**: when the agent at `implement` — the first
      run or a `fixRefusal` — ends abnormally (a crash, a timeout, `run.turns`
      or `run.usd` met, or the attempt stopped while it ran), or ends normally
      and is decided `AgentFailed` (no readable outcome block; `stoppedBy` reads
      `agent-failed`, #1276), Lingtai commits
      what `git add -A` collects in its worktree, without ignored files or the
      seeded env files, to the attempt's own branch `agent/<n>`, and pushes it.
      The message begins `wip:` for a person to read; `RunKeptUncommitted`
      records the commit's sha, and the sha — never the message — is how code
      tells a WIP commit from the agent's own.
    - No WIP is made at `design`, `review` or `merge` (they write no code), in
      `resolveConflict` (redoing it merges again and gets the conflict markers
      back), for an agent that ended normally with nothing committed (that is
      an outcome, §21), or for one that never started.
    - **The lane lands a branch with WIP commits on it.** What lands is always
      the head `build` and `review` checked (#1209), merged with a merge
      commit, so every point on `main`'s first-parent line is a checked one;
      an agent's own intermediate commits are no more guaranteed to compile
      than a WIP commit is.
    - **No work is carried to a new attempt.** A redo in the same attempt
      starts from the head, which already holds the WIP; a new attempt is
      `startNewAttempt`, which by its meaning takes nothing of the old.

21. **`implement` ends in one of five outcomes: the agent declares it, and the
    facts correct only a declaration that contradicts them.** The agent states
    its outcome in its final answer, as a fenced `outcome` block of JSON; a
    `json` fence or a last line with the same JSON is read too, and a bare
    `Implemented` in an `outcome` fence (#1398). Every block found must agree, or
    nothing is declared, and a redo after that quotes the message's tail and the
    block to end with. The facts are the sha the step first
    started at, the head now, and the commits between (WIP commits counted,
    known by `RunKeptUncommitted`'s sha).

    | Outcome | Meaning | Taken when | Next |
    | --- | --- | --- | --- |
    | `Implemented` | done | declared, and the head moved since the step first started (a WIP commit counts) | `build`, not the router |
    | `AgentFailed` | not finished | the run ended abnormally; or nothing was declared; or `Implemented` was declared and the head did not move | WIP committed if any (§20), then `redoStep` |
    | `Disputed` | a fixer holds a finding wrong | declared, naming which finding and why | the router, `fixer-disagrees` (§5) |
    | `AlreadyDone` | the base already does what the ticket asks | declared, the head did not move, and each `## Done when` item is answered with what satisfies it | the router, `already-done`: `review` checks it |
    | `Unclear` | the ticket cannot be done as written | declared, with questions in §22's shape; commits or not | the router, `needs-input`: `askPerson(unclear)` |

    - **The declaration decides the path; commits do not overrule it.** An
      agent that committed part of the work and then met a decision only a
      person can make is `Unclear`, and its commits stay on the branch. The
      corrections are the only ones: `Implemented` with an unmoved head is
      `AgentFailed`, `AlreadyDone` with a moved head is `Implemented`, and any
      outcome whose commits change the ticket's acceptance script
      (at `verify.scripts`, [0132](0132-a-ticket-is-accepted-by-cases-written-from-it.md) §7)
      is `AgentFailed` — in the first run and in every fix round. So is a
      change under `verify.seeds`, except to a seed the ticket's design note
      names as one this ticket changes
      ([0132](0132-a-ticket-is-accepted-by-cases-written-from-it.md) §7): a
      ticket about a seed is work on that seed, and the rule keeps the
      implementer from passing its own exam, not from doing the ticket.
    - **`AlreadyDone` is checked, not taken on trust.** It skips `build` and
      `merge`, having nothing to land, but not `review`: the reviewer is given
      the ticket's `## Done when` as written, the agent's per-item evidence and
      the base's sha, and judges each item. All met: the ticket ends
      `satisfied`, and `TicketSatisfied` records the base sha it was checked
      at, the body's version and each item's evidence. Any not met: those
      items are findings, and the answer is `fixRefusal`. A parent ticket after
      a split ends this way on its own (0118 §12); any other `satisfied` — a
      duplicate, a ticket another one fixed in passing — is
      `askPerson` to confirm before the ticket closes.
    - The same five outcomes are the fixer's in `fixRefusal` and the agent's in
      `resolveConflict`: an agent resolving a conflict that meets a hunk only a
      person can decide — a permission, retention, an amount — declares
      `Unclear`.
    - `nothing-produced` is not a reason: a run that committed nothing and
      said nothing is `AgentFailed`.

22. **A question to a person has one shape, and asking is bounded.** A
    `design` agent's question (`AgentQuestion`), `implement`'s `Unclear` and
    triage's `UndecidedQuestion` all use triage's `TriageQuestion`
    (`packages/domain/src/triage.ts`): at most five questions, each one
    sentence with two to four answers that say what choosing them does, and a
    recommended answer. The page draws them with the recommended answer first,
    and a person may write their own. The answers are written into the body's
    answers section (0118 §6, `triageAnswersText`), then the step that asked
    is continued as §12 does it. Triage's questions replace the resolutions
    the wait began with, except on `FixerDisagrees`: there the question is
    always whether the findings stand, and `Approve` and `fixRefusal` are
    its answers (§5). Each stop to ask spends one `personAsks`;
    with none left the ticket is `askPerson(limit)` and nothing continues on
    its own. **A spent `personAsks` never lets an agent decide in a person's
    place**: the person edits the body, closes the ticket, or redoes the step.

23. **Redoing a step whole is safe because every action in it is.** An action
    writes nowhere, or only into the attempt's own worktree and branch, or
    outside them; each plugin declares which (`replay: safe | external`).
    - **Safe** is a check, a reviewer, an agent writing to the worktree, a
      `file:` or `file-brief:` written to a fixed path, `run: pnpm install`:
      the worktree is reset to the head first, the same path is overwritten,
      and the result depends only on the head and the body.
    - **External** is the lane's landing, `end`'s `close`, `labels` and
      `refs`, and opening a split's children. None is ever redone by
      `redoStep`: the landing has `retryLanding`, which pushes only the sha
      that was checked; a split has its markers and its reconciliation
      (0118 §12); and `end`'s actions keep their completion records, so an
      `end` entered again skips what it already did.
    - A recipe that declares an `external` action at `prepared`, `design`,
      `implement` or `review` is refused by name when it resolves. A `run:`
      a person writes is one Lingtai cannot see into: written at those four
      steps, it must be safe to run twice, and one that is not belongs at
      `end`.
    - Redoing `design` makes a new design, which is harmless: nothing has read
      the old one. A redo of `implement` does not redo `design`; it reads the
      committed one.

24. **Lingtai's own IO is retried by its port, by kind, and no caller retries
    or matches an error itself.** Lingtai meets the world through a few ports:
    `gh`, `git`, the GitHub API and the log. A failure there was answered
    wherever someone had happened to write a retry — `retryUnreachable` for
    git's origin, `retryLanding` for a push — and anywhere else it reached a
    person on its first occurrence: a `gh auth token` that did not answer in
    15 s during the worktree's restore after a review threw away the review's
    verdict and handed the ticket to a person (round-4 acceptance, K16).
    - **Where.** Each port retries once, in one place, for every caller. The
      code that calls a port neither retries nor reads an error's words;
      `retryUnreachable` and §15's `retryLanding` become this layer's.
    - **How a failure is classified.** By the signal the tool gives first — a
      timeout or a kill, an exit code, an `errno`, an HTTP status and its
      `retry-after`, a SQLite error code — and by words only where a tool gives
      nothing else (some of git's), and only in §19's table. Three kinds:
      - **transient**: a timeout, a killed process, `ECONNRESET`, `ETIMEDOUT`,
        `EAI_AGAIN`, a 5xx, `SQLITE_BUSY`, git's
        `index.lock` held — retried;
      - **lasting**: a missing command (`ENOENT`), signed out, a 401, a 403 that
        is a permission, an expired token, a missing file — never retried,
        `askPerson(environment)` with the command that repairs it;
      - **unknown**: treated as transient but retried once; if it fails again it
        reaches a person, and its words are kept so a row can be added.
    - **Only what is safe to repeat is retried**: a read, a token, a worktree
      restore, a fetch. What has an effect outside — a push, opening a PR,
      closing a ticket, a comment — keeps the rule it already has (a push whose
      answer is unknown looks at the remote once, #1125, never a blind second
      push).
    - **The small loop and the bound.** A transient failure is tried at most
      three more times, waiting 2, 10 and 30 s (or the `retry-after`), so at
      most 42 s of waiting on top of each try's own timeout. A page the board
      draws uses a shorter loop — two more tries within 3 s — and then shows
      the error page, which tries again by itself. When the small loop is
      spent inside a step, the step ends `did-not-finish` and §12's `redoStep`
      is the larger loop. Inside a PR step or the catch-up, the work stays
      owed and is tried on the next pass; owed work that has failed for an
      hour becomes `askPerson(environment)`, so this path is bounded too.
    - **A failed action keeps what was already decided.** A review's verdict is
      recorded before the worktree is restored; a restore that then fails is
      retried as above and never takes the verdict with it.
    - **Nesting, and the rate limit.** A loop wraps exactly one port call and
      never a call that itself retries, or the waits multiply: a call made
      inside another loop or inside a recovery (`ls-remote` inside a push's
      recovery, `landedAlready`'s fetch) runs once; the token keeps its own
      loop, and a request's loop re-reads the token each try and passes a token
      failure through; a timeout outside a loop stays and bounds it. A rate
      limit (a 429, or a 403 read as one) is never in a loop: the client's
      rate-limit lock answers it, and a `retry-after` is read only on a 5xx.
      The bound is the sum of the policy's waits: each wait is the larger of
      the policy's and the `retry-after`, capped at the policy's last wait and
      at what is left of the total, so a `retry-after` of 5 s waits 5, 10 and
      27 s on the daemon's policy.
    - **Retries are seen, not stored.** Each retry is a line in the run log, and
      a result that came after retries says *after 2 retries* in its evidence.
      Retries are not events. A failure that reaches a person is named an
      environment failure, carries the last error's own words, and the page
      never recommends approving past it.
    - **Owed is not waiting.** Work Lingtai will retry by itself — a catch-up
      owed after a merge (K22) — is drawn as *owed, retried automatically,
      because …* in the ordinary colour, never as *waiting on you*.
    - **Two passes at once** (0122) retry independently; a permit is taken per
      try and none is held while waiting, as `retryUnreachable` already does. A
      drain does not wait for a small loop beyond the step it is waiting for,
      and a process that stops mid-loop leaves the step unfinished, redone at
      the next start by the rules above.

25. **A red check is a rule's; a red acceptance is a judge's, line by line.**
    A `run:` check that went red (unit tests, lint, typecheck) is `red`, and the
    built-in `same-worktree` sends it to `fixRefusal` as before: a red test is
    nearly always the code's, and asking an agent which it is would buy a
    judgement for nothing. A ticket's cases that went red at `build` are
    `acceptance-red`, because a red case has three owners and no rule can tell
    them apart: the code under test, the cases, and the tooling that runs them —
    the seeds, the translation and the runner — which neither agent may change.
    - **The judge is the recipe's.** `acceptance-red` goes to the judge declared
      at `proposed` for it; where none is declared it is answered as `red` is,
      and 0132 §7's both-agents round runs.
    - **Each failed line gets one cause.** The judge is given, for every failed
      line, its sentence, its translation, the step's evidence (the model's
      reason, the value read, the screenshot's path, or the seed's log), the
      ticket's body and the diff, and answers each line with one of four:

      | Cause | Meaning | What the system does |
      | --- | --- | --- |
      | `code` | the code under test does not do what the line asks | the implementer's, in `fixRefusal` |
      | `cases` | the line is wrong: the ticket does not ask it, or no page could show it | the cases agent's, which changes or retranslates it under 0132 §7's rules |
      | `tooling` | a seed, the translation or the runner did the wrong thing | no agent: see below |
      | `flaky` | a timeout, a service that answered late: nothing to fix | the cases run again once |

      Lines of both `code` and `cases` run the cases agent first and alone,
      then the implementer alone, as a mixed answer does (0132 §7). Every round
      spends `refusalFixes`; there is no new bound. `flaky` is offered once per
      attempt, and its run is one run whichever way it was bought: red again, the
      judge must choose among the other three. A seed
      whose log shows the environment itself down (the database not answering)
      is not a line's at all but `environment` (§18).
    - **`tooling` needs its evidence.** It is the one cause that lets a red
      line go on without a fix, so the judge must name what in the tooling
      went wrong: the seed's refusal in its own words, or the step the runner
      or the translation got wrong, with what it read and what it should have.
      An answer of `tooling` without that is refused as unreadable (§6).
    - **A `tooling` line is filed, and the attempt goes on.** Lingtai looks for
      an open `bug` ticket about the same failure first; it adds this line's
      evidence to that one, or opens one, held (`lingtai:hold`), with the
      evidence in its body. The line is recorded as *blocked by tooling*, with
      the ticket's number, and counts as neither passed nor failed. Where the
      tooling at fault is Lingtai's own (the translation, the runner) and the
      project is not Lingtai, Lingtai opens nothing in the project: the task
      page and the PR say plainly that it is Lingtai's issue. A seed is the
      project's, and its ticket is opened in the project.
    - **A ticket with blocked lines lands.** A `spec` ticket whose other lines
      are green lands as if they were all green, and the PR's body lists each
      blocked line beside its ticket. Running a blocked line again once its
      ticket is fixed is not decided.
    - **An agent may dispute its line.** The implementer or the cases agent
      given a line it holds is not its own declares `Disputed`, naming the line
      and why; the reason is `implementer-disagrees` or `cases-disagrees`,
      after the agent that said it. The same judge rules once more with that
      objection before it; a second ruling the agent still disputes is a
      person's (`askPerson(unclear)`). The judge is the one declared at
      `acceptance-red`, and a recipe may not declare one for either reason; a
      line is ruled a second time once an attempt, and where any disputed line
      already was, nothing is offered and no judge is paid. A dispute ends the
      split round at that visit: the visits still owed are dropped and `build`
      does not run, and the lines that visit never ran come back in the next
      red. A line is its sentence and not its number, because the cases
      agent's edits renumber.

## Consequences

- A person is asked three kinds of question — a bound is spent, a requirement
  is unclear, the environment is broken — and every other failure is answered
  without them, with a line saying what was done.
- Every automatic path ends: each action has a bound counted on the log, a
  split happens at most once per root ticket, and asking is bounded too.
- An attempt never re-implements work it committed, on disk or on its saved
  head; only a judged approach or a lost head buys a fresh attempt.
- Recovery is simpler than resuming at the cut-off action: a step is redone
  whole, and the price is the step's uncommitted work, which the chunked
  commits keep small.
- `satisfied` means a reviewer checked every `Done when` item at a named base
  sha; a closed child or an agent's say-so alone is never enough.
- The release reason carries the step, the ending and the runtime's own words
  (`TicketReleased.reason`). The next attempt's brief quotes it, so changing
  that wording changes what the next agent reads.
- A misread reset time costs a wasted attempt, never a wrong decision: resuming
  early meets the wall and locks again.
- A recipe with the old limit names stops resolving until it is edited, and
  the refusal says how.

## Not built yet

Everything in this rewrite is decided and is to be built in 0.15.0. What is
built today is the 2026-11-13 state plus §8's grouped limits: `stepRedos` and `landingRetries` as two counts, a rerun
that resumes at the cut-off action (#1201), WIP carried as a diff to the next
attempt (#1170), triage that only advises, and a split a person approves.
What changes:

- **A seed the design names (§21).** The implementer's change under
  `verify.seeds` is `AgentFailed` whatever the ticket asks; the design note's
  list and the check reading it are not built.
- **Names and bounds (§8).** `ticketSplits` and `triageRetries`;
  `personAsks` counting `implement`'s `Unclear` and triage's questions too, not
  only `design`'s. (Built: the grouped `limits`, the refusal of the old names,
  `refusalFixes` and `conflictResolutions` apart, `newAttempts`, and
  `attemptCeiling`'s product with its per-step list.)
- **WIP on the branch (§20).** `keepUncommittedWork` commits to `agent/<n>`;
  the lane's `wip-commit` refusal (`packages/repo/src/integrate.ts:520-536`)
  goes; #1170's carry (`RunAppliedKeptWork`) is removed.
- **`redoStep` (§12, §23).** The whole step from the head with the brief's
  paragraph, replacing #1201's resume at the cut-off action (`ranBefore`,
  per-action rerun marks, `startedAt`, `fixDiffSeen`); `replay` declared by
  every plugin and checked when the recipe resolves; an unknown crash, a
  missing receipt and an unreadable answer redone by rule (#1205's
  `askedAgainOn` goes); a person's rerun (#1218, #1219) becomes `RedoStep`.
- **`implement`'s outcomes (§21).** The declared outcome, the two
  corrections, `already-done` at the router, the review of `AlreadyDone`,
  `TicketSatisfied` and the `satisfied` ending; `nothing-produced` (#1198)
  removed.
- **Questions (§22).** One shape at `design`, `implement` and triage, and
  `personAsks`.
- **Causes and the protocol (§6).** A judge's and triage's answer as a cause;
  `Unfinished`; the cause→action table in `respond`; `ifVersion` required;
  the append-then-act protocol for `by: judge` and `by: triage`; a run that
  met `run.turns` or `run.wall` sent to triage.
- **A judge ruling for a fixer (§5).** A judge at `fixer-disagrees` that
  finds the fixer right sends the wait to a person rather than voiding the
  findings itself.
- **A red acceptance judged line by line (§25), decided 2026-12-16.** The
  `acceptance-red` reason is built (#1824: a build stopped by its `verify:`
  proposes it, and with no judge declared it is answered as `red`). Built
  (#1825): the judge and its four causes, each failed line answered, the cases
  agent before the implementer on one round, and `flaky` as a `build` run once
  more (`rerun-cases`, once an attempt) that runs the `verify:` action(s) and carries
  each `run:` check that already passed on the same head instead of running it again
  (#1919; the same for `rerun-blocked`; any other redo of a step still runs it whole). A round cut off by an account
  limit resumes on the judge's split: the visit's own `StepStarted` records the
  answer and whose visit it was, so the cut-off visit runs again with its own
  lines and the implementer's follows the cases agent's, and nothing else runs
  twice. A `flaky` line in a split answer is that round's `build` run once
  (`acceptanceOnce`), and spends the attempt's one flaky run as `rerun-cases`
  does. Built (#1826): a `tooling` answer carries `tooling: { part, quote,
  read, expected }`, and `linesIn` refuses one whose quote is not in the output of
  the part it blames — the seed's log for a `seed`, the translated step for the
  `translation`, the failure message for the `runner` — or whose line it was not
  shown. Each is filed (`tooling-filing.ts`): every open `bug` ticket is read, and
  one about the same failure (this implementation's body marker, or a body that holds the same quote,
  whitespace collapsed, and whose `Tooling part:` row — failing that, whose sentence about the quote, failing that the one part
  the body names — is the same part; whoever filed it and however old) is commented on, otherwise one held `bug` is opened, assigned as
  `source.assignee` says. The GitHub port repeats reads and nothing else, so the
  filing tries the whole of search-then-write three times itself: a create that
  landed and lost its answer is found by its marker and commented on, never opened
  twice. Where the project is not Lingtai and the part is the translation or the
  runner, nothing is opened and the record says *a Lingtai issue*. The line is
  *blocked*: a `BlockedLine` names its environment, use case, the case itself (`caseKey`, a
  hash of the title and every step's sentence) and sentence, and every
  `build` after passes a red step that is exactly that (`ActionContext.blocked`;
  never the sentence alone, since the same words may fail in another use case, environment or
  case, and never a line number, which a cases round moves and a same-titled case can slide
  onto: a case whose words changed is red and judged again, a case that only moved stays blocked).
  `verify` passes a red whose every failing step is blocked, with an `acceptance` of
  `why: 'blocked'` that the PR lists. Every line blocked is `rerun-blocked`: the build
  once more, owed by progress and not by a count — a rerun is on offer while the lines held are at
  least the blocked reruns taken, so each was bought by a line newly filed and any number of
  `verify` environments can be filed — apart from `stepRedos`, and never spending the attempt's one flaky run
  (`rerun-cases`), which blocked and `flaky` lines together still take. A filing
  that fails after its tries leaves the line unblocked and the answer goes to a
  person. The blocked set is the attempt's: it is folded off the routes and the split
  round's own visit (`AttemptState.blockedLines`), so a continuation after a stop
  passes them in its first build. A blocked rerun is spent on its own `StepRedone` (`blocked`, its ordinal), which is on the log
  before the wait, and not only on the route that is appended after the pass. Not built: the task page's own drawing of blocked
  lines.
  An agent that disputes its line is `implementer-disagrees` or
  `cases-disagrees`, read from the visit's role on its own `StepStarted` and,
  for the cases agent, from its own `stand`; the judge declared at
  `acceptance-red` rules the failed lines once more with the objection, and a line
  disputed again — its use case and its sentence, never its line number — is a person's.
- **`backlog:` does not set the bar.** The plugin is declared in
  `packages/recipe/src/recipe.ts`, but the `minor` bar is still a literal in
  `verdictFor` and in the backlog reduce. Wiring it means handing one value to
  both.

---
*Replaces archived 0025, 0031, 0038, 0039, 0040, 0041, 0057 in [decisions-archive](../decisions-archive/).*
