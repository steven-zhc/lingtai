---
ticket: 1894
title: "when-it-fails: a red acceptance has its own row — judged per line, a
  seed's fault filed as a held bug, and the ticket goes on"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 1.568274
  estimated: 0
  unpriced: 2
files:
  - doc/when-it-fails.md
  - tickets/1894/design.md
landed: 2026-12-21
domain:
  - doc/when-it-fails.md
  - red acceptance
  - acceptance judge
  - acceptance cause (code, cases, flaky, tooling)
  - tooling line
  - blocked line
  - seed
  - acceptance environment
  - judge (acceptance-red)
  - refusalFixes
summary: The when-it-fails page gets a table row for a red acceptance, where a
  judge gives each failed line one of four causes (code, cases, flaky, tooling)
  and each cause has a defined action. A second row covers an acceptance
  environment that will not start, which goes to a person with no fix round. The
  `run:` checks row is narrowed so it no longer claims every red is answered by
  a rule, and the paragraph below says the acceptance judge is written by hand
  and links chapter 9. The decision is that a seed's tooling fault is filed as a
  held bug in the project, while Lingtai's own tooling faults are not filed in
  the project.
---

# #1894 when-it-fails: a red acceptance has its own row — judged per line, a seed's fault filed as a held bug, and the ticket goes on

- [design.md](design.md)
