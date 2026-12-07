---
name: pr-history
description: PRs that ended, numbered as the sentence says, each opened on the host first. A closed PR's tickets are back in the draft.
params:
  project: the project's name, for example demo
  merged: the numbers of the PRs that merged, one --merged flag for each
  closed: the numbers of the PRs closed without merging, one --closed flag for each
---

Run this from this directory, once, with the project's name and the number of every PR that ended. For
"project demo, PR 1 merged and PR 2 closed without merging":

    node make.ts --project demo --merged 1 --closed 2

Repeat a flag for each PR (`--merged 1 --merged 3`). A refusal exits 2 with a usage line; read it and run
again with the flag it names. The command makes the project too.

taken-if: node taken.ts
