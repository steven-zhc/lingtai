Nothing in this ticket needs a design decision. The ticket already says where the change goes and what it should do, and the code matches what it says:

- The not-found branch is at `packages/verify/src/run.ts:393-396`.
- A `Done` can carry a message on a passed step (`run.ts:196`).
- Allure writes that message into the step (`allure.ts:42`).
- The unit tests already have a fake-model helper (`answer({ found, value, ref, reason })`, `packages/verify/unit/run.test.ts:123`) to build the new cases on.

The parser closes the one edge I checked. It rejects any `count =` value that isn't a non-negative integer: `script.ts:92-93`, `if (found.op === 'count =' && !/^\d+$/.test(exp.value)) return { reason: 'count = needs a non-negative integer' }`. An empty value is refused before that, at `script.ts:51`. So `Number(step.expected) === 0` only ever sees digit strings. An empty value would also give `Number('') === 0`, but it can never reach the check, so no extra guard is needed.
