I'm writing a design note this time, unlike for #1665, because one link in `requirements.md` needs a decision the ticket doesn't make.

---

# #1667: the shape

Do it the same way as chapters 1–7. The only change is two new files, `doc/zh/requirements.md` and `doc/zh/upgrading-to-0.16.md`. Each starts with the `source:` / `blob:` front matter from `doc/zh/README.md`. No code, test or English file changes. `apps/site/src/lib/docs.ts:109` already lists both slugs as bilingual: `return slug === 'requirements' || slug === 'upgrading-to-0.16' || …`.

## The one decision: a link to a heading on the same page

`doc/requirements.md:104` and `:105` both link to `([below](#tokens-for-a-sandboxed-run))`, which points at `### Tokens for a sandboxed run` on line 111 of the same file. None of the seven existing `doc/zh/` pages has a link like this, so there is nothing to copy.

The ticket says headings are translated. It says "a link from another page to an English anchor is not rewritten". Both rules are about links that come from other pages. Neither says what happens to a link to a heading on the same page.

On the site, a heading's anchor is built from its own text by `slugify` (`docs.ts:612-617`): "lower case, punctuation dropped, spaces to hyphens — which is what GitHub does". It keeps `\p{L}\p{N}\p{M}`, so a Chinese heading gets a Chinese id. `headingsOf` builds the ids from the translated text, and `document.tsx:176` puts them on the rendered headings. `resolveHref` leaves a bare `#anchor` alone (`docs.ts:517`: "an absolute URL or a bare `#anchor` → untouched"). So if `#tokens-for-a-sandboxed-run` is copied unchanged into the Chinese page, both links point at a heading that no longer has that id, and they go nowhere.

**Decision:** in `doc/zh/requirements.md`, change both `#tokens-for-a-sandboxed-run` fragments to the anchor `slugify` gives the translated `###` heading. Work it out by hand from the rule above: lower case, drop punctuation, one hyphen per space. A heading with no spaces or punctuation gives its own text unchanged. In the PR description, say that you rewrote this fragment and why. The reviewer's side-by-side check expects every link to match the English, so this one needs explaining.

This is the only fragment you rewrite:
- Links to other pages with an anchor stay exactly as the English writes them, as the ticket decides: `reference.md#where-each-agent-may-be-named`, `safety.md#turning-it-on`, `github.md#one-app-and-it-is-not-a-person`, `github.md#a-team-projects-pr`.
- `doc/upgrading-to-0.16.md` has no links to its own headings.

## Copy exactly as the English has it

- `../README.md`, which appears three times in `requirements.md`. `doc/zh/README.md` says a translation "never needs `../`". That sentence is about not adding `../` for the `zh/` folder; it doesn't mean removing one the English already has.
- The absolute `https://github.com/…/0114-…` URL.
- The two `decisions/013x-….md` links.
- The file paths in the last column of the `requirements.md` table, such as `apps/cli/src/doctor.ts`. These are in backticks, so they are code.

## The blob

Take `git hash-object doc/<path>.md` just before you commit, not when you start. Then run `pnpm docs:zh` and check both files say *current*. If either says *behind*, translate whatever changed in the English and take the hash again. This is the ticket's edge about the English changing while you work.

## Checks

The only thing this changes is content under `doc/zh/`. Run `pnpm typecheck` and `HOME=/nonexistent pnpm test` to confirm they're still green; this change adds nothing for them to test. Nothing here needs `pnpm test:integration`. The only check that would show the rewritten anchor working is opening `/zh/docs/requirements/` on a local build and clicking *below*. Do that during the ticket's "a person who reads Chinese has read it" step.
