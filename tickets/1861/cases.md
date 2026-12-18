# Cases for #1861

## UC1: a ticket whose build went red is waiting on a person, with the reason and five decision cards
- given: wait —— ticket 1 of project demo has an attempt that went red at the build with the evidence "lint failed: 3 errors in src/a.ts", and the wait seed has handed it to a person.
- Open the task page of ticket 1 in project demo.
- Check that the page shows the ticket as waiting on a person.
- Check that the page shows the reason "lint failed: 3 errors in src/a.ts".
- Check that the page shows exactly five decision cards.
- Check that the cards, from first to last, are fix the refusal, redo the step, start a new attempt, edit the body and start a new attempt, and close.
- Check that none of the cards approves or merges past the red build.
- Look at the task page: is the question readable, and are the five cards laid out cleanly and separated from each other?

## UC2: the board shows the waiting ticket as a real wait
- given: wait —— ticket 1 of project demo has an attempt that went red at the build and has been handed to a person.
- Open the board of project demo.
- Check that ticket 1 is shown as waiting on a person and not as running.
- Look at the board: does ticket 1's waiting mark look like that of a real wait, and is it easy to tell apart from a ticket whose attempt is still running?

## UC3: the reason is the evidence the red attempt was made with
- given: wait —— ticket 1 of project demo has an attempt that went red at the build with the evidence "the acceptance run is red: 2 cases failed", and the wait seed has handed it to a person, with no reason given to the wait seed.
- Open the task page of ticket 1 in project demo.
- Check that the page shows the reason "the acceptance run is red: 2 cases failed".
- Check that the page shows exactly five decision cards.
