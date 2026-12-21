Sections in both ADRs are numbered list items with a bold lead sentence, not headings. Follow that form exactly:

- **0128 §9** goes after item `8.` (`doc/decisions/0128-the-project-aggregate-holds-every-project-fact.md:189`) and before `## Consequences` (line 205). Write it as `9. **A project is removed by one event, and every read of its streams starts after it.**`, then the body, indented three spaces like §1–§8. Use one paragraph per point in the ticket's order.
- **Opening paragraph** (lines 5–17): add the removal clause to the first sentence's list, *"…which sandbox boundary its runs actually met, and that it was removed"*. Do not add a new sentence.
- **Stream table** (line 48): the `prj-{project}` row's *Holds* already ends *"— and, by this decision, the recipe and the observed sandbox state"*. Add *"…and removal"* inside that same clause. Do not start a second dash.
- **`## Not decided here`** (line 217): add the three items as bullets after the existing two.
- **Leave alone**: the `**Status** accepted · 2026-11-14` line and the italic footer (*"New topic; replaces no archived ADR…"*). Changing either one would record history, which `doc/README.md:80-81` forbids.
- **0124 §8** (`doc/decisions/0124-a-stream-fold-is-cached-as-a-snapshot.md:112`): add the one sentence at the end of item 8's body, linked as `[0128](0128-the-project-aggregate-holds-every-project-fact.md) §9`. That matches how 0128 links its sibling ADRs, e.g. `[0126](0126-a-stop-is-a-lock-and-an-unlock.md)` at line 53.
- **Chinese copies**: `doc/decisions/zh/` has no copy of 0124 or 0128, so there is nothing to keep in step.
