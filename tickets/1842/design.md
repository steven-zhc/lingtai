## Shape of the change for #1842: `lingtai now` usage and the default project

There are three files to change: `apps/cli/src/cli.ts` (the `now` command), `apps/cli/src/pr.ts` (`chooseProject`) and `apps/cli/src/commands.ts` (`now`'s `usage:`). Tests go in `apps/cli/unit/answer-cli.test.ts`, and `doc/cli.json` and `doc/cli.md` are regenerated with `pnpm docs:cli`. No seed changes.

### 1. Check the issue first, then resolve the project

Today the handler checks the issue before anything else: `if (!Number.isInteger(issue)) return refusal(2, 'usage', …)` (`cli.ts:384–385`). Keep that order, and call `pr.chooseProject` only once the issue is a valid integer. The reasons:

- **`lingtai now` with no arguments prints the usage, whatever is registered.** With no projects, or with two, it does not print `no project is registered` or `name the project`. The first Done-when item only covers the one-project case. Checking the issue first makes the answer the same in all three cases, which is what *every refusal for a missing argument prints one usage* asks for.
- **`now p` and `now p seven` never read the registry.** The existing test at `answer-cli.test.ts:197–202` keeps passing with no project list injected.
- **The registry is read only when an append is about to happen.** That matches the ticket's edge for a failed read: it fails through `orFailed`, and nothing is appended.

Resolution then follows `pr.ts:506–516`: a named project wins, otherwise the only registered one, otherwise a refusal. Pass the result to `nowVerdict` as it is. `refuseIfLocked` already runs on whatever project it receives (`now.ts:26–27`, *"A paused project is refused by name before anything is appended (#992)"*).

The project argument becomes `Argument.String('project').pipe(Argument.optional)`, the same declaration `prProject` uses (`cli.ts:392`). Do not edit the shared `projectArg` (`cli.ts:191`): the other verbs that use it are out of scope.

### 2. Where `NOW_USAGE` lives and what it contains

`commands.ts` holds the definition, and `cli.ts` already imports `definitionOf` from it (`cli.ts:13`). So build and export `NOW_USAGE` in `cli.ts`, not in `commands.ts`, which would have to import itself.

The test file already imports from `../src/cli.ts` (`answer-cli.test.ts:5`, `INTEGER_FLAGS`), so the updated assertion at `:200` can import `NOW_USAGE` from the same place.

Build the string as:
- `definitionOf('now').task` on the first line;
- then each `usage` line that starts with `lingtai `, unchanged.

Leave out the paragraph lines. A multi-line `detail` is fine, because the renderer splits it on newlines: `...under([...v.detail.split('\n'), ...tail])` (`verdict.ts:59`). Under `--json` the same text sits in `detail` (`verdict.ts:68`).

### 3. The `usage:` text, and what `help.ts` does with it

Suggested lines:

```
'lingtai now [<project>] --issue <n> [--json] [--no-color]',
'lingtai now <project> <n> [--json] [--no-color]',
'  <project> defaults to the only one registered.',
```

What `help.ts` does with these lines:

- **Neither invocation is read as a subcommand.** `wordsOfLine` removes `[…]` groups and treats the third token as a subcommand only if it matches `/^[a-z][a-z-]*$/` (`help.ts:57–63`). Here that token is `--issue` or `<project>`, so `now` still has no subcommands.
- **Both invocations are drawn as one block.** Consecutive `lingtai ` lines with no paragraph between them share a block (`help.ts:43–46`).
- **The paragraph must end in a full stop.** `help.test.ts:229` skips its layout checks for a line ending in `[.:;?)]`, so the full stop keeps that test quiet.

Update `examples:` too (`commands.ts:125`): keep the named-project example and add `lingtai now --issue <n>`.

### 4. `chooseProject`'s third parameter

Add `command = 'pr'` as the third parameter and use it in the refusal: `` `name the project: lingtai ${command} <project> (…)` `` (`pr.ts:515`). `now` passes `'now'`; no other call site changes. Two of the ticket's line numbers have moved:

- `verify-init.ts:872` (the ticket says `:861`)
- `seed-branch-live.ts:75` (the ticket says `:132`)

The six `cli.ts` call sites and `verify.ts:195` are where the ticket says.

### 5. How the tests supply the project list

`answer-cli.test.ts` already replaces each verdict module with `vi.mock` (`:10–52`). Mock `../src/pr.ts` with `importOriginal`, and replace only `registeredProjects` with an Effect that reads a `vi.hoisted` list, set per test.

Keep `chooseProject` real, so the test checks the actual wording (`lingtai now <project> (a, b)`). This works even though `cli.ts` loads `pr.ts` through a dynamic `import()` (`cli.ts:400`): `vi.mock` covers dynamic imports too.

Cases to cover:
- **One project, `now --issue 7`:** `seen.calls` gets that project with issue 7.
- **Two projects:** exit 2, both names in the output, and `seen.calls` empty.
- **No arguments:** exit 2, the output contains `NOW_USAGE` and not `Missing required argument`.

### What checks it

Everything here is checked by the unit suite: `answer-cli.test.ts`, `help.test.ts` and `cli-doc.test.ts`. None of it depends on the log or on `pnpm test:integration`.
