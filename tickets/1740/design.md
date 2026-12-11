Nothing to add beyond the ticket. Its fix is the whole change, and the code matches what it describes.

- `apps/board/src/app/globals.css:3552` is still `.steprows { display: grid; }`, with no track set.
- The ticket's comment pattern is already there to copy. `.atab` at `:2344`–`2347` says *"an `auto` track is as wide as its longest `pre`, so `.sraw` never gets to scroll. A new grid under the record needs the same line."* `.rbody` at `:2359`–`2360` uses the short form: *"Capped for the reason `.swhy` gives; see `.atab`."*
- I found no other grid without a set track under the step list. `.rpart` (`:2362`) already has the cap. `.srow > summary` (`:3554`) is a flex row, and `.said1` (`:3578`) already has `min-width: 0`, so it starts ending in an ellipsis once the track is capped.
- Nothing here can be checked by a unit test. The proof is the screenshot step in the acceptance cases. `pnpm fmt:check`, `pnpm lint`, `pnpm typecheck` and `pnpm test` only show that nothing else broke.
