## Design note: #1918, how a case's `open /path` becomes a URL

### Where the change goes

Add one exported, pure function to `packages/verify/src/run.ts`, next to `runSteps`. Something like `resolveOpen(base, path)`. It returns either the URL string, or the reason the step is `broken`, which names both URLs. It does no IO, so it is not an Effect and the ratchet does not count it. Both call sites use it:

- `open` (`run.ts:433`, `const url = deps.base.replace(/\/$/, '') + step.path`)
- taken-when (`run.ts:403`, the same join on the next `open`'s path, or `''`)

When the function returns a reason, the call site returns `broken(reason)` and does not call `page.goto`. Wrap `new URL` in a try/catch that turns a throw into the same `broken`. `environment.ts` already refuses a non-http(s) `open:` (the check that ends near `environment.ts:555`, *"`${field}` is "${url}", which is not an http(s) URL"*), so a throw can only come from a hand-made `RunDeps` in a test.

### Two facts the ticket does not state, which shape the tests

**1. No case can carry a relative path.** `parseOpen` (`cases.ts:168`) accepts only `/^open (\/\S*)…$/`, so every `step.path` that reaches the runner starts with `/`. The ticket wants `books/` → `http://h:1/catalog/books/`, and `open: http://h:1/catalog` + `books/` → `http://h:1/books/`. Neither can be written as a case. Test both by calling the exported helper directly in `packages/verify/unit/run.test.ts`, not through `runCases`. Leave the parser alone: the translation rule is `/path` only (`translation.ts:495`, *"navigate to a path on the application"*), and the ticket says to keep it.

**2. The cross-origin case a parsed case can actually reach is protocol-relative, not `http://…`.** `\/\S*` matches `//other:2/x`, and `new URL('//other:2/x', 'http://h:1/catalog/')` is `http://other:2/x`. A full `http://…` never gets past `parseOpen`. So the origin check, `new URL(...).origin !== new URL(base).origin` → broken, is guarding against `//host` paths. Test it end to end through `runCases`, with a case line `open //h:2/x` and base `http://h:1/catalog/`. Assert three things:
- the step is `broken`;
- the message contains both `http://h:1/catalog/` and `http://h:2/x`;
- the fake page's `goto` was never called.

Put the other two runner-level cases through `runCases` as well, asserting the exact string handed to `goto`:
- base `http://h:1/catalog/` with `open /catalog/books/` → `http://h:1/catalog/books/`;
- a taken-when with no later `open` → the base itself.

The existing tests use `base: 'http://x'` (`run.test.ts:135`, `:607`, `:808`). They stay green and prove nothing about paths. Leave them as they are.

The ticket also wants "no `open:` gives the origin of `ready`". That is `environment.ts:562` (`const base = opened ?? baseOf(readies[0]!)!`), and `baseOf` (`environment.ts:132-139`) already returns `url.origin`. Pin it in `packages/verify/unit/environment.test.ts` if `baseOf` is reachable there; otherwise call `baseOf` directly. It is not a run.ts test.

### `between` needs no code

`runSteps` takes its `deps` from the loop's `current` (`run.ts:769`, `runSteps(uc, page, current, state, done)`), and `current.base` is replaced with `next.success.base` after a restart (`run.ts:753-758`). So `deps.base` at `:403` and `:433` is already the post-restart base. Routing both lines through the helper covers the ticket's `between` edge. Reuse the existing `between` tests' shape (`run.test.ts:978`, `` base: `http://base${next}` ``) only if you want one assertion that the second case's `goto` carries the new origin. It is not required.

`broken(`base not reachable: ${deps.base}`)` (`run.ts:447`) keeps naming the base. Leave it.

### Docs and the ADR: edit in place, which is the house rule here

ADR 0132 is in `doc/decisions/`, so it is a topic ADR. `doc/README.md:81` says a changed decision *"is an edit to its topic's ADR"*, and CLAUDE.md says *"A decision that changes is an edit to its topic's ADR, not a new file beside it."* The append-only rule covers `doc/decisions-archive/`, not this file. The ticket's "edit that line in place" is therefore correct, and no superseding file is wanted.

Four texts change:

- **`0132…md:147-148`**: replace *"a `do: open /path` is relative to it"* with the URL-resolution rule: a path beginning with `/` is on the application's origin. Then `/` itself goes to the site root even when `open:` has a path. Put that consequence in the sentence, because it is what a recipe author will trip on.
- **`verify-init.ts:173`**: the `open` description must say that a case's `/path` goes to the application's origin, not under `open:`'s path.
- **`run.ts:102`**: currently *"`do: open /x` goes to `base + /x`"*. Change it to say this is the address a case path resolves against.
- **`environment.ts:87`**: currently *"`open` when given, else the origin of the first expanded `ready` URL"*. Keep that wording and add what the base is for.

### Commit body

The body must say two things:

- A recipe whose `open:` carries a path, and whose cases were written relative to it, now goes red at its own `open`. Because a 404 still passes `open` (Out of scope), it shows up one line later. No local project is known to do this.
- The daemon needs a restart to pick the change up.

Mention #1825 and #1827 without a closing verb.

### Checks

`pnpm fmt:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`. Nothing here is integration-only. No `e2e/seeds` directory changes.
