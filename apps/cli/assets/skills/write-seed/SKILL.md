---
name: write-seed
description: Write a seed — the instructions that bring an application to one state for acceptance — and try it until it takes. Use when a use case needs state the existing seeds do not make.
---

# Writing a seed

A seed is a directory `<seeds>/<name>/` holding one file, `SEED.md`. A model reads it and runs its commands against a
fresh environment; acceptance then looks at the application in the state it made. Write the seed, then try it until it
takes. The seed is the whole of your change.

## 1. `SEED.md`

- Frontmatter:
  - `name`: the directory's name, exactly.
  - `description`: what state it makes and when to use it, in a sentence a person choosing between seeds can read.
  - `params`: each one a name and free text saying what it is. A param is how one seed serves many states.
- A body, written for the model that runs it: what to do, in order, with the commands.
- The **last line** says when it took, in one of two forms:
  - `taken-if: <command>` — preferred. A command whose exit 0 means the state exists (a request that must answer 200,
    a query that must find a row).
  - `taken-when: <what a page shows>` — only where no command can say it. A model opens the page and looks.

## 2. Where the state comes from, in this order

Take the first that works:

1. The application's own **API**: sign up, create, publish through the requests a person's browser would make.
2. The application's **CLI or its framework's seeding**: `rails runner`, `loaddata`, `prisma db seed`, a `manage.py`
   command.
3. **SQL**, against the environment's database.
4. A **copied directory**: files laid into place from the seed's own directory.

A later way is for when an earlier one cannot make the state. Say in the body why the earlier ones were not enough.

## 3. What a seed may reach

- Only the environment's `env`, `{run:dir}` and `{port:<name>}`. Never a path or a port written out by hand.
- Nothing outside the seed's own directory and `{run:dir}`. Write what the seed makes under `{run:dir}`.
- **Never change the application's code** to make a seed work. A state the application cannot make without a code
  change is a finding to report, not a seed.

## 4. Try it, through Lingtai

Try the seed with `lingtai verify seed --name <name> "<sentence>"`, where the sentence says the state wanted. It runs
the seed in a fresh sandboxed environment, the way acceptance runs it, says whether it **took** or **did not take**, and
writes `seeds.log` — read it. Repeat until it takes.

**Never run the seed's commands in your own shell.** Your shell is not the sandbox they will run in; a seed that works
there and fails under `verify seed` fails in every acceptance run.

## 5. Reuse first

Before writing a seed, read the existing ones. If one makes nearly the state wanted, **extend it with a param** rather
than add a near-copy. A seed's directory that already exists is extended in place; the diff shows the change.

## 6. Cookies

A seed that signs a user in writes the session to `{run:dir}/cookies.txt`, in the format curl's `-c` writes
(`curl -c {run:dir}/cookies.txt …`). The browser that looks at the application is given those cookies, so it is already
signed in when it opens the page.
