# Brief: a feature ticket that has no use cases

Version 1, frozen 2026-12-31 after the owner answered the grilling.

## The request, in the owner's words

> 我们不能强求每个 feature 的 ticket 在票里必须写 use case，因为这个 ticket 很可能不是由 AI 生成的，而是有人工去写的。

The owner then asked whether a step such as `design` could notice that the use cases are missing and derive them from what
the ticket needs, and whether the pipeline could stop and ask the user where the ticket says too little. (The message was
dictated; "design" is the owner's reading of an unclear word, given as not certain.)

2026-12-31: "可以单独开个小会".

## Settled

- A person may write a `feature` ticket with no `## Use cases`. That is not an error.
- **A red result stops it.** A ticket with no use cases whose claims Lingtai could list from its text is held to them as a
  ticket with use cases is: red after the fix rounds goes to a person. Kind `bug` and a person's own label work as today.
- **What Lingtai derives is shown on the ticket's page on the board only**, marked as derived. The author's GitHub body is
  not edited. Only the owner's own answers go into the body, as today.
- **Lingtai stops and asks in two cases only:** the ticket is too thin to say what is right, or two readings give different
  results. It does not ask for each derived use case to be confirmed; it settles other doubts and shows its assumption.
- **It is built with step 6 of ADR 0134's order of work.** Before that, only `CLAUDE.md`'s rule that a `feature` carries the
  section is loosened, by a small ticket of its own.

## Questions for the design

1. When and by what is a ticket's mode (`spec` or `brief`) decided, now that it depends on claims `design` lists, while the
   label is added at `admit`? What do the label, the events and the board show before and after?
2. What exactly makes a ticket "too thin", so that it is asked and not guessed? How does this fit ADR 0134 §3, which lets a
   ticket go on where the claims cannot be listed, and §4? What of a ticket with nothing to check on a page?
3. What does the ticket's page show for derived use cases and assumptions, and how does a person correct one?
4. What happens on a new attempt, on an edited body, and when an answer is itself unclear or never comes?
5. Which words of ADR 0132, ADR 0134, `CLAUDE.md` and the `write-ticket` skill change, and to what?
6. How is it measured that the derived claims are right, within ADR 0134 §7 and without a new kind of eval if possible?

## Limits

- Discussion only: no code change, no ticket, no commit, no ADR edit, no paid eval.
- The decision report is in Chinese, simple and short.
