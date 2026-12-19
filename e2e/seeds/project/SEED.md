---
name: project
description: A registered team project with no PRs.
needs: []
params:
  project: the project's name, for example demo
run: node make.ts --project "$project"
taken-if: node taken.ts --project "$project"
---

`run:` is `node make.ts --project "$project"`, run from this directory. It registers the project as `lingtai add --local` does: a checkout of its own under `E2E_HOME`, which is its
remote, and a recipe whose tickets are kept in the project's own ticket table. A refusal at the flags answers
`is_error` with a usage line. Seeds are not idempotent: a project that already exists is not made twice, which is what
`taken-if:` is for.

Lingtai calls `run:` and `taken-if:` with the params as environment variables and reads the last line each prints to
stdout, one JSON object: `run:` answers `{"made": true, "message": …}`, `taken-if:` answers `{"taken": true|false,
"message": …}`, and either answers `{"is_error": true, "message": …}` when it could not do what it was asked.
