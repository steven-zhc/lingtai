---
name: project
description: A registered team project with no PRs.
needs: []
params:
  project: the project's name, for example demo
---

Run this from this directory, once, with the project's name:

    node make.ts --project demo

It registers the project as `lingtai add --local` does: a checkout of its own under `LINGTAI_HOME`, which is its
remote, and a recipe whose tickets are kept in the project's own ticket table. A refusal exits 2 with a usage line; read it
and run again with the flag it names. Seeds are not idempotent: a project that already exists is not made twice.

taken-if: node taken.ts --project {param:project}
