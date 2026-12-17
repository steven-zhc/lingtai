/**
 * The refusal text an acceptance run leaves in the log (#1651): written by `evidenceOfRed` and read back by
 * `readEvidenceOfRed`, in one module so that a change to the wording fails the round-trip test and not the board's
 * build row, which draws its use case lines from this text once the results directory is gone.
 */

/** What `evidenceOfRed` needs of a use case read back from `allure-results/`. */
export interface RedUseCase {
  readonly name: string
  readonly line: number
  /** `caseKeysOf` of it among every case of its run: given, so the key is the run's own and not recomputed from the red ones. */
  readonly caseKey?: string
  readonly message: string | null
  readonly steps: readonly {
    readonly line: number
    readonly name: string
    readonly status: string
    readonly message: string | null
    readonly screenshot: string | null
  }[]
}

/**
 * **What a use case is, apart from where it stands in the file** (#1826): a hash of its title and every step's sentence, in
 * order, passed ones too. A line number is a place and a cases round moves it — deleting one use case slides the next
 * onto its line — so a blocked line is held to this and never to a position. Two use cases with the same title and
 * different steps have different keys. Two that agree in every word have the same key, and are one case:
 * nothing in the words tells them apart, so a ticket filed for one covers the other.
 */
export function caseKeyOf(useCase: {
  readonly name: string
  readonly steps: readonly { readonly name: string }[]
}): string {
  // cyrb53: two 32-bit lanes folded to 53 bits; not a secret, only stable across processes and short in the evidence.
  const text = JSON.stringify([useCase.name, useCase.steps.map((s) => s.name)])
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

/**
 * **A key for each use case of a run** (#1826): `caseKeyOf` of each, in the order given. Two use cases that agree in every
 * word, step for step, are one case here: a failure of one is the other's, because nothing in the words tells them apart.
 * **No position is part of it**, since a position is where a case stands today: a cases round that deletes or moves a
 * twin would hand its identity to whichever case came to stand there. The line number orders nothing and decides nothing.
 */
export function caseKeysOf(
  useCases: readonly {
    readonly name: string
    readonly line: number
    readonly steps: readonly { readonly name: string }[]
  }[],
): string[] {
  return useCases.map(caseKeyOf)
}

/**
 * A step's name on one line **without losing any of it** (#1825): a sentence keeps its whitespace and its line breaks
 * inside quotes (`"a b"` and `"a  b"` are two inputs, and `"a\u2028b"` a third), and the name is what is matched to a
 * translation, so a break is written as an escape (`\n`, `\r`, `\u2028`, `\u2029`) rather than turned into a space, and
 * `readEvidenceOfRed` turns it back. A backslash is doubled only where it could be read as the start of one — before `n`,
 * `r`, `u`, another backslash or a break — so a sentence's own `\"` is written as it is.
 */
const ESCAPED: Readonly<Record<string, string>> = { '\n': '\\n', '\r': '\\r', '\u2028': '\\u2028', '\u2029': '\\u2029' }
const UNESCAPED: Readonly<Record<string, string>> = { n: '\n', r: '\r', u2028: '\u2028', u2029: '\u2029', '\\': '\\' }
const failedAt = (what: string): string =>
  what.replace(/\\(?=[nru\\\r\n\u2028\u2029])|[\r\n\u2028\u2029]/g, (m) => (m === '\\' ? '\\\\' : ESCAPED[m]!))
const readFailedAt = (what: string): string => what.replace(/\\(\\|n|r|u2028|u2029)/g, (_, e: string) => UNESCAPED[e]!)

/**
 * The sentence that says a text writes step names as escapes. Evidence recorded before the escapes had its names with
 * whitespace collapsed and every backslash literal, so `readEvidenceOfRed` decodes only a text that carries this
 * sentence: a literal `\u2028` in an old record stays as it was written and is never turned into a separator.
 */
const ESCAPES_NOTE =
  "A step's name above writes a line break as `\\n`, `\\r`, `\\u2028` or `\\u2029`, and a backslash before one of those as `\\\\`."

const ENVIRONMENT_PREFIX = 'Acceptance environment: '

/** The environment `evidenceOfRed` said the cases ran in, or null where the text does not say (#1826). */
export function environmentOfEvidence(text: string): string | null {
  const line = text.split('\n').find((l) => l.startsWith(ENVIRONMENT_PREFIX))
  return line === undefined ? null : line.slice(ENVIRONMENT_PREFIX.length).trim()
}

/** One block per failed use case, the fixer's brief (`outputHalf` quotes it whole). */
export function evidenceOfRed(
  casesPath: string,
  red: readonly RedUseCase[],
  twice: boolean,
  /**
   * The run a judge asked for as a flake (#1825, 0108 §25). It follows either two red runs or a red then a green one that
   * was not let through, and an action does not know which, so the header says what it does know: the run was asked for,
   * and was red. The runs before it are the judge's to have read already.
   */
  asked = false,
  /** The `verify.environments` name the cases ran in (#1826): said in the header so a blocked line is held to it. */
  environment?: string,
): string {
  const blocks = red.map((useCase) => {
    const failing = useCase.steps.filter((s) => s.status === 'failed' || s.status === 'broken')
    const lines = (failing.length === 0 ? [null] : failing).map((step) => {
      const head =
        step === null
          ? `${casesPath}:${useCase.line}  ${useCase.name}  — ${useCase.message ?? 'failed'}`
          : `${casesPath}:${step.line}  ${failedAt(step.name)}  — ${step.message ?? 'failed'}`
      const shot = step?.screenshot ?? null
      return [
        head,
        `  use case: ${useCase.name} (line ${useCase.line}) [case ${useCase.caseKey ?? caseKeyOf(useCase)}${
          step === null ? '' : ` step ${useCase.steps.indexOf(step)}`
        }]`,
        ...(shot === null ? [] : [`  screenshot: ${shot}`]),
      ].join('\n')
    })
    return lines.join('\n')
  })
  return [
    ...(environment === undefined ? [] : [`${ENVIRONMENT_PREFIX}${environment}`]),
    ...(asked
      ? ['A judge asked for the cases to run once more as a flake; this run was red, and no further run is offered.']
      : twice
        ? ['The cases were red on both runs; this is the second.']
        : []),
    ...blocks,
    '',
    ESCAPES_NOTE,
    `The cases (${casesPath}) are the ticket's and are not to be changed. A step you believe is wrong is answered ` +
      'with `Disputed`, naming its line.',
    ...(red.some((u) => u.steps.some((st) => st.name.trim().startsWith('given:') && st.status === 'failed'))
      ? [
          "The seed under `verify.seeds` is not the implementer's to change (it is refused, as the cases are). If the " +
            'seed fails because the code changed what it relies on — the login route, a table, a migration — that is ' +
            'the code to fix.',
        ]
      : []),
  ].join('\n')
}

/**
 * `text` with the failing lines not in `keep` taken out — each one's head, its `use case:` line and its screenshot — and
 * everything else kept (#1825): the header and the paragraphs after the blocks are the brief's, not a line's. A judge
 * that split a red by line has each owner shown its own lines and not the other's.
 */
export function keepEvidenceLines(text: string, keep: ReadonlySet<number>): string {
  const lines = text.split('\n')
  const drop = new Set<number>()
  for (let i = 0; i < lines.length; i++) {
    const head = HEAD.exec(lines[i]!)
    if (head === null) continue
    let j = i + 1
    while (j < lines.length && !USE_CASE.test(lines[j]!)) j++
    if (USE_CASE.exec(lines[j] ?? '') === null) continue
    const end = SHOT.test(lines[j + 1] ?? '') ? j + 1 : j
    if (!keep.has(Number(head[2]))) for (let k = i; k <= end; k++) drop.add(k)
    i = end
  }
  return lines.filter((_, k) => !drop.has(k)).join('\n')
}

/**
 * What `evidenceOfRed`'s text says before its first failing line (#1825): which run this is, or that a second run was
 * green and why it was still refused. It is the history of the runs, in the words the action wrote, so a reader of the
 * failing lines is never told a history the text does not hold. Empty where the text opens with a failing line.
 */
export function evidenceHeaderOf(text: string): string {
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (HEAD.exec(lines[i]!) === null) continue
    let j = i + 1
    while (j < lines.length && !USE_CASE.test(lines[j]!)) j++
    if (USE_CASE.exec(lines[j] ?? '') === null) continue
    return lines.slice(0, i).join('\n').trim()
  }
  return ''
}

/** One failing line of `evidenceOfRed`'s text, read back. */
export interface RedLine {
  readonly useCase: string
  readonly useCaseLine: number
  /** `caseKeysOf` of the use case, or null in a text written before it was said. */
  readonly caseKey: string | null
  /** The failing step's place among the case's steps, or null where the text does not say (no failing step, or an older text). */
  readonly stepIndex: number | null
  /** The failing step's line and text; `step` is the use case's own name where no step failed. */
  readonly stepLine: number
  readonly step: string
  readonly message: string
  readonly screenshot: string | null
}

const HEAD = /^(.+?):(\d+) {2}(.*?) {2}— (.*)$/
const USE_CASE = /^ {2}use case: (.*) \(line (\d+)\)(?: \[case ([0-9a-z]+(?:\.\d+\/\d+)?)(?: step (\d+))?\])?$/
const SHOT = /^ {2}screenshot: (.*)$/

/**
 * **What a dispute is counted against** (#1827, decided by the operator 2026-12-17): the use case a failing line is under
 * and its own sentence, **never its line number**. Two identical lines in one use case are one claim and share one second
 * ruling; one sentence under two use cases is two keys. A number is how a line is *found* (`stepLine`, which the judge's
 * answer and `acceptanceMaterialOf` still go by), and it is not who the line is: the cases agent's edits renumber a line, and
 * a count kept by number would hand one line's spent ruling to its neighbour, or buy a renumbered line another. Only where
 * the text does not read back to a `RedLine` is the line named by its number, `line N`, since nothing else is known of it.
 */
export function redLineKey(red: RedLine | undefined, line: number): string {
  if (red === undefined) return `line ${line}`
  return `${red.useCase}\n${red.step}`
}

/**
 * **Every line a second ruling answered, by key** (#1827): the judge answers every failed line of the red it is shown and not
 * only the disputed ones, so all of them have had their second ruling, and a later dispute of any of them is a person's.
 * The disputed lines' own keys are added for a line the text does not read back to.
 */
export function ruledKeysOf(output: string, disputed: readonly { readonly key: string }[]): string[] {
  const failed = readEvidenceOfRed(output).map((r) => redLineKey(r, r.stepLine))
  return [...new Set([...failed, ...disputed.map((l) => l.key)])]
}

/** The failing lines in a text `evidenceOfRed` wrote, in order; nothing for any other text. */
export function readEvidenceOfRed(text: string): RedLine[] {
  const lines = text.split('\n')
  const escaped = lines.includes(ESCAPES_NOTE)
  const out: RedLine[] = []
  for (let i = 0; i < lines.length; i++) {
    const head = HEAD.exec(lines[i]!)
    if (head === null) continue
    // A message may run over several lines (a value read from the page, a failure's own text): the use case line is
    // the first one after the head that is one, and what lies between is the rest of the message.
    let j = i + 1
    while (j < lines.length && !USE_CASE.test(lines[j]!)) j++
    const uc = USE_CASE.exec(lines[j] ?? '')
    if (uc === null) continue
    const shot = SHOT.exec(lines[j + 1] ?? '')
    out.push({
      useCase: uc[1]!,
      useCaseLine: Number(uc[2]),
      caseKey: uc[3] ?? null,
      stepIndex: uc[4] === undefined ? null : Number(uc[4]),
      stepLine: Number(head[2]),
      step: escaped ? readFailedAt(head[3]!) : head[3]!,
      message: [head[4]!, ...lines.slice(i + 1, j)].join('\n'),
      screenshot: shot === null ? null : shot[1]!,
    })
    i = j
  }
  return out
}
