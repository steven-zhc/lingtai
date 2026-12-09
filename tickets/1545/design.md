## Shape

The mark needs one optional field, `mode?: ReadonlyMap<string, ModeMark>`, carried down the path `sandbox` already takes. Every page already has the listing at the point where it calls `sandboxStates(...)`. Put `modeMarks(...)` on the next line, using the same argument. No new read is needed anywhere.

**Where it goes, in order:**

1. **`Projects`** (`apps/board/src/app/projects.tsx:142-176`). Add `mode?` beside `sandbox?`. Pass it to both `ProjectRows` renders: the bare one (`:166`) and the one inside `FilterMenu` (`:172`). `ProjectRows` already accepts it and draws nothing when it is absent: *"Each project's mode (#1463); absent draws no mark."* (`:66-67`).
2. **`RecipeBarFilter`** (`apps/board/src/app/p/[project]/recipe/recipe-bar.tsx:17-25`). Add `mode?: ReadonlyMap<string, ModeMark>` beside `sandbox?`. Destructure it in `RecipeBar` and pass it to `<Projects …>` at `:60-68`. This one field covers the recipe, PR, PR-board, backlog and landed pages, because they all draw `RecipeBar`.
3. **`PlaceBar`** (`apps/board/src/lib/place-bar.ts`). Add `mode: ReadonlyMap<string, ModeMark>` to the interface. Set `mode: modeMarks(listing.projects)` next to `sandbox: sandboxStates(listing.projects)` (`:56`). If the listing read fails, `listing.projects` is already `[]` (the `.then` rejection arm), so `mode` is empty and the menu shows `listingError` as it does today. The backlog and landed pages then pass `mode={bar.mode}` wherever they pass `sandbox`.
4. **Recipe and PR pages.** Each builds `sandboxStates(projects)` itself (`app/p/[project]/recipe/page.tsx:441`, `app/p/[project]/pr/page.tsx:100`). Build `modeMarks(projects)` from the same `projects` value and pass it to `RecipeBar`. If the PR board is drawn from a different file than the PR page, find it by grepping for `<RecipeBar` and apply the same rule. Every `<RecipeBar` call site should end up passing `mode` wherever it passes `sandbox`.
5. **Ticket layout** (`apps/board/src/app/p/[project]/ticket/[n]/layout.tsx`). Add `mode: ReadonlyMap<string, ModeMark>` to `MenuInputs` (`:131-139`). In `menuOf`, pass `mode={m.mode}` to `ProjectRows` (`:156-163`).

## The decision that isn't obvious: on the ticket page, build the marks inside the deferred `.then`

On the ticket page, compute `mode: modeMarks(projects)` **inside** the `Promise.all([...]).then(...)` that already builds `sandbox: sandboxStates(projects)` (`layout.tsx:358-366`). Do not compute it alongside `const projects = listing.projects` (`:351`).

The reason: `modeMarks` runs `parseDeclared` on every project's recipe source (`apps/board/src/lib/mode-mark.ts:24-30`). That is synchronous CPU work. The layout's comment says the menu is meant to stay off the page's critical path: *"The menu's other reads start here, after the registered listing this page already awaited (not read twice), and stream: a failure is said in the menu, in place of its rows, and never fails the page."* (`:356-357`). Parsing outside the `.then` would put that work ahead of the page's first byte, and it would sit outside the `.catch`, so a throw there would fail the page instead of showing up in the menu. Inside the `.then`, it streams with the rows and a throw lands in the existing `.catch`.

The `.catch` arm (`:367-375`) builds a complete `MenuInputs` by hand, so it needs `mode: new Map()` next to `sandbox: new Map()`. `tsc` will flag it if it is missing.

The other pages compute `sandboxStates` synchronously in the page body, and `modeMarks` goes in the same place. On those pages it adds no new ordering.

## Checks

- **`unit/projects.test.tsx`:** render `Projects` with a `mode` map holding one `team` row and check that the mode glyph appears in that row. Also add a case without `mode` to confirm the existing behaviour still holds (no mark).
- **Ticket menu:** `MenuInputs` is built inline in the layout's default export, so the unit-level claim is the render of `menuOf`/`ProjectRows` from a `MenuInputs` that carries `mode`. If `menuOf` isn't exported, export it, or test through whichever unit file already renders the ticket menu. Grep `unit/` for `MenuInputs` first.
- **Read counts:** the existing span tests that count `readRegistered` calls must keep the same numbers. Nothing here adds a call: `modeMarks` takes the array already in hand. If a count moves, the change is wrong, and the count should not be raised to match.
- **Unit half only:** all of this is covered by `pnpm typecheck` and `HOME=/nonexistent pnpm test`. `pnpm test:integration` is not needed. `modeMarks` is pure and is already imported into server code by `page.tsx:859`, so the server/client boundary that only the Next build (`apps/release/integration/build.test.ts`) can see doesn't change. Import `ModeMark` into `recipe-bar.tsx` as `import type`, the way `SandboxState` is imported at `:15`.

## Not this ticket

The bar's own mode slot (`page.tsx:1350-1352`) and the glyph's look (`mode-glyph.tsx`) stay as they are, as the ticket's Out of scope says.
