/**
 * Where the `write-seed` skill lives, relative to Lingtai's root (#1705, ADR 0132 §13): one constant, so that
 * `lingtai verify seed new` reads the file and `apps/release/src/build.ts` copies it to the same place in `dist/`.
 * Dependency-free on purpose: the release build imports it and nothing else from the CLI.
 */
export const WRITE_SEED_SKILL = 'apps/cli/assets/skills/write-seed/SKILL.md'
