/**
 * Two large, made-up pages of a library, for `layout`'s cases (#2019). Each is text from fixed arrays and arithmetic:
 * no clock, no randomness, no locale, no file. `node evals/pages/make.ts loans` prints one; a case folder's
 * `page.html` is that output unchanged, and keeps it even if this script changes later.
 * Not an eval: it has no `entry.ts`.
 */

const STYLE_LOANS = [
  'body{margin:0;padding:16px 24px;font:14px/20px Helvetica,Arial,sans-serif}',
  'h1{margin:0 0 12px;font-size:22px;line-height:28px}',
  'table{border-collapse:collapse;border-spacing:0}',
  'th,td{padding:4px 16px 4px 0;text-align:left;vertical-align:baseline;border-bottom:1px solid #ddd}',
  'a{color:#1a4d8f}',
  'button{margin-right:6px;font:13px/18px Helvetica,Arial,sans-serif}',
].join('')

const STYLE_BRANCHES = [
  'body{margin:0;padding:16px 24px;font:14px/20px Helvetica,Arial,sans-serif}',
  'h1{margin:0 0 12px;font-size:22px;line-height:28px}',
  'section{box-sizing:border-box;width:640px;margin:0 0 20px;padding:12px 16px;border:1px solid #888}',
  'h2{margin:0 0 8px;font-size:18px;line-height:24px}',
  'h3{margin:0 0 6px;font-size:15px;line-height:20px}',
  '.hours{box-sizing:border-box;width:400px;margin:8px auto;padding:8px;background:#e6edf7}',
  '.hours table{width:240px;margin:0 0 6px;border-collapse:collapse;text-align:left}',
  '.hours th,.hours td{padding:1px 8px 1px 0;text-align:left;font-weight:normal}',
  '.staff{margin:8px 0 8px 32px}',
  '.notices{margin:8px 0}',
  'ul{margin:0 0 6px;padding:0;list-style:none}',
  'button{font:13px/18px Helvetica,Arial,sans-serif}',
].join('')

const TITLES = [
  'The Tin Lantern',
  'Harbour Lights',
  'A Quiet Orchard',
  'The Winter Ledger',
  'Paper Bridges',
  'Small Hours',
  'The Glass Harvest',
  'Midland Tales',
  'The Copper Year',
  'Low Tide Atlas',
  'The Long Field',
] as const

const MEMBERS = [
  'Ada Quill',
  'Ben Harker',
  'Cora Winslow',
  'Dev Patel',
  'Elin Ford',
  'Finn Okoro',
  'Gita Brandt',
  'Hugo Lane',
  'Iris Tolliver',
  'Jude Calder',
] as const

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const
const HOURS = ['9:00-17:00', '9:00-19:00', '10:00-18:00', '9:00-17:00', '9:00-20:00', '10:00-16:00', 'closed'] as const

const BRANCH_NAMES = ['Old Mill', 'North Quay', 'Green Hill', 'Castle Gate', 'Market Row', 'Old Mill Lane'] as const
const STAFF = ['Mara Lindqvist', 'Tomas Reyes', 'Pia Nakamura', 'Owen Hale', 'Sasha Varga'] as const
const NOTICES = [
  'Returns desk moves to the ground floor',
  'Quiet study room booked on Thursdays',
  'Story hour for under fives at 11:00',
  'Self-service kiosk out of paper',
  'Book sale in the reading room',
] as const

const SALT_ROAD = 'The Salt Road'
const JON = 'Jon Marsh'

const two = (n: number): string => (n < 10 ? '0' + n : '' + n)

const page = (title: string, style: string, body: readonly string[]): string =>
  [
    '<!doctype html>',
    '<html lang="en">',
    '<meta charset="utf-8">',
    `<title>${title}</title>`,
    `<style>${style}</style>`,
    ...body,
    '</html>',
    '',
  ].join('\n')

const loanRow = (i: number): string => {
  const salt = i % 8 === 2
  const title = salt ? SALT_ROAD : TITLES[i % TITLES.length]!
  const member = i === 50 || i === 23 ? JON : MEMBERS[i % MEMBERS.length]!
  const due = `${i % 2 === 0 ? '2026-12' : '2027-01'}-${two(1 + ((i * 3) % 28))}`
  const ret = i === 50 ? '<button style="position:relative;top:3px">Return</button>' : '<button>Return</button>'
  return [
    '<tr>',
    `<td><a href="#title-${i}">${title}</a></td>`,
    `<td>${member}</td>`,
    `<td>Copy ${1 + (i % 3)}</td>`,
    `<td>${due}</td>`,
    `<td><button>Renew</button>${ret}</td>`,
    '</tr>',
  ].join('')
}

export const loans = (): string => {
  const rows: string[] = []
  for (let i = 1; i <= 70; i++) rows.push(loanRow(i))
  return page('Loans', STYLE_LOANS, [
    '<h1>Loans</h1>',
    '<table aria-label="Items on loan">',
    '<thead><tr><th>Title</th><th>Member</th><th>Copy</th><th>Due</th><th>Actions</th></tr></thead>',
    '<tbody>',
    ...rows,
    '</tbody>',
    '</table>',
  ])
}

const panel = (n: number): string => {
  const name = BRANCH_NAMES[n]!
  const id = `branch-${n + 1}`
  const days = DAYS.map((d, k) => `<tr><td>${d}</td><td>${HOURS[(k + n) % HOURS.length]}</td></tr>`)
  const staff = [0, 1, 2, 3].map((k) => `<li>${STAFF[(k + n) % STAFF.length]}</li>`)
  const notices = [0, 1, 2].map((k) => `<li>${NOTICES[(k + n) % NOTICES.length]}</li>`)
  return [
    `<section aria-labelledby="${id}">`,
    `<h2 id="${id}">${name}</h2>`,
    `<div class="hours" role="group" aria-labelledby="${id}-hours" style="background:#e6edf7">`,
    `<h3 id="${id}-hours">Opening hours</h3>`,
    '<table aria-label="Opening hours">',
    '<tbody>',
    ...days,
    '</tbody>',
    '</table>',
    '<button>Edit</button>',
    '</div>',
    `<div class="staff" role="group" aria-labelledby="${id}-staff">`,
    `<h3 id="${id}-staff">Staff</h3>`,
    '<ul>',
    ...staff,
    '</ul>',
    '<button>Edit</button>',
    '</div>',
    `<div class="notices" role="group" aria-labelledby="${id}-notices">`,
    `<h3 id="${id}-notices">Notices</h3>`,
    '<ul>',
    ...notices,
    '</ul>',
    '<button>Edit</button>',
    '</div>',
    '</section>',
  ].join('\n')
}

export const branches = (): string =>
  page('Branches', STYLE_BRANCHES, ['<h1>Branches</h1>', ...BRANCH_NAMES.map((_, n) => panel(n))])

export const PAGES = { loans, branches } as const

export function main(args: readonly string[]): { code: 0 | 2; out: string; err: string } {
  const names = Object.keys(PAGES)
  const name = args[0]
  if (args.length !== 1 || name === undefined || !Object.hasOwn(PAGES, name)) {
    return { code: 2, out: '', err: `usage: node evals/pages/make.ts <${names.join('|')}>\n` }
  }
  return { code: 0, out: PAGES[name as keyof typeof PAGES](), err: '' }
}

if (import.meta.main) {
  const r = main(process.argv.slice(2))
  process.stdout.write(r.out)
  process.stderr.write(r.err)
  process.exitCode = r.code
}
