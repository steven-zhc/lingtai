---
name: pr-history
description: PRs that ended, numbered as the sentence says, each opened on the host first. A closed PR's tickets are back in the draft.
needs: [project]
params:
  project: the project's name, for example demo
  merged?: the numbers of the PRs that merged, separated by spaces
  closed?: the numbers of the PRs closed without merging, separated by spaces
run: node make.ts --project "$project" --merged "$merged" --closed "$closed"
taken-if: node taken.ts --project "$project" --merged "$merged" --closed "$closed"
---

`run:` is `node make.ts --project "$project" --merged "$merged" --closed "$closed"`, run from this directory once.
`merged` and `closed` hold the number of every PR that ended, separated by spaces (`1 3`); an empty one is none. A
refusal at the flags answers `is_error` with a usage line. Each PR lands one ticket of its own, opened in the project's ticket table after
any the ticket seed made. It answers `is_error` naming the `project` seed to run first when the project is not
registered: the project is never made here.

Lingtai calls `run:` and `taken-if:` with the params as environment variables and reads the last line each prints to
stdout, one JSON object: `run:` answers `{"made": true, "message": …}`, `taken-if:` answers `{"taken": true|false,
"message": …}`, and either answers `{"is_error": true, "message": …}` when it could not do what it was asked.
