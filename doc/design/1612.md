# Design note for #1612: credential steps before every `lingtai token <runtime>`

## Where the steps live, and in what shape

Add one optional field to `RuntimeSandboxFacts` (`packages/agent/src/sandbox-facts.ts:14-23`):

```ts
readonly credentialSteps?: { readonly url?: string; readonly lines: readonly string[] }
```

- **Copilot** gets `url: 'https://github.com/settings/personal-access-tokens/new'` and its six lines. Step 1's line also contains the URL as text, so the printed steps read correctly on their own.
- **Claude Code** gets `lines` only.
- **Codex** gets `lines` only.
- **Antigravity** gets nothing. It has `login: null` at `:35`.

The URL is a separate field because the opener needs it as a value. Pulling it back out of a sentence with a regex would break as soon as someone rewords that sentence.

Keep these as data in the leaf module, with no formatter in it:
- No numbering helper or other function that imports anything. The import rule at `apps/board/unit/sandbox-view.test.tsx:847-852` reads the source line by line.
- Number the Copilot lines inside the strings themselves (`'1. Open …'`).
- Do **not** add `tokenCommand: 'lingtai token codex'` to `codex`. The board reads `tokenCommand` only on the `'own token'` branch (`apps/board/src/lib/sandbox-view.ts:690-691`, *"set with \`${f.tokenCommand}\`"*). Codex is `'login readable'` (`sandbox-facts.ts:27`), and Codex keeps no token for Lingtai to set.

## One printer, in `apps/cli`

Add `printCredentialSteps(world: Pick<…,'log'>, id: RuntimeId)` in a new small file, `apps/cli/src/credential-steps.ts`. It reads `sandboxFactsOf(id)?.credentialSteps` and logs each line. If there is nothing to print, it prints nothing.

All three commands call this one function. The no-terminal branch prints steps and then refuses, but `obtainClaudeToken` is never reached on that path, so the steps cannot only be printed from inside `obtainClaudeToken`.

## Order in each command

Unchanged steps come first. The unreadable-file refusal stays the first line (`copilot-token.ts:41-44`, `claude-token.ts:236-239`).

**No terminal.** Today the order is check, then refuse (`copilot-token.ts:45-48`, `claude-token.ts:240-243`). It becomes print steps, then the same refusal sentence.

**Copilot, after keep/replace:**
1. Print the steps.
2. Ask `open it in your browser? (yes / no)`, default `yes`.
3. On `yes`, run `world.open(url)`. If that returns false, or the answer was `no`, log `no browser could be opened here — open <url>`. For `no`, a plain `open <url>` is enough.
4. Show the existing hidden prompt (`:61-68`).

Add `open: (url: string) => Promise<boolean>` to `CopilotTokenWorld` (`copilot-token.ts:18-26`). Wire it in `cli.ts`'s `tokenCopilot` (`cli.ts:1316-1337`) from a lazy `import('./first-project.ts')`'s `liveOpen` (`first-project.ts:1164`). That keeps `copilot-token.ts` free of `node:child_process`, and the unit test passes a fake. Wrap the call in `Effect.tryPromise`, matching every `ask` in the file, and add no `async`. The ratchet is not to move.

**Claude.** Print the steps at the top of `obtainClaudeToken` (`claude-token.ts:148`), before the `askFirst` branch.

That one change covers all three entry points that reach it:
- `claudeTokenCommand` (`:256`)
- `addClaudeTokenAsk` (`:315`)
- the machine list (`apps/cli/src/machine-askers.ts:204`, `obtainToken: () => obtainClaudeToken(tokenWorld, false)`)

The third one is not in the ticket's list. It gets the steps anyway, which is what ADR 0125 §9's *"whether a person runs it or setup runs it for them"* asks for. It is not a separate change.

## `lingtai token codex`: a new file, `apps/cli/src/codex-token.ts`

The world:

```ts
interface CodexTokenWorld extends Pick<QuestionWorld,'ask'|'log'> {
  interactive: boolean
  status: () => Effect.Effect<AuthStatus>
  login: () => Promise<{ code: number | null } | { missing: true }>
}
```

- **Live `status`** is `codexAuthEffect('codex', process.env)` from `@lingtai/agent/auth` (`packages/agent/src/auth.ts:294-296`). Its doc says *"`codex login status`, in the environment a run would get"*. Do not import `@lingtai/agent`'s barrel: `auth.ts:4-10` explains that the barrel needs a database URL.
- **Live `login`** spawns `codex`, `['login']`, with `stdio: 'inherit'`. Its result type copies `SetupTokenRun` and `liveSetupTokenRun` (`claude-token.ts`), with `ENOENT` mapped to `missing`.

The order:

1. If there is no terminal, print the steps, then log `this needs a terminal — run \`codex login\` yourself`, and exit 1. The probe is not run.
2. Run `status()`:
   - `not-installed` (`auth.ts:47`): print the steps, then *`codex` is not installed here*, exit 1. The sign-in instructions are owed even to someone who has not installed Codex yet; nothing is run after the sentence.
   - `signed-in`: log *signed in — <detail>* and ask `sign in again? (no / yes)`, default `no`. `no` exits 0.
3. Print the steps.
4. Run `login()`. A `{ missing: true }` result here (the binary removed between steps 2 and 4) gives the same *not installed* sentence and exit 1.
5. Run `status()` again. `signed-in` logs *signed in* and exits 0. Anything else logs *not signed in — <first line of detail>* and exits 1. A non-zero exit or signal from `codex login` is *not signed in*, exit 1, whatever the status says: an earlier credential left intact must not turn a failed login into success.

## What the change does not touch

- No log event. These commands append nothing today (`copilot-token.ts:6-7`, *"Nothing is appended to the log either"*), so there is no event or field that would settle their behaviour. The unit tests are the only witness, and they are enough: every path here runs against an injected world, so nothing needs `pnpm test:integration`.
- No ADR edit. ADR 0125 §9 already decides this, and the shape above follows it.

## Help text and tests

- The `token` entry (`apps/cli/src/commands.ts:740-766`) changes:
  - `task` becomes *set or sign in to the credential a sandboxed Claude Code, Copilot or Codex run holds*.
  - Add a `lingtai token codex` usage block and example.
  - Add *prints how to get the token first* to the two existing blocks.

  Then run `pnpm docs:cli` and commit `doc/cli.md` and `doc/cli.json`.
- Register `tokenCodex` in `Command.withSubcommands` (`cli.ts:1344`).
- `copilot-token.test.ts`'s `heard` (`:44`) serialises logs and asks together, so it cannot see order across the two. Add a single ordered transcript array that both `log` and `ask` push to. Assert on index order (the step containing the URL, then the browser question, then the hidden prompt) and on `toContain`, never on the full wording.
- For the "steps exist" check, compare against `RUNTIME_SANDBOX_FACTS[id].credentialSteps.lines[0]`, not a literal. A rewording then changes one file.
