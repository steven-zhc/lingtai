---
ticket: 1898
title: "plugins/judge: the when list is the one the code takes, and
  acceptance-red has its example and its four causes"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 1.553994
  estimated: 0
  unpriced: 2
files:
  - doc/plugins/judge.md
  - tickets/1898/design.md
landed: 2026-12-21
domain:
  - JudgeWhen
  - RETIRED_JUDGE_WHEN
  - NamedJudgeWhen
  - BUILT_IN_FOR
  - acceptance-red judge
  - judge plugin page (doc/plugins/judge.md)
  - recipe judge declaration
summary: The `judge:` plugin page now lists the eighteen `JudgeWhen` reasons the
  code accepts, not the twelve it used to, and drops `nothing-produced`, which
  is retired. It gains an `acceptance-red` example and a table of its four
  causes, and it says which reasons a recipe may not declare a judge for
  (`nothing-produced`, `implementer-disagrees`, `cases-disagrees`,
  `sandbox-refused`, `environment`) and why. The decision is that the page
  follows `JudgeWhen` and the refusal messages in the code, not the ticket's
  hand-copied list.
---

# #1898 plugins/judge: the when list is the one the code takes, and acceptance-red has its example and its four causes

- [design.md](design.md)
