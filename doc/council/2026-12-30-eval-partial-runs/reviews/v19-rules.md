Subject: Evals rules review: commit with five named fixes

# Review: comparing and adopting

## Must fix

**1. A run that is only worse can be advised.** In use: case A 1/3, the rest 3/3, so 58/60. New: A 1/3, B 1/3, so 56/60. Row 3 misses (the one in use is short of the standard), and so does row 4 (2 runs, 3.4%). Code says *worse*, yet row 6 lets the agent advise adopting. The design's row 6 does not list 变差.
- Row 4, `solution.md` and zh ADR: `做对的遍数少了` → `整次“变差”，或者做对的遍数少了`
- Row 4, English ADR: `the right runs fell` → `the run is *worse*, or the right runs fell`

**2. Going back to an adopted version is refused.** B is compared with A and adopted, then B's prompt is reverted. The unit test fails and names `--adopt`. `--adopt A` refuses, since A was compared with A's predecessor, not B. That leaves a paid rerun, or `--adopt none`, which is for unmeasured versions.
- English ADR §7: after `since replaced` add `, unless that run was itself adopted before`
- zh ADR, after `后来被换掉了的`, and `solution.md`, after `那次的建议已经过时`: add `（以前采用过的那次除外）`

**3. Remeasuring the version in use forgets the model.** A branch changes only `STEP_MODEL` to M2, and under 80% of cases are shared. The old prompt is already in place, so the rerun measures M2. `--adopt` accepts it, and M2 becomes the baseline without being compared with M1.
- `solution.md`: `把旧的提示词放回现在的代码里` → `把在用那版的提示词和模型都放回去（模型写在配方里的，改配方）`

**4. "First three runs only" is false for cases.** The sample says so, then gives 20/20 and `align` 16/16. `bar-middle` was 2/3, so that count gives 19/20 and 15/16. Read literally, the ADR makes row 3 refuse a confirmed case.
- Sample: `下面都只算每道题的前三遍。` → `遍数、花费和用时只算每道题的前三遍；做对的题算上再考的。`
- English ADR §7, after `with the same page and labels.`: add `Whether a case is right still counts the second three.` Same in zh.

**5. One run has two verdicts.** `--list` says `2027-01-05-0930 建议采用`; that run's JSON says `keep`.
- `--list`: `建议采用` → `不建议采用`

## May wait for a ticket

- Layout: after a right `null`, production asks again (`packages/verify/src/run.ts:940-942`); a wrong second answer that measures as aligned must not become a fault.
- A case 3/3 in use, now 2/3 and failing its second three, shows only as *wavered*; mark it newly wrong.
- Adding a sample changes the hash of an unchanged prompt.

The stated probabilities and the sample's other figures are right.

## Recommendation

Commit with the five named fixes.

