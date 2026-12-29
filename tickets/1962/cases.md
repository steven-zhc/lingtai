## UC1: A use case says which rounds it was red in
- given: attempt —— an attempt on ticket 1 of project demo, standing until review, with acceptance results over three rounds (until review, results yes, rounds yes), where the use case "Red then green" is red in the first round and green in a later one.
- Open /p/demo/ticket/1/use-cases.
- Check that the title line of the use case "Red then green" has 3 squares.
- Check that the first square on the title line of the use case "Red then green" is red.
- Check that the last square on the title line of the use case "Red then green" is green.
- Hover over the first square on the title line of "Red then green".
- Look at the text that appears on hover: does it name the round that square stands for?
- Look at the squares on the title line of "Red then green": are they small, in a row at the end of the line, with the red one before the green ones?

## UC2: A use case that did not exist in a round has a hollow square
- given: attempt —— an attempt on ticket 1 of project demo, standing until review, with acceptance results over three rounds (until review, results yes, rounds yes), where the use case "Added later" did not exist in the first round.
- Open /p/demo/ticket/1/use-cases.
- Check that the title line of the use case "Added later" has 3 squares.
- Check that the first square on the title line of the use case "Added later" is hollow.
- Look at the first square on the title line of "Added later": is it an empty outline, clearly different from a red square?

## UC3: A use case that could not run in a round has a hollow square
- given: attempt —— an attempt on ticket 1 of project demo, standing until review, with acceptance results over three rounds (until review, results yes, rounds yes), where the use case "Broken once" had a broken step in the second round.
- Open /p/demo/ticket/1/use-cases.
- Check that the title line of the use case "Broken once" has 3 squares.
- Check that the second square on the title line of the use case "Broken once" is hollow.
- Look at the second square on the title line of "Broken once": is it an empty outline, clearly different from a red square?

## UC4: One round only gives one square
- given: attempt —— an attempt on ticket 1 of project demo, standing until review, with acceptance results from a single round (until review, results yes, no rounds).
- Open /p/demo/ticket/1/use-cases.
- Look at the title line of each use case: does it end with exactly one small square, and is none of them missing?
