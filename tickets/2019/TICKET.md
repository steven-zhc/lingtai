---
ticket: 2019
title: "evals: layout has four cases on two large, made-up pages"
kind: feature
mode: brief
attempts: 1
spend:
  reported: 1.642519
  estimated: 0
  unpriced: 1
files:
  - apps/cli/integration/evals-layout.test.ts
  - apps/cli/unit/evals-layout-cases.test.ts
  - apps/cli/unit/evals-layout.test.ts
  - evals/layout/cases/align/absent-among-near-names/case.json
  - evals/layout/cases/align/absent-among-near-names/page.html
  - evals/layout/cases/align/edit-under-notices/case.json
  - evals/layout/cases/align/edit-under-notices/page.html
  - evals/layout/cases/align/row-by-title-and-member/case.json
  - evals/layout/cases/align/row-by-title-and-member/page.html
  - evals/layout/cases/space/hours-of-one-branch/case.json
  - evals/layout/cases/space/hours-of-one-branch/page.html
  - evals/pages/make.ts
  - evals/pages/unit/make.test.ts
  - evals/pages/unit/pages.test.ts
  - tickets/2019/design.md
landed: 2027-01-01
domain:
  - evals/pages/make.ts
  - "layout eval cases: align/row-by-title-and-member"
  - "layout eval cases: align/absent-among-near-names (held out)"
  - "layout eval cases: space/hours-of-one-branch"
  - "layout eval cases: align/edit-under-notices (held out)"
  - evals/pages/unit/make.test.ts
  - evals/pages/unit/pages.test.ts
  - apps/cli/unit/evals-layout-cases.test.ts
  - apps/cli/integration/evals-layout.test.ts
  - tickets/2019/design.md
summary: "Added four `layout` eval cases (two held out) on two large, made-up
  library pages, generated as fixed text by a pure `evals/pages/make.ts` script,
  so `layout` has 24 cases and no old case changed. The 20 of 24 shared-case
  ratio stays above the 80% line that allows comparison advice, and the expected
  results are fixed: change the page, not the expectation, if one fails."
---

# #2019 evals: layout has four cases on two large, made-up pages

- [design.md](design.md)
