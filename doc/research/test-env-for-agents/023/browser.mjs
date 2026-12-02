// Run inside the sandbox by probe.ts: launch Playwright's Chromium, open a URL, write a screenshot, print what loaded.
//   node browser.mjs <url> <screenshot>
// PLAYWRIGHT_DIR names the directory holding node_modules/playwright.
// BROWSER_ARGS adds Chromium switches (space-separated).
// VIA_PROXY=1 sends every request, loopback included, through srt's proxy (HTTP_PROXY, with its credentials).
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const [url, shot] = process.argv.slice(2)
const { chromium } = await import(pathToFileURL(join(process.env.PLAYWRIGHT_DIR, 'node_modules', 'playwright', 'index.mjs')).href)

const proxyOf = () => {
  const p = new URL(process.env.HTTP_PROXY)
  return {
    server: `${p.protocol}//${p.host}`,
    username: decodeURIComponent(p.username),
    password: decodeURIComponent(p.password),
    bypass: '<-loopback>',
  }
}

const started = Date.now()
let browser
try {
  browser = await chromium.launch({
    headless: true,
    args: (process.env.BROWSER_ARGS ?? '').split(' ').filter(Boolean),
    ...(process.env.VIA_PROXY === '1' ? { proxy: proxyOf() } : {}),
  })
  const page = await browser.newPage()
  const response = await page.goto(url, { timeout: 15_000 })
  await page.screenshot({ path: shot })
  console.log(JSON.stringify({ ok: true, status: response?.status() ?? null, title: await page.title(), ms: Date.now() - started }))
} catch (e) {
  console.log(JSON.stringify({ ok: false, error: String(e?.message ?? e).split('\n').slice(0, 3).join(' '), ms: Date.now() - started }))
  process.exitCode = 1
} finally {
  await browser?.close()
}
