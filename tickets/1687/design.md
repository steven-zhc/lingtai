**#1687 — the plan for the change**

The ticket already gives the shape: one edit inside the `else` branch at `packages/verify/src/run.ts:420-423`, and nothing else in the file moves. This note covers two things the ticket does not say: a trap in `partsInOrder` that the ticket's edges take for granted, and one test the ticket asks for that already exists.

**1. An empty part passes `partsInOrder` today, so the empty-part edge needs its own guard.**

The ticket says a part that is empty after stripping is *"still a provenance failure, never a pass"*. The word "still" is wrong about the code as it is now.

- `partsInOrder` (`run.ts:173-181`) runs `text.indexOf(p, at)` and fails only when `i < 0`.
- `''.indexOf` finds the empty string at `at`, so an empty part counts as found. Its doc comment, *"Every part, in order, each after the one before it"*, says nothing about empty parts.
- `asRead` (`run.ts:160-170`) accepts any string as `value`, including `""`.
- So today a whitespace-only reading normalises to `""` (`norm`, `run.ts:97`) and splits to `[""]`. That passes provenance, and only `compare` stands between it and a pass.
- Stripping makes this more likely. A part like `"PR 1, , PR 2"`'s middle part, or a value of only spaces, now becomes `""` too.

The decision: after splitting on `", "` and stripping `\s` from each part, if any part is `''`, `inElement` is false. Put this check at the call site, next to the stripping. Do not change `partsInOrder` itself.

**2. Put the stripped strings in their own locals, and leave `text` and `value` as they are.**

- `text` stays `norm(el.success.text)`, because the failure message quotes it (`run.ts:426`: *`is not in ${read.ref}'s text "${text.slice(0, 200)}"`*). A message showing whitespace-free text would hide the very space that caused the failure, which is what the evidence line in the ticket shows.
- `value` stays `norm(read.value)`, because the href branch compares against it (`el.success.href === value`, `run.ts:423`), and the ticket says that branch is unchanged.
- So add two locals for the provenance test only:
  - `bare` — the element's text with `\s` removed;
  - `parts` — `value.split(', ').map(strip)`.
- `actual = read.value` (`run.ts:432`) and `compare` (`run.ts:99-111`) do not change.

Use `/\s+/g` for the strip. It is the same class `norm` collapses (`run.ts:97`), so "whitespace" means the same thing in both places. That class includes U+3000 (the CJK full-width space) and `\u00a0`. Nothing else may be removed: punctuation such as `，` and `。` stays and must match.

**3. Tests in `packages/verify/unit/run.test.ts`.**

- **The order test already exists.** `'a list in the wrong order is not in the element'` (`run.test.ts:256-260`) uses `"PR 2, PR 1"` against `'PR 1 PR 2'`. That covers the ticket's third box once it still passes after the change. Do not add a second copy.
- **Add the Chinese case**:
  - element text `本页尚未翻译，以下为英文原文。 英文页面`;
  - the model's value without the space;
  - script line `check: … contains "本页尚未翻译"`;
  - assert the step passes and its message does not match `/^provenance:/`.
- **Add the invented-value case**: a value whose characters are not in the element, expecting `/^provenance:/`.
- **Add the empty-part case**: `value: '   '` with `found: true` and a real `ref`, expecting `/^provenance:/`. This test pins decision 1. Without the guard it would pass provenance and fail only at `compare`, so assert on the provenance message specifically, not just on `failed`.

Use the `answer(...)` and `run(script, { page: { elements }, answers })` helpers the `provenance is whole` block already uses (`run.test.ts:254-275`).

**Scope.** All of this is unit-level, and `HOME=/nonexistent pnpm test` covers it. Nothing here needs `pnpm test:integration`. No ADR conflicts: ADR 0132's step table already reads *"whitespace aside"*, as the ticket says.
