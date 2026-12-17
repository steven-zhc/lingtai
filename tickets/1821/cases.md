## UC1: Scrolling a column to its end shows its last card
- given: pr-history —— project demo has a dozen or so merged PRs, numbered 1 2 3 4 5 6 7 8 9 10 11 12, so the Merged column holds more cards than fit on screen.
- Open /p/demo/pr in a window 800×400.
- Check that the last card of the Merged column is not visible without scrolling, because the column overflows the window.
- do: Scroll the Merged column to its end.
- Check that the last card of the Merged column is now visible.

## UC2: A key chord opens the search
- given: project —— a registered project named demo exists.
- Open /p/demo/pr.
- Check that the page does not show a search box.
- do: Press ControlOrMeta+K.
- Check that the search box is now shown.

## UC3: Hovering an element is carried out
- given: pr-history —— project demo has merged PRs numbered 1 2 3, so the PR page shows cards.
- Open /p/demo/pr.
- do: Hover over the first card of the Merged column.
- Look at the hovered card: does it look different from the cards next to it, for example highlighted or raised?

## UC4: Moving to a tab the page opened
- given: ticket —— project demo has ticket 1, claimed so it is on the board.
- Open /p/demo/ticket/1.
- do: Click the ticket link.
- do: Switch to the tab the page opened.
- Check that the address of this tab is not "/p/demo/ticket/1".
- Check that the address of this tab does not say "about:blank".

## UC5: A case with only a click and a typed value still runs
- given: project —— a registered project named demo exists.
- Open /p/demo/pr.
- do: Click the search control.
- do: Type "demo" into the search field.
- Check that the search field shows "demo".
