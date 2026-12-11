I'm not writing a design note for #1740: the ticket already says everything the implementing agent needs, so the right answer is an empty one.

I checked the ticket's line references against the worktree and they match:

- **The broken rule:** `apps/board/src/app/globals.css:3552` is `.steprows { display: grid; }`, with no `grid-template-columns`.
- **The fix to copy:** `.atab` at `:2347` already has `grid-template-columns: minmax(0, 1fr)`. The comment above it (`:2344`–`2346`) says *"A new grid under the record needs the same line."*
- **The comment to copy:** `.rbody` at `:2360` carries the short one, `/* Capped for the reason `.swhy` gives; see `.atab`. */`.
- **The ellipsis:** `.srow .said1` at `:3578` already has `min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap`. Once the track is capped, a long one-line summary ends in an ellipsis with no further change.

No edge case in the ticket has two readings that would lead to different code, so there's nothing to ask. I made no changes to the worktree.
