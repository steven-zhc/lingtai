The shape follows the ticket. The doc pins down five decisions the ticket leaves open and notes two places where the code has moved since the ticket was written.

# Design: #1572 — the environment wait and a person's hold say what they are

Two independent edits, one in `packages/domain`, one in `apps/board`. No event, schema, projection or ADR changes.

## 1. `EnvironmentFailed` in `waitWords`

**Where.** The case is now at `packages/domain/src/wait-words.ts:311-316` (the ticket's `:312-317` has moved by one line). It still calls `stepLine(proposal.from, 'refused', …)`. Replace it with a sentence built inline. Do not touch `stepLine` (`:55-57`): `SetupRefused`, `CheckRefused` and `SandboxRefused` (`:300-310`) still use it and are real refusals.

**What the fields hold on this HEAD** (from #1689, merged at `972a3b1cb`). Only one place fills all three: `packages/actions/src/action.ts:1311-1320`:

```
environment: {
  said: `the ${action.name} action could not go on: ${failure.row ?? message}`,
  detail: message,
  retries: failure.retries,
  repair: failure.repair,
},
```

So `detail` is the raw thrown message: the port's own words, possibly several lines. `said` is the composed sentence. The schema is `packages/domain/src/proposal.ts:277-284`: `detail?: string`, `retries?: number`, and **`repair?: string | null`**. Note that `repair` can be `null` as well as absent. Treat `null`, `undefined` and `''` (after trim) the same: no *Repair*. Every other producer sets `said` alone: `verify-action.ts:64`, `apps/cli/src/verify-machine.ts:107`, `conduct.ts:4826`, `attempt-next.ts:247`. Those take the `said` fallback.

**Decision: clip the body, not the whole line.** `said(text)` (`:80-84`, 300 characters) clips the port's words, i.e. `detail` when it is non-empty after trimming, otherwise `said`. The suffixes are added after the clip. A long driver error must not push out ` (after 3 retries)` or the repair command, because those are the half of the line a person acts on. Put the repair through the same whitespace normalisation but do not clip it; it is a command.

The line is `environment failure at the \`<step>\` step: <clipped>` + (`retries > 0` ? ` (after <n> retries)` : '') + (repair ? `. Repair: \`<repair>\`` : ''). Use `acknowledgement(line, run, proposal.said)` as today, so `diagnosis.raw` stays `said` and `recommendation` stays `null` (`:100-107`).

Accepted cost, already decided by the ticket's `detail ?? said`: when `detail` is present the line no longer names the action (`said` carried `the <name> action could not go on`). The step name is still there. Do not reinvent the action name.

**Tests.** Add the four cases to `packages/domain/unit/wait-words.test.ts`: full fields; `said` only; `retries: 0` with `repair: null`; empty `detail` falling back to `said`. Each asserts `not.toContain('refused')` and `recommendation === null`. Then fix whatever already pins the old sentence: grep for `environment did not work` and `refused: the environment` under `packages/*/unit`, `apps/*/unit`, `apps/board/test` and `apps/cli/unit`. `packages/domain/unit/environment-failed.test.ts` and `wait.test.ts` mention `EnvironmentFailed` and are the likely ones. List every changed test in the PR.

## 2. The question reaches `ActionProgress`

**Where the question already is.** `progressOf` builds `mine` at `apps/board/src/lib/progress.ts:414-416` from `state.steps` entries, keeping only `v.verdict`. Each entry is a `StepState` (`packages/domain/src/attempt.ts:81-97`) with `evidence: string | null` beside the verdict. For the conductor's hold, that `evidence` is the question. `conduct.ts:7044-7058` (moved from the ticket's `:7092`) writes `evidence: question` and `result: { _tag: 'Completed', requested: { question } }` on the `conductor:judge` / `conductor:unfixed` action.

**Decision: a side map, not a wider tuple.** Several places push into `mine`: the claim fill-in (`:422-424`), the running `''` entry (`:427`) and the judge verdicts (`:456-458`). Its values also feed `stateOf` (`:440-447`). Widening the tuple touches all of them for one field. Instead, build `questions: Map<string, string>` from the same `state.steps` filter, keeping entries where `v.verdict === 'asked'` and `v.evidence` is non-empty. In the `actions` map (`:462-470`), spread `question` onto an entry only when the entry's own state is `asked` and the map has one. A later round that overwrote the key (`:268-271`) has already replaced the verdict, so a stale question cannot reach a non-`asked` cell.

Add `question?: string` to `ActionProgress` (`:149-154`) with a doc line: the evidence of an action whose verdict is `asked`, i.e. the asking action's own words.

## 3. `segTitle` splits `asked` by step

**Where.** `apps/board/src/app/rail.tsx:92-94`. Under `p.state === 'asked'`:

- `p.step` is `proposed` or `merge`: take the first action with `state === 'asked'` and a `question`, and return `${p.step}: held for you — ${clip(question, 120)}`. With none, return `${p.step}: held for you`. **No `p.planned` names in this branch.** That is what stops a never-run `judge:` from being named (K16).
- any other step: today's sentence, unchanged.

Make the split a test on step, not on `plugin` or `name`, for the reason the ticket's Watch out gives. Keep the step set as a named constant beside `segTitle`, with a comment citing `attempt.ts` `verdictOf` (`:433-436`, `signoff` → `asked`) and `humanPlugin.at` (`packages/recipe/src/recipe.ts`).

**Decision: the clip is local.** `said` in `wait-words.ts` is not exported, and `@lingtai/domain`'s `package.json` exposes `.` and `./wait`, not `./wait-words`. Write a four-line clip in `rail.tsx` with the same rule (whitespace-normalise, trim, `n - 1` characters then `…`) and cite `wait-words.ts:80-84` as the rule it copies. Do not widen domain's public surface for this. `rail.tsx` has no `'use client'`, and no client file imports it (only `evidence.tsx` mentions the rail, in a comment, at `:173`), so the import graph is unaffected either way.

**Tests.** Export `segTitle` and test it directly in `apps/board/unit/rail.test.tsx`. Rendered `title="…"` assertions also work, but HTML-escape the question's quotes and make the expected strings noisy. Required cases:

- `proposed` + `conductor:judge` asked with a question;
- `merge` + `conductor:unfixed`;
- `design` asked;
- `implement` asked;
- an old `proposed` asked with `evidence: null` → `proposed: held for you`;
- the K16 fixture: a `judge:` declared at `proposed`, never run, plus a conductor hold. Assert the title does not contain the judge's name.

For the K16 fixture, put one end-to-end case through `progressOf(reduceAttempt(…))` in `apps/board/unit/progress.test.ts`, extending the existing `asked` fixture at `:243-253` and the judge block at `:600`. That proves the question survives the reduction, not just the formatter.

## Checks

`pnpm typecheck`, `HOME=/nonexistent pnpm test`, `pnpm lint`, `pnpm fmt:check`. Every claim here is unit-level, and nothing needs `pnpm test:integration`. The PR also has to:

- carry the operator's screenshot (fixture-driven is fine);
- say that `read-model.ts:355` freezes the line into `WaitStarted` facts, so an un-rebuilt projection shows the old line until `lingtai projection rebuild`.
