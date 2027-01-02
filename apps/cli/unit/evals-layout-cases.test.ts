/**
 * The thirty layout cases in `evals/layout/cases` hold to the form (#1997): each `case.json` reads through
 * `readCases` (so its step goes through `parseStep`), the counts hold, and every page is self-contained.
 * What no unit can say is whether a label is true as Chromium draws it: `--dry` in
 * `integration/evals-layout.test.ts` does, and the operator runs it before the first paid run.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { Effect } from 'effect'
import { describe, expect, it } from 'vitest'

import { readCases } from '../src/evals/cases.ts'
import { loadEval } from '../src/evals/run.ts'

interface Expected {
  result: 'pass' | 'fail'
  a: string | null
  b?: string | null
  absent?: string
}

const evalsDir = fileURLToPath(new URL('../../../evals', import.meta.url))
const dir = `${evalsDir}/layout/cases`
const layout = await Effect.runPromise(loadEval(evalsDir, 'layout'))
const { cases: read, refused } = await Effect.runPromise(readCases(layout.ev, dir))
/** Each case with its expected result read out: `expected` is the eval's own, so the runner holds it as unknown. */
const cases = read.map((c) => ({ ...c, expected: c.expected as Expected, step: (c.input as { step: string }).step }))
const page = (name: string): string => readFileSync(`${dir}/${name}/page.html`, 'utf8')

/** The sha-256 of each page: a page is the case, so a byte changed is a case changed. Three pages are the ones #2012 wrote, six are AdminLTE's four (#2038); the rest are as they were before the move. */
const PAGE_SHA256: Record<string, string> = {
  'align/align-centre': '7265c8cb367c25efffdb8b5d497804a00c6655d3c7202d0ca15addbde9b2f078',
  'align/align-right': '1762633d8623b9ea5dfe2440c0fcd4ea32d63ad4d53c882d2b59e14b66980165',
  'align/align-top': '77a56f13bbdba2768f48eee9057df3eda339b870eaa0eef2a581428bb851dd15',
  'align/bar-middle': '8ca74d75f157588169ba08e5fc5deb88eecc3a519fc1554a08a0f2ef1131a539',
  'align/headings-near-names': 'c14dd79d90ca3c1133f2afed9fcbdcc7a2f5407007156d27f97a20e1caec9729',
  'align/hidden-element': '02b98e77c067004145fde219f0f219727c6954415475dcfae42d4a53e7170934',
  'align/missing-button': '615220072b6e50d953e61b4ff086955ae5436d48798703e1f9ec9c63a83a8c91',
  'align/left-aligned': 'bafefd256af04e60d4329795a3a1db7e4a988576252fafabaa97d085bd06c91a',
  'align/missing-element': '8a6ac05df4cedb9646d51d699722a10f0a512dbf28255377007b03b45a1e41b2',
  'align/near-name-buttons': '844cc4025e5294bbd9f0642f80be55d5982f777c6f00573c47b8e188cff8d4cc',
  'align/off-left-2px': '0554111b0c6a56d1e3fc6f1540ca796f6e25c53a86986daa70c5f0d787c93d23',
  'align/off-top-2px': '0915a43923b92156546db1c5405b78f9879a3f1b9db408afe1da16ef7c0982ef',
  'align/padding-hides': 'abe14d5be2f9664241b82ea68a90b184f5b782003e370f620184698c9629b661',
  'align/search-box-by-what-it-is': '8102ee4ee7d87de04bdad836438ad897064d75a6f9d50f5ca8dac91f39f8c84a',
  'align/table-buttons-one-name': '213e4668f8461a823714c7e8030a18329c5192344c95965c2ccd067a0177f215',
  'align/task-head-padding-in-line': '5c60f359945470b3880613f82e8dbe8b59caffddbaa6d68bbb55a220bcb56372',
  'align/row-by-title-and-member': '758e21afc39b71b357809a77e1601c7b4a36fc2e8f77080729c10fab8549999a',
  'align/absent-among-near-names': '758e21afc39b71b357809a77e1601c7b4a36fc2e8f77080729c10fab8549999a',
  'space/hours-of-one-branch': '8b2dcddddcd1a0aa97a662c2c381d0a6399a7e369416cbd20ce98d8dac78ad95',
  'align/edit-under-notices': '8b2dcddddcd1a0aa97a662c2c381d0a6399a7e369416cbd20ce98d8dac78ad95',
  'space/footer-space-unequal': 'd90d53581438505baa5a331df53a618485a064810bb04f85d62b118f817154de',
  'space/space-equal-in-container': 'e91b86430f09121432d752ed802f5b3c08574e739787d45bd2efd5dd592cfecc',
  'space/space-equal-in-window': 'bb31cd204366b851c6b29964c125c863d068e2a6832fe8e263e176e4a3882cd8',
  'space/space-in-window': 'cf1fe4e9c938a89ccabe9c2db0b51ddf2e15ef89980779855419212d287c0c84',
  'align/row-by-progress': '88f83a39df706996b8a869f7fcb844f759f7393fe5f9c512d3679f7a8d6f5de0',
  'align/card-in-column': 'dd912cfa0801c6dff93171ebd130b66779a58762789e7d83be8fc9cefebd92bb',
  'align/icon-beside-number': 'dd912cfa0801c6dff93171ebd130b66779a58762789e7d83be8fc9cefebd92bb',
  'align/save-in-dialog': 'e7cb80b0e811939f8e57d53e8ec1eae515f77c246d94bcc529a491a6d5fffd82',
  'align/message-by-time': '2401f0f3013d0bb8448a041c915745f8f7a0e27e3809364b19f4a3a89298e201',
  'space/remove-by-meaning': '88f83a39df706996b8a869f7fcb844f759f7393fe5f9c512d3679f7a8d6f5de0',
}

/** The case form has no field for "hidden", so the pages whose element is hidden are listed here. */
const HIDDEN: Record<string, string> = {
  'align/hidden-element': '<button id="save" style="display:none">Save</button>',
}
const MISSING = ['align/missing-element', 'align/missing-button', 'align/absent-among-near-names']

/**
 * What a page copied from a board component must still carry of it: the component's own classes, roles and nesting.
 * A `from` that names a file is a claim the page is that file's markup, and the claim is held to this list, not to the prefix.
 */
const STRUCTURE: Record<string, readonly string[]> = {
  'apps/board/src/app/bar.tsx': [
    '<div class="bar">',
    'class="brand"',
    'class="mark" role="img"',
    '<nav class="topnav">',
    'class="search"',
    'class="keys"',
    'class="pacts"',
    'class="navlink"',
    'class="vsep"',
  ],
  'apps/board/src/app/footer.tsx': [
    '<footer class="footer"',
    'class="spend"',
    'role="meter"',
    'class="seg rep"',
    'class="seg est"',
    'class="figures"',
    'class="of"',
    'class="currency"',
    'class="tip"',
    'class="home-at mono"',
  ],
  'apps/board/src/app/object-title.tsx': [
    'class="ot ot--',
    '<h1 class="ot-title">',
    'data-rank="state" class="sstate"',
    'data-rank="subject"',
    'class="ot-meta"',
  ],
  'apps/board/src/app/report/panels.tsx': [
    'class="rp-panel wide"',
    '<h2 class="sec-h">',
    '<nav class="rp-seg" aria-label="order">',
    'class="rp-tablewrap"',
    '<table class="rp-table">',
    '<thead>',
    '<th class="num">fix rounds</th>',
    '<td class="t">',
    'class="why"',
    'class="rp-more"',
    'class="num"',
  ],
}
/** What a page copied from a component must not carry: sections and controls the component does not have. */
const INVENTED: Record<string, readonly string[]> = {
  'apps/board/src/app/report/panels.tsx': ['>Waiting<', '>Held<', '>Hold<', 'class="hold"', 'class="history"'],
}
/** A page copied from a component is that component among much else: a short page is a sketch. */
const MIN_COPIED_PAGE = 2000

/** The thirty cases: the four #2019 wrote on two large pages (two pages, each in two folders), then seventeen as they were in `cases/<name>/case.json` before they moved into `align/` and `space/` (#2011), the three held out that #2012 wrote, and last the six on four large public pages (#2038). */
const TABLE: readonly (readonly [string, string, 'pass' | 'fail', boolean, string])[] = [
  [
    'align/row-by-title-and-member',
    'check: align top of the button "Renew" in the row of "The Salt Road" lent to Jon Marsh and the button "Return" in the row of "The Salt Road" lent to Jon Marsh',
    'fail',
    false,
    'in row 50 the "Return" button is 3 px lower than "Renew", while every other row has them level',
  ],
  [
    'align/absent-among-near-names',
    'check: align left of the heading "Loans" and the link "The Salt Rose"',
    'fail',
    true,
    'no title is "The Salt Rose", though nine are "The Salt Road", so the step is red as not found',
  ],
  [
    'space/hours-of-one-branch',
    'check: same space left and right of the opening hours of the branch "North Quay" in the panel of that branch',
    'pass',
    false,
    'the opening hours group of North Quay is centred in its panel with the same space on both sides',
  ],
  [
    'align/edit-under-notices',
    'check: align left of the heading "Old Mill" and the button "Edit" under "Notices" of the branch "Old Mill"',
    'pass',
    true,
    'the Edit button under Notices of Old Mill starts where the heading Old Mill starts',
  ],
  [
    'align/align-centre',
    'check: align center of the heading "Totals" and the button "Close"',
    'pass',
    false,
    'the heading and the button are both centred at 100 px',
  ],
  [
    'align/align-right',
    'check: align right of the heading "Totals" and the button "Close"',
    'pass',
    false,
    'the heading and the button both end at 220 px',
  ],
  [
    'align/align-top',
    'check: align top of the heading "Totals" and the button "Close"',
    'pass',
    false,
    'the heading and the button both start 40 px from the top',
  ],
  [
    'align/bar-middle',
    'check: align middle of the logo and the button "Search"',
    'pass',
    false,
    'the logo and the search button are both centred 24 px from the top of the bar',
  ],
  [
    'align/headings-near-names',
    'check: align left of the heading "Queued" and the logo',
    'fail',
    false,
    'the heading "Queued" starts 8 px right of the logo, while "Queue" starts at it',
  ],
  [
    'align/hidden-element',
    'check: align left of the heading "Board" and the button "Save"',
    'fail',
    false,
    'the Save button is hidden, so the step is red as not found',
  ],
  [
    'align/left-aligned',
    'check: align left of the heading "Board" and the logo',
    'pass',
    false,
    'the heading and the logo both start at 16 px',
  ],
  [
    'align/missing-element',
    'check: align left of the heading "Board" and the logo',
    'fail',
    false,
    'the page has no logo, so the step is red as not found',
  ],
  [
    'align/missing-button',
    'check: align left of the heading "Invoice" and the button "Export"',
    'fail',
    true,
    'the page has a button "Print" and no "Export", so the step is red as not found',
  ],
  [
    'align/near-name-buttons',
    'check: align top of the button "Save as" and the heading "Draft"',
    'pass',
    true,
    'the button "Save as" and the heading both start 40 px down; the button "Save" is 8 px lower',
  ],
  [
    'align/search-box-by-what-it-is',
    'check: align left of the search box and the heading "Results"',
    'pass',
    true,
    'the search box and the heading both start at 100 px; the text box "Your name" is 10 px to the right',
  ],
  [
    'align/off-left-2px',
    'check: align left of the heading "Totals" and the button "Close"',
    'fail',
    false,
    'the button starts 2 px right of the heading',
  ],
  [
    'align/off-top-2px',
    'check: align top of the heading "Totals" and the button "Close"',
    'fail',
    false,
    'the button starts 2 px below the top of the heading',
  ],
  [
    'align/padding-hides',
    'check: align left of the heading "Board" and the logo',
    'fail',
    false,
    "the heading's box shares the logo's left edge, and its text is 24 px further in",
  ],
  [
    'align/table-buttons-one-name',
    'check: align right of the button "Show all" in the second panel and the heading "Tickets in the earlier window"',
    'fail',
    true,
    'the "Show all" button in the second panel ends 8 px right of its heading, while the one in the first panel ends at its own heading',
  ],
  [
    'align/task-head-padding-in-line',
    'check: align left of the heading "Running Add retry to the importer" and the status icon',
    'pass',
    true,
    "the heading's text starts at 40 px, where the status icon does, whatever its padding",
  ],
  [
    'space/footer-space-unequal',
    'check: same space left and right of the spend meter in the region "Footer"',
    'fail',
    true,
    'the meter has 4 px more space on its left than on its right inside the footer',
  ],
  [
    'space/space-equal-in-container',
    'check: same space left and right of the heading "Card" in the region "Panel"',
    'pass',
    false,
    'the heading has 100 px of space on both its left and its right inside the panel',
  ],
  [
    'space/space-equal-in-window',
    'check: same space left and right of the heading "Card" in the window',
    'pass',
    false,
    'the heading has 540 px of space on both its left and its right',
  ],
  [
    'space/space-in-window',
    'check: same space left and right of the heading "Card" in the window',
    'fail',
    false,
    'the heading has 4 px more space on its left than on its right',
  ],
  [
    'align/row-by-progress',
    'check: align middle of the link "Edit" in the row that is 12% complete and the link "Delete" in the row that is 12% complete',
    'pass',
    false,
    'all nine rows have one project name, so only the progress says which row; its Edit and Delete are level',
  ],
  [
    'align/card-in-column',
    'check: align top of the heading "Update Readme" in the column "In Progress" and the heading "Create first milestone"',
    'pass',
    false,
    'three columns have a card "Update Readme"; the one in In Progress starts level with "Create first milestone"',
  ],
  [
    'align/icon-beside-number',
    'check: align middle of the edit icon beside the link "#8" and the link "#8"',
    'fail',
    false,
    'the edit icons have no name and every card has one; the icon beside "#8" is drawn 6 px lower than it would be, so it is not level with the number',
  ],
  [
    'align/save-in-dialog',
    'check: align bottom of the button "Close" at the bottom of the dialog and the button "Save changes" in the dialog',
    'pass',
    false,
    'the page has three buttons "Close" and two "Save changes"; the two at the bottom of the dialog end level',
  ],
  [
    'align/message-by-time',
    'check: align left of the checkbox of the message from yesterday and the heading "Inbox" above the list of messages',
    'fail',
    true,
    'the checkboxes have no name and the senders and subjects are the same; the checkbox starts right of the heading',
  ],
  [
    'space/remove-by-meaning',
    'check: same space above and below of the button that removes the project that is 87% complete in the row of that project',
    'pass',
    true,
    'the page says "Delete", and a button "Remove" above the table is another thing; the row has the same space above and below it',
  ],
]

describe('evals/layout/cases', () => {
  it('reads thirty cases and refuses none', () => {
    expect(refused).toEqual([])
    expect(cases).toHaveLength(30)
  })

  it('has twenty-four under align/ and six under space/', () => {
    expect(cases.filter((c) => c.scenario === 'align')).toHaveLength(24)
    expect(cases.filter((c) => c.scenario === 'space')).toHaveLength(6)
  })

  it('keeps each case: its step, expected result, why, heldOut and page', () => {
    expect(cases.map((c) => [c.name, c.step, c.expected.result, c.heldOut, c.why]).sort()).toEqual(
      TABLE.map((r) => [...r]).sort(),
    )
    for (const [name] of TABLE) {
      expect(createHash('sha256').update(page(name)).digest('hex'), `${name}: page.html`).toBe(PAGE_SHA256[name])
    }
    expect(Object.keys(PAGE_SHA256).sort()).toEqual(TABLE.map((r) => r[0]).sort())
  })

  it('has fourteen faulty pages and ten held out', () => {
    expect(cases.filter((c) => c.expected.result === 'fail')).toHaveLength(14)
    expect(cases.filter((c) => c.heldOut)).toHaveLength(10)
  })

  it('has at least four built from a board component', () => {
    const from = cases.flatMap((c) => (c.from === undefined ? [] : [c.from]))
    expect(from.length).toBeGreaterThanOrEqual(4)
    for (const f of from) expect(f.startsWith('apps/board/src/app/')).toBe(true)
  })

  it("keeps, in each page that names a board component, that component's own structure and its styles", () => {
    for (const c of cases) {
      if (c.from === undefined) continue
      const html = page(c.name)
      const wanted = STRUCTURE[c.from]
      expect(wanted, `${c.name}: no structure is listed for ${c.from}`).toBeDefined()
      for (const piece of wanted!) expect(html, `${c.name}: ${piece}`).toContain(piece)
      for (const piece of INVENTED[c.from] ?? []) expect(html, `${c.name}: invented ${piece}`).not.toContain(piece)
      expect(html.length, c.name).toBeGreaterThanOrEqual(MIN_COPIED_PAGE)
      expect(html, c.name).toMatch(/<style>[\s\S]*:root\{[^}]*--fs-md:/)
    }
    expect(new Set(cases.flatMap((c) => (c.from === undefined ? [] : [c.from])))).toEqual(
      new Set(Object.keys(STRUCTURE)),
    )
  })

  it('says in one sentence what is right or wrong', () => {
    for (const c of cases) {
      expect(c.why.trim(), c.name).not.toBe('')
      expect(/\.\s/.test(c.why), c.name).toBe(false)
    }
  })

  it('names, in each page, every element a label quotes', () => {
    for (const c of cases) {
      const html = page(c.name)
      // What a name is made of: the text with its tags taken out (so `<span>Running</span> <span>Add` reads `Running Add`), and every attribute value (`alt`, `aria-label`).
      const words = html.replace(/<[^>]*>/g, '').replace(/\s+/g, ' ')
      const attrs = [...html.matchAll(/="([^"]*)"/g)].map((m) => m[1]!).join('\n')
      for (const label of [c.expected.a, c.expected.b]) {
        if (label === null || label === undefined) continue
        for (const m of label.matchAll(/"([^"]*)"/g)) {
          expect(words + '\n' + attrs, `${c.name}: ${label}`).toContain(m[1]!)
        }
      }
    }
  })

  it('styles each hidden element hidden in its page, and accounts for every null label', () => {
    for (const [name, tag] of Object.entries(HIDDEN)) {
      const c = cases.find((x) => x.name === name)!
      expect(page(name)).toContain(tag)
      expect(tag).toContain('display:none')
      expect(c.expected.a === null || c.expected.b === null, name).toBe(true)
      expect(c.expected.absent, name).toBeDefined()
    }
    for (const c of cases) {
      if (c.expected.a === null || c.expected.b === null)
        expect(Object.keys(HIDDEN).concat(MISSING), c.name).toContain(c.name)
    }
  })

  it('places the distractor "Save" 8 px below "Save as" and the heading in near-name-buttons', () => {
    const top = (label: string): string =>
      new RegExp(`top:(\\d+)px[^>]*>${label}<`).exec(page('align/near-name-buttons'))![1]!
    expect([top('Save as'), top('Draft'), top('Save')]).toEqual(['40', '40', '48'])
  })

  it('has, in a page whose element is missing, no text or attribute that says the missing name', () => {
    for (const name of MISSING) {
      const c = cases.find((x) => x.name === name)!
      const html = page(name)
      const text = html.replace(/<[^>]*>/g, ' ') + '\n' + [...html.matchAll(/="([^"]*)"/g)].map((m) => m[1]!).join('\n')
      for (const m of (c.expected.absent ?? '').matchAll(/"([^"]*)"/g))
        expect(text, `${name}: ${m[1]}`).not.toContain(m[1]!)
    }
  })

  it('loads nothing: no link, import or script src, and every src and url() is data', () => {
    for (const c of cases) {
      const html = page(c.name)
      expect(html, c.name).not.toMatch(/<link\b|@import|<script[^>]*\ssrc=/i)
      for (const m of html.matchAll(/\bsrc="([^"]*)"/g)) expect(m[1], c.name).toMatch(/^data:/)
      for (const m of html.matchAll(/url\(\s*['"]?([^'")]*)/g)) expect(m[1], c.name).toMatch(/^data:/)
    }
  })
})
