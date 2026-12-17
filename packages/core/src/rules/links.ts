// Named-number links (designer part A). A board or joint field can follow one of the piece's
// named numbers (`links: { 'dims.w': 'stile_w' }`); applyLinks writes each number's value
// into the fields that follow it, before anything is placed (rules/evaluate.ts step 2). A board's
// links read its block's numbers, a joint's its a's block's (else its b's), through the scope chain
// (rules/scope.ts).
//
// A link `-name` writes the number's negative (a toe kick set back from the piece's front).
//
// A link that can't be applied leaves its field as it was and reports a RuleError, so a
// refused batch never leaves a NaN or a non-positive size behind. The numbers that follow a rule
// are worked out first (rules/numberRules.ts), so a link carries the computed value.

import { z } from 'zod'
import type { Model } from '../model.js'
import { BoardDimsSchema, EdgeGrooveSchema, PanelFitSchema, type Board } from '../board.js'
import { JOINT_PARAM_SCHEMAS, JOINT_TYPES, type Joint, type JointType } from '../joint.js'
import { fmtInches } from '../cutlist/format.js'
import type { NamedNumber, Spacing } from './schema.js'
import type { RuleError, RuleResult } from './evaluate.js'
import { resolveNumberRules } from './numberRules.js'
import { boardScopes, findNumber, numberLabel, numberRef, outOfReach, type Scope } from './scope.js'

// ── Link paths ───────────────────────────────────────────────────────────────

type AxisName = 'x' | 'y' | 'z'

type BoardPath =
  | { kind: 'dims'; key: 'l' | 'w' | 't' }
  | { kind: 'groove'; index: number; key: 'depth' | 'width' | 'offset' }
  | { kind: 'panel_fit'; key: 'groove_depth' | 'groove_width' }
  | { kind: 'offset'; axis: AxisName | 'across' }
  | { kind: 'count'; axis: AxisName }
  | { kind: 'extend'; axis: AxisName; end: 0 | 1 }
  | { kind: 'step' | 'ratio'; axis: AxisName }
  | { kind: 'size'; axis: AxisName; index: number }

function parseBoardPath(path: string): BoardPath | null {
  let m = /^dims\.([lwt])$/.exec(path)
  if (m) return { kind: 'dims', key: m[1] as 'l' | 'w' | 't' }
  m = /^edge_grooves\.(0|[1-9]\d*)\.(depth|width|offset)$/.exec(path)
  if (m) return { kind: 'groove', index: Number(m[1]), key: m[2] as 'depth' | 'width' | 'offset' }
  m = /^panel_fit\.(groove_depth|groove_width)$/.exec(path)
  if (m) return { kind: 'panel_fit', key: m[1] as 'groove_depth' | 'groove_width' }
  m = /^place\.([xyz])\.(offset|count)$/.exec(path)
  if (m) return m[2] === 'offset' ? { kind: 'offset', axis: m[1] as AxisName } : { kind: 'count', axis: m[1] as AxisName }
  if (path === 'place.across.offset') return { kind: 'offset', axis: 'across' }
  m = /^place\.([xyz])\.extend\.([01])$/.exec(path)
  if (m) return { kind: 'extend', axis: m[1] as AxisName, end: Number(m[2]) as 0 | 1 }
  m = /^place\.([xyz])\.spacing\.(step|ratio)$/.exec(path)
  if (m) return { kind: m[2] as 'step' | 'ratio', axis: m[1] as AxisName }
  m = /^place\.([xyz])\.spacing\.sizes\.(0|[1-9]\d*)$/.exec(path)
  if (m) return { kind: 'size', axis: m[1] as AxisName, index: Number(m[2]) }
  return null
}

// A param is numeric when its schema, under optional/default wrappers, is a number (or a
// union with a number in it, like a dovetail's `pins: 'auto' | n`).
function isNumericSchema(s: z.ZodTypeAny): boolean {
  if (s instanceof z.ZodNumber) return true
  if (s instanceof z.ZodOptional || s instanceof z.ZodNullable) return isNumericSchema(s.unwrap())
  if (s instanceof z.ZodDefault) return isNumericSchema(s._def.innerType)
  if (s instanceof z.ZodEffects) return isNumericSchema(s._def.schema)
  if (s instanceof z.ZodUnion) return (s.options as z.ZodTypeAny[]).some(isNumericSchema)
  return false
}

const paramShape = (type: JointType): Record<string, z.ZodTypeAny> =>
  (JOINT_PARAM_SCHEMAS[type] as unknown as z.AnyZodObject).shape

const NUMERIC_PARAMS: Record<JointType, Set<string>> = Object.fromEntries(
  JOINT_TYPES.map((t) => [
    t,
    new Set(Object.entries(paramShape(t)).filter(([, s]) => isNumericSchema(s)).map(([k]) => k)),
  ]),
) as Record<JointType, Set<string>>

const paramKey = (path: string): string | null => /^params\.([a-z][a-z0-9_]*)$/.exec(path)?.[1] ?? null

// Whether `path` is a field a named number may drive. For a joint, `jointType` narrows it to
// that type's numeric params; without it, a numeric param of any joint type passes.
export function isLinkPath(target: 'board' | 'joint', path: string, jointType?: JointType): boolean {
  if (target === 'board') return parseBoardPath(path) !== null
  const key = paramKey(path)
  if (!key) return false
  return jointType ? NUMERIC_PARAMS[jointType].has(key) : JOINT_TYPES.some((t) => NUMERIC_PARAMS[t].has(key))
}

// The params of a joint type that may follow a named number (`params.<key>`).
export const linkableParams = (type: JointType): string[] => [...NUMERIC_PARAMS[type]]

// A link's value: the number it names, and whether the field takes its negative (`-name`).
export const linkTarget = (link: string): { name: string; negated: boolean } =>
  link.startsWith('-') ? { name: link.slice(1), negated: true } : { name: link, negated: false }

// The named number a field follows, if it is linked to one its reader finds in `scope` (the board's
// block, or the joint's: rules/scope.ts), with the value the field takes: the number's negative when
// the link is `-name`.
export function linkedNumber(
  model: Model,
  links: Record<string, string> | undefined,
  path: string,
  scope: Scope,
): NamedNumber | undefined {
  const link = links?.[path]
  if (link === undefined) return undefined
  const { name, negated } = linkTarget(link)
  const n = findNumber(model, scope, name)
  return n && negated ? { ...n, value: -n.value } : n
}

// ── applyLinks ───────────────────────────────────────────────────────────────

export function applyLinks(model: Model): RuleResult {
  const { model: m, errors } = resolveNumberRules(model) // a fresh copy: the input is never touched
  const scopeOf = boardScopes(m)
  for (const board of m.boards) {
    for (const [path, name] of Object.entries(board.links ?? {})) {
      const err = linkBoardField(m, board, path, name, scopeOf(board.id))
      if (err) errors.push(err)
    }
  }
  for (const joint of m.joints) {
    for (const [path, name] of Object.entries(joint.links ?? {})) {
      const err = linkJointParam(m, joint, path, name, scopeOf(joint.a) ?? scopeOf(joint.b))
      if (err) errors.push(err)
    }
  }
  return { model: m, errors, explain: {}, boxes: {} }
}

function linkBoardField(m: Model, board: Board, path: string, link: string, scope: Scope): RuleError | null {
  const { name, negated } = linkTarget(link)
  const target = parseBoardPath(path)
  if (!target) {
    return {
      code: 'RULE_BAD_LINK',
      boards: [board.id],
      msg:
        `${board.name}'s ${path} can't follow a number. Remove that link; a part's sizes, grooves, ` +
        `panel fit and placement offsets and counts can follow numbers.`,
    }
  }
  const n = findNumber(m, scope, name)
  const unreachable = n ? null : outOfReach(m, scope, name, board.name)
  if (unreachable) {
    return {
      code: 'RULE_BAD_LINK',
      boards: [board.id],
      msg:
        `${board.name}'s ${describeField(board, target)} follows ${name}, but ${unreachable}. Link it to a number ` +
        `${board.name} can read, or remove the link.`,
    }
  }
  if (!n) {
    return {
      code: 'RULE_UNKNOWN_NUMBER',
      boards: [board.id],
      msg:
        `${board.name}'s ${describeField(board, target)} follows ${name}, but the piece has no number ` +
        `named ${name}. Add the number ${name}, or remove the link.`,
    }
  }
  const v = negated ? -n.value : n.value
  const missing = (why: string): RuleError => ({
    code: 'RULE_BAD_LINK',
    boards: [board.id],
    msg: `${board.name} has no ${describeField(board, target)} for ${ref(m, n)} to set (${why}). Remove that link.`,
  })
  // A field that takes the number's negative must be the opposite of what it needs (Set it to −need).
  const tooLow = (shown: string, need: string): RuleError => ({
    code: 'RULE_BAD_LINK',
    boards: [board.id],
    msg: negated
      ? `The negative of ${ref(m, n)} is ${shown}, but ${board.name}'s ${describeField(board, target)} must be ${need}. ` +
        `Change ${numberLabel(m, n)}, or remove the '-' from the link.`
      : `${ref(m, n)} is ${shown}, but ${board.name}'s ${describeField(board, target)} must be ${need}. ` +
        `Set ${numberLabel(m, n)} to ${need}.`,
  })
  const notPositive = (): RuleError => tooLow(fmtInches(v), 'more than 0')

  switch (target.kind) {
    case 'dims': {
      if (!valid(BoardDimsSchema.shape[target.key], v)) return notPositive()
      board.dims[target.key] = v
      return null
    }
    case 'groove': {
      const g = board.edge_grooves[target.index]
      if (!g) return missing(`it has ${board.edge_grooves.length} edge groove${board.edge_grooves.length === 1 ? '' : 's'}`)
      if (!valid(EdgeGrooveSchema.shape[target.key], v)) return notPositive()
      g[target.key] = v
      return null
    }
    case 'panel_fit': {
      if (!board.panel_fit) return missing('it has no panel fit')
      if (!valid(PanelFitSchema.shape[target.key], v)) return notPositive()
      board.panel_fit[target.key] = v
      return null
    }
    case 'offset': {
      const p = board.place
      const rule =
        target.axis === 'across'
          ? p?.kind === 'fills'
            ? p.across
            : undefined
          : p?.kind === 'axes'
            ? p[target.axis]
            : undefined
      if (!rule || rule.rule !== 'at') {
        return missing(rule ? `its ${target.axis} rule is ${rule.rule}, which has no offset` : `it has no ${target.axis} rule`)
      }
      if (!Number.isFinite(v)) return notPositive()
      rule.offset = v
      return null
    }
    case 'count': {
      const p = board.place
      const rule = p?.kind === 'axes' ? p[target.axis] : undefined
      if (!rule || rule.rule !== 'repeat') {
        return missing(rule ? `its ${target.axis} rule is ${rule.rule}, which has no count` : `it has no ${target.axis} rule`)
      }
      if (!Number.isInteger(v) || v < 1) return badCount(board, v, { n, m })
      rule.count = v
      return null
    }
    case 'extend': {
      const p = board.place
      const rule = p?.kind === 'axes' ? p[target.axis] : undefined
      if (!rule || rule.rule !== 'span') {
        return missing(rule ? `its ${target.axis} rule is ${rule.rule}, which has no extend` : `it has no ${target.axis} rule`)
      }
      if (!Number.isFinite(v)) return tooLow(String(v), 'a length')
      rule.extend = target.end === 0 ? [v, rule.extend?.[1] ?? 0] : [rule.extend?.[0] ?? 0, v]
      return null
    }
    case 'step':
    case 'ratio':
    case 'size': {
      const p = board.place
      const rule = p?.kind === 'axes' ? p[target.axis] : undefined
      if (!rule || rule.rule !== 'divide') {
        return missing(rule ? `its ${target.axis} rule is ${rule.rule}, which has no spacing` : `it has no ${target.axis} rule`)
      }
      const sp = rule.spacing
      if (target.kind === 'size') {
        if (sp.kind !== 'openings') return missing(`its spacing is ${spacingWords(sp)}, which sets no openings`)
        if (target.index >= sp.sizes.length) {
          return missing(`it sets ${sp.sizes.length} opening${sp.sizes.length === 1 ? '' : 's'}`)
        }
        if (!Number.isFinite(v) || v <= 0) return notPositive()
        sp.sizes[target.index] = v
        return null
      }
      if (sp.kind !== 'graduated' || sp[target.kind] === undefined) {
        return missing(`its spacing is ${spacingWords(sp)}, which has no ${target.kind}`)
      }
      // a step may be 0 (every opening the same); a ratio is more than 0 and is not a length
      if (target.kind === 'step' && (!Number.isFinite(v) || v < 0)) return tooLow(fmtInches(v), '0 or more')
      if (target.kind === 'ratio' && (!Number.isFinite(v) || v <= 0)) return tooLow(String(v), 'more than 0')
      sp[target.kind] = v
      return null
    }
  }
}

function linkJointParam(m: Model, joint: Joint, path: string, link: string, scope: Scope): RuleError | null {
  const { name, negated } = linkTarget(link)
  const where = jointWhere(m, joint)
  const key = paramKey(path)
  if (!key || !NUMERIC_PARAMS[joint.type].has(key)) {
    return {
      code: 'RULE_BAD_LINK',
      joints: [joint.id],
      boards: [joint.b, joint.a],
      msg: `${where.text} has no number ${path} to follow (it is a ${joint.type.replace(/_/g, ' ')} joint). Remove that link.`,
    }
  }
  const n = findNumber(m, scope, name)
  const unreachable = n ? null : outOfReach(m, scope, name, where.lower)
  if (unreachable) {
    return {
      code: 'RULE_BAD_LINK',
      joints: [joint.id],
      boards: [joint.b, joint.a],
      msg:
        `${where.text} follows ${name} for its ${key.replace(/_/g, ' ')}, but ${unreachable}. Link it to a number ` +
        `it can read, or remove the link.`,
    }
  }
  if (!n) {
    return {
      code: 'RULE_UNKNOWN_NUMBER',
      joints: [joint.id],
      boards: [joint.b, joint.a],
      msg:
        `${where.text} follows ${name} for its ${key.replace(/_/g, ' ')}, but the piece has no number named ` +
        `${name}. Add the number ${name}, or remove the link.`,
    }
  }
  const v = negated ? -n.value : n.value
  const parsed = paramShape(joint.type)[key].safeParse(v)
  if (!parsed.success || !Number.isFinite(v)) {
    const issue = parsed.success ? 'not a finite number' : parsed.error.issues[0]?.message ?? 'out of range'
    return {
      code: 'RULE_BAD_LINK',
      joints: [joint.id],
      boards: [joint.b, joint.a],
      msg:
        `${negated ? `The negative of ${ref(m, n)}` : ref(m, n)} is ${v}, which ${where.lower} can't use for its ` +
        `${key.replace(/_/g, ' ')} (${issue.charAt(0).toLowerCase()}${issue.slice(1)}). Set ${numberLabel(m, n)} to a value that fits.`,
    }
  }
  ;(joint.params as Record<string, unknown>)[key] = v
  return null
}

// A repeat count that isn't a whole number ≥ 1 (Review Focus 5), from a named number (`from`: the
// number, and the model it is worded in) or written straight into a hand-built document. The fix
// keeps the screen's words, "to have a single panel, remove the middle rail", and names the board
// when it is called something else.
export function badCount(board: Board, value: number, from?: { n: NamedNumber; m: Model }): RuleError {
  const set = from ? `Set ${numberLabel(from.m, from.n)} to 1 or more` : `Set ${board.name}'s count to 1 or more`
  const named = board.name.trim().toLowerCase() === 'middle rail' ? '' : ` (${board.name})`
  return {
    code: 'RULE_BAD_COUNT',
    boards: [board.id],
    msg:
      `${from ? `${ref(from.m, from.n)} is ${value}, but ` : `${board.name}'s count is ${value}, but `}${board.name} repeats a ` +
      `whole number of times, at least 1. ${set}; to have a single panel, remove the middle rail${named}.`,
  }
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const ref = (m: Model, n: NamedNumber): string => numberRef(m, n)

const valid = (schema: z.ZodTypeAny, v: number): boolean => Number.isFinite(v) && schema.safeParse(v).success

function describeField(board: Board, t: BoardPath): string {
  switch (t.kind) {
    case 'dims':
      return { l: 'length', w: 'width', t: 'thickness' }[t.key]
    case 'groove': {
      const g = board.edge_grooves[t.index]
      return `${g ? `${g.edge}-edge groove` : `groove ${t.index + 1}`} ${t.key}`
    }
    case 'panel_fit':
      return t.key === 'groove_depth' ? 'panel groove depth' : 'panel groove width'
    case 'offset':
      return t.axis === 'across' ? 'offset across its opening' : `offset along ${t.axis}`
    case 'count':
      return `count along ${t.axis}`
    case 'extend':
      return `extend past its ${t.end === 0 ? 'first' : 'second'} anchor along ${t.axis}`
    case 'step':
    case 'ratio':
      return `spacing ${t.kind} along ${t.axis}`
    case 'size':
      return `opening ${t.index + 1} along ${t.axis}`
  }
}

// How a spacing reads in a refusal: "even", "stepped", "by a ratio", "set openings".
const spacingWords = (sp: Spacing): string =>
  sp.kind === 'even' ? 'even' : sp.kind === 'openings' ? 'set openings' : sp.step !== undefined ? 'stepped' : 'by a ratio'

// "The joint between Top rail and Left stile" — b (the inserting part) first, as a woodworker
// says it.
function jointWhere(m: Model, j: Joint): { text: string; lower: string } {
  const name = (id: string) => m.boards.find((b) => b.id === id)?.name ?? id
  const lower = `the joint between ${name(j.b)} and ${name(j.a)}`
  return { text: `T${lower.slice(1)}`, lower }
}
