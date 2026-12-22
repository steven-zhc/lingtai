# Example cases

## UC1: A normal attempt's steps stay inside its card
- given: attempt —— project demo, ticket 1, an attempt that has run through review, with a long worktree path on the admit row.
- Open /p/demo/ticket/1 in a window 1857×900.
- Check that the attempt card's step rows, including admit, prepared, design, implement, build and review, all end at or before the card's right edge.
- Check that the line "claim passed with nothing to say" ends at or before the attempt card's right edge.
- Check that nothing inside the attempt card reaches the right-hand column beside it or the edge of the page.
- Look at the screenshot: do the one-line step summaries end in an ellipsis instead of running past the card?

## UC2: A long line in a step is still readable
- given: attempt —— project demo, ticket 1, an attempt whose build step went red with this one-line evidence: "error: build failed in /Users/someone/lingtai/worktrees/ticket-1740/apps/board/src/app/components/with/a/very/long/path/that/keeps/going/and/going/and/going/past/any/card/width/unless/it/scrolls/sideways/inside/its/own/box.tsx at line 1234 column 56 while compiling the module graph".
- Open /p/demo/ticket/1 in a window 1857×900.
- Click the build step row to open it.
- Check that the opened evidence box is no wider than the attempt card and ends at or before the card's right edge.
- Check that the evidence box scrolls sideways, so its content is wider than the box itself.
- Scroll the evidence box sideways to its end.
- Check that the end of the evidence line, "column 56 while compiling the module graph", is visible in the box.
- Look at the screenshot: is the whole card still in view, with no part of the evidence clipped by the card's edge?
