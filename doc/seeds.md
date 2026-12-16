# Seeds

*The data a test needs, made from one sentence*

The hardest part of an end-to-end test is often not the test but the data before it. A page in a [case](acceptance.md) that shows *an order that was refunded* needs a store, a book and that order in the database first, all agreeing with each other.

The usual answers are code: fixtures, factories, an SQL dump. They change with the application, nobody keeps them up, and reading them does not tell you what they make.

Lingtai describes the data in plain words.

## One kind of data, one seed

A seed is a folder with a `SEED.md`. It says three things: which kind of data it makes, how to make it, and how to tell it was made.

```markdown
---
name: store
description: A bookstore with its name and no books yet.
needs: []
params:
  store: the store's name, for example corner
---

Run this from this directory, once, with the store's name:

    node make.ts --store corner

It creates the store through the app's admin API. A refusal exits 2 with a usage line; read it
and run again with the flag it names. Seeds are not idempotent: a store that already exists is not made twice.

taken-if: node taken.ts --store "$store"
```

- `description` is one sentence. It is what Lingtai reads to choose this seed among all of them.
- `params` names what varies, each with a sentence. **A new state is a new param, not a new seed**: the seed that makes a store takes the store's name; there is no seed per store.
- Each param is an environment variable of its own name, so a command reads it as any shell script would: `"$store"`, in double quotes. Lingtai never rewrites a command, and refuses `$store` inside single quotes, where the shell would not expand it.
- The body is what a model follows, one command at a time, in a sandboxed shell. It can run any command, so the factories, scripts and APIs your project already has are used as they are: a seed puts them in order, it does not replace them.
- The last line, `taken-if:`, is a command that exits 0 when the data is there.

## Seeds linked together are the data model

`needs:` lists the seeds that must run first: `book` needs `store`, and `order` needs `book`. All the seeds together are the application's data model, and one that runs.

![A given line names the seed order; needs links store, book and order into the data model, and each seed makes only its own data, from the top down.](img/seeds-chain.svg)

A case says:

```
given: order —— a store whose book has an order that was refunded
```

Lingtai finds the lowest seed, `order`, and follows `needs` up to the top. One model call chooses every seed's params first, and the chain is printed before anything runs:

```
chain: store → book → order
```

Then each seed, from the top down, runs its own check: taken, and it is skipped; not taken, and it is made. A seed never makes its parent's data. When `book` finds no store, it exits 2 naming `store`; the store is never made there.

## Why the check names its params

**Seeds are not idempotent.** Running `make.ts` for `corner` twice fails, so Lingtai asks *is it there already?* before making it, and *is it there now?* after.

The check must ask about this one state. Make store `corner`, then store `harbor`. A check that asked *is there any store?* would answer yes for `harbor` because of `corner`, and `harbor` would be skipped for a state that does not exist. So `taken-if:` names its params, as `"$store"` does above. A seed with params whose check names none of them always runs, and is checked only after.

A seed that another one needs must end in `taken-if:`, since its state has to be checked without a model. A seed nothing needs may end in `taken-when:` instead: what the page should show, which a model looks at and answers yes or no.

## Write one, try one

Look before writing. `lingtai seed list` prints every seed with its params, and `lingtai seed show <name>` prints one. If a seed already makes that kind of data, give it a param.

Write it by hand, or with `lingtai seed write "<sentence>"`: an agent writes it on a branch `seed/<name>`, and Lingtai tries it after each turn. `lingtai seed merge <name>` merges it, and `lingtai seed drop <name>` throws it away.

`lingtai seed run "<sentence>"` runs without a pass. It starts a fresh environment, runs the chain, says made or skipped for each seed, and leaves the application at that state until Ctrl+C. Open it in a browser, or point `lingtai verify run` at it. `--name <seed>` names the seed and skips the model call that chooses one. Every command and its whole output is in `seeds.log`. The environment is the one in [`verify:`](plugins/verify.md).

## When a seed does not take

In a case, a seed that does not take is red, and it buys a fix round like any other red. In `lingtai seed run` the application stays up so you can look, and the exit is 1 after you stop it.

Seeds run in the sandbox, which [Safety](safety.md) describes. Every option is in [the CLI guide](cli.md#lingtai-seed).

## Next

[Safety](safety.md)
