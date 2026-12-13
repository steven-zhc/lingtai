---
name: project
description: A registered team project with no PRs.
needs: []
params:
  project: the project's name, for example demo
---

Run this from this directory, once, with the project's name:

    node make.ts --project demo

It registers the project and writes its recipe under `LINGTAI_HOME`. A refusal exits 2 with a usage line; read it
and run again with the flag it names. Seeds are not idempotent: a project that already exists is not made twice.

taken-if: node taken.ts --project {param:project}
