---
ticket: 1897
title: "team: a red CI is re-run once, and still red opens a pr-fix carrying the
  failure, at most two a PR"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 1.69434
  estimated: 0
  unpriced: 2
files:
  - doc/img/pr-flow.svg
  - doc/team.md
  - tickets/1897/design.md
landed: 2026-12-21
domain:
  - pull request
  - CI check
  - failed job re-run
  - pr-fix
  - Check again (pr retry)
  - "GitHub App permission (Actions: write)"
  - team doc page (doc/team.md)
  - PR-flow diagram (doc/img/pr-flow.svg)
summary: 'When CI goes red, Lingtai now re-runs the failed jobs once; if still
  red it reads the failure and opens a lingtai:pr-fix carrying it, at most two
  per PR, then waits on the person. The team doc merges "CI waits" and "Check
  again" into one section, narrows Check again to the cases where it still
  helps, notes the App needs Actions: write, and redraws the PR-flow diagram to
  show the rerun and pr-fix.'
---

# #1897 team: a red CI is re-run once, and still red opens a pr-fix carrying the failure, at most two a PR

- [design.md](design.md)
