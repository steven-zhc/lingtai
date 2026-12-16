# Acceptance cases

## UC1: A person scrolls a column to its end and sees the last card
- given: pr-history —— project demo with a dozen merged PRs, numbered 1 2 3 4 5 6 7 8 9 10 11 12, and none closed.
- Open /p/demo/pr in a window 600×400.
- Look at the PR page: does its last column run past the bottom of the window, so that its last card is cut off or out of sight?
- do: Scroll the last column to its end.
- Check that the last card in that column is visible in the window.

## UC2: A person presses a key chord and the search opens
- given: project —— project demo, registered, with no PRs.
- Open /p/demo/pr.
- Check that the page shows no search box.
- do: Press Control+K.
- Check that the page shows a search box.

## UC3: A person hovers over an element that reacts to it
- given: project —— project demo, registered, with no PRs.
- Open /p/demo/pr.
- do: Hover over the search button in the page header.
- Look at the search button: does it look different from before the pointer was over it, for example highlighted or with a hint beside it?

## UC4: A person follows the ticket link into the tab the page opened
- given: ticket —— project demo with ticket 1, claimed so it is on the board.
- Open /p/demo/ticket/1.
- do: Click the ticket link on the task page.
- Check that the address of the page is the ticket's own URL, the one the link points to, and not an address under /p/demo.

## UC5: A click and a fill still work as before
- given: project —— project demo, registered, with no PRs.
- Open /p/demo/pr.
- do: Click the search button in the page header.
- do: Type "demo" into the search field.
- Check that the search field shows "demo".
