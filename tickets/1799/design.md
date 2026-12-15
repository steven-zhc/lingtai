Shape for #1799: `lingtai upgrade`'s layout, nothing else

**1. `install.ts:676-683` is not part of `upgrade`. Leave it alone.**
The ticket lists it under Fix, but that line is inside `uninstall`, which starts at `export const uninstall = (` (`install.ts:594`). It is the event-log warning that comes before `Remove ${what}? This cannot be undone.` (`install.ts:684`). The ticket's own Watch out says to "touch only `upgrade`'s paths", and Out of scope says "any other command, even where it shares a file". Those two win over the Fix row. `upgrade` (`install.ts:477-550`) prints no log notice at all, so this part of the ticket has nothing to do. Say so in the PR body so the reviewer doesn't count it as missed, and leave `paint.fail` at :676 for `uninstall`'s ticket.

**2. A refusal is a `✗` and then plain text, as `refuse` already writes it.**
`refuse` at `install.ts:463-466` writes `` `${symbol.fail()} ${line}` ``: the glyph is red and the sentence is plain. `upgrade-drain.ts:77` and `:90` should match that, so `` log(`${symbol.fail()} not upgrading: …`) ``. Do not wrap the whole line in `paint.fail`. `refuse` itself can't be reused because it takes a `World` and `drainScoped` only has `log`. The ✗ is the "failed" glyph in ADR 0121 §2's table (`| ✗ | fail | failed |`). Keep the wording and the `{ ok: false, code: 1 }` return values exactly as they are.

**3. The drain lines become `paint.muted`.**
At `upgrade-drain.ts:117` ("a drain you asked for is already standing") and `:121` ("draining …"), switch `paint.held` to `paint.muted`. 0121 §2 gives `held` one meaning, "held by a person", so neither line qualifies. `:102-103` ("nothing is conducting …") is already plain; leave it.

**4. The shim line (`install.ts:535`) becomes plain, with no `next:` after it.**
Drop the `paint.held` and keep the sentence, including "lingtai upgrade again picks up where this stopped". The decision here is not to add a `next:` on this path. This line only prints after the drain has already printed its own `✗` line, and the right next command depends on why the drain stopped:
- a doctor failure points at `--despite-doctor`;
- someone else's drain points at `lingtai daemon`;
- Ctrl+C exits 130.

`install.ts` doesn't know which of these happened (`Drained` carries only `code`). 0121 §5 says `next:` goes "only where the refusal names a command", and a fixed `next: lingtai upgrade` would be wrong after a doctor refusal.

**5. The success close (`install.ts:541-546`) ends on `renderNextColon('lingtai start')`.**
Use `renderNextColon` from `output.ts:179-182` ("flush left, the command in accent (0121 §5)"). The line before it keeps its `muted` styling and its text up to "Nothing was started". Drop the clause "— lingtai start runs ${release.version}" from it, because the `✓ … now runs ${release.version}` line above it already says which version runs. Don't write a new renderer. Upgrade prints no list of things, so #1771's list renderer (`things`, `output.ts:121`) isn't needed either.

**6. Don't touch these:**
- The `paint.muted` "already unpacked" line (`install.ts:527-531`).
- The heading (`install.ts:485`).
- `formatFailures`, which `world.ts:306` prints for the drain's doctor gate. That belongs to `restart`'s ticket. Whatever that ticket changes reaches `upgrade` through this call, and this ticket must not pin its output.

**7. Tests**
- **Drain lines:** `apps/cli/unit/upgrade-drain.test.ts` is unit already (it uses `createMemoryEventStore`, `:7`). Add one case with `NO_COLOR=1` that checks the exact lines from `:77`, `:90` and `:121` (`✗ not upgrading: …`, `draining …`) and that no line contains `\x1b`. The existing `toContain` assertions (`:113`, `:128`, `:149`) still pass because the wording doesn't change.
- **`install.ts` :535 and :544:** the only test that reaches these lines is `apps/cli/integration/install.test.ts:215` and `:240`. It's integration-only, which nothing can run within a pass (803 s). The unit-level claim that stands in for it: pull the closing lines out into a small pure renderer in `install.ts`, for example `upgradedLines(paths, pointed, version): string[]` and `shimStillRuns(pointed): string`. Call them from `upgrade` and test them on fixed input in `apps/cli/unit/layout-625.test.ts`. That file already turns colour off in `beforeEach` (`:35-38`) and has an `ESC` check (`:398`). Assert `lines.at(-1) === 'next: lingtai start'`, that no line starts with a space, and that no line contains `ESC`.
- **Integration file:** `integration/install.test.ts` doesn't pin these strings: `:249` checks only "already unpacked". It needs no edit.

**8. What doesn't change**
- Exit codes: 1 and 130 from `Drained.code` at `install.ts:536`, and 0 otherwise.
- stdout: every line here goes through `world.log` or `console.log` (`world.ts:316`).
- `--json`: this path has no `--json` output.

The change only touches rendering, so no event or refusal moves. A reviewer who wants proof can check that the drain still appends the `ShutdownRequested` event, via `requestShutdownUnlessStandingEffect` (`world.ts:310`).
