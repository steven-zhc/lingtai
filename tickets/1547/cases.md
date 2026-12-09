# 1547: a PR closed without merging is in the Merged column, marked closed

## UC1: a closed PR sits in the last column beside the merged one, newest first
- given: pr-history —— project "demo", PR 1 merged and PR 2 closed without merging
- do: open /p/demo/pr
- check: the title of the board's last column = "Merged"
- check: the names of the PR cards in the last column, top to bottom = "PR 2, PR 1"
- check: the status pill on PR 2's card = "closed"
- check: the status pill on PR 1's card = "merged"
- check: the line on PR 2's card that says what happened to its tickets contains "back in the draft"
- look: in the last column, PR 2's card is told apart from PR 1's at a glance by a muted "closed" pill, and nothing on it is drawn in a red or failure colour

## UC2: a closed PR's card opens its page
- given: pr-history —— project "demo2", PR 1 merged and PR 2 closed without merging
- do: open /p/demo2/pr
- do: click PR 2's card in the last column
- check: the address of the page now open matches /pr/2$
- check: the sentence on the page that says how the PR ended contains "closed without merging"
