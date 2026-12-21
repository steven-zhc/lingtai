## Shape for #1935

The change is a single guard inside the existing loop in `apps/site/unit/project-tabs.test.tsx:155-161`. It goes after the front matter is stripped and before `draw`. `files('')`, the `lang`/`slug` derivation and the `expect(...).not.toThrow()` stay as they are. Leave `vitest.config.ts` alone.

### The decision the ticket leaves open: what counts as a marker

The ticket's Fix says to skip a file whose body "does not contain `site: project`". Taken literally, as `body.includes('site: project')`, the filter is stricter than the parser it guards. The build recognises markers with whitespace-tolerant patterns:

```ts
// apps/site/src/app/docs/document.tsx:238-239
const PROJECT_OPEN = /^<!--\s*site:\s*project\s*-->$/
const PROJECT_CLOSE = /^<!--\s*\/site:\s*project\s*-->$/
```

So `<!--site:project-->` or `<!-- /site:  project -->` is a real marker that the build parses and can refuse. A literal `includes` would skip that page, and a malformed block on it would go unchecked. That is the hole the ticket's Want rules out ("still fails when any page under `doc/` holds a malformed project block").

**Decision:** filter with a pattern at least as loose as the parser's, `/site:\s*project/`, tested on the whole body. Don't anchor it and don't require `<!--`. The loose match is correct for these reasons:
- It matches both markers, so a lone closing marker (`document.tsx:273`, *"a closing project marker with no opening one"*) is still drawn and refused.
- It matches a marker nested inside a list or blockquote, where the node's text is not at the start of a line. That case is refused at `document.tsx:261-263`: *"a project marker inside a ${node.type}; it must stand at the top level of the page"*.
- A false positive only means one extra page gets drawn, which is harmless.

Keep it a local regex in the test. Do not export `PROJECT_OPEN`/`PROJECT_CLOSE` and reuse them: they are anchored to a trimmed `html` node's value (`document.tsx:254`), so applied to a raw body they would miss the nested case above.

### Why skipping loses nothing

Every `throw` in `document.tsx` belongs to `remarkProjectTabs`: lines 262, 273, 277, 284, 291, 295 and 299. The source comment says so: *"Anything not well formed throws, which fails the static export by name"* (`document.tsx:247`). So a page that never matches the pattern never reaches a throw, and the old 320-page walk was checking nothing more than the filtered walk will. If a later change adds a refusal elsewhere in `Document`, it needs its own test. Widening this walk back out is not the answer.

### Checks

- **Hand check (do not commit):** delete `<!-- /site: project -->` from one of the two pages that `git grep -l "site: project" -- 'doc/*.md' 'doc/**/*.md'` lists. The test should fail with the message from `document.tsx:278` (*"a project block has no closing marker"*), prefixed with that file's path.
- **Also by hand:** rewrite one of those markers as `<!--site:project-->` and confirm the page is still drawn. That shows the filter follows the parser and not the literal text.
- **Timing:** check the "tests" figure from `HOME=/nonexistent npx vitest run --project unit apps/site/unit/project-tabs.test.tsx`. Ignore "Duration", which includes collection and the 11 other tests.
