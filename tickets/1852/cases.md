# Acceptance cases for #1852

## UC1: A running ticket's page uses the whole window
- given: attempt —— ticket 1 on project demo has an attempt whose last passed step is implement, so the ticket page is the running page.
- Open /p/demo/ticket/1 in a window 1440×900.
- Check that the ticket's title starts at the same left edge as the logo in the bar.
- Check that the content sits 16 pixels from the left edge and 16 pixels from the right edge of the window.
- Check that the right column sits against the right edge of the content and is not held in a centred column.
- Check that the attempt on the left side fills the space up to the right column.
- Check that there is no grid pattern behind the page.
- Look at the page: does it span the window like the PR page does, with no empty margins on either side?

## UC2: A ticket with no attempt yet uses the whole window too
- given: ticket —— ticket 1 on project demo exists and has no attempt, so Lingtai has not started on it.
- Open /p/demo/ticket/1 in a window 1440×900.
- Check that the ticket's title starts at the same left edge as the logo in the bar.
- Check that the right column sits against the right edge of the content.
- Check that there is no grid pattern behind the page.

## UC3: Under the title there is one line, and no box sits inside another
- given: attempt —— ticket 1 on project demo has an attempt whose last passed step is implement.
- Open /p/demo/ticket/1 in a window 1440×900.
- Check that a single line runs under the title and its facts, and not two lines close together.
- Check that the ticket's box holds its text with no second box drawn inside it.
- Check that the top of the ticket's box has no empty line.
- Check that the "Where it is" box has no second frame inside it.
- Check that the attempt's box has one line under its header, not two.
- Check that no coloured stripe runs down the left edge of the page.
- Look at the page: does every block have one frame and one rule, with nothing drawn twice?

## UC4: The page does not show a grid or a stripe in any state it can reach
- given: attempt —— ticket 1 on project demo has an attempt whose last passed step is build.
- Open /p/demo/ticket/1 in a window 1440×900.
- Check that there is no grid pattern behind the page.
- Check that no coloured stripe runs down the left edge of the page.
- Look at the page: is the area behind the blocks plain, with no pattern or accent line?

## UC5: A long worktree path stays inside its box on the wider page
- given: attempt —— ticket 1 on project demo has an attempt whose admit row carries a very long worktree path, such as the default long path under the environment's home.
- Open /p/demo/ticket/1 in a window 1440×900.
- Check that the page does not scroll sideways.
- Check that the long worktree path stays inside its own box and does not run past the edge of the page.
- Check that the attempt's step rows stay inside the attempt's card.

## UC6: A narrow window still stacks
- given: attempt —— ticket 1 on project demo has an attempt whose last passed step is implement.
- Open /p/demo/ticket/1 in a window 900×900.
- Check that the right column sits under the left column and not beside it.
- Check that the page does not scroll sideways.
- Check that there is no grid pattern behind the page.
- Look at the page: are both columns the full width of the window, with the same 16-pixel edges as the bar?

## UC7: A window just wide enough keeps two columns
- given: attempt —— ticket 1 on project demo has an attempt whose last passed step is implement.
- Open /p/demo/ticket/1 in a window 1100×800.
- Check that the right column sits beside the left column and not under it.
- Check that the right column sits against the right edge of the content.

## UC8: Other pages keep their own width
- given: project —— project demo exists with no PRs.
- Open /p/demo/pr in a window 1440×900.
- Look at the page: does it look as it did before, with nothing changed by the ticket page's width?
