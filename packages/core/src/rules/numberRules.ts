// Number rules (build 1, door layouts). A named number can follow a small arithmetic rule —
// "0.6 × stile width, rounded down to 1/16″" — instead of holding a value somebody typed. A
// number FOLLOWS when it has a rule and `follows` is true: its value is then worked out again on
// every evaluation (applyLinks calls resolveNumberRules first), so what it reads can move and it
// moves with it. Typing a value into it sets `follows` false: the number is the user's, and keeps
// its rule so they can follow it again.
//
// A rule is a tree: a plain number, another named number, one of the sizes of its block's box (the
// piece's, for the piece's own numbers: rules/scope.ts), or two sub-expressions joined by add, sub,
// mul, div, min or max; then a rounding. It reads only numbers, never boards, so it is evaluated
// before the links write numbers into boards.

import { z } from 'zod'
import type { Model } from '../model.js'
import { fmtInches } from '../cutlist/format.js'
import { listNames } from './anchors.js'
import type { RuleError } from './evaluate.js'
import type { NamedNumber } from './schema.js'
import { findNumber, numberKey, numberLabel, scopeName, scopeSize, type Scope } from './scope.js'

// ── The rule ─────────────────────────────────────────────────────────────────

export type NumberExpr =
  | number
  | { n: string } // a named number
  | { size: 0 | 1 | 2 } // the width, height, thickness of its block's box (the piece's for its own)
  | { op: 'add' | 'sub' | 'mul' | 'div' | 'min' | 'max'; a: NumberExpr; b: NumberExpr }

export type NumberRound = 'none' | 'down16' | 'near16'
export type NumberRule = { expr: NumberExpr; round: NumberRound }

// Also a block's box offsets, extends, sizes and clears (rules/blocks/schema.ts BoxAxisSchema).
export const NumberExprSchema: z.ZodType<NumberExpr> = z.lazy(() =>
  z.union([
    z.number().finite(),
    z.object({ n: z.string().min(1) }).strict(),
    z.object({ size: z.union([z.literal(0), z.literal(1), z.literal(2)]) }).strict(),
    z
      .object({ op: z.enum(['add', 'sub', 'mul', 'div', 'min', 'max']), a: NumberExprSchema, b: NumberExprSchema })
      .strict(),
  ]),
)

export const NumberRuleSchema: z.ZodType<NumberRule> = z
  .object({ expr: NumberExprSchema, round: z.enum(['none', 'down16', 'near16']) })
  .strict()

// Where a number's starting value came from (furniture design §5.5): the piece's own value,
// then the shop's "How I build" page, then the block's built-in default.
export const NumberSourceSchema = z.enum(['how_i_build', 'piece', 'block'])
export type NumberSource = z.infer<typeof NumberSourceSchema>

// ── Evaluating ───────────────────────────────────────────────────────────────

// A number that has a rule and has not been typed over.
export const isFollowing = (n: Pick<NamedNumber, 'rule' | 'follows'>): boolean => n.rule != null && n.follows !== false

// The named numbers an expression reads, once for each time it reads one.
export const namesIn = (e: NumberExpr, out: string[] = []): string[] => {
  if (typeof e === 'number') return out
  if ('n' in e) out.push(e.n)
  else if ('op' in e) {
    namesIn(e.a, out)
    namesIn(e.b, out)
  }
  return out
}

const round = (v: number, how: NumberRound): number =>
  how === 'down16' ? Math.floor(v * 16 + 1e-9) / 16 : how === 'near16' ? Math.round(v * 16) / 16 : v

// An expression's value, reading each named number with `read` and each size with `size`. It may
// be NaN or infinite (a division by zero, a name `read` has no value for): the caller refuses those.
export function evalExpr(e: NumberExpr, read: (name: string) => number, size: (axis: 0 | 1 | 2) => number): number {
  if (typeof e === 'number') return e
  if ('n' in e) return read(e.n)
  if ('size' in e) return size(e.size)
  const a = evalExpr(e.a, read, size)
  const b = evalExpr(e.b, read, size)
  switch (e.op) {
    case 'add':
      return a + b
    case 'sub':
      return a - b
    case 'mul':
      return a * b
    case 'div':
      return a / b
    case 'min':
      return Math.min(a, b)
    case 'max':
      return Math.max(a, b)
  }
}

// The sizes an expression reads (0, 1, 2), once for each time it reads one.
export const sizesIn = (e: NumberExpr, out: (0 | 1 | 2)[] = []): (0 | 1 | 2)[] => {
  if (typeof e === 'number' || 'n' in e) return out
  if ('size' in e) out.push(e.size)
  else {
    sizesIn(e.a, out)
    sizesIn(e.b, out)
  }
  return out
}

// The rule's value from the numbers as they stand in `model`, read in `scope` (rules/scope.ts; a
// number's rule reads its own block's): a number it reads that follows a rule too must already
// hold its worked-out value (resolveNumberRules sees to that), and a size is the size of the
// scope's box (scopeSize). Or the names it reads that the scope can't find. The value may be NaN,
// infinite or not above 0 (a division by zero, a size that follows an opening, say):
// resolveNumberRules refuses those.
export function evalNumberRule(rule: NumberRule, model: Model, scope: Scope = null): number | { missing: string[] } {
  const missing = [...new Set(namesIn(rule.expr))].filter((name) => !findNumber(model, scope, name))
  if (missing.length > 0) return { missing }
  const read = (name: string): number => findNumber(model, scope, name)!.value
  return round(evalExpr(rule.expr, read, (i) => scopeSize(model, scope, i)), rule.round)
}

// ── Resolving every following number ─────────────────────────────────────────

// A copy of `model` in which each following number holds the value its rule gives, worked out in
// the order they read each other (Tarjan's strongly connected components over the numbers' keys,
// numberKey, as the evaluator orders its ruled boards: each component comes out after everything
// it reads). A rule reads the numbers its names find in the number's own block's scope, and through
// each size it reads, the numbers the scope's box reads. The input is never touched.
//
// A refused number is left as it was, and so is everything that reads it (the first error
// explains them, as for boards), so a refused batch never leaves a NaN or a non-positive number
// behind:
//   RULE_NUMBER_LOOP — numbers that follow each other in a circle, one error naming all of them.
//   RULE_BAD_RULE    — a rule that names a number its scope can't find, reads the size of a block
//                      that follows its opening, divides by zero, or comes to something that isn't
//                      more than 0.
export function resolveNumberRules(model: Model): { model: Model; errors: RuleError[] } {
  const m: Model = JSON.parse(JSON.stringify(model))
  const errors: RuleError[] = []
  const numbers = m.piece?.numbers ?? []
  const following = numbers.filter(isFollowing)
  if (following.length === 0) return { model: m, errors }

  const byKey = new Map(following.map((n) => [numberKey(n), n]))
  const reads = (n: NamedNumber): string[] => {
    const scope = n.block ?? null
    const keys: string[] = []
    for (const name of namesIn(n.rule!.expr)) {
      const x = findNumber(m, scope, name)
      if (x) keys.push(numberKey(x))
    }
    for (const axis of new Set(sizesIn(n.rule!.expr))) scopeSize(m, scope, axis, (x) => keys.push(numberKey(x)))
    return [...new Set(keys)]
  }
  const deps = new Map([...byKey].map(([key, n]) => [key, reads(n).filter((d) => byKey.has(d))]))

  const failed = new Set<string>()
  const order: string[] = []
  const index = new Map<string, number>()
  const low = new Map<string, number>()
  const stack: string[] = []
  const onStack = new Set<string>()
  let next = 0

  const visit = (v: string): void => {
    index.set(v, next)
    low.set(v, next)
    next++
    stack.push(v)
    onStack.add(v)
    for (const w of deps.get(v)!) {
      if (!index.has(w)) {
        visit(w)
        low.set(v, Math.min(low.get(v)!, low.get(w)!))
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v)!, index.get(w)!))
      }
    }
    if (low.get(v) !== index.get(v)) return
    const component = new Set<string>()
    let w: string
    do {
      w = stack.pop()!
      onStack.delete(w)
      component.add(w)
    } while (w !== v)
    if (component.size > 1 || deps.get(v)!.includes(v)) {
      const members = following.filter((n) => component.has(numberKey(n)))
      for (const n of members) failed.add(numberKey(n))
      errors.push(loopError(m, members))
    } else {
      order.push(v)
    }
  }
  for (const key of byKey.keys()) if (!index.has(key)) visit(key)

  for (const key of order) {
    const n = byKey.get(key)!
    if (deps.get(key)!.some((d) => failed.has(d))) {
      failed.add(key) // the error that stopped what it reads already explains it
      continue
    }
    const scope = n.block ?? null
    const rule = n.rule!
    const text = ruleText(rule, (name) => findNumber(m, scope, name)?.label ?? name)
    const v = evalNumberRule(rule, m, scope)
    const lost = sizesIn(rule.expr).find((i) => !Number.isFinite(scopeSize(m, scope, i)))
    if (typeof v === 'object') {
      failed.add(key)
      errors.push(missingError(m, n, v.missing, text))
    } else if (lost !== undefined) {
      failed.add(key)
      errors.push(sizeError(m, n, lost))
    } else if (!Number.isFinite(v) || v <= 0) {
      failed.add(key)
      errors.push(badError(m, n, text))
    } else {
      n.value = v
    }
  }
  return { model: m, errors }
}

function loopError(m: Model, members: NamedNumber[]): RuleError {
  const names = members.map((n) => n.name)
  const msg =
    members.length === 1
      ? `${numberLabel(m, members[0])} follows itself in a loop: type a value into it.`
      : `${listNames(members.map((n) => numberLabel(m, n)))} follow each other in a loop: type a value into one of them.`
  return { code: 'RULE_NUMBER_LOOP', numbers: names, msg }
}

function missingError(m: Model, n: NamedNumber, missing: string[], text: string): RuleError {
  const label = numberLabel(m, n)
  return {
    code: 'RULE_BAD_RULE',
    numbers: [n.name],
    msg:
      `${label}'s rule (${text}) uses ${listNames(missing)}, but the piece has no number named ` +
      `${listNames(missing)}. Add ${missing.length === 1 ? 'that number' : 'those numbers'}, or type a value into ${label}.`,
  }
}

const SIZE_NAMES = ['width', 'height', 'depth'] as const

// A size of a block whose box follows its opening (or a board) can't be known from the numbers.
const sizeError = (m: Model, n: NamedNumber, axis: 0 | 1 | 2): RuleError => ({
  code: 'RULE_BAD_RULE',
  numbers: [n.name],
  msg: `${numberLabel(m, n)} reads ${scopeName(m, n.block ?? null)}'s ${SIZE_NAMES[axis]}, which follows its opening: type a value instead.`,
})

const badError = (m: Model, n: NamedNumber, text: string): RuleError => ({
  code: 'RULE_BAD_RULE',
  numbers: [n.name],
  msg: `${numberLabel(m, n)} can't be worked out from its rule (${text}): type a value instead.`,
})

// ── Words ────────────────────────────────────────────────────────────────────

// How a rule reads, for the why popover and the refusals: "0.6 × stile width, rounded down to
// 1/16″". A literal beside × or ÷ is a plain factor or divisor; beside + − or the smaller / larger
// of, it is inches. Labels read lower-cased in the middle of a sentence.
export function ruleText(rule: NumberRule, labelOf: (name: string) => string): string {
  const body = part(rule.expr, labelOf, 'inches').text
  return rule.round === 'down16'
    ? `${body}, rounded down to 1/16″`
    : rule.round === 'near16'
      ? `${body}, rounded to the nearest 1/16″`
      : body
}

// How tightly a part binds, so brackets go only where they are needed.
const PHRASE = 0 // the smaller of …, the larger of …
const SUM = 1
const PRODUCT = 2
const ATOM = 3
type Part = { text: string; binds: number }

const SIZE_WORDS = ['width', 'height', 'thickness'] as const
const SIGNS = { add: '+', sub: '−', mul: '×', div: '÷' } as const

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))

// A literal beside × or ÷. A decimal says it exactly ("0.6", "0.25"), except a third or a sixth,
// which it would cut off ("0.3333"): those read as fractions, "1/3", "2/3", "1 1/6".
const plain = (v: number): string => {
  const text = String(+v.toFixed(4))
  if (!(v > 0) || Math.abs(v - +text) < 1e-9) return text
  for (const d of [3, 6]) {
    const n = Math.round(v * d)
    if (Math.abs(v * d - n) > 1e-9) continue
    const whole = Math.floor(n / d)
    const rest = n - whole * d
    const g = gcd(rest, d)
    return `${whole > 0 ? `${whole} ` : ''}${rest / g}/${d / g}`
  }
  return text
}
const inches = (v: number): string => (v < 0 ? `−${fmtInches(-v)}` : fmtInches(v))
const bracket = (p: Part, when: boolean): string => (when ? `(${p.text})` : p.text)

function part(e: NumberExpr, labelOf: (name: string) => string, literal: 'plain' | 'inches'): Part {
  if (typeof e === 'number') return { text: literal === 'plain' ? plain(e) : inches(e), binds: ATOM }
  if ('n' in e) return { text: labelOf(e.n).toLowerCase(), binds: ATOM }
  if ('size' in e) return { text: `the piece's ${SIZE_WORDS[e.size]}`, binds: ATOM }
  const lit = e.op === 'mul' || e.op === 'div' ? 'plain' : 'inches'
  const a = part(e.a, labelOf, lit)
  const b = part(e.b, labelOf, lit)
  switch (e.op) {
    case 'min':
    case 'max':
      return {
        text: `the ${e.op === 'min' ? 'smaller' : 'larger'} of ${bracket(a, a.binds === PHRASE)} and ${bracket(b, b.binds === PHRASE)}`,
        binds: PHRASE,
      }
    case 'add':
    case 'sub':
      // a − (b − c) is not a − b − c
      return {
        text: `${bracket(a, a.binds < SUM)} ${SIGNS[e.op]} ${bracket(b, b.binds < SUM || (e.op === 'sub' && b.binds === SUM))}`,
        binds: SUM,
      }
    case 'mul':
    case 'div':
      // a ÷ (b × c) is not a ÷ b × c
      return {
        text: `${bracket(a, a.binds < PRODUCT)} ${SIGNS[e.op]} ${bracket(b, b.binds < PRODUCT || (e.op === 'div' && b.binds === PRODUCT))}`,
        binds: PRODUCT,
      }
  }
}
