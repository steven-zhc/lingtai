# Documentation

- Edit a decision in its topic's ADR under `decisions/`. The file states the current decision. Never edit `decisions-archive/`; `00NN §N` citations point there.
- English is the source for `zh/` pages. Keep the pair's relative paths the same and leave code terms untranslated. `pnpm docs:zh` reports current, behind, missing, malformed and orphaned translations; drift is reported without failing the command. See [the Chinese page guide](zh/README.md).
- Do not commit raster images. Put them beside their documents and run `pnpm images:upload` for R2; keep relative image links. The site reads a local file first and falls back to R2. The operator uploads screenshots added by an agent. SVG diagrams stay in git.
- Change sources before generated output. `pnpm docs:cli` emits `cli.md` and `cli.json`; `pnpm events:generate` emits `events.json` and the streams section of `reference.md` after committing app and package changes; `pnpm docs:errors` emits both marked sections of `design/platform-errors.md`; `python3 ../scripts/the-attempt.py` emits both language pages.
- The site reads [the index](README.md)'s three-column ADR table for linked number, title and status. Keep that shape and test it when changing the table.
