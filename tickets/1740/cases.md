# Cases for #1740

## UC1: A normal attempt's steps stay inside its card
- given: attempts-past-admit project=steps-inside —— ticket #201 ran through review and waits at proposed, with a worktree path over 100 characters on its admit row
- do: open /p/steps-inside/ticket/201 in a 1857px-wide window
- check: the number of rows (`admit`, `prepared`, `implement`, `build`, `review`) whose right edge is past the attempt card's right edge = "0"
- check: the number of elements inside the attempt card (`.record`) whose right edge is past the card's right edge = "0"
- check: the `.steprows` grid track is no wider than the attempt card = "yes"
- look: the step rows and their one-line summaries all end at the card's right edge. The long worktree path on `admit` ends in an ellipsis. Nothing reaches the right-hand column or the edge of the page.

## UC2: A long line in a step is still readable
- given: attempts-past-admit project=long-line —— ticket #202 went red at build, and its evidence has one 600-character line with no spaces
- do: open /p/long-line/ticket/202 in a 1857px-wide window
- do: open the `build` step row
- check: the evidence block's right edge is no further right than the attempt card's right edge = "yes"
- check: the evidence block's scrollable width is greater than its visible width = "yes"
- do: scroll the evidence block sideways to its end
- check: the end of the 600-character line is visible inside the evidence block = "yes"
- check: the attempt card's right edge is where it was before the scroll, and the card itself has no sideways scroll = "yes"
- look: the whole line can be read by scrolling the evidence block sideways inside its own box. The card does not cut it off.

## UC3: In a narrow window the steps still stay inside the card
- given: attempts-past-admit project=narrow —— ticket #201 ran through review and waits at proposed, with a long worktree path on its admit row
- do: open /p/narrow/ticket/201 in a 600px-wide window
- check: the number of elements inside the attempt card whose right edge is past the card's right edge = "0"
- check: the page has no sideways scroll caused by the step rows = "yes"
- look: the step rows follow the card's width in the stacked layout, and no step text runs off the page.
