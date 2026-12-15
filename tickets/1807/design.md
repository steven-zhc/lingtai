# #1807 design: a source scan that holds every command module to `output.ts`

## Where it goes

Add one new file, `apps/cli/unit/output-only.test.ts`, and one ADR edit. Do not change any command module. The scan reads source text, which is the same move `packages/event-store/unit/on-postgres.test.ts` and `apps/cli/unit/one-parser.test.ts:22` make (`readFileSync(... '../src/lingtai.ts' ...)`). So it belongs in the unit half and runs under `pnpm test`. No integration check is involved.

## Decision 1: parse with the TypeScript AST, not a regex

The ticket points at `on-postgres.test.ts`, but that file's regex-plus-comment-stripping approach (`on-postgres.test.ts:69`, `:72`) is not enough here. The check has to know three things a regex cannot reliably tell:

- whether a literal is an argument to a sink;
- where a template's literal text ends and `${…}` begins;
- whether an escape sits in a regex or in a string.

`typescript` is already a devDependency of `apps/cli` (`apps/cli/package.json:40`). Use `ts.createSourceFile` and walk the tree. Two things follow from that:

- Comments drop out with no extra code. Keep `on-postgres.test.ts:56`'s rule anyway: *"Code only, never prose."*
- `RegExpLiteral` nodes and the arguments to `new RegExp(…)` are never inspected. That is the narrowness the *Watch out* row asks for. The current tree has two cases it covers:
  - `claude-token.ts:43`: `const CSI = /(?:\u001b\[|\u009b).../g`
  - `prompt.ts:86-87`: `new RegExp(\`${String.fromCharCode(27)}\\[...`

  The tree would flag both if escapes were matched anywhere in the file.

## Decision 2: what counts as a sink

A sink is a call whose callee is one of:

- a bare identifier `log`, `err` or `error`;
- a property access whose name is `log`, `err` or `error`, on any receiver except `Effect`, `Console` and `Logger`.

So `world.log`, `world.err`, `deps.log`, `options.err`, `console.log` and `console.error` are all sinks.

`world.err` is not named in the ticket, but include it. It is stderr's twin of `world.log`: 110 calls against 214, and `seed-branch.ts:994-996` writes indented lines through it (`world.err(\`  git -C ${mergePath} status\`)`). Leaving it out would leave half of every command's output unchecked.

Do **not** add `.write` (`out.write`, `process.stdout.write`). The only module drawing through it with its own styling is `prompt.ts`, which is the clack prompt frame (`prompt.ts:174`: `styleText('gray', clack.S_BAR)`). That is the *"a prompt"* the *Watch out* row says the test must not flag. `styleText` calls are not literals and are out of the scan for the same reason.

## Decision 3: which literals are checked

Three kinds of literal are checked:

- A `StringLiteral`, `NoSubstitutionTemplateLiteral` or `TemplateExpression` that is the sink's argument, or appears inside it (for example `log(lines.join('\n'))`).
- An array a sink prints. The array is an identifier bound **in the same file** to an `ArrayLiteralExpression`, or one that receives `.push(<literal>)`, and that identifier is used in one of three ways:
  - it appears inside a sink's argument;
  - it is the iterable of a `for…of` whose body calls a sink with the loop variable;
  - it is the receiver of `.forEach(<sink>)`.

  Its element and push literals are checked.
- Nothing else. A render function that returns `string[]` to a caller in another file is not followed. That keeps the test narrow by design, and the renderer tests in each sibling ticket hold those functions.

The checks on each literal:

- **Leading spaces.** The literal's own text starts with a space, or contains `\n` followed by a space. For a template, only the head and the span texts count. `\`  ${line}\`` fails (`seed-branch.ts:665`). `\`${a}  b\`` passes. A blank `''` passes.
- **Escape codes.** The cooked text contains U+001B or U+009B, or the argument contains a `String.fromCharCode(27)` call.

Bold is not checked separately. Bold comes from `paint` (0121 §2 says *"`fail`, which carries it in `colour.ts`"*), so a hand-written bold is an escape code and is caught by the escape check.

## Decision 4: which files are scanned

Scan every `*.ts` in `apps/cli/src`. It is flat today: `find apps/cli/src -mindepth 2 -name '*.ts'` finds nothing, but recurse anyway. Skip `output.ts` only.

The ticket's other exception, `colour.ts`, is `packages/env/src/colour.ts`, outside the scanned tree. Name it in the test's doc comment so nobody adds an `apps/cli/src/colour.ts` exception that matches nothing.

Do not scope the scan to "command modules". Helpers like `verify-print.ts` and `setup-card.ts` draw for commands, and a list of which files are commands would drift.

## Decision 5: the allow-list

The allow-list starts empty. Add an entry only for a hit the scan actually finds under one of the two clauses 0121 exempts:

- **A run's own lines.** 0121 §5: *"A command that follows a stream (`attach`) … its lines are the run's own (0034 §8)."*
- **Help prose.** 0121 §4: *"Help prose is the one thing the command wraps."*

Each entry is `{ file, literal, clause }`, keyed on the literal's exact source text, never on a line number. A line number would turn red whenever an unrelated line moved, which is a cost to every later ticket.

Copy `on-postgres.test.ts:88`'s `stale` check: an entry whose literal is no longer found fails the test, so the list cannot outlive what it excused.

One case to get right: an exemption covers the run's text, never an indent the command adds to it. `seed-branch.ts:665`'s `world.log(\`  ${line}\`)` is the command's indent on the seed's lines. That is a violation for `seed branch`'s own ticket (the fix is `under(lines)`, `output.ts:76`), not an allow-list entry.

## Decision 6: the failure message

Print one line per hit, with the file and line number, the literal, the clause and the fix. Line numbers appear only in the message, never in the assertion. Exact wording:

- **Leading space:** `apps/cli/src/x.ts:123  \`  ${line}\`  — 0121 §1, "Indentation has two levels and no third … no command writes its own leading spaces": build it with section()/under()/thing()/keyValues() from apps/cli/src/output.ts`
- **Escape code:** `… — 0121 §2, "Symbols and colour come from packages/env/src/colour.ts": draw it with paint/symbol, or label() for a badge`

## Decision 7: test the detector on fixed source

Add a second `describe` that feeds `ts.createSourceFile` a handful of inline source strings, so a change to the detector shows up in a unit test rather than on the tree.

- **Must be hit:**
  - `log('  x')`
  - `world.err(\`  ${a}\`)`
  - `const l = ['a', '  b']; for (const s of l) log(s)`
  - `log('a\n  b')`
  - `log('\u001b[1mx')`
- **Must pass:**
  - a regex containing `\u001b`
  - `new RegExp(\`${String.fromCharCode(27)}…\`)`
  - a comment containing `log('  x')`
  - `Effect.log('  x')`
  - `log(\`${k}  ${v}\`)`
  - `out.write('  x')`

Also add a "finds files to check" floor, as `on-postgres.test.ts` does. That guards against a path mistake that would make the test pass on zero files.

## The ADR edit is not in this worktree yet

The *Not built yet* bullet the ticket says to remove (*"A unit test holds every command to `output.ts` …"*) was added by `f4d6fa947`. That commit, `8047fba82` and `c274a4e4b` are on `main` and **not** on this `HEAD`:

- `git merge-base --is-ancestor f4d6fa947 HEAD` fails.
- `git log HEAD..main` lists 7 commits.
- This worktree's `doc/decisions/0121-the-cli-output-and-input-contract.md:253-257` has only the `init` bullet.

Each of the three commits touches only that ADR file (`git show --stat`). There is a precedent for carrying ADR-only commits to the studio side: `6f483a2e8` on `HEAD` and `68e4f75ab` on `main` are the same 0121 change.

So: if `grep -n "A unit test holds every command" doc/decisions/0121-*.md` finds nothing, cherry-pick the three commits first. Then delete that whole bullet, including its *"Until it exists, `seed list` and `seed show` …"* sentence, in this ticket's commit. Leave the heading-bold bullet and the `init` bullet as they are. This is an edit to a 0100+ topic ADR, which CLAUDE.md says is how a decision changes, so no superseding file is needed.

## When the tree is not green

The ticket is blocked by every sibling ticket, so the scan should find nothing when this runs. On today's `HEAD` it would find at least `seed-branch.ts:665` and `:994-996`.

If a hit remains:

1. Decide whether the detector is wrong, for example a literal that is never printed. If so, narrow the detector and add that case to the fixed-source `describe` as a must-pass.
2. If the hit is real, it is the defect of the sibling ticket for that command. Raise it as a finding naming the `file:line` and the command. Do not fix the command here (*Out of scope: any other command*), and do not allow-list it, since an allow-list entry is only for a 0121 exemption.

## Done when

The ticket's *Done when* is the sibling template. For this ticket:

- The first box is the scan itself.
- The plain-mode box is answered by Decision 7's fixed-input test. No colour-off rendering test is needed, because this ticket renders nothing.
- `pnpm typecheck` and `HOME=/nonexistent pnpm test` cover everything else. The test reads the repository through `new URL('../src/', import.meta.url)`, as `one-parser.test.ts:22` does, so `$HOME` does not matter.
