/**
 * Playwright downloads Chromium in a forked child: `fork(.../playwright-core/lib/entry/oopBrowserDownload.js)`.
 * `fork` runs `process.execPath`, which inside the SEA is the `lingtai` binary, so the child would start Lingtai's
 * CLI with the script path as an unknown command and every download would fail (#1720). `entry.ts` asks this first.
 */
export const isPlaywrightDownloadChild = (sea: boolean, forkedWithIpc: boolean, argv: readonly string[]): boolean =>
  sea && forkedWithIpc && /[\\/]playwright-core[\\/]lib[\\/]entry[\\/]oopBrowserDownload\.js$/.test(argv[0] ?? '')
