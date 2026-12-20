**Shape of #1925: `ticket` asks the caller's checkout before refusing**

**Where it goes.** The change is all in `findProject` (`apps/cli/src/ticket.ts:160-193`). Every verb goes through it: `pickProject` (`ticket.ts:230`) is called by `close`, `new` and `edit` (`ticket.ts:394, 717, 801, 902, 1007`), and `readTicketListing` calls it for `list` (`ticket.ts:288`). Change nothing in those callers except to pass the new port along. `chooseProject` itself is not touched (out of scope). `findProject` stays separate because it returns `Picked<ProjectState>` with a `TicketRefusal` code, which `--json` depends on, while `chooseProject` returns a bare name and an `Answered` (`pr.ts:582-605`).

**The new branch.** It replaces the `all.length > 1` refusal at `ticket.ts:183-190`, after the `--project` check and the *none registered* check, which both stay as they are:

- Call `here` with the registered names. `ProjectState.project` is nullable: `readTicketListing` writes `project.value.project!` (`ticket.ts:290`). So build the list as `all.flatMap(p => p.project ?? [])`.
- Exactly one name back: map it to its `ProjectState` and return it.
- Anything else is refused with `code: 'ambiguous-project'`. Do not add a new code. `unit/ticket.test.ts:385-387` pins that code, and a `--json` caller should not have to tell "two matched" apart from "none matched".
- The message lists the matched names when more than one matched, and every registered name otherwise. This is the same choice `chooseProject` makes at `pr.ts:601`: `(matched.length > 1 ? matched : projects)`.
- Keep the `--project <p>` hint in the message, because `ticket.test.ts:342` asserts it.

Update the doc comment at `ticket.ts:154-159` so it states the rule as *named, else only one, else the checkout*. Keep its reason, *"`close <n>` against the wrong project closes a different ticket carrying the same number"*, and add that a checkout match is not a guess, while zero or two matches still are.

**The seam: a new optional `here` on `TicketReading`, with the live port as its default.**

- Add `here?: (names: readonly string[]) => Effect.Effect<readonly string[]>` beside `projects` at `ticket.ts:78-79`. This is the same signature as `ProjectPorts.here` (`pr.ts:577`).
- The default is `(names) => projectPorts.here(names)`, using `projectPorts` from `./pr.ts` (`pr.ts:625`).
- `pr.ts` does not import `ticket.ts`, so this adds no import cycle.
- `ticket.ts` is already loaded lazily by the CLI (`cli.ts:768`), so pulling in `pr.ts`'s imports costs nothing on other commands.
- Thread it through `pickProject` the same way `projects` is threaded today.

Don't read the ticket's *"a default that answers no match"* as the production default: a no-match default would ship the bug unchanged. It means the fake that tests reach for.

**Which existing tests need it.** Only two unit tests reach the new branch, the ones that register two projects with nothing named:

- `ticket.test.ts:332-344`
- the `ambiguous-project` line at `ticket.test.ts:385`

Each gets `here` faked to answer `[]`, written the same way the neighbouring fakes are. Leaving them on the live default would make them call `git` in vitest's working directory and read the real `~/.lingtai` (`checkoutOf`, `pr.ts:615-623`; `loadProjectsEffect`, `pr.ts:631`). Under 0060 §1 that is an integration test hidden in the unit half. Every other test registers one project or passes `--project`, so it never calls `here`.

**New tests** go in `unit/ticket.test.ts`, beside `:332`, all with `here` faked:

1. `list` and `new` act on the one project `here` returns.
2. `here` returning `[]` and returning both names: each is refused, and the message names the right set.
3. `--project zzz` with `here` returning a registered name is still refused with `no-project`. This shows `here` is never asked when a name is given.

The live `here` is the same code `verify` and `seed` already use. Its path, `origin` and seed-mirror matching is `matchCheckout`'s (`pr.ts:549-571`), whose cases are not re-tested here. Only the integration half could show it end to end, and it is not run as part of a ticket; tests 1–3 are the unit-level claims that stand in for it.

**Not decided here, and not needed.** No ADR covers how a CLI command chooses its project, so nothing needs superseding. The change adds no `async` and no `Effect.run*`, so the ratchet baseline must not move.
