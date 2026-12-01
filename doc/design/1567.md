## Design: `add` asks for the sandboxed Claude token only when the recipe needs one and none is set (#1567)

### Where it goes

Write **one builder** in `apps/cli/src/claude-token.ts` and plug it into both live `add` worlds. Neither world builds its own version.

- **Why that file.** The save step it needs, `save`, is private to that module (`claude-token.ts:186` — `const save = (world, token) => setClaudeTokenEffect(…)`). The other pieces it needs also live there: `obtainClaudeToken` (`:146`), `stateOf` (`:177`) and `liveClaudeTokenWorld` (`:263`). Putting the builder there means `save` stays private. A second copy of `save` inside `add-github.ts` would drift: it carries its own success line, its environment-wins line and its refusal line (`:189–195`).
- **Shape.** Something like `addClaudeTokenAsk(world: ClaudeTokenWorld & { kept: string }) => (recipe, flags) => Effect<void, unknown>`. It is an `Effect.gen` with no `async` and no `Effect.run*`, so the ratchet does not move.
- **Two wirings.**
  - `liveGithubDeps.claudeToken` (`add-github.ts:227`).
  - `liveFirstProjectWorld(...).claudeToken` (`first-project.ts:1243`).
  - Each builds its world with `liveClaudeTokenWorld({ ask: liveAsk, log: <that world's log>, machine: liveMachineText(), interactive: <stdin && stdout TTY> })`. This is the same construction `lingtai token claude` uses (`cli.ts:1299–1304`).
- **`init` keeps working as it does today.**
  - `init` builds its own `FirstProjectWorld` with `claudeToken: … askTokenFor(…)` (`init.ts:757`).
  - `liveFirstProjectWorld`'s doc says *"`init` builds its own from `InitWorld` and does not call this"* (`first-project.ts:1236–1237`).
  - On its GitHub path, `init` spreads `liveGithubDeps` and then sets `claudeToken: … askTokenFor(…)` after the spread (`init.ts:817–820`), so its own asker wins.
  - Nothing in `init` changes. Add a test that pins it: `init`'s GitHub deps still call `askTokenFor`'s port, not the new one.
- **Two comments go out of date.** Both say only `init` passes the port: `add-github.ts:210` (*"only `init` passes it — `add` asks the project list alone (0125 §9), so absent asks nothing"*) and `first-project.ts:169–171`. Rewrite both to state the exception.

### Order of checks inside the port (decided here; the ticket gives only the outcomes)

1. **No terminal, or `--defaults` given:** return immediately, with no log line. Do this *before* the reason line.
   - Don't rely on `liveAsk` returning null when there is no terminal (`prompt.ts:259`). By then the reason line would already be logged, and `questionEffect` would turn the null into the refusal *"… needs an answer: pass …"* (`question.ts:193–194`). That names a flag `add` refuses (`cli.ts:1773–1776`).
   - `add` has no `--json`: nothing in `add.ts`, `add-github.ts` or `first-project.ts` reads it. So the terminal check plus `flags['defaults']` (the key `add-github.ts:649` and `first-project.ts:754` read) covers that edge.
   - The port does not receive `deps.interactive()`, so the live builder checks the terminal itself, the same way `add-github.ts:230–233` does.
2. **Read the token state:** `stateOf(world)`. If it is `unreadable`, return; the card's `could not read` row says it. Otherwise check `needsClaudeToken(recipe, state)` (`packages/setup/src/claude-token.ts:72`), and return if it is false.
   - Don't use the machine list's `needed`. It judges *as if none were set* (`machine-list.ts:389`), as the ticket warns.
3. **Ask.**
   - Log the reason line muted.
   - Then ask with `questionEffect` (`question.ts:155`): `choices: ['yes', 'no']`, `fallback: 'yes'`, `command: 'lingtai add'`, `kept: world.kept`.
   - On `no`: log `CLAUDE_TOKEN_SKIPPED` once.
   - On `yes`: run `obtainClaudeToken(world, false)`. A null result logs `CLAUDE_TOKEN_SKIPPED`; a token goes to `save`.
   - Do not reuse `claudeTokenAsker`. It offers `keep / run` and hard-codes `command: 'lingtai init'` (`claude-token.ts:204–228`).

### Ctrl+C: what the stop sentence names (not obvious from the ticket)

On Ctrl+C at a question, `liveAsk` prints `stoppedAtQuestion(shape)` and calls `process.exit(130)` (`prompt.ts:290–294`). The sentence uses `shape.command`, and falls back to *"run it again to start over"* when it has none (`prompt.ts:62–63`).

- The yes/no question carries `command`, so it is covered.
- `obtainClaudeToken`'s **paste prompt** (`claude-token.ts:165–171`) passes neither `command` nor `kept`.
- So the builder wraps `world.ask`: for any shape with no `command` or `kept`, it fills in `'lingtai add'` and the world's `kept`. A Ctrl+C anywhere inside the ask then names `lingtai add` without touching `obtainClaudeToken`, and `init` and `lingtai token claude` see no difference.

Which `kept` to use:

- **GitHub path:** the flow's own `kept` (`add-github.ts:306`, default `KEPT`).
- **Local path:** `world.kept` (`first-project.ts:1269`, *"Nothing was written"*).
- **A branch already pushed on the GitHub path:** by the time of the ask, a branch may already exist (`add-github.ts:701`, *"made … and pushed it"*). The flow already accepts that state: *"a crash between them leaves a branch and no project, and the next add finds the branch exists and uses it"* (`add-github.ts:689–690`). Don't invent a new sentence for it.
- **Ctrl+C while `claude setup-token` runs:** the child gets inherited stdin and stderr (`claude-token.ts:103`). I could not tell from the code what the parent prints in that case. The visual check in *Done when* has to cover it. If the person is left at a bare shell with no sentence, that is a finding for this ticket.

### The card reads the token after the ask (already true; keep it so)

- **Local:** `chooseFirstProjectEffect` calls the port at `first-project.ts:827`, before it returns. The card reads the machine rows afterwards, at `add.ts:315` (`world.machine(result.recipe)`).
- **GitHub:** the port runs at `add-github.ts:703–711`. The card reads at `add.ts:569`, and `entry.machine` is unset for `add`.

Don't move either call. The test for *"a token saved by this ask shows as `set`"* uses a fake `machine` port that reads the same fake `MachineText` the port writes to.

### ADR 0125: the exception is not in this worktree

`6860e1459` amends 0125 §9: *"One machine question is also `add`'s … asked only when the recipe `add` has just written runs `claude-code` sandboxed and no token is set, and never at a terminal that cannot answer"*.

That commit is on `main` but is **not an ancestor of this worktree's HEAD**. Here, `doc/decisions/0125-setup-is-one-module-two-inputs.md:118–119` still says *"`lingtai add` asks the project list. No question is asked outside these two lists"*.

- Don't edit the ADR, and don't treat the old text as a contradiction to resolve.
- The code follows the amendment. The PR should cite `6860e1459` as where the exception is recorded.

### Tests (unit only)

- **The builder:** test it directly over `apps/cli/unit/claude-token.test.ts`'s `world()` fake (`:18`). `sandboxed` (`:16`) is already the recipe that needs a token. Cover:
  - not interactive;
  - `--defaults`;
  - unreadable file;
  - token in the file;
  - token in the environment;
  - sandbox off;
  - `no`;
  - `yes` with a token printed;
  - `yes` falling back to a paste that is empty;
  - the wrapped `ask` carrying `command: 'lingtai add'` on the paste prompt.
- **`add`-level tests** hand in a `claudeToken` port in their fake worlds and assert two things: the port runs before the card's `machine` read, and a port that throws never fails the add. The existing swallows are at `add-github.ts:710` and `first-project.ts:827`.
- **Live worlds:** `first-project.test.ts:598–611` constructs `liveFirstProjectWorld` without running it. Building the new port there must stay free of IO, so `liveClaudeTokenWorld` only computes a path and spawns nothing until it is called.
- **`init`:** a GitHub-path test asserts the deps' `claudeToken` is still the `askTokenFor` one.

`pnpm typecheck` and `HOME=/nonexistent pnpm test` are enough. Nothing here needs `pnpm test:integration`.

### Docs

`doc/cli.md`, `doc/connect-github.md`, `doc/github.md` and `doc/operating.md` all mention `lingtai add`. A grep for an explicit *"add never asks for the token"* sentence found none. Name the page that says it in the PR if one does; editing it belongs to a documentation ticket.
