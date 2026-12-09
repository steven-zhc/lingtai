The ticket settles every case on its own list, so no questions — only three implementation choices are left, and I've made them below.

**Where it goes**

- **Claude, `apps/cli/src/doctor.ts:3529-3530`.** `NO_CLAUDE_TOKEN_REMEDY` is used for both the failing row and the `ok` row (`:3553`, one `detail:` for both, graded by `named.length > 0`). Replace the constant with the literal `'not set'`. Add `fix` only to the failing branch: `...(named.length > 0 ? { fix: 'lingtai token claude', projects: named } : {})`. The `ok` row then reads `not set` with no `fix`, which matches the Copilot `ok` row.
- **Copilot, `:3597`, `:3607`, `:3615`.**
  - The classic row's detail becomes one short phrase written in doctor (e.g. `a classic ghp_ token`). Do not use `CLASSIC_COPILOT_TOKEN_SENTENCE.replace(...)`. That sentence is the refused run's reason and goes on being edited for that reason, so doctor must stop depending on its wording.
  - Both `not set` rows become `'not set'`.
  - After this, `CLASSIC_COPILOT_TOKEN_SENTENCE` and `NO_COPILOT_TOKEN_SENTENCE` are probably unused in `doctor.ts`. If so, drop their import. `pnpm lint` will flag it otherwise.
- **Codex, `authRowOf` (`:3386-3418`).** Add `...(agent === 'codex' && signedOut ? { fix: 'lingtai token codex' } : {})`. Use the existing `signedOut` (`:3400`, `status.state === 'signed-out'`), so an unrecognised state, which the comment says *"is worded as not starting, never as signed out (#735)"*, gets no `fix`.
  - **Leave the detail alone.** `Sign in to it, or name a runtime this machine has at …` (`:3411`, from `remedyFor` at `packages/setup/src/runtimes.ts:67`, `'sign in to it'`) names no steps and no `config.yml`. It is the row's other way out (change the recipe), not a how-to. The ticket's Fix touches only `fix` here.

**Not touched:** the machine-wide `runtime: signed in` row (`runtimeAuth`, `:1083-1121`). It fails only when *no* runtime is signed in and names none, so it has no single command to give.

**What changes on the card, and why it's fine.** `nextOf` (`:4825-4833`) returns the first `fix` of the first drawn block, failures first and in area order. `toFix` (`:4845`) draws rows with an identical `fix` once. So when one signed-out Codex is named at several keys (`runtime: alpha signed in`, `steps: alpha codex signed in`, and discuss/triage, which reach `authRowOf` through `dispatchedAuthRow` at `:3745`, `:3784`, `:3815`), the card now shows one block, where today it shows one per row.

- That merging is intended. But any test that counts drawn blocks or matches `--verbose` text for a signed-out Codex will move. Check `apps/cli/unit/doctor-titles-projects.test.ts` (`:167`, `:216-267`) and `doctor-render.test.ts` before calling it unrelated.
- The discuss row is downgraded to `warn` by its caller (`doctor-titles-projects.test.ts:308`). It keeps the `fix`, and when it's the only problem the `warn` block names the command.

**Tests**

- **`authRowOf` is not exported**, and neither is `dispatchedAuthRow` (`:3333`). Don't export it for the test. Go through the doctor entry point with an injected `checkAuth`, the way `doctor-titles-projects.test.ts:160-220` already does:
  - `codex` with `state: 'signed-out'` → `fix: 'lingtai token codex'`;
  - `codex` with `state: 'did-not-start'` → no `fix`;
  - a `claude-code` runtime signed out → no `fix`.
- **The card's `next`:** `nextOf` is exported and already unit-tested (`doctor-render.test.ts:370`, `expect(nextOf(rs)).toBe('lingtai projection rebuild spend')`). Use it for the Done-when line: feed it the row `claudeTokenRow` produces with one sandboxed project named, and nothing else failing, and expect `'lingtai token claude'`. Testing `init.ts:964` itself adds nothing, since it reads `said.done.next` and nothing else.
- **Unit tests are the only check.** Every claim here can be checked in `pnpm test`; nothing depends on `pnpm test:integration`.
