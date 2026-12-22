# One ticket

*Start to finish, through a red and back*

Chapters 9 and 10 took acceptance and seeds a piece at a time. This one follows a single LocalLibrary ticket through all of it, as the 0.17.0 acceptance run did, and you can read every step in the project's own files.

## The ticket

*The copy list puts loaned copies first by due date and marks the overdue ones.* It has two use cases: an overdue copy is first, red, and says *Overdue*; a copy that is not on loan shows no due date. It landed as `tickets/1/TICKET.md`. Use cases are [chapter 9](acceptance.md)'s plain words, with no `given:` lines in them.

## The seeds

The project already had `author`, `book` and `bookinstance` seeds, so no new data was written for this ticket. [Seeds](seeds.md) explains the chain; every case below starts from it.

## The cases the agent wrote

The cases agent read the ticket without seeing the code. Its first version, commit `781860a`, checked the whole list. It reads well, and it assumes the page holds only the two copies the `given:` lines make:

```
- Check that the copy list has 2 lines.
- Check that the second line of the copy list contains "Upcoming Copy".
```

## The run

At `build` the cases run in a real browser. Each `given:` prints its chain first, then each seed runs from the top down, from `seeds.log`:

<!-- site: project -->

**Express**

```
=== chain: author → book → bookinstance
author: skipped (taken)
[book run] answer: {"made":true,"message":"book \"Foundation\" by Asimov, Isaac made, at /catalog/book/6b2708ebf0ddf979e795e289"}
book: took
[bookinstance run] answer: {"made":true,"message":"a copy of \"Foundation\" with imprint \"Upcoming Copy\" made as Loaned, due 2099-12-31, at /catalog/bookinstance/6b2708ebf0ddf979e795e28a"}
```

The author was there already, and the book and the copy were made. Every step leaves a screenshot, and this is the copy list the cases open:

![The copy list: Overdue Copy first in red, Upcoming Copy fourth, and the demo data's other copies after them.](img/one-ticket-copy-list.png)

**Django**

The Django project's cases run the same way, with the chain `author → genre → book → bookinstance`. Its seeds are Python through the ORM, and its recipe names a `reset` that empties the SQLite file before each case, which a restart of the application does not. The first `given:` makes the author, genre and book; the second and third find them there, print `genre: skipped (taken)` and make only their copy.

![The Django book page after three given lines: two of three copies available.](img/one-ticket-django-book.png)

<!-- /site: project -->

## The red and how it was answered

Eight lines failed. The list holds the demo data's other eleven copies, so *the list has 2 lines* is false, and *the second line* is somebody else's copy. The judge, which [chapter 9](acceptance.md) describes, gave seven of the eight to `cases`: the checks covered the whole list. It gave one to `code`: a copy due today was marked *Overdue*. `tooling` and `flaky`, its other two causes, did not come up.

The cases agent rewrote the checks to name one line, *the line of the copy list containing "Upcoming Copy"*, and the next run was green.

A second red came at a `given:` line. The implementer added a `class` to the list's link, and the `bookinstance` seed's `taken-if:` stopped finding the copy it had just made, because it read the markup. A seed belongs to the project, and it should read data, not markup: see [why a check answers for its params](seeds.md#why-a-check-answers-for-its-params).

## What landed

The change landed after three attempts, $3.79 reported. `tickets/1/` holds `TICKET.md`, `design.md`, `cases.md` and the steps the cases compiled into, so the next person to touch the copy list inherits the checks, and the ticket records its own cost. No pull request was opened for this project, which is local. In a team project the PR's description shows each case sentence beside its translation, and the reviewer reads the sentences, not the steps.

## Django, for contrast

The flow is the same. SQLite needs the `reset`, the seeds use the ORM, and a second `given:` on the same book skips what is there. The story above is Express's; only the commands and what they print differ.

## Next

[Safety](safety.md)
