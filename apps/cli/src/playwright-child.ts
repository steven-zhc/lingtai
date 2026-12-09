/**
 * Playwright downloads Chromium in a forked child: `fork(.../playwright-core/lib/entry/oopBrowserDownload.js)`.
 * `fork` runs `process.execPath`, which inside the SEA is the `lingtai` binary, so the child would start Lingtai's
 * CLI with the script path as an unknown command and every download would fail (#1720). `entry.ts` asks this first.
 * `fork` also passes the binary's own `execArgv` (`--disable-warning=…`, `apps/release/src/binary.ts`) ahead of the
 * script, and a SEA hands those to the app, so the script is the first argument after the leading flags (#1731).
 * Returns that script's path, or `null` when this is not the download child.
 */
export const playwrightDownloadChildScript = (
  sea: boolean,
  forkedWithIpc: boolean,
  argv: readonly string[],
): string | null => {
  if (!sea || !forkedWithIpc) return null
  const script = argv.find((a) => !a.startsWith('-'))
  return script !== undefined && /[\\/]playwright-core[\\/]lib[\\/]entry[\\/]oopBrowserDownload\.js$/.test(script)
    ? script
    : null
}
