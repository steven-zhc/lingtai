# Design: #1800, rollback ends on `next:`

## Where it goes

Change only the success branch of `rollback` in `apps/cli/src/install.ts:576-582`. That branch is the lines after `pointShim(paths, target)`: the `✓` line, followed by the muted sentence that holds the commands. Leave the rest of the function alone.

- **Failures already carry `✗`.** All five refusals in `rollback` (`:555`, `:556`, `:561`, `:567`, `:574`) go through `refuse` at `install.ts:463-466`, which writes `` `${symbol.fail()} ${line}` ``. `apps/cli/unit/layout-625.test.ts:308-309` pins this as `'✗ there is no /nonexistent-625/bin/lingtai to move — …'`.
- **Do not edit `refuse`.** `upgrade` and `uninstall` call it too. That is exactly what the ticket's Watch-out row is about.
- **The "already runs `<target>`" branch (`:569-571`) gets no `next:`.** Nothing changed there, so there is nothing to do next. 0121 §1: *"when something can be done next — a closing `next:`"*.

## The closing line

0121 §1 says *"A command whose next steps are a sequence (`init`, `add`) closes on a numbered `NEXT` block … every other command closes on one line."* Rollback is one of the "every other" commands, so it closes with `renderNextColon` (`output.ts:179-182`, *"The closing `next:` of a command that is not `init`/`add`/`doctor`: flush left, the command in accent (0121 §5)"*). Do not use `renderNextBlock` or `renderNextLine`.

After the `✓` line the output becomes three lines:

1. A `paint.muted` sentence that states the fact and names no command, for example `` `a daemon started from ${shim} keeps running it until it is stopped and started again` ``.
2. A blank line. `status.ts:970` does the same: `[...out, '', renderNextColon(nextCommand)]`.
3. `renderNextColon('lingtai shutdown, then lingtai start')`.

The decision the ticket leaves open is which command goes after `next:`. Today's text names two in order. Keep both, in that order, on the one line. Do not swap in either of these:

- **`lingtai shutdown && lingtai start`** would be wrong. `shutdown` *"appends, returns, and the daemon finishes the pass in flight before it exits"* (CLAUDE.md, 0030). So `&&` starts a second conductor while the first still holds the lock, and that start is turned away.
- **`lingtai restart`** would change the advice, and this ticket is layout only. It is also unverified on an installed copy. The `RESTART_GUARDS` table (`restart.ts:600` onward) refuses with `'HEAD could not be checked against the remote — no flag'`, and an unpacked `~/.lingtai/versions/<v>` is not a git checkout. Whether that refusal fires there is an open question for its own ticket, not something to assume in this one.

Leave `upgrade`'s own muted sentence at `install.ts:542-546` alone. It has the same problem (`lingtai rollback` and `lingtai start` inside muted prose), but it belongs to `upgrade`'s ticket.

## How it is tested without `test:integration`

The success branch needs a real `~/.lingtai/versions/<v>` and a spawned binary: `versionRuns` (`install.ts:310`) and `pointShim` (`:298`) both touch them. Its only tests today are in `apps/cli/integration/install.test.ts:276-310` and `:724-731`. That half takes 803 s and cannot run in this pass.

So the unit-level check has to come from somewhere else:

- **Move the closing lines into an exported pure function** in `install.ts`, for example `rolledBack(shimPath, shim, target): string[]`. It returns the `✓` line, the muted sentence, `''` and the `next:` line. `rollback` logs each line it returns.
- **Test that function in `apps/cli/unit/layout-625.test.ts` with fixed versions.** That file already sets `NO_COLOR=1` in `beforeEach` (`:35-42`), which gives the "colour off" test in Done-when.
  - The last line is exactly `next: lingtai shutdown, then lingtai start`.
  - No line starts with a space.
  - No line contains `\x1b`.
  - No line except the last contains `lingtai `.
- **Integration assertions.** The `toBe(0)` checks at `integration/install.test.ts:282`, `:310` and `:731` assert only the exit code, as far as the grep shows. If any of them also pins the old muted text, update it to the new lines; do not delete it. It is checked after the merge, not in this pass.

## Not affected

- **`--json`:** `rollback` has no `--json` document.
- **Exit codes:** `0` and `1` stay as they are.
- **stdout/stderr:** `world.log` is the only writer, before and after.
- **No event is appended:** the function is synchronous and never reaches `World`'s log methods.
