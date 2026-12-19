# Seeds

*The data a test needs, made from one sentence*

The hardest part of an end-to-end test is often not the test but the data before it. A page in a [case](acceptance.md) that shows *an order that was refunded* needs a store, a book and that order in the database first, all agreeing with each other.

The usual answers are code: fixtures, factories, an SQL dump. Nobody keeps them up, and reading them does not tell you what they make.

Lingtai describes the data in plain words.

## One kind of data, one seed

A seed is a folder with a `SEED.md`. It says which kind of data it makes, and two commands: how to make it and how to tell it was made.

```markdown
---
name: store
description: A bookstore with its name and no books yet.
needs: []
params:
  store: the store's name, for example corner
run: node make.ts --store "$store"
taken-if: node taken.ts --store "$store"
---

Creates the store through the app's admin API.
```

- `description` is one sentence, which Lingtai reads to choose this seed.
- `params` names what varies, each with a sentence. **A new state is a new param, not a new seed**: the seed that makes a store takes the store's name; there is no seed per store.
- Each param is an environment variable of its own name, so a command reads it as any program would: `"$store"` in a shell, `os.environ['store']` in Python. Lingtai never rewrites a command.
- `run:` makes the data and `taken-if:` says whether it is there. Both can be any command, so the scripts and APIs your project already has are used as they are. The body is for the person reading.
- Each command prints one JSON line last on stdout, and Lingtai reads that line: `{"taken": true, "message": …}` or `false`, `{"made": true, "message": …}`, or `{"is_error": true, "message": …}` when the command could not do its job. The exit code says nothing about the data. No model runs a seed.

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

Then each seed, from the top down, in a sandboxed shell: Lingtai calls `taken-if:`. Taken, and the seed is skipped. Not taken, and it calls `run:`, then `taken-if:` again, which must now say taken. When `book` finds no store, `run:` answers `is_error` naming `store`; the store is never made there.

## Why a check answers for its params

**Seeds are not idempotent.** Running `make.ts` for `corner` twice fails, so Lingtai asks *is it there already?* first, and *is it there now?* after.

The check must ask about this one state. Make store `corner`, then store `harbor`. A check that asked *is there any store?* would answer yes for `harbor` because of `corner`, and `harbor` would be skipped for a state that does not exist. So `taken-if:` reads its params, as `"$store"` does above.

A check that could not look, because the app answered 429 or the database was down, answers `is_error`, never `taken: false`. Not knowing is not absence: answering *no* would make the data twice. `is_error` stops the line with its message.

The lowest seed may add `taken-when:`: what the page should show, which a model checks. A seed another seed `needs:` may not carry one: it is refused, since only the lowest seed's is ever checked.

A command that is ended by a signal, or killed at its timeout, is `is_error` whatever it printed first.

## Write one, try one

Look before writing. `lingtai seed list` prints every seed with its params, and `lingtai seed show <name>` prints one. If a seed already makes that kind of data, give it a param.

Write it by hand, or with `lingtai seed write "<sentence>"`: an agent writes it on a branch `seed/<name>`, and Lingtai tries it after each turn. `lingtai seed merge <name>` merges it, and `lingtai seed drop <name>` throws it away.

`lingtai seed run "<sentence>"` runs without a pass. It starts a fresh environment, runs the chain, says made or skipped for each seed, and leaves the application at that state until Ctrl+C. Open it in a browser. `--name <seed>` names the seed and skips the model call that chooses one. Every command and its whole output is in `seeds.log`. The environment is the one in [`verify:`](plugins/verify.md).

## When a seed does not take

In a case, a seed that does not take is red, and it buys a fix round like any other red. In `lingtai seed run` the application stays up so you can look, and the exit is 1 after you stop it.

Seeds run in the sandbox, which [Safety](safety.md) describes. Every option is in [the CLI guide](cli.md#lingtai-seed).

## Next

[Safety](safety.md)
