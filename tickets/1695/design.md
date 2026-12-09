# Design: #1695 — `{run:dir}`, `{port:<name>}`, `ports`, `ready` as a list, `open`

## One grammar, shared by the refusal and the expansion

Put the placeholder grammar in one pure module, `packages/verify/src/placeholders.ts`, and publish it as a new `./placeholders` subpath export beside `./environment` (`packages/verify/package.json:6-10`). It imports nothing. `@lingtai/recipe` takes it as a workspace dependency. Today its dependencies are domain, env and sandbox (`packages/recipe/package.json:18-20`), so this edits that file and the lockfile.

The module holds:

- **`parsePortValue(value)`** turns a `ports` entry (`free`, an integer, or either with `/tcp`) into `{ want: 'free' | number, tcp: boolean }`, or gives a refusal sentence.
- **`placeholderRefusals(text, declaredPorts)`** finds every `{tmp}`, bare `{port}`, `{run:<x≠dir>}` and undeclared `{port:<name>}` in a text and gives one sentence for each.
- **`expand(text, { dir, ports })`** replaces `{run:dir}` and `{port:<name>}`. Any other `{…}` stays shell text, as `environment.ts:89` says today: *"any other `{…}` is shell text and is left alone"*.

The reason for one module: `verify-block.ts` refuses at resolve and `environment.ts` expands at start. With two regexes, the recipe could accept something the environment then leaves unexpanded, or the reverse. 0132 §5 still holds: the subsystem does not know Lingtai. Lingtai's recipe imports the subsystem's grammar; the subsystem does not import the recipe.

## The schema stays raw: no `z.transform`

In `verify-block.ts:27-38`:
- `ports` is `z.record(z.string(), z.union([z.number().int(), z.string()]))`.
- `ready` is `z.union([z.string(), z.array(z.string()).min(1)])`.
- `open` is `z.string().optional()`.

Every refusal goes in the existing `superRefine`, with `path: ['ports', name]` or `[field]` so that the message names the field and the name.

The parsed values are not transformed into a structured shape. The resolved block is recorded in `StepsResolved.data.recipe.verify` and parsed again from the log (`conduct.ts:2531-2543`). A transform would record its output, and the second parse would then fail on it. `startEnvironment` calls `parsePortValue` itself.

Placeholders are checked in `env`, `setup`, `start`, `ready` (each entry) and `open`. They are not checked in `seed`, `workdir` or `run`, which are not expanded today. Expanding in `seed` belongs to the seed-runner ticket. The message at `verify-block.ts:76` (*"or use {tmp} and {port}"*) changes to name `{run:dir}` and `{port:<name>}`.

Duplicate numbers (`a: 8080`, `b: 8080`) are not refused. The ticket lists its refusals and this is not one of them. It falls out of the port taking below: the second entry finds 8080 held and gets a free port, and the log says so.

## The trap the ticket does not name: an attempt already in the log

`attemptVerifyOf` (`conduct.ts:2527-2545`) reads the verify block recorded on the attempt's **earliest** `StepsResolved` and runs `VerifyBlock.safeParse(rest)` on it (`:2543`). Any failure becomes `'unreadable'`. Two things follow from that:

- `acceptanceScriptCheck` answers `{ _tag: 'Unreadable' }` (`:2576`), which fails closed.
- The cases path becomes `null` (`:4885-4886`).

Every attempt that began before the restart recorded `LINGTAI_HOME: '{tmp}/home'`. The field that settles it is `StepsResolved.data.recipe.verify.environments.web.env.LINGTAI_HOME` on those streams. If `{tmp}` is refused inside `VerifyBlock`, all of those attempts become unreadable. The operator's edit does not fix them, because the earliest event is what gets read.

**Decision: the placeholder refusals apply to today's recipe at resolve, never to a recorded block.**
- Build `Environment` from a factory that takes `{ placeholders: boolean }`.
- Export `VerifyBlock` (placeholders on) and `RecordedVerifyBlock` (placeholders off; the rest stays strict and structural).
- `conduct.ts:2543` parses with `RecordedVerifyBlock`.

The `run:` environment definition is still taken from today's recipe (`conduct.ts:4856`, `verifyOf(recipe).environments[...]`), so nothing old ever gets expanded.

Unit test in `packages/recipe/unit/verify-block.test.ts`: a block with `{tmp}` is refused by `VerifyBlock` and accepted by `RecordedVerifyBlock`. Then extend the existing `casesPathOfRecorded` cases (`:154-170`) with an old-placeholder block.

## `startEnvironment`

### Taking the ports

Factor out `takePorts(ports, bind)`. `bind` is `(n: number) => Effect<{ port; close }, Error>`, and its live version is `listenOn` (`environment.ts:129-141`) changed to **keep each probe listening** until every name has its port, then close them all. Today's `listenOn` closes as soon as it binds (`:136`). Done one name at a time, two `listen(0)` calls could get the same number back. With every probe held open, the OS guarantees the numbers are distinct. Holding them open also means a number declared later finds an earlier `free` probe as held and moves off it.

The race between closing the probes and `start` binding is today's race, and today's answer stays: exit within 300 ms of `ready` answering fails the start (`:467-473`).

A number that cannot be bound logs `port <name>: <n> is held<holderOf(n)>, using <m>`, with `holderOf` from `:192-199`, and takes a free port. There is no lock.

**The unit test injects `bind`** and fails it for 8080. Actually holding a port is a socket, and under 0060 §1 a socket belongs to the integration half. The unit-level claims are:
- two `free` names get two numbers;
- a held number is replaced and the line is logged.

The existing integration suite (`packages/verify/integration/environment.test.ts`) moves to the new names. Nothing can check that suite before the merge: the integration half takes 803 s, against 600 s for an agent's background task.

### The run directory

Keep `mkdtempSync(join(tmpdir(), 'lingtai-env-'))` at `:339`, prefix included. `reconcile` deletes only a directory whose basename starts with `lingtai-env-` (`daemon/src/reconcile.ts:866`).

### The `tmp` key on disk stays

The `tmp` key stays on the **records**: `RecordedGroup.tmp` (`conductor/src/environment-groups.ts:32`), which `reconcile` validates at `:111` and `:151`. It also stays on the `onSpawning`/`onGroup` payloads in `StartOptions` (`environment.ts:60,66`).

The restart that loads this change is the same restart that must read the groups the old daemon wrote. Renaming the key on disk would make those records unreadable at exactly that moment. Add a doc comment saying the key holds `{run:dir}`. Only `RunningEnvironment` changes shape (`:75-85`):

```
dir: string
ports: Record<string, { port: number; tcp: boolean }>
```

`base` stays.

### `ready` and `open`

- Normalise `ready` to an array.
- After expansion, check that every entry and `open` is an http(s) URL. Placeholders make `new URL` fail at resolve, so this stays a run-time `EnvironmentFailed`, as at `:359-368`.
- `base` is `open` itself, not its origin, when `open` is given. Otherwise it is `baseOf(ready[0])`. `run.ts:321` joins by concatenation (`deps.base.replace(/\/$/, '') + step.path`), so `open: http://h:p/app` makes `do: open /x` go to `/app/x` with no change in `run.ts`.
- The polling loop (`:450-486`) keeps a set of URLs that have not answered yet, under one deadline. When it times out, the message lists the ones still missing.
- The 300 ms exit check runs once, after the last URL answers.

### The stop

`stopGroup` (`:205-216`) takes the list of numbers that were actually used and checks each one.

## Who follows the new shape

- `apps/cli/src/verify-machine.ts:342`: `tmp: environment.tmp` becomes `tmp: environment.dir`, which is the record's key.
- `apps/cli/src/verify.ts:44,340`: comments only.
- `apps/cli/src/commands.ts:790,797`: the help text names `{run:dir}` and the ports.
- `apps/cli/unit/verify-machine.test.ts:115-134`: the fake `startEnvironment` returns `dir`/`ports`.
- `packages/verify/unit/environment.test.ts:7-14`: the `expand` test moves to the new grammar.

## Not in this change

`doc/reference.md` and the conducting recipe. The PR body carries the operator's edit from the ticket, and the sentence that the restart refuses the old recipe (`stage: "recipe"`) until that edit is made.
