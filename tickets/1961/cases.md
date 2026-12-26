## UC1: A ticket with acceptance results opens on Use cases
- given: attempt —— an attempt on ticket 1 of project demo that went red at the build and has acceptance results (results: yes), with nobody asked to decide.
- Open /p/demo/ticket/1.
- Check that the first chip of the attempt stepper says "Use cases".
- Check that the first chip of the attempt stepper is selected.
- Check that the use case blocks on the page count = 3.
- Look at the left column: is each use case a block with a title, a pill and a row of thumbnails, each thumbnail captioned with the step's kind, its line number and its sentence?

## UC2: Use cases has its own address
- given: attempt —— an attempt on ticket 1 of project demo that went red at the build and has acceptance results (results: yes).
- Open /p/demo/ticket/1/use-cases.
- Check that the first chip of the attempt stepper says "Use cases".
- Check that the first chip of the attempt stepper is selected.
- Check that the use case blocks on the page count = 3.
- Check that the page says "attempt 1 · round 0".

## UC3: A thumbnail opens the screenshot large
- given: attempt —— an attempt on ticket 1 of project demo that went red at the build and has acceptance results (results: yes).
- Open /p/demo/ticket/1/use-cases.
- Click the first thumbnail of the first use case block.
- Check that the large screenshot over the page is visible.
- Look at the large screenshot: is it shown at full size over the page, with the step's caption under it?
- Press the right arrow key.
- Look at the large screenshot: is it now the next step of the same use case, with that step's caption under it?
- Press the left arrow key.
- Look at the large screenshot: is it back on the first step of the same use case, with that step's caption under it?
- Press Escape.
- Check that the large screenshot over the page is not visible.

## UC4: A red step says what it read
- given: attempt —— an attempt on ticket 1 of project demo that went red at the build and has acceptance results (results: yes), including a use case that is red at a check.
- Open /p/demo/ticket/1/use-cases.
- Check that the pill of the use case that is red at a check says "red".
- Check that the caption of the failed step in that use case says "got".
- Look at that use case's row: is the failed step's thumbnail red-bordered, with its caption saying what the check read?
- Look at that use case's row: are the steps after the failed step greyed as "not reached", with no image?

## UC5: A passed use case is one line until opened
- given: attempt —— an attempt on ticket 1 of project demo that went red at the build and has acceptance results (results: yes), including a use case that is green.
- Open /p/demo/ticket/1/use-cases.
- Check that the pill of the green use case says "green".
- Check that the thumbnails in the green use case count = 0.
- Click the title line of the green use case.
- Check that the thumbnails in the green use case count = 1.
- Look at the green use case: is it a row of thumbnails like the other use cases?

## UC6: A seed step is a label, not a picture
- given: attempt —— an attempt on ticket 1 of project demo that went red at the build and has acceptance results (results: yes), including a use case whose seed step failed.
- Open /p/demo/ticket/1/use-cases.
- Check that the pill of the use case whose seed step failed says "red".
- Check that the seed labels in that use case count = 1.
- Check that the images in the seed label count = 0.
- Look at that use case's row: is the seed step a small crossed label with the seed's sentence and the reason the seed did not take, in place in the row, with no picture?

## UC7: The attempt is one chip away
- given: attempt —— an attempt on ticket 1 of project demo that went red at the build and has acceptance results (results: yes).
- Open /p/demo/ticket/1.
- Click the chip of attempt 1 in the stepper.
- Check that the chip of attempt 1 in the stepper is selected.
- Click the chip "Use cases" in the stepper.
- Check that the chip "Use cases" in the stepper is selected.
- Check that the page says "attempt 1 · round 0".

## UC8: A ticket with no acceptance results has no Use cases chip
- given: attempt —— an attempt on ticket 1 of project demo that has passed implement and has no acceptance results (until: implement).
- Open /p/demo/ticket/1.
- Check that the chip of attempt 1 in the stepper is selected.
- Check that the chips in the stepper named "Use cases" count = 0.

## UC9: A ticket waiting on a person opens on the attempt being decided
- given: attempt —— an attempt on ticket 1 of project demo that went red at the build with acceptance results (results: yes).
- given: wait —— ticket 1 of project demo is handed to a person after that red build.
- Open /p/demo/ticket/1.
- Check that the chip of attempt 1 in the stepper is selected.
- Check that the chip "Use cases" in the stepper is present.
- Click the chip "Use cases" in the stepper.
- Check that the chip "Use cases" in the stepper is selected.
- Check that the use case blocks on the page count = 3.
