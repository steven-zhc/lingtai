---
name: pr-history
description: PRs that ended, numbered as the sentence says, each opened on the host first. A closed PR's tickets are back in the draft.
needs: [project]
params:
  project: the project's name, for example demo
  merged: the numbers of the PRs that merged, separated by spaces
  closed: the numbers of the PRs closed without merging, separated by spaces
---

Run this from this directory, once, with the project's name and the number of every PR that ended. For
"project demo, PR 1 merged and PR 2 closed without merging":

    node make.ts --project demo --merged 1 --closed 2

Repeat a flag for each PR (`--merged 1 --merged 3`). A refusal exits 2 with a usage line; read it and run
again with the flag it names. Each PR lands one ticket of its own, opened in the project's ticket table after
any the ticket seed made. It exits 2 naming `project` when the project is not registered: the project is
never made here.

taken-if: node taken.ts --project {param:project} --merged {param:merged} --closed {param:closed}
