# Seeds

*The data a test needs, made from one sentence*

The hardest part of an end-to-end test is often not the test but the data before it. A page in a [case](acceptance.md) that shows *a copy on loan* needs an author, a book and that copy in the database first, all agreeing with each other. Lingtai describes the data in plain words.

## One kind of data, one seed

A seed is a folder with a `SEED.md`. It says which kind of data it makes, and two commands: how to make it and how to tell it was made. This is LocalLibrary's seed for a copy of a book.

<!-- site: project -->

**Express**

````markdown
---
name: bookinstance
description: Makes a copy of a book in the LocalLibrary catalog with a given status (Available to borrow, or Loaned with a due-back date, and so on), listed at /catalog/bookinstances with its title, imprint and status; use it when a case needs a copy that is available to borrow or one on loan.
params:
  title: the title of the book the copy belongs to, plain text (letters, digits, spaces), e.g. Foundation
  first_name: the first name of that book's author, letters and digits only, e.g. Isaac
  family_name: the family name of that book's author, letters and digits only, e.g. Asimov
  imprint: the copy's imprint, which tells copies apart; plain text (letters, digits, spaces), e.g. London Gollancz 1951
  status?: the copy's status, one of Available, Loaned, Maintenance, Reserved; left empty means Loaned
  due_back?: the date the copy is due back, as YYYY-MM-DD, e.g. 2026-12-25; give it for a copy that is not Available, leave it empty for an Available copy
needs: [book]
repeats: imprint
run: node make.mjs {port:web}
taken-if: node taken.mjs {port:web}
---

A book has many copies that look alike, so a copy is told apart by its imprint (`repeats: imprint`): each imprint is one
copy, and a case that needs two copies of one book asks for two imprints.

`run:` creates the copy through the application's own form endpoint, the same request the "Create BookInstance" page
sends (`POST /catalog/bookinstance/create`, with `status`, and `due_back` as an ISO date when given). The application
answers with a redirect to the new copy's page, which is what `run:` takes as made. A status that is not one of the
four, or a copy that is not Available with no `due_back`, is refused before anything is sent. The API is enough, so no
CLI, SQL or copied files are needed. A copy with status `Available` is available to borrow; the list shows no due date
for it.

The book is the `book` seed's data and is never made here. `run:` finds its id on `/catalog/books`, which shows each book
as its title linked to `/catalog/book/<id>` and then "(Family, First)"; when no such book is listed it answers
`is_error` saying to run the book seed first.

The application does not deduplicate copies, so the pre-check matters: `taken-if:` reads the copy list at
`/catalog/bookinstances`, one list item per copy — the title and imprint, its status, and for a copy that is not
Available "(Due: Mon D, YYYY)" in en-US and UTC — and answers taken when one item has this title and imprint and the
asked status: for an Available copy, no due date; otherwise the formatted `due_back`. The list does not show a copy's
author, so the check reads the title and the imprint, not the author. A page it could not read is `is_error`, never "not
there".

Both scripts take the port as their argument and read the params from the environment; what they share is in
`../lib/seed.mjs` and `copy.mjs`.
````

**Django**

The chain is the same; the commands are Python through Django's ORM, because the app has no create view for a copy: copies are made in the admin site, which needs a superuser.

<!-- /site: project -->

- `description` is one sentence, which Lingtai reads to choose this seed.
- `params` names what varies. **A new state is a new param, not a new seed.** A param written `name?:` is optional, like `status?` above, and `one-of:` names params of which exactly one is given.
- Each param is an environment variable of its own name, and never goes into the command. Lingtai expands only `{run:dir}` and `{port:<name>}` in a `SEED.md`; a seed that signs in writes `{run:dir}/cookies.txt`, in curl's `-c` format.
- `run:` makes the data and `taken-if:` says whether it is there. Each prints one JSON line last on stdout: `{"taken": true, …}`, `{"made": true, …}`, or `{"is_error": true, …}` when it could not do its job. The exit code says nothing about the data. No model runs a seed.

## Seeds linked together are the data model

`needs:` lists the seeds that must run first: `bookinstance` needs `book`, and `book` needs `author`. All the seeds together are the application's data model, and one that runs.

![A given line names the seed bookinstance; needs links author, book and bookinstance into the data model, and each seed makes only its own data, from the top down.](img/seeds-chain.svg)

Lingtai finds the lowest seed a `given:` names, and follows `needs` up to the top. One model call chooses every seed's params first, and the chain is printed before anything runs. This is from the 0.17.0 acceptance run on the Express app:

```
=== given: bookinstance a copy of the book Foundation by Isaac Asimov with imprint Upcoming Copy, status Loaned, due back 2099-12-31, which is far in the future.
=== chain: author → book → bookinstance
params author: first_name="Isaac", family_name="Asimov"
params book: title="Foundation", first_name="Isaac", family_name="Asimov"
params bookinstance: title="Foundation", first_name="Isaac", family_name="Asimov", imprint="Upcoming Copy", status="Loaned", due_back="2099-12-31"
[author taken-if] answer: {"taken":true,"message":"author \"Asimov, Isaac\" is listed, at /catalog/author/6b270d84468cbd2192b7faed"}
author: skipped (taken)
[book taken-if] answer: {"taken":false,"message":"no book \"Foundation\" by Asimov, Isaac is listed at /catalog/books"}
[book run] answer: {"made":true,"message":"book \"Foundation\" by Asimov, Isaac made, at /catalog/book/6b270d8c2a437d3f325bdd24"}
[book taken-if] answer: {"taken":true,"message":"book \"Foundation\" by Asimov, Isaac is listed, at /catalog/book/6b270d8c2a437d3f325bdd24"}
book: took
```

Then each seed, from the top down, in a sandboxed shell: Lingtai calls `taken-if:`. Taken, and the seed is skipped. Not taken, and it calls `run:`, then `taken-if:` again, which must now say taken.

## Why a check answers for its params

**Seeds are not idempotent**, so Lingtai asks *is it there already?* first, and *is it there now?* after. The check must ask about this one state, by its params.

Two copies of *Foundation* look alike. A check asking only *is there a copy like this?* would skip the second `given:`; `imprint` tells them apart, and `repeats: imprint` names that param.

Ask the data itself. A page is last: it is read by what a person sees, never by its markup. A check that could not look, because the app answered 429, answers `is_error`, never `taken: false`: not knowing is not absence, and answering *no* would make the data twice.

The lowest seed may add `taken-when:`: what the page should show, which a model checks.

## Write one, try one

`lingtai seed list` prints every seed with its params, and `lingtai seed show <name>` prints one. If a seed already makes that kind of data, give it a param.

`lingtai seed run "<sentence>"` runs without a pass: it starts a fresh environment, runs the chain, and leaves the application at that state until Ctrl+C. `--name <seed>` skips the model call that chooses one; `--here` reads seeds from your current checkout. Every command and its whole output is in `seeds.log`.

## When a seed does not take

The line is red. A judge declared in the recipe may rule it `tooling`, and a seed's `tooling` failure is said on the task page and in the PR as *line N was not checked: the project's seed `<name>` failed*, and `lingtai seed run … --name <seed> --here` tries the seed again. The attempt goes on, and the line counts as blocked, neither passed nor failed. With no judge declared, the line is answered as `red`.

Seeds run in the sandbox, which [Safety](safety.md) describes. Every option is in [the CLI guide](cli.md#lingtai-seed), and the environment is the one in [`verify:`](plugins/verify.md).

## Next

[One ticket](one-ticket.md)
