# Design note for #1758: a `given:` line runs its seed's `needs` chain

## Where it goes

All the new behaviour goes in `packages/verify/src/seed-loop.ts`. The port's shape stays as it is (`ports.ts:46-58`). `seed-port.ts` and `verify-seed.ts` each get one optional pass-through so `seed run` can print, and `verify-machine.ts` does not change.

Today the port is a single closure (`seed-loop.ts:143-312`). Split it into three parts:

- **`chainOf(name, seeds): SeedEntry[]`**: pure and exported. It walks `needs` depth-first in the order they are written and emits a seed after all its parents (post-order). A name already emitted is skipped, which runs a diamond once. It does not need to handle failure, because `checkNeeds` has already refused cycles and unknown or refused needs (`seeds.ts:206-252`). That covers only the needed seeds. The named seed itself still goes through today's not-found and refused path (`seed-loop.ts:164-171`) before the walk starts.
- **`runOne(seed, params, deadline, n)`**: today's turn loop (`:176-311`), moved out with the following changes. Everything it says is still through `refuse`/`didNotTake`.
- **The port**: load, walk, make the params call, then for each seed top-first either pre-check and skip or call `runOne`. Read `cookies.txt` and return `takenWhen` once, after the lowest seed. A lowest seed that ends in `taken-when:` has no `took` line yet: its `takenWhen` carries a `took()` the runner calls once the browser check passes, which writes `<seed>: took` to `seeds.log` and reports it. Today these are inside the `done` branch (`:254-281`). A skipped parent's cookies are already in `{run:dir}`, so reading the file once at the end sees them.

## Decisions the ticket leaves open

**1. The deadline is computed once per line, before the params call.** Today it is set per line at `:174-175`. Move it above the params call so that "the environment deadline binds the whole line" holds. `turns` and `usd` (`:176-177`) become `runOne`-local, so each seed gets its own 20 turns and $0.50. The params call goes through `deps.spent` and is logged (`model call: $x`), but it counts against no seed's $0.50. The lowest seed's `takenWhen.usd` (`:274`) is that seed's own spend only, because `run.ts:355` says *"its deadline and dollars bind it"*.

**2. Call ids change shape.** Today they are `verify:${runStamp}:seed:${n}:${turn}` (`:188`). With several seeds per line that would collide, and `seed-port.ts:41` warns *"a call id is also a Claude session id"*. Use these instead:
- `…:seed:${n}:params` for the params call;
- `…:seed:${n}:${seed.name}:${turn}` for a seed's turns.

The test at `seed-loop.test.ts:113` (*names each call by the run, the line and the turn*) is rewritten to match.

**3. Params are shell-quoted in `taken-if:` and raw everywhere else.** This is the decision that matters for the Watch-out. A param value is written by a model from a sentence. If `{param:project}` were substituted unquoted into `node taken.ts --project {param:project}`, a value like `my shop` would make the pre-check answer for a different project. A value containing `;` would run something else. That is exactly the wrong-data skip the ticket warns about, and it would pass silently.

So, when `expand` builds a command (the `taken-if:` pre-check and the post-check, `:222`), each value is wrapped in single quotes, with `'` escaped as `'\''`. In the body, the sentence and `taken-when:` the value is substituted raw, because there a model reads it rather than `sh`. Seed authors write `{param:x}` bare and never quote it themselves. No seed uses `{param:` yet (no matches under `e2e/`), so nothing has to migrate, and #1759's seeds are written to this rule.

`{run:dir}` is still substituted unquoted, as today. This shape does not contradict the ADR's *"expanded as `{run:dir}` is"*: that names the mechanism (`expand`), and quoting is how a model-chosen value is made safe to put inside it.

**4. `expand` does one pass, so a value is never expanded again.** Today it runs a `replaceAll` and then a `replace` (`placeholders.ts:58-62`). Rewrite it as one regex with one replace callback over `run:`, `port:` and `param:`. Then a model's value containing `{run:dir}` or `{port:web}` stays literal text.

`params` is an optional third field on `vars`. That way the existing callers (`environment.ts:127,538-610`) are unchanged and still have no params. A param that is declared but was left empty expands to `''` in commands and the empty string in prose, and `runOne` logs `params <seed>: <name> is empty`.

**5. The read-time refusal goes in `parseSeedMd`, not in `placeholderRefusals`.** `placeholderRefusals` (`placeholders.ts:40`) is the environment's check, reached from `recipe/src/verify-block.ts:136`. Adding `param:` to its `ANY` regex (`:37`) would send `{param:x}` down the port branch (`:50-51`) and refuse it in an environment as *"names a port"*. Instead:
- Add a separate `paramRefusals(text, declared)` to `placeholders.ts`.
- Call it from `parseSeedMd` (`seeds.ts:99-112`) over the whole body. The `taken-if:`/`taken-when:` last line is part of the body, so this covers it.
- Report the first refusal as the seed's reason.

`checkNeeds` already cascades a refused seed's reason to the seeds that need it (`seeds.ts:225-235`).

**6. Validating the params answer.**
- The schema is `{ type: 'object', properties: { <seed>: { type: 'object', properties: { <param>: { type: 'string' } } } }, required: [<every chain seed>] }`.
- Write a check like `asAnswer` (`:123-128`). It requires every chain seed to be present as an object, every key in it to be a param that seed declares, and every value to be a string.
- Any failure goes through `didNotTake`, with the same wording style as `:203-213`: `the params answer was outside the schema: <why>`.
- A declared param that is missing from an otherwise valid answer is not a failure. It becomes `''` and is logged, as in decision 4.

**7. Pre-check and post-check share one helper**, `takenIf(seed, params, deadline)`, built from `:221-247` and returning `{ ok } | { why }`:
- **Pre-check:** non-zero exit or a kill at the timeout means *run the seed*. Nothing is reported as a failure, and the next deadline check decides whether there is time left. `SeedFailed` from the shell and an abort keep today's `refuse` path (`:235-236`).
- **Post-check:** unchanged; a failure goes to `didNotTake`.
- Every seed that ends in `taken-if:`, the lowest included, is pre-checked, but a seed that declares params only when that command names a `{param:}`. A seed with no params has one possible state, so its check is always a pre-check. For a seed that declares params, a command that names none cannot tell which data it is asked about (the shipped `node taken.ts` reads the last `make` intent), so it would report an earlier line's data as this line's: such a seed always runs, and its `taken-if:` is its post-check only.

**8. A not-taken message names the seed only when it is a needed seed.** Use `the seed did not take: "project", which "ticket" needs: <why>`. The lowest seed keeps today's text (`:156`), which matches `run.ts:357`'s `taken-when` wording, so existing assertions on a chain of one stay green. Prefix `refuse` messages the same way, as in `interrupted while running "project"`.

**9. The prompt.**
- `seedPrompt` (`:91-121`) takes `params: Record<string,string>`.
- The `Params:` block, which today holds descriptions (`:97,102`), becomes `Params chosen:` followed by `- <name>: <value>` lines.
- The body is expanded with params (raw, as in decision 3).
- The sentence stays, relabelled as the line's sentence for context. For a parent seed it describes the child's state, and the chosen params are what it acts on.
- `SEED_SYSTEM` (`:30-35`) gains one sentence: *the params are already chosen; use them, do not choose others from the sentence.*

## Printing

**`seeds.log`.** Write the lines through `deps.log`, before any shell runs:
- the existing `=== given:` header (`:161`);
- `=== chain: a → b → c`;
- one `params <seed>: k=v, …` line per seed (`params <seed>: (none)` for a seed with no params);
- per seed, `<seed>: skipped (taken)` or `<seed>: took`.

**`seed run`.** Add an optional `report?: (e: SeedEvent) => void` to `SeedLoopDeps`, where:

```ts
type SeedEvent =
  | { kind: 'chain'; names: string[] }
  | { kind: 'params'; seed: string; params: Record<string, string> }
  | { kind: 'skipped' | 'took'; seed: string }
```

- `SeedPortDeps` (`seed-port.ts:30-54`) passes it through.
- `verify-seed.ts:575-604` supplies it, printing through `printOf(world).out` the way `watchedShell` does (`:238`).
- `verify-machine.ts:488` passes nothing.

The final took / did-not-take line (`verify-seed.ts:688-694`) is unchanged and carries the message from decision 8. Do not make `seed run` tail `seeds.log` instead: the file is written synchronously (`seed-port.ts:108-113`), but parsing it back would couple the CLI to the log's text.

## What breaks that the ticket doesn't list

**The fake model in `seed-loop.test.ts:39-53`.** It answers every `ask` from `replies` in order. After this change every line's first `ask` is the params call, so every test that counts asks, spends or replies shifts by one. Examples are `:161` (*20 model calls*), `:200`, `:258` and `:273`. Route the fake by `callId.endsWith(':params')`: answer that call from a separate `params` option (default `{ [seed.name]: { count: '1' } }`) and record it separately. The existing counts then keep meaning the loop's calls, and `spent` asserts the extra receipt explicitly.

**`apps/cli/unit/verify-seed.test.ts:173` and `:293`.** These fake models reach `seedPortOver`, so they need the same routing. They answer one shape for everything today, so expect them to go red in the same way.

**`seeds.test.ts`.** This gains the undeclared-param refusals. `placeholders.test.ts` gains three tests: the single-pass `expand` (a value containing `{run:dir}` stays literal), quoting a value with a space and a `'`, and `paramRefusals`.

## Tests the Done-when asks for, at unit level

Write these in `seed-loop.test.ts` with a `seeds` list of three seeds (`project` ← `ticket` ← `attempt`), and a fake shell that answers `taken-if` commands by matching on the quoted param.

- **Skipped parent:** the shell's `commands` list holds `project`'s `taken-if` and nothing with `cwd: project.dir` after it. The ticket's *never sent to the shell* means no turn command was sent; the pre-check itself is sent, because that is how a skip happens.
- **Two lines on one port:** the fake shell's state records which `--project 'x'` was made, so the second line with the same value skips and with a different value runs.
- **Diamond:** `chainOf` returns each name once, with parents first.

None of this depends on `pnpm test:integration`, and none of it touches `e2e/seeds/`.

## Edges the ticket doesn't settle

- **Two lines at once.** That does not happen: `run.ts` runs steps one after another, and `lines` (`:133`) is the port's own counter.
- **Interrupt.** Check `deps.signal.aborted` before the params call, after it (as at `:201`), and before each seed's pre-check.
- **`seeds.log` lost mid-chain.** `onLogLost` aborts (`seed-port.ts:111-112`). The next abort check refuses with `interrupted`, naming the seed it was on.
- **Restarts.** A daemon picks this up only after `lingtai restart`, and `seed run` uses it at once. Nothing in the code handles this, and nothing needs to.
- **What a skip really decided.** That is settled by `seeds.log` and not by an event: the `[taken-if] exit code 0` line right after `=== chain:` and before any `[turn 1]` for that seed.

The ADR 0132 in this worktree does not yet carry the quoted chain paragraph. §12 (`doc/decisions/0132-…md:233-263`) still describes one seed per line. That text belongs to #1756. This ticket does not edit the ADR.
