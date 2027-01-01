---
ticket: 2036
title: Publish a bilingual guide to Lingtai’s public docs at /llms.txt
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 0.813897
  estimated: 0
  unpriced: 1
files:
  - apps/site/public/llms.txt
  - apps/site/unit/llms.test.ts
  - tickets/2036/design.md
landed: 2027-01-01
domain:
  - llms.txt
  - Install page (/docs/install/, /zh/docs/install/)
  - Tutorial page (/docs/tutorial/, /zh/docs/tutorial/)
  - CLI page (/docs/cli/, /zh/docs/cli/)
  - public sitemap (withTwins / sitemapPages)
  - SITE_URL
summary: Added a hand-written bilingual /llms.txt at apps/site/public/llms.txt,
  with English and 中文 sections linking the install, tutorial and CLI pages, plus
  a unit test that checks its structure, exact URLs, language placement and
  public-sitemap membership offline. The decision was a static file copied
  verbatim from public/, with no generator, route, _headers or build change, and
  the checker kept as a pure function in the test file.
---

# #2036 Publish a bilingual guide to Lingtai’s public docs at /llms.txt

- [design.md](design.md)
