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
 * What is read: string and template literals in a sink's argument at the start of a line, and the
 * literals of an array a sink prints (in the same file). A render function returning `string[]` to
 * another file is not followed; that function's own ticket holds it.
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

const FIX: Record<Clause, string> = {
  indent:
    '0121 §1, "Indentation has two levels and no third … no command writes its own leading spaces": build it with section()/under()/thing()/keyValues() from apps/cli/src/output.ts',
  escape:
    '0121 §2, "Symbols and colour come from packages/env/src/colour.ts": draw it with paint/symbol, or label() for a badge',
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

const isSinkCall = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) && calleeIsSink(node.expression)

const hasEscape = (text: string): boolean => text.includes('\u001b') || text.includes('\u009b')

const startsIndented = (text: string): boolean => text.startsWith(' ') || /\n /.test(text)

/** Literal nodes a printed expression starts a line with, plus any escape code anywhere it can carry one. */
function literalsOf(node: ts.Expression, sf: ts.SourceFile, atStart: boolean, out: Hit[]): void {
  const hit = (n: ts.Node, clause: Clause): void =>
    void out.push({
      line: sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1,
      literal: n.getText(sf),
      clause,
    })
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) {
    return literalsOf(node.expression, sf, atStart, out)
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    if (hasEscape(node.text)) hit(node, 'escape')
    else if (atStart ? startsIndented(node.text) : /\n /.test(node.text)) hit(node, 'indent')
    return
  }
  if (ts.isTemplateExpression(node)) {
    const texts = [node.head.text, ...node.templateSpans.map((s) => s.literal.text)]
    if (
      texts.some((t) => hasEscape(t)) ||
      node.templateSpans.some((sp) => ts.isCallExpression(sp.expression) && isFromCharCode27(sp.expression))
    ) {
      hit(node, 'escape')
    } else if ((atStart && startsIndented(node.head.text)) || texts.some((t) => /\n /.test(t))) hit(node, 'indent')
    return
  }
  if (ts.isConditionalExpression(node)) {
    literalsOf(node.whenTrue, sf, atStart, out)
    literalsOf(node.whenFalse, sf, atStart, out)
    return
  }
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    literalsOf(node.left, sf, atStart, out)
    literalsOf(node.right, sf, false, out)
    return
  }
  if (ts.isCallExpression(node)) {
    if (isFromCharCode27(node)) return hit(node, 'escape')
    // `lines.join('\n')`: the receiver is what is printed; the call's own arguments are separators.
    if (ts.isPropertyAccessExpression(node.expression)) literalsOf(node.expression.expression, sf, atStart, out)
    return
  }
  if (ts.isArrayLiteralExpression(node)) {
    for (const e of node.elements) if (!ts.isSpreadElement(e)) literalsOf(e, sf, true, out)
  }
}

const isFromCharCode27 = (call: ts.CallExpression): boolean =>
  ts.isPropertyAccessExpression(call.expression) &&
  call.expression.name.text === 'fromCharCode' &&
  call.expression.expression.getText() === 'String' &&
  call.arguments.some((a) => ts.isNumericLiteral(a) && (a.text === '27' || a.text === '155'))

const identifiersIn = (node: ts.Node): Set<string> => {
  const found = new Set<string>()
  const visit = (n: ts.Node): void => {
    if (ts.isRegularExpressionLiteral(n)) return
    if (ts.isIdentifier(n)) found.add(n.text)
    ts.forEachChild(n, visit)
  }
  visit(node)
  return found
}

/** Every hit in one file's text. */
export function scan(text: string, fileName = 'x.ts'): Hit[] {
  const sf = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
  const hits: Hit[] = []

  // Arrays bound in this file: name → the expressions put in it (initializer elements and `.push(…)` arguments).
  const arrays = new Map<string, ts.Expression[]>()
  const collect = (n: ts.Node): void => {
    if (ts.isVariableDeclaration(n) && ts.isIdentifier(n.name) && n.initializer) {
      const init = ts.isAsExpression(n.initializer) ? n.initializer.expression : n.initializer
      if (ts.isArrayLiteralExpression(init)) arrays.set(n.name.text, [...init.elements])
    }
    ts.forEachChild(n, collect)
  }
  collect(sf)
  const pushes = (n: ts.Node): void => {
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === 'push' &&
      ts.isIdentifier(n.expression.expression) &&
      arrays.has(n.expression.expression.text)
    ) {
      arrays.get(n.expression.expression.text)?.push(...n.arguments)
    }
    ts.forEachChild(n, pushes)
  }
  pushes(sf)

  const printed = new Set<string>()
  const visit = (n: ts.Node): void => {
    if (ts.isRegularExpressionLiteral(n)) return
    if (ts.isNewExpression(n) && n.expression.getText(sf) === 'RegExp') return
    if (isSinkCall(n)) {
      for (const a of n.arguments) {
        literalsOf(a, sf, true, hits)
        for (const id of identifiersIn(a)) if (arrays.has(id)) printed.add(id)
      }
    }
    if (ts.isForOfStatement(n) && ts.isIdentifier(n.expression) && arrays.has(n.expression.text)) {
      const loopVar = ts.isVariableDeclarationList(n.initializer)
        ? n.initializer.declarations[0]?.name.getText(sf)
        : undefined
      let prints = false
      const find = (m: ts.Node): void => {
        if (isSinkCall(m) && m.arguments.some((a) => loopVar !== undefined && identifiersIn(a).has(loopVar))) {
          prints = true
        }
        ts.forEachChild(m, find)
      }
      find(n.statement)
      if (prints) printed.add(n.expression.text)
    }
    if (
      ts.isCallExpression(n) &&
      ts.isPropertyAccessExpression(n.expression) &&
      n.expression.name.text === 'forEach' &&
      ts.isIdentifier(n.expression.expression) &&
      arrays.has(n.expression.expression.text) &&
      n.arguments[0] !== undefined &&
      (calleeIsSink(n.arguments[0]) ||
        ((ts.isArrowFunction(n.arguments[0]) || ts.isFunctionExpression(n.arguments[0])) &&
          (() => {
            let found = false
            const f = (m: ts.Node): void => {
              if (isSinkCall(m)) found = true
              ts.forEachChild(m, f)
            }
            f(n.arguments[0])
            return found
          })()))
    ) {
      printed.add(n.expression.expression.text)
    }
    ts.forEachChild(n, visit)
  }
  visit(sf)

  for (const name of printed) for (const e of arrays.get(name) ?? []) literalsOf(e, sf, true, hits)

  const seen = new Set<string>()
  return hits.filter((h) => {
    const key = `${h.line}:${h.literal}:${h.clause}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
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
  ])('passes %s', (source) => {
    expect(hits(source)).toEqual([])
  })
})
