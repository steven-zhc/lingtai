/**
 * Where Lingtai's generic example of acceptance cases lives, relative to Lingtai's root (#1770, ADR 0132 §1, §13):
 * one constant, so that `lingtai verify init` writes it, the conductor shows it to the cases agent where a project
 * keeps no example of its own, and `apps/release/src/build.ts` copies it to the same place in `dist/`.
 * Dependency-free on purpose: the release build imports it and nothing else from this package.
 */
export const EXAMPLE_TEMPLATE = 'apps/cli/assets/e2e/example.md'
