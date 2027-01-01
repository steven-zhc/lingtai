# Direct documentation edit: the words of the evals (version 1, approved and pushed as ddfa1ae1c)

No ticket. Two files, base `origin/steven-zhc/studio` at `1aec0e8db`. Only words that are true of today's code.
`scenario`, `part` and `full run` do not exist yet; ticket E2b adds them to the same table when it builds them.

## 1. `doc/glossary.md`: new section, just before `## The log and its states`

## Words in the evals

An eval measures one prompt on cases whose right answer is known
([0133](decisions/0133-a-prompt-is-measured-by-evals.md),
[0134](decisions/0134-cases-are-built-from-a-list-of-abilities.md) §7).

| Word | Means | Never |
|---|---|---|
| **Ability** | One thing a case may ask to have checked, measured by its own eval: `layout` is one. | |
| **Ordinary case** | An eval case that may be read and run as often as needed while a prompt is being changed. | |
| **Held-out case** | An eval case that is not looked at while a prompt is being changed, and is run at the end. It shows whether the prompt also works on a page it was not tuned to. Marked `"heldOut": true` in its `case.json`. | *held* alone, which reads as a ticket's hold |
| **Miss** | A fault on the page that the answer did not find. | |
| **False alarm** | A fault the answer named that is not on the page. | |

## 2. `doc/decisions/0134-cases-are-built-from-a-list-of-abilities.md` §7, *The eval cases*

After "not looked at while a prompt is being changed, and run at the end." add:

> A prompt is changed until the ordinary cases pass, so their passing does not show
> that it works on a page it was not tuned to. The held-out cases show that. Whoever
> writes a case decides whether it is held out, and the held-out ones test the same kinds
> of thing as the ordinary ones.
