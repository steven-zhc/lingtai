# Acceptance cases for #1821

Cases are a list of use cases. Each use case is a heading and its lines, run in order against the board started by the `web` environment.

## UC1: A person scrolls the PR page to its last card
- given: pr-history —— project demo with twelve merged PRs, numbered 1 2 3 4 5 6 7 8 9 10 11 12, so the last column has more cards than fit in a small window.
- Open /p/demo/pr in a window 1280×400.
- Look at the last column: its last card is cut off or out of sight below the bottom edge.
- do: scroll the last column to its end.
- Check that the last card of the last column is visible on the screen.

## UC2: A person scrolls the whole page when no element is picked
- given: pr-history —— project demo with twelve merged PRs, numbered 1 2 3 4 5 6 7 8 9 10 11 12, so the page is taller than a small window.
- Open /p/demo/pr in a window 1280×400.
- do: scroll the page down to its end.
- Look at the screen after the scroll: is the bottom of the page in view, with the last card readable?

## UC3: A person presses a key chord and the search opens
- given: project —— a registered project named demo.
- Open /p/demo/pr.
- do: press Control+K.
- Check that the search box is visible on the page.
- Look at the search box: is it open and ready for typing?

## UC4: A person hovers over an element that reacts
- given: pr-history —— project demo with twelve merged PRs, numbered 1 2 3 4 5 6 7 8 9 10 11 12.
- Open /p/demo/pr.
- do: hover over the first card on the page.
- Look at that card: does it look different from the cards around it, as a hovered card should?

## UC5: A person carries on in the tab the task page's ticket link opened
- given: ticket —— ticket 1 on project demo with the title "Open the ticket link", claimed so it is on the board.
- Open the task page of ticket 1 on project demo.
- Click the ticket link on the page, which opens in a new tab.
- do: switch to the tab the page opened.
- Check that the address of that tab is the URL the ticket link points to, and do not check its content.

## UC6: A step naming a tab fails when no tab was opened
- given: ticket —— ticket 1 on project demo with the title "Open the ticket link", claimed so it is on the board.
- Open the task page of ticket 1 on project demo.
- do: switch to the tab the page opened, though nothing on the page has opened one.
- Check that this step failed and said that no tab was opened.

## UC7: A case that only clicks and fills still runs
- given: project —— a registered project named demo.
- Open /p/demo/pr.
- Click the search button and type "demo" into the search field.
- Check that the search field says "demo".
