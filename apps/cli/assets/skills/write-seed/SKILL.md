---
name: write-seed
description: Write a seed — the instructions that bring an application to one state for acceptance — and try it until it takes. Use when a use case needs state the existing seeds do not make.
---

# Writing a seed

A seed is a directory `<seeds>/<name>/` holding one file, `SEED.md`, and the scripts it calls. Lingtai calls the seed's
two commands, `run:` and `taken-if:`, against a fresh environment and reads what each prints; no model runs a seed.
Acceptance then looks at the application in the state it made. Write the seed, then try it until it takes. The seed is
the whole of your change.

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
  - `run`: the command that makes the data (section 3). Required.
  - `taken-if`: the command that says whether the data is there (section 8). Required.
  - `taken-when`: optional, and only on the seed nothing else needs: what a page shows once the data exists, for a model
    to look at where no command can say it (`taken-when: the cart page lists two orders`).
  - `needs`: the seeds whose data this one rests on, a list of seed names: `needs: [user]`. Write `needs: []` when it
    rests on nothing.
  - `repeats`: the param that tells one row from another, only for a kind that may exist several times with the same
    visible attributes (section 8): `repeats: imprint`. Leave it out for a kind that is unique by nature.
- A body, written for the person who reads the seed: what it makes and why. Lingtai never reads it. **The body does not
  end in a `taken-if:` or `taken-when:` line**: a check belongs in the frontmatter, and an old-format seed is refused
  saying so. A bare word YAML reads as something else (`taken-if: true`) is refused too: quote it.

## 2. Where the state comes from, in this order

Take the first that works:

1. The application's own **API**: sign up, create, publish through the requests a person's browser would make.
2. The application's **CLI or its framework's seeding**: `rails runner`, `loaddata`, `prisma db seed`, a `manage.py`
   command.
3. **SQL**, against the environment's database.
4. A **copied directory**: files laid into place from the seed's own directory.

A later way is for when an earlier one cannot make the state. Say in the body why the earlier ones were not enough.

## 3. The two commands, and what they answer

Lingtai sets every param as an environment variable of its own name before each command runs, and never rewrites a
command. So a command reads a param the way any program reads a variable: **`"$book"` in a shell, in double quotes**,
`os.environ["book"]` in Python, `process.env.book` in Node. A script the seed calls needs no flags.

```yaml
run: node make.ts --title "$title"
taken-if: node taken.ts --title "$title"
```

Each command prints **one JSON object as the last line of its stdout**, and Lingtai reads only that line. Print
nothing after it, and flush it before the process exits.

| command    | answers                               | meaning                                      |
| ---------- | ------------------------------------- | -------------------------------------------- |
| `taken-if` | `{"taken": true, "message": "…"}`     | the data is there                            |
| `taken-if` | `{"taken": false, "message": "…"}`    | the data is not there                        |
| `run`      | `{"made": true, "message": "…"}`      | the data was made                            |
| either     | `{"is_error": true, "message": "…"}`  | the command could not do what it was asked   |

- `message` is optional and is what the person reading `seeds.log` sees.
- The **exit code says nothing about the data**: a valid last line is read whatever the exit code was.
- **`is_error` is not `taken: false`.** A check that could not look (the app answered 429, the database was down, a
  file could not be read) answers `is_error`, never `taken: false`: answering *no* when you do not know makes the data a
  second time. `taken: false` means *I looked and it is not there*. `is_error` stops the line with your message.
- A last line that is not one JSON object, or has the wrong key for its command (`made: false`, `taken` from `run:`),
  is read as `is_error`, quoting the line. So is a command killed at the timeout or by a signal.
- Never inside single quotes: `grep -F '$title'` looks for the six characters `$title`. Never `{param:title}`: it is
  not a placeholder. Never retype a value: the variable already holds it, whatever quotes or spaces it has.

## 4. What a seed may reach

- Only the environment's `env`, `{run:dir}` and `{port:<name>}`. Never a path or a port written out by hand.
- Nothing outside the seed's own directory and `{run:dir}`. Write what the seed makes under `{run:dir}`.
- **Never change the application's code** to make a seed work. A state the application cannot make without a code
  change is a finding to report, not a seed.
- A check that a page change broke is fixed in the seed, never by changing the page back: the application is not bent
  to fit the seed.

## 5. Try it, through Lingtai

Try the seed with `lingtai seed run --name <name> "<sentence>"`, where the sentence says the state wanted. It calls
`taken-if:`, `run:` and `taken-if:` in a fresh sandboxed environment, the way acceptance does, says whether it **took**
or **did not take**, and writes `seeds.log` — read it: each call's output, exit code and the answer read from it
(`[<seed> taken-if] answer: {"taken":false,…}`). `seed write` proves the seed the same way before it lands, by five
answers in one environment, each a call of your commands with no model:

1. `taken-if:` with the chosen params answers `taken: false` — the environment is fresh, so a check that finds the data
   already there (a migration that creates it) fails here. Change the description's example or the check.
2. `run:` answers `made: true`.
3. `taken-if:` with the same params answers `taken: true`.
4. `taken-if:` with params no line has made — every param's value changed, in its own form (letters stay letters) —
   answers `taken: false`. A check that ignores its params fails here.
5. For a seed with `repeats:` only: `taken-if:` with just that param changed answers false, `run:` makes the row, and
   `taken-if:` answers true. A check that does not read the param fails here.

The first answer that is otherwise comes back to you as one line, `did not take: step 4 — taken-if with params no line
has made (title="Dune…") answered {...}; it must answer taken: false`. Fix what it names; the seed is then proved again
from step 1. An `is_error` at a step is that step's wrong answer.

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
- When the parent's data is absent, `run:` answers `{"is_error": true, "message": "…"}` and the message names the
  parent: `project demo is not registered; run the project seed first`.
- **If the parent seed does not exist yet, still declare it** (`needs: [book]`) and write only this seed. Lingtai then
  stops and tells the person to write the parent first. Never write the parent here, and never leave `needs` empty to
  get past it.

## 8. The pre-check

`taken-if:` is called **before** `run:` as well as after it, for every seed. When it answers `taken: true` the seed is
skipped: a seed is not idempotent, and running it again would fail. So a seed with params has a check that asks about
the data they name, in whatever language:

```yaml
taken-if: node taken.ts --order "$order"
```

- It answers `taken: false` cleanly when nothing exists. It runs first, on a fresh environment: it must not assume
  anything the seed itself makes, and it must not answer for whatever an earlier line made. A check that ignores the
  params would call a second state taken because of the first.
- After `run:` it must answer `taken: true`, or the seed did not take.
- Every seed has one, including a seed another seed `needs`.

**Where a check looks.** Ask the data itself, in the order section 2 makes state in: the application's API (its JSON),
then its CLI, then the database. A page is last, for what only a page shows.

**A page is read by what a person sees, never by its markup.** A later ticket restyles a page (a class, a wrapper, a
reordered element) without changing the data, and a check written against markup then answers `taken: false` for data
that is there. So never match a tag, a class, an attribute, the order of elements, or a regex over HTML. Let a browser
or an HTML parser give the **rendered text** (what is visible: not scripts, styles, templates or hidden elements, with
entities decoded and whitespace collapsed), take one record's own element as the unit (never the whole page, or two
records' words can meet), and look for the values the params name inside it.

```text
wrong: item.match(/<a href="(\/catalog\/bookinstance\/\w+)">(.*?)<\/a>\s*<span[^>]*>(.*?)<\/span>/)
right: some list item whose rendered text contains the title and the imprint
```

The wrong one stops matching the day the link gains a class, and the seed's own proof does not notice, because nothing
restyles the page between its steps.

**A kind that repeats.** A check that asks only "is there one like this" skips the second `given:` that asks for
another: a use case that needs three copies of a book gets one. When two rows with the same visible attributes are
normal (copies of a book, orders of the same item, a user's several sessions), the seed takes a **param that tells one
from another** — an imprint, a label, a number — and `taken-if:` names it, so each value is one row. Write
`repeats: <param>` in the frontmatter:

```yaml
repeats: imprint
taken-if: node taken.ts --title "$title" --imprint "$imprint"
```

Step 5 of the proof (section 5) makes a second row with that param changed: `taken-if:` must answer false for it before
`run:` and true after, never skip. The param is required (never `?` or in a `one-of`), and `taken-if:` must read it.
Only for a kind where two alike are normal: an author or a genre is unique by nature, so it grows no such param and
carries no `repeats:`.

## 9. Cookies

A seed that signs a user in writes the session to `{run:dir}/cookies.txt`, in the format curl's `-c` writes
(`curl -c {run:dir}/cookies.txt …`). The browser that looks at the application is given those cookies, so it is already
signed in when it opens the page.
