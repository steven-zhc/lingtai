---
name: write-seed
description: Write a seed — the instructions that bring an application to one state for acceptance — and try it until it takes. Use when a use case needs state the existing seeds do not make.
---

# Writing a seed

A seed is a directory `<seeds>/<name>/` holding one file, `SEED.md`. A model reads it and runs its commands against a
fresh environment; acceptance then looks at the application in the state it made. Write the seed, then try it until it
takes. The seed is the whole of your change.

## 1. `SEED.md`

A seed makes **one kind of the application's data**, and is named after that kind: `order`, `user`. Never name it for a
scenario (`two-orders-one-refunded`); a scenario is a state of one kind, and a state is a param.

- Frontmatter:
  - `name`: the directory's name, exactly.
  - `description`: what state it makes and when to use it, in a sentence a person choosing between seeds can read.
  - `params`: each one a name and free text saying what it is. A param is how one seed serves many states. A name is
    lower-case letters, digits and `_` (`due_back`, not `due-back`): it becomes an environment variable. A param is
    **required** unless its name ends in `?` (`closed?:`): the params call then leaves it empty when the sentence does
    not call for it, never `none`, `0` or `n/a`, so the seed's command reads an empty value as not given. A description
    saying "left out, …" does not make a param optional. For alternatives write `one-of: [until, red]` beside `params`
    (a list of lists for several groups): each member is optional and at most one is set; the seed's command refuses
    the case where it needs one and none is set.
  - `needs`: the seeds whose data this one rests on, a list of seed names: `needs: [user]`. Write `needs: []` when it
    rests on nothing.
  - `repeats`: the param that tells one row from another, only for a kind that may exist several times with the same
    visible attributes (section 8): `repeats: imprint`. Leave it out for a kind that is unique by nature.
- A body, written for the model that runs it: what to do, in order, with the commands in fenced code blocks.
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

## 3. Params are environment variables

Lingtai sets every param as an environment variable of its own name before each command runs, and never rewrites a
command. So write a param the way any shell script reads a variable: **`"$book"`, in double quotes.**

```sh
curl -fsS "http://127.0.0.1:{port:web}/catalog/books" | grep -F ">$title</a>"
node taken.ts --order "$order"
```

- Never inside single quotes: `grep -F '$title'` looks for the six characters `$title`. The reader refuses it.
- Never `{param:title}`: it is not a placeholder, and the reader refuses it in a command.
- Never retype a value: the variable already holds it, whatever quotes or spaces it has.
- A script the seed runs reads the same variables (`process.env.order`, `os.environ["order"]`), so it needs no flags.

The reader checks only what runs — each fenced code block and the `taken-if:` line. The prose around them is free.

## 4. What a seed may reach

- Only the environment's `env`, `{run:dir}` and `{port:<name>}`. Never a path or a port written out by hand.
- Nothing outside the seed's own directory and `{run:dir}`. Write what the seed makes under `{run:dir}`.
- **Never change the application's code** to make a seed work. A state the application cannot make without a code
  change is a finding to report, not a seed.

## 5. Try it, through Lingtai

Try the seed with `lingtai seed run --name <name> "<sentence>"`, where the sentence says the state wanted. It runs
the seed in a fresh sandboxed environment, the way acceptance runs it, says whether it **took** or **did not take**, and
writes `seeds.log` — read it. Repeat until it takes.

**Never run the seed's commands in your own shell.** Your shell is not the sandbox they will run in; a seed that works
there and fails under `seed run` fails in every acceptance run.

## 6. Reuse first

The sentence a person gives may span several kinds of data. Write the **lowest** kind it needs — the one that rests on
the others, the dependent at the bottom of the chain, never the parent they come from — and let `needs` bring in its
parents. For "a user with a refunded order", where `order` needs `user`, that is `order`: running it runs `user` first,
whereas extending `user` would never make the order.

1. Read every `SEED.md` that exists.
2. If a seed makes that kind of data, **add the param there**, in place; the diff shows the change. Do not add a
   near-copy, and do not write a new seed for a new state.
3. If no seed makes that kind, write the first one. A project with no seeds yet has nothing to extend: write the first
   seed, with `needs: []` when it rests on nothing.

## 7. `needs`

A seed for a kind of data that rests on another kind declares it: `needs: [user]`. It is a flow list of seed names and
nothing else; the reader refuses anything more (`needs is not a list of seed names: write needs: [project]`).

- The seed **never makes its parent's data**. The parent is another seed, and `given:` runs a seed's parents before it.
- **Never rest on data that happens to be there** — sample data a start script loads, a row another test left. A copy of
  a book needs the book: declare `needs: [book]`, and the `book` seed's pre-check finds the sample book or makes it. A
  seed that assumes the row is there fails the first time a param names one that is not.
- When the parent's data is absent, the seed's command exits 2 and names the parent. Exit 2 is a convention for the
  person reading `seeds.log`: any non-zero exit already fails the seed.
- **If the parent seed does not exist yet, still declare it** (`needs: [book]`) and write only this seed. Lingtai then
  stops and tells the person to write the parent first. Never write the parent here, and never leave `needs` empty to
  get past it.

## 8. The pre-check

`taken-if:` runs **before** the seed as well as after it. Lingtai runs it first only when the seed has no params, or when
the check names one as `"$name"`; a seed with params whose check names none would answer for whatever an earlier line
made, so its seed runs. So when a seed has params, its check names the data they name:

```
taken-if: node taken.ts --order "$order"
```

- Exit 0 means the data is there, and the seed is skipped: a seed is not idempotent, and running it again would fail.
  Any non-zero exit means the seed runs.
- So the check answers *not taken* cleanly — a non-zero exit — when nothing exists. It runs first, on a fresh
  environment: it must not assume anything the seed itself makes.
- A seed that another seed `needs` **must end in `taken-if:`**. A `taken-when:` there is refused (*a needed seed must
  end in taken-if:*).

**A kind that repeats.** A check that asks only "is there one like this" skips the second `given:` that asks for
another: a use case that needs three copies of a book gets one. When two rows with the same visible attributes are
normal (copies of a book, orders of the same item, a user's several sessions), the seed takes a **param that tells one
from another** — an imprint, a label, a number — and `taken-if:` names it, so each value is one row. Write
`repeats: <param>` in the frontmatter:

```
repeats: imprint
taken-if: node taken.ts --title "$title" --imprint "$imprint"
```

`seed write` then tries the seed twice in one environment, with that param changed, and the second must take rather
than skip. The param is required (never `?` or in a `one-of`), and the seed must end in `taken-if:` that names it.
Only for a kind where two alike are normal: an author or a genre is unique by nature, so it grows no such param and
carries no `repeats:`.

## 9. Cookies

A seed that signs a user in writes the session to `{run:dir}/cookies.txt`, in the format curl's `-c` writes
(`curl -c {run:dir}/cookies.txt …`). The browser that looks at the application is given those cookies, so it is already
signed in when it opens the page.
