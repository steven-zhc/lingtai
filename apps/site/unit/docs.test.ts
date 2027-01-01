import { readFile } from 'node:fs/promises'
import path from 'node:path'

import { STEPS } from '@lingtai/domain'
import { describe, expect, it } from 'vitest'

import {
  BOOK,
  DOCS_PUBLIC,
  decidedOn,
  DOC_IMAGES_BASE,
  docImageSrc,
  decisionsByNumber,
  docRoot,
  entriesOf,
  fileOf,
  filesOf,
  GITHUB_BLOB,
  headingsOf,
  ledeOf,
  neighboursOf,
  published,
  resolveHref,
  servable,
  SECTIONS,
  TUTORIAL_WAYS,
  slugify,
  slugOf,
  statuses,
  statusParts,
  titleOf,
  treeOf,
  unpublished,
} from '@/lib/docs'

/**
 * The projection is tested against the real `doc/`, not a fixture.
 *
 * A fixture would test that the code can read a directory, which is not the
 * claim. The claim is that *this repository's* documentation renders — that
 * every file a section names is there, that the links inside those files reach
 * somewhere, and that nothing is quietly dropped. A fixture passes on the day
 * somebody deletes `tutorial.md`.
 */

describe('what the site publishes', () => {
  it.each(['book', 'reference', 'more'])('takes every file the %s section names, and they all exist', async (id) => {
    const section = SECTIONS.find((s) => s.id === id)
    expect(section).toBeDefined()
    const files = Array.isArray(section!.files) ? section!.files : []
    // `filesOf` drops a file that is not on disk, so a name that disappeared
    // from `doc/` would leave the site quietly one page short. For `book` this
    // is the check that a BOOK row has its file.
    expect(await filesOf(section!)).toEqual(files)
  })

  it('names no file in two sections', () => {
    const seen = new Set<string>()
    for (const section of SECTIONS) {
      if (!Array.isArray(section.files)) continue
      for (const file of section.files) {
        expect(seen.has(file), `${file} is in two sections`).toBe(false)
        seen.add(file)
      }
    }
  })

  it('takes every decision in the directory, and not the archive', async () => {
    const all = await published()
    expect(all).toContain('tutorial/index.md')
    expect(all).toContain('decisions/0100-one-append-only-log.md')
    expect(all.filter((f) => f.startsWith('decisions/')).length).toBeGreaterThan(10)
    // The archive is history the code cites, never what is decided now.
    expect(all.some((f) => f.startsWith('decisions-archive/'))).toBe(false)
  })

  it('names what it does not publish rather than dropping it', async () => {
    const missing = await unpublished()
    // `doc/research/` is a market study and not documentation, so it is not
    // projected — and the index says so. The failure this guards against is
    // the *silent* omission, not the omission.
    expect(missing).toContain('research/market-opportunities.md')
    expect(missing).not.toContain('README.md')
  })

  it('refuses a slug that climbs out of doc/', () => {
    expect(fileOf('../package')).toBeNull()
    expect(fileOf('../../package')).toBeNull()
    expect(fileOf('tutorial')).toBe('tutorial/index.md')
  })

  it("serves a directory's index.md at the directory", async () => {
    // `/docs/plugins/` and not `/docs/plugins/index/`, which is the route a
    // person guesses when they take a segment off a plugin's page. The pair
    // round-trips, because `generateStaticParams` builds the route `slugOf`
    // gives and the page reads it back with `fileOf`.
    expect(slugOf('plugins/index.md')).toBe('plugins')
    expect(fileOf('plugins')).toBe('plugins/index.md')
    expect(await published()).toContain('plugins/index.md')
  })

  it('does not publish the plugin page template, and does not hide it either', async () => {
    // A leading underscore is the one convention `markdownIn` reads: the
    // template is a shape to fill in, and published it would be a page whose
    // every section is an instruction about a different one. `unpublished()`
    // still names it, so the index links to it on GitHub rather than dropping
    // it — the cost of an allow-list, paid out loud.
    expect(await published()).not.toContain('plugins/_template.md')
    expect(await unpublished()).toContain('plugins/_template.md')
  })
})

const RESOLUTION_LABELS = [
  'Approve and continue',
  'Fix the refusal on the saved work',
  'Answer the question',
  'Start a new attempt from base',
  'Add to the ticket and start a new attempt',
  'Close the ticket',
]

// Shell variants and chaff repeat what a reader only needs once, so prose is
// counted without code blocks, and without the `<!-- site: … -->` comments that
// only tell the site how to draw a block.
const proseOf = (text: string) =>
  text
    .replace(/```[\s\S]*?```/g, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim()
    .split(/\s+/).length

describe('the four ways through chapter 1', () => {
  it.each(['github-team', 'github-solo', 'local-team', 'local-solo'])(
    '%s stands alone: back to the overview, under 800 words, ends on Next',
    async (way) => {
      const body = await readFile(path.join(docRoot, `tutorial/${way}.md`), 'utf8')
      expect(body).toContain('(index.md)')
      expect(proseOf(tutorialProse(body))).toBeLessThan(800) // 0112 §14
      expect(
        headingsOf(body)
          .filter((h) => h.depth === 2)
          .at(-1)?.text,
      ).toBe('Next')
      expect(strayDetails(body)).toBe(0)
      expect(body).not.toContain('export LINGTAI_HOME')
      expect(body).not.toContain('--base')
      if (way.endsWith('-solo')) {
        expect(body).toContain('branch.main')
        expect(body).toContain('Solo — just me')
        expect(body).not.toContain('lingtai pr submit\n')
      }
    },
  )

  it('moves a local solo checkout off main before the first landing', async () => {
    const body = await readFile(path.join(docRoot, 'tutorial/local-solo.md'), 'utf8')
    expect(body).toContain('switch --detach')
    expect(body).toContain('base-checked-out')
  })
})

describe('team is chapter 4, and draws its one flow', () => {
  it('stays within 800 words and embeds the diagram with its full-size link', async () => {
    const body = await readFile(path.join(docRoot, 'team.md'), 'utf8')
    expect(proseOf(body)).toBeGreaterThanOrEqual(600) // #1626
    expect(proseOf(body)).toBeLessThanOrEqual(800) // #1425
    expect(body).toContain('(img/team-flow.svg)')
    expect(body).toContain('[Open the diagram at full size](img/team-flow.svg)')
    await expect(readFile(path.join(docRoot, 'img/team-flow.svg'), 'utf8')).resolves.toContain('<svg')
  })
})

describe('concepts is chapter 2, one attempt', () => {
  it('stays between 600 and 800 words, in four sections, ending at the board', async () => {
    const body = await readFile(path.join(docRoot, 'concepts.md'), 'utf8')
    const words = proseOf(body)
    expect(words).toBeGreaterThanOrEqual(600)
    expect(words).toBeLessThanOrEqual(800) // #1376 §2
    expect(
      headingsOf(body)
        .filter((h) => h.depth === 2)
        .map((h) => h.text),
    ).toEqual(['One ticket, start to finish', 'Two ways to go back', 'How a ticket ends', 'Next'])
    expect(body).toContain('(board.md)')
    expect(body).not.toContain('#a-prs-life')
  })
})

describe('checks-and-spend is chapter 8, what is checked and what is spent', () => {
  it('stays between 600 and 800 words, in four sections and a Next, and keeps the ceiling', async () => {
    const body = await readFile(path.join(docRoot, 'checks-and-spend.md'), 'utf8')
    const words = proseOf(body)
    expect(words).toBeGreaterThanOrEqual(600)
    expect(words).toBeLessThanOrEqual(800) // #1386
    expect(
      headingsOf(body)
        .filter((h) => h.depth === 2)
        .map((h) => h.text),
    ).toEqual([
      'What goes at build:',
      'Who reviews',
      'What a run and a day may spend',
      'Where you see what was spent',
      'Next',
    ])
    expect(body).toContain('(acceptance.md)')
    expect(body).toContain('Read `error_max_turns` as *the ticket was wrong*, not *the number was low*.')
    expect(body).toContain('limits.day_usd')
  })
})

describe('acceptance is chapter 9, how use cases are checked', () => {
  it('stays between 600 and 800 words, in eight sections and a Next, and keeps its links', async () => {
    const body = await readFile(path.join(docRoot, 'acceptance.md'), 'utf8')
    const words = proseOf(body)
    expect(words).toBeGreaterThanOrEqual(600)
    expect(words).toBeLessThanOrEqual(800) // #1764, #1905
    expect(
      headingsOf(body)
        .filter((h) => h.depth === 2)
        .map((h) => h.text),
    ).toEqual([
      'The ticket decides',
      'The one setting the test cannot see the answer',
      'Use cases are plain words in the ticket',
      'A case, walked through',
      'When a case is red',
      'spec and brief',
      'Running it outside a pass',
      'Turning it on',
      'Next',
    ])
    for (const link of [
      '(tickets.md)',
      '(checks-and-spend.md)',
      '(plugins/verify.md)',
      '(plugins/acceptance.md)',
      '(seeds.md)',
      '(safety.md)',
    ]) {
      expect(body).toContain(link)
    }
  })
})

describe('seeds is chapter 10, how a given: line gets its data', () => {
  it('stays between 600 and 800 words, in five sections and a Next, and keeps its links', async () => {
    const body = await readFile(path.join(docRoot, 'seeds.md'), 'utf8')
    const words = proseOf(body)
    expect(words).toBeGreaterThanOrEqual(600)
    expect(words).toBeLessThanOrEqual(800) // #1765
    expect(
      headingsOf(body)
        .filter((h) => h.depth === 2)
        .map((h) => h.text),
    ).toEqual([
      'One kind of data, one seed',
      'Seeds linked together are the data model',
      'Why a check answers for its params',
      'Write one, try one',
      'When a seed does not take',
      'Next',
    ])
    for (const link of ['(acceptance.md)', '(plugins/verify.md)', '(cli.md#lingtai-seed)', '(safety.md)']) {
      expect(body).toContain(link)
    }
  })

  it('says a seed is run: and taken-if: answering one JSON line, in both languages', async () => {
    for (const file of ['seeds.md', 'zh/seeds.md']) {
      const body = await readFile(path.join(docRoot, file), 'utf8')
      expect(body).toMatch(/run:[\s\S]*taken-if:/)
      for (const answer of ['"taken"', '"made"', '"is_error"']) expect(body).toContain(answer)
    }
  })

  it("shows an app's own seed, whole, whose commands name the port and no proxy variable", async () => {
    // The example is LocalLibrary on purpose: Lingtai's own project/ticket/attempt
    // read as the tool, not as the application under test. A real seed reads its
    // params from the environment and puts only {port:…} in its command.
    const body = await readFile(path.join(docRoot, 'seeds.md'), 'utf8')
    expect(body).toMatch(
      /```markdown\n---\nname: bookinstance\n[\s\S]*?needs: \[book\]\nrepeats: imprint\nrun: node make\.mjs \{port:web\}\ntaken-if: node taken\.mjs \{port:web\}\n---\n/,
    )
    expect(body).toContain('<!-- site: project -->')
    expect(body).toContain('chain: author → book → bookinstance')
    expect(body).not.toContain('NODE_USE_ENV_PROXY')
    for (const gone of ['name: store', 'corner', 'harbor']) expect(body).not.toContain(gone)
  })

  it('keeps the bookstore on the Chinese page until its twin ticket moves it', async () => {
    const body = await readFile(path.join(docRoot, 'zh/seeds.md'), 'utf8')
    expect(body).toMatch(/```markdown\n---\nname: store\n[\s\S]*?run: .*"\$store"\ntaken-if: .*"\$store"\n---\n/)
    expect(body).toContain('chain: store → book → order')
  })
})

describe('one-ticket is chapter 11, one ticket from its use cases to the landing', () => {
  it('stays between 600 and 800 words, in seven sections and a Next, and keeps its links', async () => {
    const body = await readFile(path.join(docRoot, 'one-ticket.md'), 'utf8')
    const words = proseOf(body)
    expect(words).toBeGreaterThanOrEqual(600)
    expect(words).toBeLessThanOrEqual(800) // #1908
    expect(
      headingsOf(body)
        .filter((h) => h.depth === 2)
        .map((h) => h.text),
    ).toEqual([
      'The ticket',
      'The seeds',
      'The cases the agent wrote',
      'The run',
      'The red and how it was answered',
      'What landed',
      'Django, for contrast',
      'Next',
    ])
    for (const link of ['(acceptance.md)', '(seeds.md)', '(safety.md)']) {
      expect(body).toContain(link)
    }
  })

  it('shows no heading from the example and no word from inside Lingtai', async () => {
    const body = await readFile(path.join(docRoot, 'one-ticket.md'), 'utf8')
    for (const word of ['# Example cases', 'projection', 'conductor lock', 'attempt stream']) {
      expect(body).not.toContain(word)
    }
    expect(body).not.toMatch(/\bseq\b/)
  })
})

describe('safety is chapter 12, what an agent can reach', () => {
  it('stays between 600 and 800 words, in four sections and a Next, and keeps every limit', async () => {
    const body = await readFile(path.join(docRoot, 'safety.md'), 'utf8')
    const words = proseOf(body)
    expect(words).toBeGreaterThanOrEqual(600)
    expect(words).toBeLessThanOrEqual(800) // #1387
    expect(
      headingsOf(body)
        .filter((h) => h.depth === 2)
        .map((h) => h.text),
    ).toEqual([
      'What the sandbox refuses and allows',
      'Turning it on',
      'What the sandbox does not cover',
      'When the host cannot sandbox',
      'Next',
    ])
    expect(body).toContain('(agents.md)')
    for (const limit of [
      "**A run's own credential is readable inside it**",
      "a Claude Code run's long-lived token, a Copilot run's token, and Codex's login (`~/.codex/auth.json`)",
      '**A refused file read is not reported.**',
      '**`srt` is a research preview**',
      "**On macOS a run can read other processes' command lines**",
      '**On Linux every Unix socket is reachable**',
      '**unsandboxed**',
    ]) {
      expect(body).toContain(limit)
    }
  })
})

describe('agents is chapter 13, setting up the agents', () => {
  it('stays between 600 and 800 words, has one section per agent, and keeps every limit', async () => {
    const body = await readFile(path.join(docRoot, 'agents.md'), 'utf8')
    const words = proseOf(body)
    expect(words).toBeGreaterThanOrEqual(600)
    expect(words).toBeLessThanOrEqual(800) // #1539
    expect(
      headingsOf(body)
        .filter((h) => h.depth === 2)
        .map((h) => h.text),
    ).toEqual(['Claude Code', 'Codex', 'GitHub Copilot', 'Antigravity'])
    for (const limit of [
      'implement',
      'unpriced',
      'never sandboxed',
      'github_pat_',
      'ghp_',
      'Copilot Requests',
      'claude: long-lived token',
      'copilot: token',
      'any agent is signed in', // #1539: the aggregate row is not a per-agent check
      'Copilot Requests',
      'personal-access-tokens',
    ]) {
      expect(body).toContain(limit)
    }
  })
})

// The tutorial's allowance (operator, 2026-12-03): a table (init's three questions) is reference rather than
// prose, so it is left out of the count, and so is a step's GitHub-website way, which the site shows as a tab
// beside the terminal's, and a screenshot, which the site folds shut. Any `<details>` is reference material that belongs off the first-run path (#1061).
const WEBSITE = /^\*\*GitHub website\*\*$[\s\S]*?(?=^## )/gm
const SCREENSHOT = /^ *!\[[^\]]*\]\([^)\s]+ "screenshot"\)$/gm
const tutorialProse = (text: string) =>
  text
    .replace(WEBSITE, '')
    .replace(/^\|.*\|$/gm, '')
    .replace(SCREENSHOT, '')
const strayDetails = (text: string) => (text.match(/<details>/g) ?? []).length

describe('the tutorial counts the website way and tables out', () => {
  it('leaves a GitHub-website way, a table and a screenshot out of the count, and counts any fold', () => {
    const way = 'Step.\n\n**GitHub website**\n\nClick Fork and more words here.\n\n## Next\n'
    expect(proseOf(tutorialProse(way))).toBe(proseOf('Step.\n\n## Next\n'))
    expect(proseOf(tutorialProse('| a | b |\n|---|---|\n| c | d |\nword'))).toBe(1)
    expect(proseOf(tutorialProse('word\n\n![Many words of alt.](img/a.png "screenshot")\n'))).toBe(1)
    expect(proseOf(tutorialProse('word\n\n![A diagram.](img/a.svg)\n'))).toBe(3)
    expect(strayDetails('<details>\n<summary>More</summary>\n\nx\n\n</details>')).toBe(1)
  })
})

describe('the tutorial stays a first-run path', () => {
  it('chooses a way on the overview, one card per way, the first recommended', async () => {
    const body = await readFile(path.join(docRoot, 'tutorial/index.md'), 'utf8')
    expect(proseOf(tutorialProse(body)), 'the overview has grown a tutorial of its own').toBeLessThan(400)
    expect(body).toContain('| | Team | Solo |')
    expect(body).toContain('[GitHub + Team](github-team.md) *Recommended*')
    for (const way of TUTORIAL_WAYS) expect(body, way).toContain(`(${path.basename(way)})`)
  })

  it('keeps the beginner path to init, one ticket and start', async () => {
    const body = await readFile(path.join(docRoot, 'tutorial/github-team.md'), 'utf8')
    expect(body).toContain('(index.md)')
    // #1061: a fact that is not on the first-run path goes to tutorial-more.md. The cap is 0112 §14's 800 (#1411).
    expect(proseOf(tutorialProse(body)), 'the first-run path has become a reference manual again').toBeLessThan(800)
    expect(strayDetails(body), 'the tutorial folds nothing').toBe(0)
    expect(body).not.toContain('CHAPTER_GARDEN_DIR')
    expect(body).not.toContain('Chapter Garden')
    expect(body).not.toContain('chapter-garden')
    expect(body).not.toContain('$VISUAL')
    expect(body).not.toContain('--land hold')
    expect(body).toContain('(../team.md)')
    expect(body).not.toContain('tutorial-more.md')
    expect(
      headingsOf(body)
        .filter((h) => h.depth === 2)
        .map((h) => h.text),
    ).toEqual([
      'Before you start',
      'Step 1 — Fork the LocalLibrary',
      'Step 2 — Set up this machine',
      'Step 3 — Open one issue',
      'Step 4 — Start',
      'Step 5 — Submit and merge your PR',
      'Step 6 (optional) — Offer it upstream',
      'If you get stuck',
      'Next',
    ])
  })

  it('keeps the options, the hold and the refusal on the second page', async () => {
    const body = await readFile(path.join(docRoot, 'tutorial-more.md'), 'utf8')
    expect(body).not.toContain('<details')
    expect(body).not.toContain('CHAPTER_GARDEN_DIR')
    expect(body).not.toContain('Chapter Garden')
    expect(body).not.toContain('chapter-garden')
    expect(body).toContain('nine steps')
    expect(body).toContain('tickets-on-github')
    expect(body).toContain('2026-12-20')
    expect(await readFile(path.join(docRoot, 'img/recipe.svg'), 'utf8')).not.toContain('repo.base')
    for (const svg of ['recipe', 'pass', 'waiting'])
      expect(await readFile(path.join(docRoot, `img/${svg}.svg`), 'utf8'), svg).not.toMatch(/chapter/i)
    expect(await servable()).toContain('tutorial-more.md')
    const hold = body.indexOf('\n## Hold every attempt')
    const refusal = body.indexOf('\n## Watch a check refuse')
    expect(body).not.toContain('## Part 2')
    expect(body).not.toContain('--base')
    expect(hold).toBeGreaterThan(0)
    expect(refusal).toBeGreaterThan(hold)
    expect(proseOf(body.slice(hold, refusal)), 'the hold has become a manual').toBeLessThan(400) // #1061
    expect(proseOf(body.slice(refusal)), 'the refusal step has become a manual').toBeLessThan(350)
    expect(
      headingsOf(body)
        .filter((h) => h.depth === 2)
        .map((h) => h.text),
    ).toEqual(['What each init option means', 'Hold every attempt for approval', 'Watch a check refuse'])
  })

  it('keeps the repository-detection list on the recipe page, with no disclosure', async () => {
    const body = await readFile(path.join(docRoot, 'recipe.md'), 'utf8')
    expect(body).toContain('Using your own repository?')
    expect(body).not.toContain('<details')
    expect(proseOf(body), 'the recipe chapter has become a manual').toBeLessThan(900)
    expect(body).not.toContain('Chapter Garden')
  })
})

describe('what a document says it is', () => {
  it("takes the title from the file's own heading", () => {
    expect(titleOf('# The seams\n\nbody', 'fallback')).toBe('The seams')
    expect(titleOf('no heading here', 'fallback')).toBe('fallback')
  })

  it('takes a lede from prose, and skips tables, quotes and lists', () => {
    expect(ledeOf('# T\n\n| a | b |\n\n- one\n\nThe **real** first line.')).toBe('The real first line.')
  })

  it("reads each decision's status out of doc/README.md", async () => {
    const status = await statuses()
    const decisions = SECTIONS.find((s) => s.id === 'decisions')!
    const files = (await filesOf(decisions)).filter((file) => /^decisions\/\d{4}-/.test(file))
    const index = await readFile(path.join(docRoot, 'README.md'), 'utf8')
    const rows = [...index.matchAll(/^\| \[(\d{4})\]\((decisions\/[^)]+)\) \| ([^|]+) \| ([^|]+) \|$/gm)]
    const listed = rows.map((row) => row[2]!)
    const different =
      files.find((file) => !listed.includes(file)) ?? listed.find((file) => !files.includes(file)) ?? 'unknown ADR'
    const tableLine = index.slice(0, index.indexOf('| ADR |')).split('\n').length
    expect(listed, `doc/README.md:${tableLine}: ADR ${different} is missing or extra; update the ADR table`).toEqual(
      files,
    )
    for (const row of rows) {
      const [, number, file, title, cell] = row
      const adr = await readFile(path.join(docRoot, file!), 'utf8')
      expect(adr.startsWith(`# ${number} `)).toBe(true)
      expect(title!.trim()).not.toBe('')
      const line = index.slice(0, row.index).split('\n').length
      expect(cell, `doc/README.md:${line}: ADR ${number} status disagrees with ${file}; update the table status`).toBe(
        /^\*\*Status\*\* (\w+)/m.exec(adr)?.[1],
      )
      expect(status.get(slugOf(file!))).toBe(cell)
    }
  })

  it('gives every entry a title that is not just its filename', async () => {
    const decisions = SECTIONS.find((s) => s.id === 'decisions')!
    for (const entry of await entriesOf(decisions)) {
      expect(entry.title).not.toBe(entry.slug)
    }
  })
})

describe('where a link inside a document goes', () => {
  const isPublished = (file: string) =>
    [
      'tutorial.md',
      'tutorial-more.md',
      'decisions-archive/0022-the-seams.md',
      'decisions-archive/0016-the-settled-model.md',
    ].includes(file)

  it('opens the tutorial diagram from the same site build as the page', async () => {
    const more = await readFile(path.join(docRoot, 'tutorial-more.md'), 'utf8')
    expect(more).toContain('[Open the diagram at full size](img/recipe.svg)')
    expect(resolveHref('tutorial-more.md', 'img/recipe.svg', isPublished)).toBe('/img/docs/recipe.svg')
  })

  it('sends a link between two projected documents to its route here', () => {
    expect(resolveHref('decisions-archive/0022-the-seams.md', '0016-the-settled-model.md', isPublished)).toBe(
      '/docs/decisions-archive/0016-the-settled-model/',
    )
    expect(resolveHref('tutorial.md', 'decisions-archive/0022-the-seams.md', isPublished)).toBe(
      '/docs/decisions-archive/0022-the-seams/',
    )
    expect(resolveHref('decisions-archive/0022-the-seams.md', '../tutorial.md', isPublished)).toBe('/docs/tutorial/')
  })

  it('chooses an image src: the local file when present, its R2 copy when not (#1470)', () => {
    const yes = () => true
    const no = () => false
    expect(docImageSrc('img/tutorial-site.png', yes)).toBe('/img/docs/tutorial-site.png')
    expect(docImageSrc('milestone/0.16.0/pr.png', yes)).toBe(`${DOC_IMAGES_BASE}milestone/0.16.0/pr.png`)
    expect(docImageSrc('screenshot.png', yes)).toBe(`${DOC_IMAGES_BASE}screenshot.png`)
    expect(docImageSrc('milestone/0.16.0/pr.png', no)).toBe(`${DOC_IMAGES_BASE}milestone/0.16.0/pr.png`)
    expect(docImageSrc('img/tutorial-site.png', no)).toBe(`${DOC_IMAGES_BASE}img/tutorial-site.png`)
    expect(docImageSrc('img/recipe.svg', yes)).toBe('/img/docs/recipe.svg')
    expect(docImageSrc('img/recipe.svg', no)).toBe('/img/docs/recipe.svg')
    const boom = () => {
      throw new Error('EACCES')
    }
    expect(docImageSrc('img/tutorial-site.png', boom)).toBe(`${DOC_IMAGES_BASE}img/tutorial-site.png`)
    expect(docImageSrc('img/tutorial-site.png#preview', yes)).toBe('/img/docs/tutorial-site.png#preview')
    expect(docImageSrc('img/example.png?v=2', no)).toBe(`${DOC_IMAGES_BASE}img/example.png?v=2`)
    // the route serves only a flat lower-case png/svg, so a present file it cannot serve is its R2 copy, never a GitHub link
    expect(docImageSrc('img/016/x.png', yes)).toBe(`${DOC_IMAGES_BASE}img/016/x.png`)
  })

  it('sends a link to the events manifest to its page', () => {
    expect(resolveHref('tutorial.md', 'events.json', isPublished)).toBe('/docs/events/')
    expect(resolveHref('plugins/index.md', '../events.json', isPublished)).toBe('/docs/events/')
  })

  it('publishes the requirements beside the tutorial and keeps operating on GitHub', async () => {
    const served = await servable()
    const served$ = (file: string) => served.includes(file)
    expect(served).toContain('requirements.md')
    expect(served).not.toContain('operating.md')
    expect(resolveHref('tutorial.md', 'requirements.md', served$)).toBe('/docs/requirements/')
    expect(resolveHref('tutorial.md', 'operating.md', served$)).toBe(`${GITHUB_BLOB}doc/operating.md`)
    expect(resolveHref('requirements.md', '../README.md', served$)).toBe(`${GITHUB_BLOB}README.md`)
  })

  it('publishes the safety page the home page links to', async () => {
    const served = await servable()
    expect(served).toContain('safety.md')
    expect(resolveHref('tutorial.md', 'safety.md', (f) => served.includes(f))).toBe('/docs/safety/')
  })

  it('publishes the one-ticket chapter between seeds and safety', async () => {
    const served = await servable()
    expect(served).toContain('one-ticket.md')
    expect(resolveHref('seeds.md', 'one-ticket.md', (f) => served.includes(f))).toBe('/docs/one-ticket/')
    expect(neighboursOf('seeds', new Set(served.map(slugOf))).next?.file).toBe('one-ticket.md')
    expect(neighboursOf('one-ticket', new Set(served.map(slugOf))).next?.file).toBe('safety.md')
  })

  it('publishes the failures page', async () => {
    const served = await servable()
    expect(served).toContain('when-it-fails.md')
    expect(resolveHref('tutorial.md', 'when-it-fails.md', (f) => served.includes(f))).toBe('/docs/when-it-fails/')
  })

  it('publishes the checks and spend page', async () => {
    const served = await servable()
    expect(served).toContain('checks-and-spend.md')
    expect(resolveHref('tutorial.md', 'checks-and-spend.md', (f) => served.includes(f))).toBe('/docs/checks-and-spend/')
  })

  it('publishes the recipe guide beside the tutorial without publishing the reference', async () => {
    const served = await servable()
    const served$ = (file: string) => served.includes(file)
    expect(served).toContain('recipe.md')
    expect(served).not.toContain('reference.md')
    expect(served).not.toContain('operating.md')
    expect(resolveHref('tutorial.md', 'recipe.md', served$)).toBe('/docs/recipe/')
    expect(resolveHref('recipe.md', 'plugins/run.md', served$)).toBe('/docs/plugins/run/')
    expect(await readFile(path.join(docRoot, 'tutorial/index.md'), 'utf8')).toContain('(../recipe.md)')
  })

  it('publishes the concepts page, built from doc/', async () => {
    const served = await servable()
    const served$ = (file: string) => served.includes(file)
    expect(served).toContain('concepts.md')
    expect(resolveHref('tutorial.md', 'concepts.md', served$)).toBe('/docs/concepts/')
    const body = await readFile(path.join(docRoot, 'concepts.md'), 'utf8')
    expect(body).toContain('(img/concepts.svg)')
    await expect(readFile(path.join(docRoot, 'img/concepts.svg'), 'utf8')).resolves.toContain('<svg')
    let at = -1
    // nine steps on the line; the router `proposed` is drawn apart, under them
    for (const step of STEPS.filter((s) => s !== 'proposed')) {
      const next = body.indexOf(`\`${step}\``, at + 1)
      expect(next, `the page names ${step} after the step before it`).toBeGreaterThan(at)
      at = next
    }
    expect(body.indexOf('`proposed`', at + 1), 'the router comes after the nine').toBeGreaterThan(at)
  })

  it('quotes only the labels the board shows', async () => {
    const body = await readFile(path.join(docRoot, 'concepts.md'), 'utf8')
    const copy = await readFile(path.join(docRoot, '../apps/board/src/lib/resolution-copy.ts'), 'utf8')
    const labels = [...body.matchAll(/\*\*([A-Z][^*]+)\*\*/g)]
      .map((m) => m[1]!)
      .filter((l) => RESOLUTION_LABELS.includes(l))
    expect(labels.length).toBeGreaterThanOrEqual(6)
    for (const label of RESOLUTION_LABELS) expect(copy, label).toContain(`title: '${label}'`)
  })

  it('publishes the Symphony page and links it from the requirements', async () => {
    const served = await servable()
    const served$ = (file: string) => served.includes(file)
    expect(served).toContain('from-symphony.md')
    expect(resolveHref('requirements.md', 'from-symphony.md', served$)).toBe('/docs/from-symphony/')
    const requirements = await readFile(path.join(docRoot, 'requirements.md'), 'utf8')
    expect(requirements).toContain('(from-symphony.md)')
  })

  it('keeps the anchor', () => {
    expect(resolveHref('tutorial.md', 'decisions-archive/0022-the-seams.md#the-seams', isPublished)).toBe(
      '/docs/decisions-archive/0022-the-seams/#the-seams',
    )
  })

  it('sends a link to source code to the repository, where the code is', () => {
    expect(
      resolveHref('decisions-archive/0016-the-settled-model.md', '../../packages/domain/src/events.ts', isPublished),
    ).toBe(`${GITHUB_BLOB}packages/domain/src/events.ts`)
  })

  it('sends a link to a document nobody projected to the repository too', () => {
    expect(resolveHref('tutorial.md', 'research/market-opportunities.md', isPublished)).toBe(
      `${GITHUB_BLOB}doc/research/market-opportunities.md`,
    )
  })

  it('sends architecture.html to the copy the build made, or to GitHub while docs are private', () => {
    expect(resolveHref('decisions-archive/0022-the-seams.md', '../architecture.html', isPublished)).toBe(
      DOCS_PUBLIC ? '/doc/architecture.html' : `${GITHUB_BLOB}doc/architecture.html`,
    )
  })

  it('leaves an absolute link and a bare anchor alone', () => {
    expect(resolveHref('tutorial.md', 'https://github.com/x', isPublished)).toBe('https://github.com/x')
    expect(resolveHref('tutorial.md', '#done-when', isPublished)).toBe('#done-when')
  })
})

describe('finding your way around one document', () => {
  it('gives a heading the anchor GitHub would have given it', () => {
    expect(slugify('8. Deliberately not building')).toBe('8-deliberately-not-building')
    expect(slugify('The layers')).toBe('the-layers')
    expect(slugify('`end` — what it does')).toBe('end--what-it-does')
  })

  it('takes ## through ####, and never a hash inside a fence', () => {
    const headings = headingsOf(
      ['# Title', '## One', '```', '## not a heading', '```', '### Two', '#### Three'].join('\n'),
    )
    expect(headings.map((h) => [h.depth, h.id])).toEqual([
      [2, 'one'],
      [3, 'two'],
      [4, 'three'],
    ])
  })

  it('gives a repeated heading its own anchor, as GitHub does', () => {
    expect(headingsOf('## Done when\n\n## Done when').map((h) => h.id)).toEqual(['done-when', 'done-when-1'])
  })

  it('puts every anchor written in doc/ on a heading that exists', async () => {
    // The one check that matters: these anchors were written against the files
    // as GitHub renders them, and a projection that invents its own slugs
    // breaks them silently. `#### The layers` in `operating.md` is why `####`
    // gets an id at all.
    const files = await published()
    const headings = new Map<string, Set<string>>()
    for (const file of files) {
      const body = await readFile(path.join(docRoot, file), 'utf8')
      headings.set(file, new Set(headingsOf(body).map((h) => h.id)))
    }

    // `events.json#Name` is served as `/docs/events/#Name`: an entry's id, not a heading.
    const manifest = JSON.parse(await readFile(path.join(docRoot, 'events.json'), 'utf8')) as {
      events: { name: string }[]
    }
    const eventNames = new Set(manifest.events.map((e) => e.name))

    const dangling: string[] = []
    for (const file of files) {
      const body = await readFile(path.join(docRoot, file), 'utf8')
      for (const [, href] of body.matchAll(/\]\(([^)\s]*#[^)\s]*)\)/g)) {
        if (href === undefined) continue
        const resolved = resolveHref(file, href, (f) => files.includes(f))
        if (!resolved.startsWith('#') && !resolved.startsWith('/docs/')) continue
        const [route = '', anchor = ''] = resolved.split('#', 2)
        if (route === '/docs/events/') {
          if (!eventNames.has(anchor)) dangling.push(`${file} → ${href}`)
          continue
        }
        // `fileOf` back from the route, and not `${route}.md`: a directory's
        // `index.md` is served at the directory, so the arithmetic that assumed
        // one route per `.md` path would look for `plugins.md` and find nothing.
        const target = route === '' ? file : fileOf(route.slice('/docs/'.length).replace(/\/$/, ''))
        if (target === null || headings.get(target)?.has(anchor) !== true) {
          dangling.push(`${file} → ${href}`)
        }
      }
    }
    expect(dangling, 'an anchor in doc/ lands nowhere on the site').toEqual([])
  })
})

describe("what a decision's page says about it", () => {
  it('takes the date from the file, and every decision states one', async () => {
    expect(decidedOn('# 0016\n\n**Status** accepted · 2026-09-02 · supersedes')).toBe('2026-09-02')
    expect(decidedOn('# A guide\n\nno date here')).toBeNull()

    const undated: string[] = []
    for (const file of (await published()).filter((f) => f.startsWith('decisions/'))) {
      if (decidedOn(await readFile(path.join(docRoot, file), 'utf8')) === null) undated.push(file)
    }
    expect(undated, 'a decision that does not say when it was made').toEqual([])
  })

  it('makes the decision a status names a link to it', async () => {
    const numbers = await decisionsByNumber()
    expect(numbers.get('0103')).toBe('decisions/0103-a-pass-is-ten-fixed-steps')

    const parts = statusParts('see 0103', (n) => {
      const slug = numbers.get(n)
      return slug === undefined ? null : `/docs/${slug}/`
    })
    expect(parts).toEqual([{ text: 'see ' }, { text: '0103', href: '/docs/decisions/0103-a-pass-is-ten-fixed-steps/' }])
  })

  it('leaves a number that is not a decision as text', () => {
    expect(statusParts('accepted 2026', () => null)).toEqual([{ text: 'accepted ' }, { text: '2026' }])
  })

  it('distinguishes accepted decisions from proposals in the index', async () => {
    const status = await statuses()
    expect(status.get('decisions/0103-a-pass-is-ten-fixed-steps')).toBe('accepted')
    expect(status.get('decisions/0131-a-pr-goes-from-draft-to-merged')).toBe('proposed')
  })
})

describe('treeOf', () => {
  it('lists Events in the reference group straight after CLI, and once', async () => {
    const tree = await treeOf()
    const reference = tree.find((group) => group.id === 'reference')
    expect(reference).toBeDefined()
    const slugs = reference!.entries.map((entry) => entry.slug)
    const at = slugs.indexOf('cli')
    expect(at).toBeGreaterThanOrEqual(0)
    expect(reference!.entries[at + 1]).toEqual({ slug: 'events', title: 'Events' })
    expect(tree.flatMap((group) => group.entries).filter((entry) => entry.slug === 'events')).toHaveLength(1)
  })

  it('numbers the book entries from BOOK, and nothing else', async () => {
    const tree = await treeOf()
    const book = tree.find((group) => group.id === 'book')
    expect(book).toBeDefined()
    for (const entry of book!.entries) {
      const row = BOOK.find((each) => slugOf(each.file) === entry.slug)
      // A row numbered below 0 is before the chapters and carries no number.
      expect(entry.n, entry.slug).toBe(row === undefined || row.n < 0 ? undefined : row.n)
    }
    for (const group of tree.filter((each) => each.id !== 'book')) {
      for (const entry of group.entries) expect(entry.n, entry.slug).toBeUndefined()
    }
  })

  it('keeps every sidebar title to three words, so no entry wraps at 13rem', async () => {
    const titles = (await treeOf()).flatMap((group) => group.entries.map((entry) => entry.title))
    for (const title of titles) expect(title.split(/\s+/).length, title).toBeLessThanOrEqual(3)
  })
})

describe('short titles with the old title as a subtitle', () => {
  const SHORT: Record<string, string> = {
    'tutorial/index.md': 'Tutorial',
    'concepts.md': 'Concepts',
    'recipe.md': 'Recipe',
    'cli.md': 'CLI',
    'requirements.md': 'Requirements',
    'safety.md': 'Safety',
    'why.md': 'Why Lingtai',
  }
  for (const [file, short] of Object.entries(SHORT)) {
    it(`${file}: titled ${short}, and its lede is not the subtitle`, async () => {
      const body = await readFile(path.join(docRoot, file), 'utf8')
      expect(titleOf(body, file)).toBe(short)
      const subtitle = body.split('\n')[2]!
      expect(subtitle).toMatch(/^\*[^*].*\*$/)
      const lede = ledeOf(body)
      expect(lede).not.toBe('')
      expect(lede).not.toBe(subtitle.slice(1, -1))
    })
  }
})

describe('the book', () => {
  it('rises strictly in number, and the book section is BOOK in order', () => {
    for (let i = 1; i < BOOK.length; i++) expect(BOOK[i]!.n, BOOK[i]!.file).toBeGreaterThan(BOOK[i - 1]!.n)
    const book = SECTIONS.find((s) => s.id === 'book')
    // A way through chapter 1 is listed under it, unnumbered.
    const files = book!.files as string[]
    expect(files.filter((file) => !TUTORIAL_WAYS.includes(file))).toEqual(BOOK.map((row) => row.file))
    const overview = files.indexOf('tutorial/index.md')
    expect(files.slice(overview + 1, overview + 1 + TUTORIAL_WAYS.length)).toEqual(TUTORIAL_WAYS)
  })

  const all = new Set(BOOK.map((row) => slugOf(row.file)))

  it('gives the chapters either side of one', () => {
    const near = neighboursOf('concepts', all)
    expect(near.previous?.file).toBe('tutorial/index.md')
    expect(near.next?.file).toBe('board.md')
    expect(neighboursOf('board', all).previous?.file).toBe('concepts.md')
    expect(neighboursOf('board', all).next?.file).toBe('team.md')
    expect(neighboursOf('tickets', all).previous?.file).toBe('team.md')
    expect(neighboursOf('tickets', all).next?.file).toBe('when-it-fails.md')
  })

  it('gives the first no previous and the last no next', () => {
    expect(neighboursOf('fit', all).previous).toBeNull()
    expect(neighboursOf('install', all).previous?.file).toBe('fit.md')
    expect(neighboursOf('tutorial', all).previous?.file).toBe('install.md')
    expect(neighboursOf('acceptance', all).next?.file).toBe('seeds.md')
    expect(neighboursOf('seeds', all).next?.file).toBe('one-ticket.md')
    expect(neighboursOf('one-ticket', all).next?.file).toBe('safety.md')
    expect(neighboursOf('safety', all).previous?.file).toBe('one-ticket.md')
    expect(neighboursOf('safety', all).next?.file).toBe('agents.md')
    expect(neighboursOf('agents', all).next).toBeNull()
  })

  it('skips a chapter that is not served', () => {
    const without = new Set(all)
    without.delete('concepts')
    expect(neighboursOf('tutorial', without).next?.file).toBe('board.md')
    expect(neighboursOf('when-it-fails', without).previous?.file).toBe('tickets.md')
    expect(neighboursOf('concepts', without)).toEqual({ previous: null, next: null })
  })

  it('gives a page outside the book neither', () => {
    expect(neighboursOf('cli', all)).toEqual({ previous: null, next: null })
  })
})
