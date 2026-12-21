---
ticket: 1896
title: "requirements: Chromium for acceptance has its row, fetched with lingtai
  verify install and reported by doctor"
kind: documentation
mode: brief
attempts: 1
spend:
  reported: 0.689319
  estimated: 0
  unpriced: 1
files:
  - doc/requirements.md
  - tickets/1896/design.md
landed: 2026-12-21
domain:
  - doc/requirements.md
  - Programs on your machine table
  - Chromium for verify row
  - lingtai verify install
  - lingtai doctor
  - chromiumRow (apps/cli/src/doctor.ts)
  - CHROMIUM_ROW (apps/cli/src/doctor.ts)
  - srt row
summary: 'Added one row for the Chromium that acceptance (`lingtai verify`) runs
  in to the *Programs on your machine* table in `doc/requirements.md`, directly
  after the `srt` row. The row says it is needed only when a recipe has
  `verify:`, is downloaded on first use or ahead with `lingtai verify install`,
  and is reported (never failed) by the `runtime: chromium for verify` doctor
  row. Its Minimum version cell reads "Pinned by Lingtai" rather than a revision
  number, so it does not go stale on Playwright bumps.'
---

# #1896 requirements: Chromium for acceptance has its row, fetched with lingtai verify install and reported by doctor

- [design.md](design.md)
