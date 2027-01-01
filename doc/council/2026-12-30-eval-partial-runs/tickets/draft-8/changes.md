# Draft 7: what changed after audit 4

Changed from draft 6: `E2b.md`, `E2c.md`, `E5.md`, `edit-1938.md`, `plan.md` (one section). The other tickets and edits are unchanged. Also edited, outside the draft: `doc-grading-guide.md` (now version 4) and `results-format.md` (now version 3).

All four blocking findings were checked against `c3b2f0d2b` and hold.

## 1. E2c, the `answer` and `element` predicates

Checked: `layout.ts:192-198`, `:201-216`, `run.ts:940-945`. A right A with an extra B is right today, and `missing` is decided before `other`.

In `E2c.md`:
- *The items*: `answer` passes where the first call did not fail, `asPlace` reads it and its labels resolved. `element` is `namedLabelled`, unchanged: A always, B only where labelled, null labels included, one ref for both refused in a window case too.
- *Today's grades*: the first row is the call failed, `asPlace` null or the first labels null; the second is a non-null label that got null, whatever the other got. *Not found* comes before any other mismatch.
- *Edges*: a label that does not resolve stops before any grade.
- *Done when*: both window cases, and a wrong A with a missing B.

"The first labels are null" cannot happen through `recording` today, which stops at the first refused label (`layout.ts:156-160`). `gradeCalls` handles it, so the row keeps it.

## 2. E2b and the format, failed runs and what is written

Checked: `score.ts:93-97`, `:39-43`, `run.ts:174-189`, `:215`, `:227-235`, `evals-layout.test.ts:418-420`.

In `E2b.md`:
- *Where results go*: no Markdown **result**. `prompt.md` (part) and `prompt.snapshot.md` (full run) stay, where a first prompt was sent.
- *Edges*: a failed dry pass in an accepted part or full run saves *incomplete* in that run's usual place, with zero cost, no case graded and the reason; `--dry` alone writes nothing. A failed write to the repository saves *incomplete* in the run folder. A failed prompt write is *incomplete*.
- Added, because the first of those needs it: the run folder is made, and the repository looked at, **before** the dry pass, so a dry failure never writes over another run's result.
- *The form*: no field holds a home path or session id, `modelReason` named.
- *What the screen says*: a held-out case's values reach no progress line, refusal, stop or `why`. `--dry` follows the same rule, so a person opens `case.json` to mend a label.
- *Done when*: each of these.

In `results-format.md`: no Markdown *result*, and that the two prompt files stay.

## 3. E5, a missing element and a script fault

Checked: `ports.ts:184-248` has no script errors; `run.ts:685-689`, `:1155-1161`.

In `E5.md`:
- *A case*: the four steps for an element that is not there, with a forbidden effect's text checked before and after.
- *The grade*: `action` needs exactly one `Page.act`; none and two fail it. The text of a missing element's case is read before close although the last check is skipped.
- A script fault or a failed measurement overrides every grade, a wrong choice and an unreadable answer among them. A failing `Page.act` keeps draft 6's rule.
- New section *A script that fails*: a fixed `<script>` first in `<body>` writes `[script error]` on `error` and `unhandledrejection`; a page without it is refused before any paid call.
- *Done when*: a fake page that writes the right line and `[script error]`; an integration test on real Chromium whose handler writes the right line and then throws.

**The marker covers the case the audit names, so nothing was added to `Page`.** Its limits:
- It is read through `Page.text`. It is independent of `Page.act` and of the effect's lines, not of the text itself.
- It does not see a script that fails after the last read of the text. An error listener on `Page` would see a little further, up to the close.
- Two rules keep it from being lost: the handler is its own first script, so a syntax error in the page's script still reaches it; and a control never leaves the page.

## 4. Edit #1938

The audit's two sentences replace my second sentence. My third, *Read this body again before `lingtai:hold` is lifted*, is dropped because theirs says it. The unit-test line now uses a fake file system.

The other blocks still carry the live body's committed result, and say `--dry` writes nothing where it wrote the snapshot. Both are among what the new sentence says to reconcile.

## Notes

- `doc-grading-guide.md`: model grading and the comparison view are marked future work; three runs for finished cases only.
- `results-format.md`: `expect` is layout's and is gone from the act example; `commit` is the commit the run started from, and the snapshot is committed later with the result.
- `E2b.md`: the same about `commit`.
- E3: **unchanged**. *Which run decides* already says a finished result without hashes counts as *never measured*.

## Not taken

Nothing.

## Draft 8

`E2b.md`: one edge and one test for two full runs in one minute from two homes. `plan.md`: that, the format's version, and the script-fault test before a paid run.
