The tree this work runs in has neither the format the ticket cites nor its fixture. ADR 0132 and experiment 022 are only on local `main` (`48c75d7c9`, `2ef32c588`). They are not ancestors of `HEAD` and not on `origin/main` (`git merge-base --is-ancestor` fails for both). So `doc/experiments/022/runner.mjs`, `doc/experiments/022/1547.md` and `doc/decisions/0132-…md` don't exist here. Read them with `git show main:<path>`. Don't check out or cherry-pick the 022 directory into this branch.

# Shape for #1640

## Where it goes

- `packages/verify/package.json`: `@lingtai/verify`, built like `packages/github/package.json:1-20` (`private`, `"type": "module"`, `"exports": { ".": "./src/index.ts" }`, `"typecheck": "tsc --noEmit"`).
  - **No `effect` dependency and no `dependencies` at all.** It does no IO, and ADR 0132 §5 says *"`@lingtai/verify` … does not know Lingtai"*. That rules out `@lingtai/domain` too.
  - The devDependencies are the same three as github's.
  - Run `pnpm install` so `pnpm-lock.yaml` gains the importer. A missing lockfile entry fails before any test does.
- `packages/verify/tsconfig.json`: the one line from `packages/telegram/tsconfig.json:1`.
- `packages/verify/src/script.ts`: the types and `parseScript`.
- `packages/verify/src/index.ts`: re-exports them.
- `packages/verify/unit/parse-script.test.ts`: the tests. It is picked up by `vitest.config.ts:72` (`'{apps,packages}/*/unit/**/*.test.ts?(x)'`) with no config change.
  - Import `../src/index.ts`, not the package name. The root `package.json` lists no workspace package, so nothing has linked `@lingtai/verify` into a `node_modules`.
- `packages/verify/test/1547.md`: the fixture, copied byte for byte from `git show 2ef32c588:doc/experiments/022/1547.md`.
  - `test/` is the place for fixtures that aren't tests (CLAUDE.md: *"a `test/` for the shared contract suites and fixtures that are not themselves tests"*).
  - The unit test reads it with `readFileSync`. Reading a committed repo file is already done in the unit half: `packages/conductor/unit/recorded-recipe.test.ts`, `packages/actions/unit/tamper-watch.test.ts`, and the ratchet itself.
- `packages/domain/unit/effect-ratchet.test.ts:38-52`: append `'packages/verify'` to `PACKAGES`.
- `packages/domain/unit/effect-ratchet.baseline.json`: add the `0/0` row. Every existing row there is already `0/0`, so "no other number changes" is easy to check by eye.

### Checking the "loads" item

`node -e "import('@lingtai/verify')"` **fails from the repository root**: nothing there depends on the package. Run it from `packages/verify`, where Node resolves the package's own name through its `exports` (self-reference). Node 26 strips the `.ts` types.

## The types

The result is a plain discriminated union, not an Effect and not a thrown error. It is a pure function, and the runner in #1641 decides what a refusal costs.

```ts
type Step =
  | { kind: 'given'; line: number; name: string; args: unknown }      // args already JSON.parse'd
  | { kind: 'open'; line: number; path: string }                      // `do: open /…`
  | { kind: 'do'; line: number; instruction: string }
  | { kind: 'check'; line: number; description: string; op: '=' | 'contains' | 'matches' | 'count ='; expected: string }
  | { kind: 'style'; line: number; property: string; description: string; expected: string }
  | { kind: 'look'; line: number; question: string }
type UseCase = { name: string; line: number; steps: Step[] }
type Refusal = { line: number | null; text: string; reason: string }
parseScript(text): { ok: true; title: string | null; useCases: UseCase[] } | { ok: false; refusals: Refusal[] }
```

- **`open` is its own kind.** ADR 0132 §2 gives `do: open /path` a different owner (*"code: navigation, no model"*) from `do: <instruction>`. The runner splits them the same way (`runner.mjs`: `step.kind === 'do' && step.text.startsWith('open /')`). Only `open ` followed by `/` counts as navigation; `do: open the menu` is an instruction.
- **`style` is its own kind**, for the same reason: in §2 its owner reads `getComputedStyle`, not text.
- **Every step carries its 1-based line number.** #1641's results and #1644's report will want to point at it, and it costs nothing here.
- **The parser collects every refusal, it does not stop at the first.** The ticket says *"a refusal naming each bad line"*; the runner's `throw` stopped at one.

Write type aliases and union literals, not `enum` (`tsconfig.base.json:17`, `"erasableSyntaxOnly": true`).

## The line grammar: decisions the ticket leaves open

### Lines and headings

- Split on `/\r?\n/`. Numbering starts at 1.
- A step line is the trimmed line, with one optional leading `- ` removed, that starts with `given:`, `do:`, `check:` or `look:`. The step words are case-sensitive.
  - `1547.md` writes every step as a `- ` bullet. That is the runner's requirement (`line.startsWith('- ')`). The ADR's text (*"each line one step beginning with"*) is satisfied by both forms, so accept both.
  - Anything else is prose and is ignored. That includes `Do this…` and `given that…` with no colon right after the word.
- `# ` gives `title`; only the first one is kept. `## ` opens a use case. `### ` and deeper are prose.
- A step before any `## ` is refused at its line: "a step outside a use case".
- No `## ` heading at all gives one refusal with `line: null`.
- A `## ` heading with no steps gives a refusal at the heading's line that names the heading.

### Each step word

Each step word with nothing after it is refused at its line.

- **`given: <name> [<json>]`**
  - `name` is `\w+`, then optional whitespace, then the rest.
  - An empty rest means `args: {}`. That is the runner's default (`m[2] || '{}'`), and #1641 passes the value straight to the seed entry.
  - A non-empty rest that `JSON.parse` rejects is refused at its line, with the parser's message in `reason`.
- **`check:` operator choice.** This is the decision that isn't obvious.
  - An operator is one of `=`, `contains`, `matches`, `count =`, as a whole token with whitespace on both sides, outside a `"…"` span.
  - **The operator is the rightmost such token.** `count =` is one token when `count` sits directly before that `=`.
  - The runner's lazy `^(.*?)\s+(count =|=|contains|matches)\s+(.+)$` takes the *leftmost* one. That misreads a description that itself says *contains*, such as `the cell that contains the total = 5`.
  - The whitespace rule keeps an unquoted regex like `matches ^a=b$` intact.
  - The ticket's case, `check: title contains "a = b"`, has only one operator outside quotes.
  - A line with no operator token gives the refusal *"check needs one of =, contains, matches, count ="*.
- **`check:` expected value**
  - A value that starts with `"` must close with the line's last character `"`. The inside is taken whole, with no escape handling.
  - An unterminated quote is refused.
  - `matches`: the value is checked with `new RegExp(value)` at parse time, and an invalid pattern is refused at its line. This is the same rule as bad JSON: a runner should never find a malformed script half-way through a browser session.
  - `count =`: the value must be a non-negative integer.
  - An empty description is refused.
- **`check: style …`**
  - A check whose text starts `style <word> of ` is a style check and must match `^style ([a-z-]+) of (.+) = (.+)$` (the `=` picked by the same rightmost-outside-quotes rule).
  - Any other operator after that prefix is refused at its line. It is never treated as a plain check of a description that happens to begin "style".
  - Nothing here checks that the property is a real CSS property (that is #1642).
- **`look: <question>`**: any non-empty text.

The refusal `reason` is the sentence a person reads in #1644's report. Write it as the rule that was broken, not a regex dump.

## Edges the ticket doesn't list, decided here

- **Restart, two passes, pause, retry:** do not apply. It's a pure function, as the ticket says.
- **Null or unknown values:** `parseScript('')` gives the no-heading refusal. A `"given": null` JSON value is valid JSON and passes as `args: null`; whether a seed accepts it is #1641's question.
- **Fenced code blocks inside a use case are not special.** A `do:` inside a fence is a step. ADR 0132 §1 defines no fences, and handling them would be a grammar nobody asked for.

## What checks it

All of it is unit-level. Nothing here needs `pnpm test:integration`.

- The `1547.md` test asserts the exact `useCases`: two use cases, 8 and 5 steps, the `open` kinds, `matches` with expected `/pr/2$`, and the `"PR 2, PR 1"` value unquoted.
- One test per refusal in the ticket's Edges, each asserting the `line`.
- One test for the rightmost-operator case above.
- Then the ratchet test `has the counted packages as the baseline keys`, then `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `HOME=/nonexistent pnpm test`.

ADR 0132 is `proposed`, not accepted (*"**Status** proposed · 2026-12-01 · not yet built"*), and nothing here contradicts §1–§2.
