# 1703: Lingtai's own seeds are `e2e/seeds/project` and `e2e/seeds/pr-history`, each a `SEED.md` with a `taken-if:`, and `e2e/env/seed` is gone

## UC1: the `project` seed registers a project with no PRs
- given: project { "project": "alpha" }
- do: open /p/alpha/pr
- check: the number of PR cards on the page count = 0
- look: the page shows an empty board for `alpha`, with no error banner and no sign of a missing project

## UC2: the `pr-history` seed makes a merged PR and a closed one, the closed one newest
- given: prHistory { "project": "demo", "merged": [1], "closed": [2] }
- do: open /p/demo/pr
- check: the title of the board's last column = "Merged"
- check: the names of the PR cards in the last column, top to bottom = "PR 2, PR 1"
- check: the status pill on PR 2's card = "closed"
- check: the status pill on PR 1's card = "merged"
- check: the line on PR 2's card that says what happened to its tickets contains "back in the draft"
- look: PR 2's card is told apart from PR 1's by a muted pill, and nothing on it is drawn in a red or failure colour

## UC3: a closed PR's card opens its page
- given: prHistory { "project": "demo2", "merged": [1], "closed": [2] }
- do: open /p/demo2/pr
- do: click PR 2's card in the last column
- check: the address of the page now open matches /pr/2$
- check: the sentence on the page that says how the PR ended contains "closed without merging"
