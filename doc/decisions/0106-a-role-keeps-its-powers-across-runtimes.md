# 0106 — Agents and runtimes: the recipe picks the runtime for each role, and the role keeps its powers whichever runtime it gets

**Status** accepted · 2026-10-01 · amended 2026-11-13: containment is 0127's · amended 2026-12-01: a discussion runs on any signed-in runtime, inside the sandbox (§6)

Lingtai drives two coding-agent CLIs, Claude Code and Codex, behind one
`Runtime` port. The recipe names which runtime does each piece of work. The
implementer, the cold reviewer, the judge and the discussion assistant are
different roles with different powers, and switching a role to another
runtime changes how those powers are enforced, never what they are. Every paid
call has the same shape (which runtime, `model`, `prompt`, `limits`). The attempt's
ceiling is written once at `runtime.limits`, and a step may only narrow it.
A requirement that the chosen runtime cannot meet is refused by name before
anything is spent. Lingtai never downgrades it silently and never falls back to
another agent. The hook is a thin fail-closed client, and its latency comes from
process startup.

## Context

A project may want Codex to write the code and Claude Code to review it, or the
reverse, and may want a cheap model for a one-turn judgement beside an expensive
one for the implementation. The two CLIs do not offer the same things. Claude
Code enforces a turn bound and has no filesystem sandbox. Codex has a real
sandbox but no turn bound and no way to be given zero tools. If containment
depended on which agent happened to be configured, a recipe edit could quietly
weaken a project's safety. The hook runs on every tool call, so anything placed
on that path is paid for thousands of times per run.

## Decision

1. **One port, two adapters, one table.** `Runtime` in
   `packages/agent/src/runtime.ts` carries `capabilities`, `run`, and the
   optional `invocation` and `checkAuth`. `RuntimeId` is declared once in
   `packages/domain/src/events.ts` as `claude-code | codex`. Every reader
   derives from it, including the recipe's `agent:`, `judge:` and
   `runtime.agent`. `RUNTIMES` in `packages/agent/src/runtimes.ts` is a
   `Record<RuntimeId, factory>` and is the only place a runtime is constructed.
   Adding a third runtime means one enum value, one row, and one adapter.

2. **Each adapter declares what it enforces, and the declaration is measured.**
   `RuntimeCapabilities` lists `hooks`, `canFailClosed`, `canRewriteToolCall`,
   `providesTier` and `enforces`. Claude Code (`claude -p`) provides `guarded`
   and enforces `turns` (`--max-turns`), `wall` and `usd` (`--max-budget-usd`,
   `#370`). Codex (`codex exec --json`, `-s workspace-write`) provides
   `sandboxed` and enforces only `wall` — `strings` over the shipped 0.155.1
   binary turns up no dollar-ceiling flag either, only read-only cost telemetry
   that cannot stop a run (`packages/agent/src/codex.ts`'s `enforces`). A
   capability is declared only after it has been proved against the binary.

3. **The hook contract is the intersection.** Lingtai wires the hooks both
   runtimes have: `SessionStart`, `UserPromptSubmit`, `PostToolUse` and `Stop`
   (`INTERSECTION_HOOKS` in `packages/agent/src/hook-config.ts`). Claude Code's
   `SessionEnd`, `PreCompact` and `Notification` are wired as extra signal and
   are never required. Lingtai refuses no tool call, so `PreToolUse` is not
   wired. The hook settings are rendered outside the worktree, because an agent
   that can edit its own hook configuration has none.

4. **Containment is Lingtai's, and it is [0127](0127-what-an-agent-can-reach.md)'s.**
   The recipe carries no tier. Every runtime that runs tools must be able to
   fail closed: the runtime stops the run when the `UserPromptSubmit` hook
   refuses (`canFailClosed`). A model-only runtime has nothing to fail and is
   exempt. A recipe that names a runtime that cannot fail closed is refused for
   that project when the recipe resolves, as any recipe in error is
   ([0126](0126-a-stop-is-a-lock-and-an-unlock.md), *A required sandbox the
   host cannot provide*). The real boundaries are the filtered environment, the
   disposable worktree and the sandbox of 0127 §1. **A hook is not a security boundary**: a model can
   script around any pattern match.
   The role sets the runtime's baseline permissions, and a user's own runtime
   configuration may narrow them, never widen them.

5. **Roles and their powers.**

   | Role | Recipe key | May do |
   |---|---|---|
   | implementer | `agent:` at `implement` (default `runtime.agent`) | read, edit, run commands and tests, and commit in the attempt's worktree |
   | fixer | the `implement` entry's runtime | the implementer's powers, in the same worktree, with the refusal's evidence in a fresh session |
   | designer | `agent:` at `design` | write the design document, or decline to |
   | cold reviewer | `agent:` at `review` (and `merge` for re-verification) | read the ticket, the diff and the tree, run checks, report findings; a fresh session per round, keyed on the commit, never the implementer's |
   | judge | `judge:` at `proposed` | `same-worktree` is a built-in function that spends nothing; a runtime judge is a paid one-turn answer, *the lines* or *the approach* |
   | discussion | `discuss.agent` | analyse the log, the ticket and the mirror files Lingtai serves it; **no writes**, and as few tools as its runtime allows (§6) |

   Pushing, merging and closing issues are always the conductor's effects, and
   no agent configuration grants them to an agent.

6. **A role's boundary is enforced by the runtime, never by a prompt.** Callers
   pass `RuntimeOptions.tools: "full" | "none"`, and each row of `RUNTIMES`
   translates that value for its runtime. For Claude Code, `none` is
   `--permission-mode default` plus a settings file that denies every tool.
   Codex CLI's `-s read-only` still leaves a shell able to read the whole
   machine, so it never implements `none`. Triage alone may select
   `tools: full`, which runs the CLI under [0118](0118-a-hold-explains-itself.md)
   §3's boundary; a discussion is bounded as the next paragraph says. Otherwise Codex uses a separate model-only
   Responses API call with `tools: []` and `tool_choice: "none"` only after a
   person approves separately billed API use and configures `codex_text` with
   an API key, model, output ceiling, and conservative token prices and USD
   ceiling. Without complete configuration it throws `ToolsCannotBeDenied`
   before dispatch. Each call reserves its full preflight spend bound; Waiting
   triage debits that reservation across read rounds while preserving unknown
   reported dollars as `costUsd: null`.

   **A discussion runs on whichever runtime this machine has signed in, with
   as few tools as that runtime lets Lingtai take away** (amended 2026-12-01,
   round-5 acceptance L1; built in 0.17). A person must not need Claude Code
   to use Lingtai, nor carry a standing warning for lacking it. The bound is
   best effort, and the sandbox is what holds:
   - `claude-code`: `tools: none`, as above.
   - `copilot`: every `session/request_permission` is answered *reject*, the
     one place a discussion answers it differently from an implementer.
   - `codex`: the Codex CLI on its own login, read-only. It is never given a
     write, and `codex_text` is not needed for a discussion.
   - On every runtime the prompt says the discussion uses no tools, and the
     run is always inside the sandbox (0127): the keys, logins and
     `~/.lingtai` stay unreadable and only the built-in hosts are reachable,
     whatever a tool call the runtime ran anyway tried.
   - `discuss.agent` defaults to the first of `claude-code`, `codex`,
     `copilot` that is signed in with a valid credential, and setup asks it
     as a question after the reviewer (0125 §9). Doctor warns only when none
     is.

7. **The recipe chooses the runtime per step, and a choice is binding.**
   `runtime.agent`, written in the recipe beside `steps:`, is the default for a
   step that names none; where the recipe writes no `runtime.agent`, the one
   runtime signed in is used, and with several or none the recipe is refused
   rather than one picked (`resolveAgent`, `#372`). An `agent:` or runtime `judge:` on a step dispatches on that runtime.
   `agentRefusal` in `packages/conductor/src/conduct.ts` refuses an attempt before
   the claim if a named runtime is one that nothing on this machine is signed in
   to. Lingtai never falls back to another runtime, whether the cause is
   unavailability or exhausted quota.

8. **A dispatch has one shape.** A plugin that pays for a model embeds the
   `DISPATCH` fields: `model` (optional; when absent the runtime uses its own
   default and Lingtai keeps no table of defaults), `prompt` (appended to the
   action's fixed brief, never substituted for it), and `limits: { turns, wall }`.
   These are sibling keys beside the plugin's own key for which runtime to use.
   `agentPlugin` embeds all three. `judgePlugin` embeds `model` and `limits` but
   not `prompt`, because its question is fixed by `judgePrompt`. A built-in
   judge takes neither. **`limits` here is a `strictObject` of `turns` and
   `wall` only — `usd` has no key inside a dispatch's `limits:` (`#370`)**:
   every call an attempt makes gets the one dollar ceiling `runtime.limits.run.usd`
   states, unchanged, because nothing here lets a step narrow it the way it
   can narrow `turns` and `wall`.

9. **The ceiling is stated once, and a dispatch may only narrow it.**
   `runtime.limits` is grouped: `run` holds `turns` (default 300, or the word
   `unbounded` — see 10), `wall` (default `2h`) and, since `#370`, `usd` — a
   dollar ceiling on one agent run, with **no default**; `attempt` holds
   `refusalFixes` and `conflictResolutions` (default 6 each) and `ticket` holds
   `newAttempts` (default 2) (0108 §8). Everything but `run.usd` has a schema
   default that is always present;
   `usd` does not, because a defaulted dollar ceiling would read Codex red
   on a second axis the way a defaulted `turns` would for a runtime that cannot
   hold it (see 10).
   Absent means no dollar ceiling, said in `lingtai doctor`'s row as
   `usd — none declared` rather than a number. A dispatch's `limits` may lower
   `turns` or `wall`; raising either is refused at resolve, and so is writing
   `refusalFixes`, `conflictResolutions` or `newAttempts` inside a dispatch, each refused by name with its own
   reason. `usd` bounds one run too, the same as `turns` and `wall`, but the
   dispatch schema has no key for it at all, so writing it there is refused as
   an unrecognized key rather than by a reasoned name. `attemptCeiling` reports
   the attempt's worst case in dollars by multiplying `usd` by the `implement` runs
   a ticket may buy (0108 §8), the same way it multiplies `wall` — a derived
   figure, not what the field itself bounds. `lingtai status` computes the
   attempt's worst case, in dollars where one is declared, from these values.
   `discuss.limits` runs outside any attempt, so it has its own defaults (40
   turns, `5m`, via `callFor`) and carries no dollar ceiling at all.

10. **A limit the runtime cannot enforce is reported, not pretended.** Codex
    does not enforce `turns`, so `lingtai doctor`'s limits row fails for a Codex
    project that **promises** a turn count and says that the wall still stops the
    run. **`runtime.limits.run.turns: unbounded` is the way to promise none** (`#547`):
    a choice and not a promise, so the row does not check it and reads
    `turns — unbounded`. It is the only spelling — an absent key is the default
    of 300, and `null`, `0` and `none` are refused by name — and `lingtai init`
    writes it for a runtime whose `enforces` omits `turns`, when the recipe does
    not already declare `turns`. A number on such a runtime stays `fail`, and so
    does a step's own `limits.turns` on it, which an `unbounded` ceiling would
    otherwise hide; an `unbounded` ceiling printed anywhere says *no turn limit*
    and never a number. `wall` has no such spelling, since every runtime
    enforces it. Turns counted off the
    stream go into the receipt and the never-started check. They never trigger
    a kill. **`usd` is reported the same way when one is declared, and not at
    all when it is not** (`#370`): a Codex project with no `runtime.limits.run.usd`
    reads `usd — none declared` and is `ok` on that row, because there is
    nothing for Codex to fail at holding — only a project that actually writes
    `runtime.limits.run.usd` against a runtime whose `enforces` omits it goes red.

11. **The hook is a thin client that fails closed.** `lingtai-hook`
    (`packages/hook/src/lingtai-hook.ts`, compiled with Bun to
    `packages/hook/bin/lingtai-hook`) reads JSON on stdin and sends one line to
    the conductor's unix socket. It exits 0 to allow and 2 to deny. A missing
    socket, a timeout (`LINGTAI_HOOK_TIMEOUT_MS`, default 2000), or an
    unparseable payload or reply all deny. The conductor smoke-tests this path at
    startup. All policy and persistence live in the conductor, and the socket
    answers synchronously.

12. **The hook's latency is the runtime's startup, and only the margin is
    tested.** About 16ms p50 is Bun starting up, and p95 crosses 20ms under load.
    `packages/agent/integration/hook.test.ts` asserts the marginal cost of the
    round trip over a fail-fast spawn of the same binary and prints the
    distribution. It does not assert an absolute figure.

## Consequences

- Any feature added to the hook's hot path is added to a budget that is
  already spent. Policy belongs in the conductor. Rewrite the hook in a
  faster-starting language only if hook time becomes a material share of a
  run's wall time.
- A recipe can mix runtimes per step. Mixing has a cost: Codex steps report no
  dollars (see [0110](0110-tokens-on-the-event-money-at-display.md)), and a
  Codex project's doctor fails `turns` until the recipe says `turns: unbounded`,
  which `init` writes.
- A discussion runs on any signed-in runtime. Only on Claude Code is it
  certain to call no tool; on Codex and Copilot the sandbox is the boundary.
- Every limit a runtime cannot honour shows up as a refusal before the
  claim, not as an overspend found afterwards.

## Not built yet

- **An independent review checkout.** The reviewer is meant to run in its own
  disposable worktree at the exact commit under review, so that its checks
  cannot change the work it is judging. Today the cold reviewer runs in the
  attempt's development worktree (`context.cwd` in `packages/actions/src/agent-action.ts`).
  Only its session is separate.
- **A `prompt:` on `judge:`** is deliberately left open.
- **Removing the tier from the code** (0127 §10) is not built.

---
*Replaces archived 0007, 0011, 0033, 0053, 0054, 0070 in [decisions-archive](../decisions-archive/).*
