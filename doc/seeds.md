# Seeds

*How a `given:` line gets the data it needs: what a seed is, how to write one, and how to try it*

A case's `given:` line names a state that does not exist yet. A seed is what makes it.

## What a seed is

A seed is a folder with a `SEED.md`. A model reads its body and runs the commands it asks for, one at a time, in a sandboxed shell, until the application is in the state the `given:` line describes. The [acceptance chapter](acceptance.md) says where `given:` sits in a case.

**One seed per kind of data, and a new state is a new param.** A seed that makes a project takes the project's name. It is not a seed per project.

## A SEED.md, line by line

This is the `project` seed, as shipped under `e2e/seeds/`:

```markdown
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
```

The front matter has four keys. `name` is the folder's name. `description` is what a model reads to choose between seeds. `params` names what varies, each with a sentence saying what it is. `needs` lists the seeds that must run first.

The body is what the model follows. The last line says how Lingtai knows the seed took: `taken-if: <command>` takes it on exit 0, and `taken-when: <what a page shows>` has the model look at the page in the browser and answer YES or NO. With neither line, the seed is taken when the model says done and its last command exited 0. Only `taken-if:` is used by the shipped seeds.

## Why taken-if names its params

**Seeds are not idempotent.** Running `make.ts` for `demo` twice fails, so Lingtai asks first.

`taken-if:` runs before the seed and after it. Before: taken means the seed is skipped. After: not taken means it did not take.

Take two `given:` lines, one for project `demo` and then one for project `shop`. The check for `shop` answers *not taken*, so the seed runs. A check that ignored the param, such as *is any project registered?*, would answer *taken* on `demo`'s leftovers, and the second line would be skipped for a state that does not exist.

So the check names its params, as `{param:project}` does above. A seed with params whose `taken-if:` names none of them always runs and is checked only after, because a check that does not say which state cannot say whether this one exists. A seed with no params is pre-checked like any other.

## needs, and the chain

`ticket` needs `project`, and `attempt` needs `ticket`. A `given:` line names the lowest seed, `attempt`, and Lingtai runs the chain from the top. One model call chooses every seed's params first, and the chain is printed before anything runs:

```
chain: project → ticket → attempt
```

Every seed named in `needs` must end in `taken-if:`: a parent that ends in `taken-when:` or in nothing is refused before anything runs, since its state has to be checked without a model. Each seed is then taken or skipped on its own check. A seed never makes its parent's data. `ticket`'s body says it "exits 2 naming `project` when the project is not registered: the project is never made here."

## Writing one

By hand, or with `lingtai seed write "<sentence>"`. An agent writes it with the `write-seed` skill on a branch `seed/<name>`, and Lingtai tries it after each turn. Then `lingtai seed merge <name>` merges the branch, or `lingtai seed drop <name>` removes it.

Before writing, look. `lingtai seed list` prints every seed with its params, and `lingtai seed show <name>` prints one. If a seed already makes that data, add a param to it. The commands are in [the CLI guide](cli.md#lingtai-seed).

## Trying one

`lingtai seed run "<sentence>"` starts a fresh environment, runs the chain, and says took or skipped for each seed. It leaves the application running at that state until Ctrl+C, so you can open it. `--name <seed>` names the seed and skips the model call that chooses one. Every command and its whole output is in `seeds.log`. The environment is the one in [`verify:`](plugins/verify.md).

## When a seed does not take

In a case it is red, and it buys a fix round like any other red. In `lingtai seed run` the application stays up so you can look, and the exit is 1 after you stop it.

Seeds run in the sandbox, which [Safety](safety.md) describes.

## Next

[Safety](safety.md)
