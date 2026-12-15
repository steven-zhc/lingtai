/**
 * Every command draws through `output.ts` (ADR 0121 §1, §2, #1807): no command module writes its own
 * leading spaces or its own escape codes. Read as source, like `one-parser.test.ts`, with the TypeScript
 * AST so a regex literal, a comment or a prompt frame is never mistaken for a line a command prints.
 *
 * Scanned: every `*.ts` under `apps/cli/src` except `output.ts`. The other exception 0121 names,
 * `colour.ts`, is `packages/env/src/colour.ts` and lies outside the tree, so there is nothing to skip for it.
 *
 * A *sink* is a call to `log`, `err` or `error`, bare or as a property (`world.log`, `world.err`,
 * `console.error`), except on `Effect`, `Console` and `Logger`. `.write` is not a sink: the one module that
 * draws through it with its own styling is `prompt.ts`, the clack frame.
 *
 * The scan follows what *reaches* a sink and nothing else. From each sink argument it follows, within the
 * one file: literals; template parts and their `${}` expressions; `?:`, `||`, `??`, `&&` and `+`; a binding
 * (resolved by the compiler's symbol, so two `lines` in two functions are two bindings) to its initializer
 * and its `push`/`unshift` arguments; a `for…of` variable and a `.forEach((x) => …)` parameter to the array
 * they walk; `.map` to what its callback returns; `.join`, `.concat`, `.sort`, `.reverse`
 * to their receiver (a `join` makes each element a line only between newlines); array literals and their
 * spreads. Anything else (`.length`, `.trimStart()`, a call into
 * another file, a regex) is not followed, so a literal that is never printed is never flagged. A render
 * function returning `string[]` to another file is not followed either: that function's own ticket holds it.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

type Clause = 'indent' | 'escape'

interface Hit {
  readonly line: number
  readonly literal: string
  readonly clause: Clause
}

const SINK_NAMES = new Set(['log', 'err', 'error'])
const NOT_A_SINK_RECEIVER = new Set(['Effect', 'Console', 'Logger'])
/** Methods whose result is the receiver's lines, so what the receiver holds is what is printed. */
const PASS_THROUGH = new Set(['join', 'concat', 'sort', 'reverse', 'toSorted', 'toReversed', 'filter'])

const FIX: Record<Clause, string> = {
  indent:
    '0121 §1, "Indentation has two levels and no third … no command writes its own leading spaces": build it with section()/under()/thing()/keyValues() from apps/cli/src/output.ts',
  escape:
    '0121 §2, "Symbols and colour come from packages/env/src/colour.ts": draw it with paint/symbol, or badge() from @lingtai/env/colour (labelled() in output.ts for the label column)',
}

/** What 0121 exempts: a run's own lines (§5), help prose (§4). Keyed on the literal's source text, never a line number. */
const ALLOWED: readonly { readonly file: string; readonly literal: string; readonly clause: string }[] = []

const calleeIsSink = (callee: ts.Expression): boolean => {
  if (ts.isIdentifier(callee)) return SINK_NAMES.has(callee.text)
  if (ts.isPropertyAccessExpression(callee)) {
    if (!SINK_NAMES.has(callee.name.text)) return false
    return !(ts.isIdentifier(callee.expression) && NOT_A_SINK_RECEIVER.has(callee.expression.text))
  }
  return false
}

const hasEscape = (text: string): boolean => text.includes('\u001b') || text.includes('\u009b')
const startsIndented = (text: string): boolean => text.startsWith(' ') || /\n /.test(text)

const isFromCharCodeEscape = (call: ts.CallExpression): boolean =>
  ts.isPropertyAccessExpression(call.expression) &&
  call.expression.name.text === 'fromCharCode' &&
  ts.isIdentifier(call.expression.expression) &&
  call.expression.expression.text === 'String' &&
  call.arguments.some((a) => ts.isNumericLiteral(a) && (a.text === '27' || a.text === '155'))

const unwrap = (e: ts.Expression): ts.Expression =>
  ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e) || ts.isSatisfiesExpression(e)
    ? unwrap(e.expression)
    : e

/** A one-file program with no libs, so the checker can resolve a local name to its declaration and nothing more. */
function parse(text: string, fileName: string): { sf: ts.SourceFile; checker: ts.TypeChecker } {
  const options: ts.CompilerOptions = { noLib: true, noResolve: true, target: ts.ScriptTarget.Latest }
  const host = ts.createCompilerHost(options)
  const sf0 = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
  host.getSourceFile = (name) => (name === fileName ? sf0 : undefined)
  host.fileExists = (name) => name === fileName
  host.readFile = (name) => (name === fileName ? text : undefined)
  const program = ts.createProgram([fileName], options, host)
  return { sf: program.getSourceFile(fileName) ?? sf0, checker: program.getTypeChecker() }
}

/** Every hit in one file's text. */
export function scan(text: string, fileName = 'x.ts'): Hit[] {
  const { sf, checker } = parse(text, fileName)
  const hits = new Map<string, Hit>()
  const record = (n: ts.Node, clause: Clause): void => {
    const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1
    const key = `${n.getStart(sf)}:${clause}`
    if (!hits.has(key)) hits.set(key, { line, literal: n.getText(sf), clause })
  }

  const declarationOf = (id: ts.Identifier): ts.Declaration | undefined =>
    checker.getSymbolAtLocation(id)?.declarations?.[0]

  // Lines added to an array after it was bound: `lines.push(a, b)`, keyed on the binding, not the name.
  const pushed = new Map<ts.Declaration, ts.Expression[]>()
  const collectPushes = (n: ts.Node): void => {
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      (n.expression.name.text === 'push' || n.expression.name.text === 'unshift') &&
      ts.isIdentifier(n.expression.expression)
    ) {
      const d = declarationOf(n.expression.expression)
      if (d) pushed.set(d, [...(pushed.get(d) ?? []), ...n.arguments])
    }
    ts.forEachChild(n, collectPushes)
  }
  collectPushes(sf)

  const seen = new Set<string>()
  /** Where a `.map` callback's output sits, keyed on its first parameter. */
  const paramCtx = new Map<ts.Declaration, { atStart: boolean; lines: boolean }>()
  /** Whether a piece of text ends a line, so what is written after it begins the next one. */
  const endsLine = (node: ts.Expression): boolean => {
    const e = unwrap(node)
    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) return e.text.endsWith('\n')
    if (ts.isTemplateExpression(e)) {
      const last = e.templateSpans[e.templateSpans.length - 1]
      return last !== undefined && last.literal.text.endsWith('\n')
    }
    return false
  }

  /**
   * Follow `node` as something that is printed. `atStart`: what it holds begins a line. `lines`: each element
   * of an array it holds is a line of its own (false for `.join('')`, whose elements run together).
   */
  const flow = (node: ts.Expression, atStart: boolean, lines = true): void => {
    const e = unwrap(node)
    // the whole callback context is part of the key: a callback body revisited under another one is read again
    const ctx = [...paramCtx]
      .map(([d, c]) => `${d.pos}=${c.atStart}${c.lines}`)
      .sort()
      .join(',')
    const memo = `${e.getStart(sf)}:${e.end}:${atStart}:${lines}:${ctx}`
    if (seen.has(memo)) return
    seen.add(memo)

    if (ts.isStringLiteral(e) || ts.isNoSubstitutionTemplateLiteral(e)) {
      if (hasEscape(e.text)) record(e, 'escape')
      else if (atStart ? startsIndented(e.text) : /\n /.test(e.text)) record(e, 'indent')
      return
    }
    if (ts.isTemplateExpression(e)) {
      let start = atStart
      const part = (t: string): void => {
        if (hasEscape(t)) record(e, 'escape')
        else if (start ? startsIndented(t) : /\n /.test(t)) record(e, 'indent')
        if (t !== '') start = t.endsWith('\n')
      }
      part(e.head.text)
      for (const span of e.templateSpans) {
        // an array interpolated into text is joined by commas, never one element a line
        flow(span.expression, start, false)
        start = endsLine(span.expression)
        part(span.literal.text)
      }
      return
    }
    if (ts.isConditionalExpression(e)) {
      flow(e.whenTrue, atStart, lines)
      flow(e.whenFalse, atStart, lines)
      return
    }
    if (ts.isBinaryExpression(e)) {
      const k = e.operatorToken.kind
      if (k === ts.SyntaxKind.PlusToken) {
        flow(e.left, atStart, false)
        flow(e.right, endsLine(e.left), false)
      } else if (
        k === ts.SyntaxKind.BarBarToken ||
        k === ts.SyntaxKind.QuestionQuestionToken ||
        k === ts.SyntaxKind.AmpersandAmpersandToken
      ) {
        flow(e.left, atStart, lines)
        flow(e.right, atStart, lines)
      }
      return
    }
    if (ts.isArrayLiteralExpression(e)) {
      e.elements.forEach((el, i) =>
        flow(ts.isSpreadElement(el) ? el.expression : el, lines || (i === 0 && atStart), lines),
      )
      return
    }
    if (ts.isCallExpression(e)) {
      if (isFromCharCodeEscape(e)) return record(e, 'escape')
      if (!ts.isPropertyAccessExpression(e.expression)) return
      const method = e.expression.name.text
      if (method === 'map' && e.arguments[0]) return returned(e.arguments[0], atStart, lines)
      if (method === 'slice') return sliced(e, e.expression.expression, atStart, lines)
      if (PASS_THROUGH.has(method)) {
        let elementsAreLines = true
        if (method === 'join') {
          const sep = e.arguments[0] && unwrap(e.arguments[0])
          const literal = sep && (ts.isStringLiteral(sep) || ts.isNoSubstitutionTemplateLiteral(sep)) ? sep : undefined
          if (literal && hasEscape(literal.text)) record(literal, 'escape')
          else if (literal && /\n /.test(literal.text)) record(literal, 'indent')
          // only a newline between them makes each element a line of its own
          elementsAreLines = literal?.text.includes('\n') ?? false
        }
        // what the receiver holds first is what comes out first
        flow(e.expression.expression, atStart, elementsAreLines)
        // `concat`'s arguments are more of the same array, or text appended to a string
        if (method === 'concat') for (const a of e.arguments) flow(a, false, elementsAreLines)
      }
      return
    }
    if (ts.isIdentifier(e)) {
      const d = declarationOf(e)
      if (!d) return
      for (const p of pushed.get(d) ?? []) flow(ts.isSpreadElement(p) ? p.expression : p, lines, lines)
      if (ts.isVariableDeclaration(d)) {
        const list = d.parent
        if (
          ts.isVariableDeclarationList(list) &&
          ts.isForOfStatement(list.parent) &&
          list.parent.initializer === list
        ) {
          return elementsOf(d, list.parent.expression, atStart)
        }
        if (ts.isIdentifier(d.name) && d.initializer) flow(d.initializer, atStart, lines)
        return
      }
      // `arr.forEach((x) => …)`: x is one element of arr
      if (ts.isParameter(d) && d.parent.parameters[0] === d) {
        const fn = d.parent
        const call = fn.parent
        if (
          (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) &&
          ts.isCallExpression(call) &&
          call.arguments[0] === fn &&
          ts.isPropertyAccessExpression(call.expression) &&
          (call.expression.name.text === 'forEach' || call.expression.name.text === 'map')
        ) {
          elementsOf(d, call.expression.expression, atStart)
        }
      }
    }
  }

  /**
   * `receiver.slice(a, b)`: with literal bounds on an array literal only the kept elements are printed, so an
   * omitted one is never read. A string is not followed (its slice drops characters); any other receiver passes through.
   */
  const sliced = (call: ts.CallExpression, receiver: ts.Expression, atStart: boolean, lines: boolean): void => {
    let r = unwrap(receiver)
    if (ts.isIdentifier(r)) {
      const d = declarationOf(r)
      if (d && ts.isVariableDeclaration(d) && d.initializer) r = unwrap(d.initializer)
    }
    if (ts.isStringLiteral(r) || ts.isNoSubstitutionTemplateLiteral(r) || ts.isTemplateExpression(r)) return
    const bound = (a: ts.Expression | undefined): number | undefined | null => {
      if (!a) return undefined
      const u = unwrap(a)
      if (ts.isNumericLiteral(u)) return Number(u.text)
      if (ts.isPrefixUnaryExpression(u) && u.operator === ts.SyntaxKind.MinusToken && ts.isNumericLiteral(u.operand))
        return -Number(u.operand.text)
      return null
    }
    const from = bound(call.arguments[0])
    const to = bound(call.arguments[1])
    if (ts.isArrayLiteralExpression(r) && from !== null && to !== null && !r.elements.some(ts.isSpreadElement)) {
      r.elements.slice(from, to).forEach((el, i) => flow(el, lines || (i === 0 && atStart), lines))
      return
    }
    flow(receiver, atStart, lines)
  }

  /** `x` is one element of `array`, reached where `atStart` says; a `.map` callback's x sits where its output does. */
  const elementsOf = (x: ts.Declaration, array: ts.Expression, atStart: boolean): void => {
    if (!atStart) return flow(array, false, false)
    const c = paramCtx.get(x) ?? { atStart: true, lines: true }
    flow(array, c.atStart, c.lines)
  }

  /** What a `.map` callback returns is what the mapped lines become: they start a line only where the output's do. */
  const returned = (fn: ts.Expression, atStart: boolean, lines: boolean): void => {
    const f = unwrap(fn)
    if (!ts.isArrowFunction(f) && !ts.isFunctionExpression(f)) return
    const first = f.parameters[0]
    if (first) paramCtx.set(first, { atStart, lines })
    const elementStart = lines || atStart
    if (!ts.isBlock(f.body)) return flow(f.body, elementStart)
    const visit = (n: ts.Node): void => {
      if (ts.isFunctionLike(n) && n !== f) return
      if (ts.isReturnStatement(n) && n.expression) flow(n.expression, elementStart)
      ts.forEachChild(n, visit)
    }
    visit(f.body)
  }

  const visit = (n: ts.Node): void => {
    // never read a regex: it is a pattern, not a line
    if (ts.isRegularExpressionLiteral(n)) return
    if (ts.isNewExpression(n) && n.expression.getText(sf) === 'RegExp') return
    if (ts.isCallExpression(n)) {
      if (calleeIsSink(n.expression)) for (const a of n.arguments) flow(a, true)
      // `arr.forEach(log)`: every element of arr is printed
      if (
        ts.isPropertyAccessExpression(n.expression) &&
        n.expression.name.text === 'forEach' &&
        n.arguments[0] &&
        calleeIsSink(unwrap(n.arguments[0]))
      ) {
        flow(n.expression.expression, true)
      }
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)

  return [...hits.values()].sort((a, b) => a.line - b.line)
}

const srcDir = new URL('../src/', import.meta.url)

function sourceFiles(dir: URL = srcDir, prefix = 'apps/cli/src/'): { file: string; text: string }[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) return sourceFiles(new URL(`${entry.name}/`, dir), `${prefix}${entry.name}/`)
    if (!entry.name.endsWith('.ts') || (entry.name === 'output.ts' && prefix === 'apps/cli/src/')) return []
    return [{ file: `${prefix}${entry.name}`, text: readFileSync(fileURLToPath(new URL(entry.name, dir)), 'utf8') }]
  })
}

describe('every command draws through output.ts', () => {
  it('finds files to check', () => {
    expect(sourceFiles().length).toBeGreaterThan(50)
  })

  it('writes no leading spaces and no escape code of its own', () => {
    const allowedUsed = new Set<number>()
    const lines: string[] = []
    for (const { file, text } of sourceFiles()) {
      for (const hit of scan(text, file)) {
        const at = ALLOWED.findIndex((a) => a.file === file && a.literal === hit.literal)
        if (at >= 0) {
          allowedUsed.add(at)
          continue
        }
        lines.push(`${file}:${hit.line}  ${hit.literal}  — ${FIX[hit.clause]}`)
      }
    }
    expect(lines, `not drawn through output.ts:\n  ${lines.join('\n  ')}`).toEqual([])

    const stale = ALLOWED.filter((_, i) => !allowedUsed.has(i)).map((a) => `${a.file}  ${a.literal}  (${a.clause})`)
    expect(stale, `allowed but no longer found:\n  ${stale.join('\n  ')}`).toEqual([])
  })
})

describe('the detector, on fixed source', () => {
  const hits = (source: string): Clause[] => scan(source).map((h) => h.clause)

  it.each([
    ["log('  x')", 'indent'],
    ['world.err(`  ${a}`)', 'indent'],
    ["const l = ['a', '  b']; for (const s of l) log(s)", 'indent'],
    ["log('a\\n  b')", 'indent'],
    ["log('\\u001b[1mx')", 'escape'],
    ['log(`${String.fromCharCode(27)}[1m`)', 'escape'],
    // the four reproduced by the review of the first attempt
    [
      "function a() { const lines = ['  forbidden']; lines.forEach(log) } function b() { const lines = ['fine']; use(lines) }",
      'indent',
    ],
    ['log(`${enabled ? "\\x1b[31m" : ""}message`)', 'escape'],
    ['log(`${ok ? "  success" : "  failure"}`)', 'indent'],
    ["for (const line of ['  forbidden']) world.log(line)", 'indent'],
    ["['  forbidden'].forEach(log)", 'indent'],
    ["const lines = [...['  forbidden']]; lines.forEach(log)", 'indent'],
    // flows through bindings, pushes, callbacks and joins
    ["const lines = []; lines.push('  x'); log(lines.join('\\n'))", 'indent'],
    ['lines.map((l) => `  ${l}`).forEach(log)', 'indent'],
    ["const indent = '  '; log(`${indent}x`)", 'indent'],
    // the review of the third attempt
    ["['  name'].map((name) => `${name}: ${count}`).forEach(log)", 'indent'],
    ["log(['a', 'b'].join('\\x1b[31m'))", 'escape'],
    // what a slice or a filter keeps is printed
    ["['fine', '  printed'].slice(1).forEach(log)", 'indent'],
    ["['fine', '  printed'].filter(x => x !== 'fine').forEach(log)", 'indent'],
    ["['fine', '\\u001b[31mprinted'].slice(1).forEach(log)", 'escape'],
    ["['fine', '\\u001b[31mprinted'].filter(x => x !== 'fine').forEach(log)", 'escape'],
    ["const xs = ['a'].slice(0); xs.push('  p'); xs.forEach(log)", 'indent'],
    // the same callback body is read under each way its lines are joined
    ["const xs = ['key:', ' value'].map(x => `${x}!`); log(xs.join('')); log(xs.join('\\n'))", 'indent'],
    ["const xs = ['key:', ' value'].map(x => `${x}!`); log(xs.join('\\n')); log(xs.join(''))", 'indent'],
    ["log(['  x'].join(''))", 'indent'],
    ["log(['  x'].map(x => x).join(''))", 'indent'],
    ["log(cond ? ['  x'].join('') : 'z')", 'indent'],
    ["log(ok && ['  x'].join(''))", 'indent'],
    ["log('heading\\n' + '  value')", 'indent'],
    ["log(`heading\\n${'  value'}`)", 'indent'],
    ["['a'].forEach((l) => { log(l); }); const x = ['  b']; x.forEach((l) => world.err(l))", 'indent'],
  ] as const)('hits %s', (source, clause) => {
    expect(hits(source)).toContain(clause)
  })

  it.each([
    'const CSI = /\\u001b\\[/g; log(CSI.source)',
    'const r = new RegExp(`${String.fromCharCode(27)}\\\\[`, "g"); log(r)',
    "// log('  x')\nlog('x')",
    "Effect.log('  x')",
    'log(`${k}  ${v}`)',
    "out.write('  x')",
    "log('')",
    "log(lines.join('  '))",
    "const l = ['  b']; use(l)",
    // a literal that is never printed
    "function a() { const lines = ['  forbidden']; use(lines) } function b() { const lines = ['fine']; lines.forEach(log) }",
    "const args = ['  input']; log(args.length)",
    "const args = ['  input']; args.forEach(() => log('done'))",
    "log('  x'.trimStart())",
    "const l = ['  b']; for (const s of l) log('done')",
    "log('  value'.slice(2))",
    "log(['name:', ' value'].join(''))",
    "log(['key:', ' value'].map(x => x).join(''))",
    "log(cond ? ['key:', ' value'].join('') : 'z')",
    "log(ok && ['key:', ' value'].join(''))",
    "['key:', ' value'].forEach((x) => log(`k${x}`))",
    "log(['key:', ' value'].map((x) => `${x}!`).join(''))",
    "['  omitted', 'fine'].slice(1).forEach(log)",
    "['\\u001b[1momitted', 'fine'].slice(1).forEach(log)",
    "log('a'.concat('  b'))",
    // a call is not followed, in this file or another: the function that builds the lines is held by its own ticket
    "function render() { return ['  x'] } render().forEach(log)",
  ])('passes %s', (source) => {
    expect(hits(source)).toEqual([])
  })
})
