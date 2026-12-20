The fix is one rule, but the spot where the ticket suggests carrying the flag is where the bug lives. `{ ...input, defaults: true }` at `packages/setup/src/project-preview.ts:80` overwrites the only copy of `--defaults` that the trial walk has. So the shape below separates *the flag* from *the switch is on* in the `SetupInput` the walk receives. It does not try to tell the two apart afterwards inside `DefaultsMode`.

## Where it goes

**1. `SetupInput.defaults` means `--defaults` and nothing else.** That is already its documented meaning: `/** \`--defaults\`. */` at `packages/setup/src/setup-list.ts:194-195`. Both callers set it from the flag: `defaults: flags['defaults'] !== undefined` at `apps/cli/src/add-github.ts:653` and `apps/cli/src/first-project.ts:769`. The only code that breaks this meaning is `project-preview.ts:80`. Change two things:

- Add an optional `switchedOn?: true` to `SetupInput`. It means the defaults switch was already answered yes, earlier in this run.
- In `runSetupList`, start the running state as `let defaults = input.defaults || input.switchedOn === true`. Today it is `let defaults = input.defaults` (`setup-list.ts:254`).

`project-preview.ts:80` then walks the trial with `{ ...input, switchedOn: true }` and leaves `input.defaults` as it was.

Don't flip `defaults: true` and then rebuild the flag from somewhere else. `ctx.flags['defaults']` is reachable, but that would leave two sources for one fact, and the bug came from exactly that kind of drift.

**2. `DefaultsMode` gets the flag as its own field.** Today it is `{ defaults, interactive }`, and its doc says `` `defaults` includes a switch already answered yes `` (`setup-list.ts:34-38`). Add `flag: boolean`, filled from `input.defaults` at the one call site, `setup-list.ts:347`. Keep `defaults` as it is: other entries' `systemDefault`s read it and want the "switch included" meaning.

**3. The trial's rule** (`packages/setup/src/project-list.ts:1646`) becomes:

```
mode.flag || !mode.interactive ? 'no' : 'yes'
```

- Without the flag, `mode.defaults` drops out of the decision.
- Rewrite the comment at `project-list.ts:1644-1645`. It says *"never a default, whether the defaults came from the flag or from a typed yes (#436)"*, and that sentence is where #436 got widened. Say instead that `--defaults` never starts it (#436), that no terminal never starts it, and that the interactive switch does (#1922).

**4. The preview row** (`project-preview.ts:37-47`). Its `because` must read the **live** `input`, not `previewInput`. `previewInput` is hard-wired to `interactive: true, defaults: false` (`add-github.ts:660-662`), so it would say "will run" for `--defaults` too. The precedence becomes:

1. no checkout
2. `--check-build no` → `'declined'`
3. `--check-build yes` → `'will run'`
4. `input.defaults || !input.interactive` → `'defaults'`
5. otherwise → `'will run'`

The text stays as it is (`project-list.ts:204`, *"it runs once you use this setup (--check-build yes)"*). The ticket names it as the text to reuse. The bracket reads as the flag that does the same thing, not as a claim that the flag was given.

## What does not change, and why

**The trial is not asked on the switch path.** With `switchedOn`, `defaults` is true, so the trial takes the `fallback` branch at `setup-list.ts:384`: no question, `asked: false`. Its `write` then runs the port, because the answer is now `'yes'` (`project-list.ts:1662`). This is what "takes the defaults gets the trial run" means. Don't route it through the `trial` asker (`apps/cli/src/project-askers.ts:281`), which would ask *try them once now?* a second time.

**The red loop already asks on a terminal, and needs no change.** The port is `trialPortOver` (`project-askers.ts:336`), and its decision runs through `questionEffect(world, …)` (`apps/cli/src/setup-build.ts:400-409`). That asks `world.ask` whenever no `given` value is passed in, and it never reads `SetupInput.defaults` or `DefaultsMode`. So on the switch path, keep / edit / drop is asked the same way as on the one-by-one path.

Ctrl+C during the run is already a refusal: *"the trial run was interrupted"* (`setup-build.ts:366-368`). Refusals and an `edit` that the flags have already answered propagate through `trial.refused` before `register` runs (`project-preview.ts:84-91`). Don't add a "defaults" branch to the loop.

**The no-terminal, no-flag path never reaches the switch walk.** The switch is skipped there (`setup-list.ts:372-383`), so `ctx.answers.defaults !== 'yes'` and the rest of the list is walked with the live input (`project-preview.ts:107`). The trial then answers `'no'` from `!mode.interactive` and records `because: 'defaults'` (`project-list.ts:1659`). This is unchanged.

**The `--defaults` path with a terminal.** The switch is answered yes at `setup-list.ts:369` from `defaults`. That is the flag, so `mode.flag` is true, the trial answers `'no'`, and the row still says *"the defaults never run it…"*.

## Tests

Put the tests in `packages/setup/unit/project-preview.test.ts`. Drive `runProjectList` with a counting fake `ports.trial`, and have the switch's asker answer yes. Cover these cases, which the ticket's Watch out asks for:

| Terminal | `--defaults` | `--check-build` | Port calls | Trial row says |
|---|---|---|---|---|
| yes | no | none | 1 | — |
| yes | yes | none | 0 | `the defaults never run it; --check-build yes runs it` |
| no | no | none | 0 | `the defaults never run it; --check-build yes runs it` |
| yes | no | none (preview) | — | the preview's `rows` say `it runs once you use this setup` |

Also add one case in `packages/setup/unit/setup-list.test.ts`: `systemDefault` is handed `flag: false, defaults: true` after a switch answered yes, and `flag: true` under `--defaults`. This pins the split in one place.

**What it costs other tests:** any existing test that takes the switch at a terminal, has a `ports.trial`, and has checks will now call the port. Candidates are in `project-preview.test.ts`, `apps/cli/unit/add.test.ts` and `apps/cli/unit/recipe-flow.test.ts`; the `rg` for `defaultsSwitch|defaults: 'yes'` across `packages/setup/unit` and `apps/cli/unit` lists the files. Fix each one by giving it `--check-build no` or a fake port that passes. **Never** fix them by putting `mode.defaults` back into the trial's rule.

The suite itself can't settle this. Nothing here touches the event log, and `pnpm test` plus `pnpm typecheck` are the whole check. No `integration/` file is needed: the unit tests above stand in for the terminal, because `interactive` is an input (`setup-list.ts:192`, *"Never inferred from an asker answering nothing"*).

No ADR in `doc/decisions/` records #436's rule, so nothing needs superseding.
