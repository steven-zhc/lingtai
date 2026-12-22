## UC1: The going-further page continues the LocalLibrary checkout and says nine steps
- Open the going-further tutorial page (tutorial-more).
- Check that the page says "nine steps".
- Check that the page says "locallibrary-local".
- Check that the page says "lingtai init --local locallibrary-local".
- Check that the page does not say "Chapter Garden".
- Check that the page does not say "chapter-garden".
- Check that the page does not say "ten steps".

## UC2: The refusal section uses the operator's failing ticket word for word
- Open the going-further tutorial page (tutorial-more).
- Check that the page says "Watch a check refuse".
- Check that the page says "The author list's heading says how many authors it lists, and its test is wrong on purpose".
- Check that the page says "/catalog/authors".
- Check that the page says "Author List (3)".
- Check that the page says "Author List (2)".
- Check that the page says "Do not run the tests yourself, and do not correct the number before Lingtai's check has refused it."
- Check that the page says "Done when the test expects two, and the project's tests pass."
- Check that the page does not say "Chapter Garden".

## UC3: The hold and approval commands name the LocalLibrary project
- Open the going-further tutorial page (tutorial-more).
- Check that the page says "lingtai approve locallibrary-local".
- Check that the page says "lingtai attach".
- Check that the page says "~/.lingtai/locallibrary-local/recipe.yml".
- Check that the page does not say "~/.lingtai/chapter-garden/recipe.yml".

## UC4: The recipe diagram shows the LocalLibrary and nine numbered steps
- Open the going-further tutorial page (tutorial-more).
- Check that the link "Open the diagram at full size" is on the page.
- Look at the recipe diagram: does it show the path ~/.lingtai/locallibrary-local/recipe.yml, and does it show nine steps numbered 1 to 9?
- Look at the recipe diagram: is the step "proposed" drawn apart from the numbered line, with no number, and does it hold "human: Land this?"?
- Look at the recipe diagram: does it show Express's check, `npm test`, and does it name nothing called Chapter?

## UC5: The pass and waiting diagrams show the LocalLibrary
- Open the going-further tutorial page (tutorial-more).
- Look at the diagram of an attempt passing: does "proposed" have no number, does it show the project's tests as the check, and does it name nothing called Chapter?
- Look at the diagram of an attempt waiting on a person: does it show the command `lingtai approve locallibrary-local --issue N`, and does it name nothing called Chapter?
- Look at both diagrams: are they readable, with no clipped or overlapping text?
