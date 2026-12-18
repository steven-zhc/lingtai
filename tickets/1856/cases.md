# Cases for #1856

## UC1: A person opens the PR page and it does not fail on a busy placeholder
- given: project —— a registered team project named demo with no PRs.
- Open /p/demo/pr.
- Check that the page opened and shows the PR board for the project demo.
- Check that no element on the page is still marked as busy once the page has finished loading.
- Look at the page: does it show the PR board's columns or its empty state, and no placeholder bars left where content should be?

## UC2: A ticket's opened tab does not stay busy
- given: ticket —— a ticket numbered 1 on the project demo, claimed so it is on the board.
- Open /p/demo/ticket/1.
- Check that the page opened and shows the ticket's title.
- Check that no element on the page is still marked as busy once the page has finished loading.
- Look at the place line at the top of the page: does it show the bar's views and no placeholder bar left in its place?

## UC3: The ⌘K search results are still waited for
- given: ticket —— a ticket numbered 1 on the project demo with the title "Search target", claimed so it is on the board.
- Open /p/demo/pr.
- Press ⌘K to open the search palette.
- Type "Search target" into the search field of the palette.
- Check that the palette's results list the ticket "Search target".
- Check that no element inside the palette is still marked as busy.

## UC4: A closed palette leaves nothing busy, and reopening it shows loading again
- given: project —— a registered team project named demo with no PRs.
- Open /p/demo/pr.
- Check that no element on the page is marked as busy while the search palette is closed.
- Press ⌘K to open the search palette, then press Escape to close it.
- Check that no element on the page is marked as busy now that the palette is closed again.
- Look at the page: is the palette gone, and is the PR board the only thing on screen?
