The return shape is not obvious from the ticket, and there are two fakes the ticket does not list.

**`Page.goto` already returns something.** Today `ports.ts:138` is `goto(url: string): Effect.Effect<string | null, PageError>`, documented as *"The note, when the page went on still `aria-busy`; null when it settled clean."* That note comes from `settle` (`playwright.ts:90`, *"Null when the page settled clean."*), and `run.ts:463-464` turns it into `{ status: 'passed', message: note }`. The status has to sit beside the note, not replace it. Change the port to:

```ts
goto(url: string): Effect.Effect<{ note: string | null; status: number | null }, PageError>
```

Write the doc comment so `status` is the main document's final HTTP status after redirects, and null when Playwright returned no `Response` (a same-document navigation). Use a named object rather than a tuple, so no caller can mix up the two nullable fields.

**Adapter (`playwright.ts:233-239`).** Keep the `Response` that `page.goto` returns, call `settle(settlingOf(page))` as now, and return `{ note, status: response?.status() ?? null }`. Leave the order alone: settle still runs after a 4xx. If an error page never settles, the line is red with the unsettled message rather than the status. That is still red at the `open` line, which is what the ticket is about, and a static error page settles on its second snapshot. Do not move the 400 threshold into the adapter. The rule belongs in `run.ts` alone, so the fakes can test it.

**Runner (`run.ts:461-474`).** In the `Effect.map`, set `state.reached = true` first. The server answered, so a later `net::ERR_*` must not be reported as *base not reachable*. Then:
- If `status !== null && status >= 400`, return `fail(\`GET ${url} answered ${status}\`)`. Drop the busy note in this case. `url` is the resolved URL from `resolveOpen` (`run.ts:455`), so the message names the joined path, which is the F5 symptom.
- Otherwise, keep today's `note === null ? ok : { status: 'passed', message: note }`.

Leave the `Effect.catch` branch as it is.

**The `taken-when` goto (`run.ts:425`).** It only reads `went._tag === 'Failure'` and never the value, so the new shape compiles there with no edit. Do not add a status check there; it is out of scope.

**Fakes.** The ticket names `run.test.ts:44` and `translation.test.ts:230`. There are three more, all in `apps/cli`:
- `apps/cli/unit/verify-machine.test.ts:31`: `goto: () => Effect.succeed(null)`.
- `apps/cli/unit/verify-machine.test.ts:817`: `Effect.sync(() => (bases.push(url), null))`.
- `apps/cli/unit/verify-run-seed.test.ts:158`: `goto: () => Effect.void`, inside an object cast `as unknown as Page`. `tsc` will not flag this one. If a case in that file reaches the `open` branch, reading `.status` from `undefined` throws at runtime instead of failing to compile. Change it to return `{ note: null, status: null }` explicitly.

Give all five the default `{ note: null, status: null }` so every existing case stays green. In `run.test.ts`'s `PageOpts`, add `gotoStatus?: number` next to `gotoNote` and build the value from both. The new tests set `gotoStatus: 404` and `gotoStatus: 500`, and assert that the step's status is `failed`, not `broken`, and that the message contains the status and the resolved URL. Add one case with `gotoStatus: 200` and a `gotoNote`, which must still pass with the note as its message. That shows a non-error status keeps today's behaviour.

**Redirects.** The judged status is the final one, as the ticket says. The message still names the requested URL. `page.url()` would name where the redirect ended, but adding that is not needed for this ticket.

**Checks.** Everything above can be checked by `pnpm typecheck` and `HOME=/nonexistent pnpm test`. The adapter change in `playwright.ts` is only exercised against a real browser in the integration half, which cannot run inside a pass. The unit fakes with `gotoStatus` stand in for it, so the adapter edit should stay the one line that reads `response?.status()`.

No ADR is contradicted. 0132 already rules any red line as code or cases, and this adds a new kind of red, not a new route for it.
