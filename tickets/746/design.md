# #746: shape

## Where each piece goes

**`packages/domain/src/spend.ts:32-38`**: add `modelFrom: z.literal('config').optional()` to `UsageEntry`, with a doc line saying it is *recorded, not reported*. It goes on the zod object, not on a TS type beside it. `z.object` strips unknown keys, so if `modelFrom` is left off the schema it is dropped silently when `RunSpent` is parsed, and the mark never reaches the log. The `model` doc comment at `:33` ("Absent where the runtime never names one") gains "or, for Codex, its config file names none".

**`packages/domain/src/rate-card.ts:147-165`**: `priceEntry`'s failure union becomes `'no-usage' | 'no-model' | 'unpriced'`. Do the token check (`:154`) first, then `entry.model === undefined` → `'no-model'`. `estimateRow` (`:134-135`) only reads `priced.ok` and needs no change. In `unpricedReason` (`:189`), map `'no-model'` to the new `NO_MODEL_REASON`, and keep the empty-usage line (`:191`) on `NO_USAGE_REASON`. Rewrite `NO_USAGE_REASON`'s doc comment at `:168`, which today says "carried no model or no tokens", to say *no tokens*. Export `NO_MODEL_REASON` from the domain index in the same place `NO_USAGE_REASON` is exported.

**`packages/agent/src/codex.ts`**: three exported pure pieces and one unexported read.

- `codexConfigPath(env: Record<string, string>): string | undefined` returns `env.CODEX_HOME + '/config.toml'`, else `env.HOME + '/.codex/config.toml'`, else `undefined`. Use `join` from `node:path`, which is already imported at `:57`. Treat an empty-string `CODEX_HOME` as unset. This function is the unit test for "the path the run would read, for both env shapes", so the read itself needs no test.
- `readCodexConfig(text): { ok: true; model: string | undefined } | { ok: false; detail: string }` parses with `smol-toml`'s `parse` (imported the way `apps/cli/src/detect-setup.ts:13` imports it). It resolves `profile` first: a string `profile` whose `profiles.<name>.model` is a non-empty string wins, and otherwise the top-level `model` answers when it is a non-empty string. A parse throw becomes `{ ok: false, detail }`.
- `configuredModel(text) => string | undefined` is the shape the ticket names, as a one-liner over `readCodexConfig`. **This is the decision the ticket leaves open.** Its *Fix* asks for a parser `(text) => model | undefined`, and its malformed-TOML edge asks for a run-log note, which a bare `undefined` cannot carry. With two layers, both hold: the Done-when tests use `configuredModel`, and the read uses `readCodexConfig` so the note can name the parse error.
- The read is unexported, a few lines, synchronous `readFileSync` in the same style as `hookWiringAt`'s read at `:882`.
  - `ENOENT` / `ENOTDIR` → no model, no note.
  - Any other error (`EACCES`, `EISDIR`) → `trace.note('codex', '<path>: <message>; the run is recorded with no model')`.
  - `{ ok: false }` → one note naming the path and the parse error.
  - Never throw.

**In `run` (`:1136`)**: compute the recorded model once, before the `new Promise` at `:1178`. After the `hookWiringAt` refusal at `:1142-1161`, so a refused run does not read the file, and before `codexArgv` at `:1170`.

```ts
const recorded = request.model
  ? { model: request.model }
  : configModelFor(request.env, trace)   // { model, modelFrom: 'config' } | {}
```

Both call sites, `:1308` (timeout) and `:1426` (close), pass `recorded` instead of `request.model`. **`codexArgv` is not touched.** `:1059` keeps reading `request.model`, and `recorded` never flows into the argv.

**`codexUsage` (`:483-487`)**: change its second parameter from `model: string | undefined` to `recorded: { model?: string; modelFrom?: 'config' }`, and spread it into the entry. Then a caller cannot set `modelFrom` without a model. Update the doc comment at `:478-481`, which says the model is "absent otherwise". Also update the existing callers in `packages/agent/unit/codex.test.ts` (`:259-275`).

## Tests (all unit, nothing touches the filesystem)

- `packages/agent/unit/`:
  - `configuredModel` cases: top level; profile hit; profile table missing; profile with no model; profile model not a string; `profile` not a string; no `model`; `model = 3`; `model = ""`; malformed.
  - `codexConfigPath` cases: `CODEX_HOME` wins over `HOME`; `HOME` only; neither set.
  - `codexUsage` cases: config model → `modelFrom: 'config'`; recipe model → no `modelFrom`; no tokens → `undefined`.
- `codex.test.ts:273-275` changes meaning. It becomes *carries real tokens with no model when neither the recipe nor the config names one*. It still passes `{}`.
- `packages/domain/unit/`: `estimateRow` gives equal results for the same entry with and without `modelFrom: 'config'`; `unpricedReason` on tokens-no-model, no-tokens, and empty usage.
- `packages/conductor/unit/day-ceiling.test.ts:340`: keep the empty-usage case, and add a tokens-no-model run asserting `no model recorded` in `daySpendText`'s output.

## Docs

- `doc/decisions/0110-…md:284-286`: delete the bullet, as the ticket says.
- **Also `doc/decisions/zh/0110-…md:105`**, the Chinese twin carrying the same *not built yet* bullet. The ticket does not name it, and a stale translation is the one that gets left behind.
- `doc/rate-card.md:129-131`: say the configured model is read from `$CODEX_HOME/config.toml` (else `$HOME/.codex`) of the run's own environment, marked `modelFrom: "config"`, and that a run with tokens and no model reads `no model recorded`.
- `tickets/692/design.md:13-15` describes the helper as it was when written. It is a design record, so leave it.

None of this contradicts 0110. §3 already states the decision, so this is building it, not superseding it.

## Lockfile

Add `"smol-toml": "^1.9.1"` to `packages/agent/package.json`, then run `pnpm install --offline`. Check that `git diff pnpm-lock.yaml` shows only the new importer entry, and commit it in the same commit.

## Checks

`pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, and `HOME=/nonexistent pnpm test`. No claim here depends on the integration half. Whether a real run now records `modelFrom` shows up in the next Codex run's `RunSpent.usage[0].modelFrom` / `.model`. That cannot be checked before the merge, and the `codexUsage` and `codexConfigPath` unit tests stand in for it.
