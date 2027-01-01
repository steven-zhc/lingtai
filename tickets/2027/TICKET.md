---
ticket: 2027
title: "docs(evals): the README says what a paid run shows on the screen, and
  how often layout asked twice"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 0.857922
  estimated: 0
  unpriced: 1
files:
  - evals/README.md
  - tickets/2027/design.md
landed: 2027-01-01
domain:
  - evals/README.md
  - paid run screen output
  - held-out case
  - call record (call-<n>.json, summary-<n>.json)
  - run times and cost line
  - asking-twice figure (layout evals)
  - case.json (expected.absent)
summary: 'Rewrote `evals/README.md` to match the landed screen formatter: a new
  "On the screen" section describes the start block, wait and finished-case
  lines, and the end-of-run summary. Corrections cover where results are kept
  (an absent `usage` means not recorded), what the times and cost measure (exam
  only, summary excluded), and held-out cases (kept out of tuning, named only
  under `--dry`). The asking-twice figure now cites the one saved run (12 of 72
  graded rounds) with its cases left unnamed, and lists the four causes of a
  second ask rather than treating the rate as a prompt finding.'
---

# #2027 docs(evals): the README says what a paid run shows on the screen, and how often layout asked twice

- [design.md](design.md)
