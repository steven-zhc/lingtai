## UC1: The page teaches with the LocalLibrary copy list and no bookstore remains
- Open /docs/acceptance.
- Check that the page says "When a case is red".
- Check that the page says "copy list".
- Check that the page does not say "sold-out".
- Check that the page does not say "Dune".

## UC2: A red is judged line by line by the four causes
- Open /docs/acceptance.
- Check that the heading "When a case is red" is on the page.
- Check that the page says "acceptance-red".
- Check that the page says "code".
- Check that the page says "cases".
- Check that the page says "tooling".
- Check that the page says "flaky".

## UC3: The Express choice shows the overdue copy case
- Open /docs/acceptance.
- Click the "Express" tab of the project choice block.
- Check that the page says "An overdue copy is first, red, and says Overdue".
- Check that the page says "Overdue Copy".
- Check that the page says "2020-01-15".
- Check that the page says "2099-12-31".

## UC4: The Django choice shows Django's own case
- Open /docs/acceptance.
- Click the "Django" tab of the project choice block.
- Check that the page says "A book with some copies available says how many".
- Check that the page says "given:".

## UC5: verify run --env runs given lines
- Open /docs/acceptance.
- Check that the page says "verify run --env".
- Check that the page says "given:".

## UC6: sandbox.required does not refuse a verify step
- Open /docs/acceptance.
- Check that the page says "sandbox.required: true".
- Check that the page says "verify:".

## UC7: The three recipe lines that turn acceptance on are shown
- Open /docs/acceptance.
- Check that the page says "acceptance: claude-code".
- Check that the page says "verify: web".
- Check that the page says "judge: claude-code".
- Check that the page says "when: acceptance-red".

## UC8: The sentence drawing shows the LocalLibrary sentence
- Open /docs/acceptance.
- Look at the drawing of a sentence being translated into steps: does it show a sentence about LocalLibrary's copy list rather than a bookstore shelf?
