# 0132 — A ticket is accepted by a script written from it at `design`, run in a real browser at `build`, and judged by code

**Status** proposed · 2026-12-01 · not yet built (0.17.0). The discussion is
[design/zh/e2e-acceptance.md](../design/zh/e2e-acceptance.md); the measurements
are [experiment 018](../experiments/018-would-an-acceptance-agent-have-caught-it.md)
and [experiment 022](../experiments/022-an-acceptance-script-run-by-claude-p.md).

An attempt asks whether the code is broken (`build`) and whether it reads right
(`review`). Nothing asks whether the result does what the ticket asked. This ADR
adds that question: an **acceptance script**, written from the ticket before the
code exists, run against the running application before anything lands, and
decided by code rather than by a model's opinion.

## Context

Eight tickets landed with every check green and did not do what they asked
(018). For pages, the defects were found by a style table and a checklist judged
on a screenshot, never by a unit test. 022 ran a hand-written script for #1547
step by step through `claude -p` and Playwright: red on the base 3 of 3 runs,
green on the landing 4 of 4, 29–58 s and about $0.02 a run, with one misread
value in seven.

## Decision

1. **The script is a file in the project's repository, at the path the recipe
   names.** `verify.scripts` is that path, with `{{issue}}` in it, and defaults to
   `e2e/tickets/{{issue}}.md`; `verify.example`, the example the acceptance agent
   is shown, defaults to `e2e/example.md`. Both are relative with no `..`, and
   `scripts` must contain `{{issue}}`, refused at resolve otherwise, as `file:`'s
   path is (0105 §10). This is the one home of the path (0104 §5): `design` writes
   there, `implement` may not change it, `build` reads it. Markdown, one `## `
   heading per use case, each line one step beginning with `given:`, `do:`,
   `check:` or `look:`. Pages only, in Playwright's bundled Chromium; a phone app
   has an interface and no implementation.

2. **Each kind of step has one owner, and the model never decides a result.**

   | Step | Who | Red when |
   |---|---|---|
   | `given: <name> <json>` | code: the environment's seed entry (`seed:` in §6), called in the environment with the name and arguments | it fails — an environment failure, not a red (§6) |
   | `do: open /path` | code: navigation, no model | the page does not load |
   | `do: <instruction>` | the model picks one element from an AI-mode aria snapshot; Playwright acts | no element matches |
   | `check: <description> <op> <expected>` | the model returns a value and the element it read it from; code checks the value is in that element's `textContent`, whitespace aside (or is the page's address), then compares with `=`, `contains`, `matches` or `count =`. `count = 0` passes when the model finds nothing, and the step says what it looked for | the comparison fails |
   | `check: style <property> of <description> = <value>` | the model returns the element; code reads `getComputedStyle`, resolving `var(--x)` on the same page. `overflow … = none` compares the element's box with its container's | the comparison fails |
   | `look: <question>` | the model answers YES, NO or INVALID with a reason, from a screenshot | never, until §9 says otherwise |

3. **Three rules keep the implementer from passing its own exam.** The expected
   values are in the script, committed at `design`, and `implement` cannot change
   it (§7). The model is never shown the expected value. A value the model reads
   must be found in the element it names, or it was not read. There is no agent
   mode: the model is asked one step at a time and cannot take a detour.

4. **Red and green.** A failed `given:` or `do:` ends its use case; a failed
   `check:` does not, so every check reports. A `check:` that fails is read once
   more on a fresh snapshot before it counts (022 measured one misread in seven).
   A page is ready after each step when it has loaded and its snapshot has
   stopped changing; a click that starts a client navigation waits for the
   address to change. A script is green when every use case is.

5. **The subsystem is `@lingtai/verify`, and it does not know Lingtai.** The
   model and the spend record are ports handed in. In Lingtai the model port is
   the claude-code runtime's `Runtime.run` with an `outputSchema`, as triage uses
   it, and every model call appends one `RunSpent`. `lingtai verify run <script>`
   runs a script by hand. It is not part of `pnpm test`: it starts processes and
   a browser, so it is the integration half (0060 §1).

6. **Where a script runs is declared in the recipe's `verify:` block.** Beside
   `scripts` and `example` (§1), `verify.environments` names environments; each
   has `runs-on` (only `local` in 0.17), `workdir`, `env` with `{tmp}` (a new
   directory per run) and `{port}` (a free port), `setup`, `start`, `ready` (a
   URL), `seed` (the seed entry, a path in the repository) and `run: ai`. The conductor starts and stops an environment,
   never an agent, and an environment holds only one-off values, never a real
   secret. An environment that does not start, or a seed that fails, is an
   **environment failure**: it goes to a person and buys no fix round (0108 §18).

7. **In the attempt.**
   - **`design`:** the `acceptance: <runtime>` plugin (0105 §2) runs an agent
     given the ticket's body, the example (§1), the seed functions' names and the
     application's routes. It does not see an implementation and does not run a
     browser. It writes the script at `verify.scripts`, committed alone as
     `test(acceptance): the script for #<n>`.
   - **`implement`:** a change to that file is `AgentFailed` (0108 §21), in the
     first run and in every fix round. The path is the one the attempt's own
     recipe named, so a recipe edited mid-attempt does not move it.
   - **`review`:** the cases file is left out of the reviewed diff, in the first
     review, the re-review delta and the since-merge diff, and the prompt says it
     exists and is not the reviewer's. The review does not read the cases: a
     finding on a file `implement` may not change can only end in a dispute. The
     path is the attempt's own, and where there is none (no block, an unreadable
     one, a path that escapes) the diff is whole and the prompt says nothing. The
     fixer is still given the whole diff.
   - **`build`:** the `verify: <environment>` plugin runs the ticket's script after
     the `run:` checks. Red is `red`, answered by `fixRefusal` like any check; the
     fixer is given the failing step, its screenshot's path and the model's
     reason. It is not run on the base (0108 §13): a script written for a ticket
     is red there by design.
   - **A script that is wrong:** a fixer may declare `Disputed`, naming the step.
     Until sending it back to the acceptance agent is built, that reaches a
     person.

8. **A ticket is `lingtai:spec` or `lingtai:brief`.** At `admit`, Lingtai adds one
   of the two labels by a fixed rule: kind `bug`, or no `## Use cases` section, is
   `brief`; anything else is `spec`. A person's label wins and is read again at
   every `admit`; Lingtai adds a label and never removes one.
   - **`spec`:** red after the fix rounds is a person's.
   - **`brief`:** the acceptance agent may write no script and say why. Red after
     the fix rounds lands anyway, and the PR's body says *acceptance not passed*,
     with the use cases and their screenshots.

9. **`look:` is observed before it decides.** Each `look:` appends
   `AcceptanceLooked` to the pass's stream — the script, the use case, the step,
   the verdict, the reason, the screenshot's path and `mode: observe`. After
   twenty tickets with a `look:`, its NO answers are compared with what people
   decided about those tickets, and this section is edited to make it a gate, or
   not. Making it one changes `mode`, not the event.

10. **A run's result is written in Allure's format, and Lingtai has none of its
    own.** Each run writes `allure-results/` under
    `~/.lingtai/runs/<project>/<runId>/verify/`: one result per use case, one step
    per line of the script, each step's screenshot attached, and `trace.zip`
    attached to its use case. A failed `check:` or `do:` is `failed`; a failed
    `given:` is `broken`, Allure's word for *could not be tested*, which is §6's
    environment failure. A `look:` is a step that always passes, its verdict and
    reason attached. Lingtai reads the same files back — for red or green, for
    the fixer's brief, for the task page — so there is one format, and any tool
    that reads Allure can show a run.

    **Evidence is kept for thirty days.** The `verify/` directory is not deleted when the ticket
    lands, because a person reads it when the PR is reviewed; reconcile removes a directory older
    than thirty days. The task page's attempt tab links to it, and the board
    serves only the files in that directory, by name.

11. **Exporting a script to Playwright code is Playwright's generator's.** Once
    a script is green, the generator agent is given it as its plan and writes
    a `.spec.ts` beside the script. The healer is not used: its instructions let it
    change expected values.

## Consequences

- A ticket with a script costs one more agent run at `design`, and at `build`
  about $0.02 and 30–60 s, plus the application's start: about 60 s for the board
  in a fresh worktree.
- A recipe that declares no `acceptance:` and no `verify:` behaves as before.
- Many small `claude -p` calls run on the person's subscription. Whether that is
  ordinary use is to be confirmed with Anthropic before 0.17 ships.

## Not built yet

A cache of located elements; the export (§11); `runs-on: docker`; `look:` as a
gate; sending a disputed script back to the acceptance agent; refusing to claim a
`spec` ticket that has no use cases (it needs 0.18's drafting page); phones.
