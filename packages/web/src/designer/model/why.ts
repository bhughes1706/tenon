// Why a size follows: the arithmetic behind a white size on the designer screen, as the tokens
// the why popover shows (digest §2.5): "38″ = [32″ between the stiles] + [3″ tenon] + [3″ tenon]",
// each token yours (violet: click to change it), follows (white: click to see where it comes
// from) or a constant. Pure: no React.
//
// Every value comes from the engine: the explain evaluateRules returns (keyed board → axis →
// { rule, value, terms }), the evaluated boards, the piece's numbers, jointLayout and fitPanel.
// This module only arranges and captions them; a tree's result is always the engine's.
//
// An anchor's coordinate is written out as the sizes it adds up from (edgeExpr): the right
// stile's left edge is "door width − stile", the top rail's bottom edge "door height − top
// rail". Only on a door: on any other model an anchor is one token, "{board} {edge}".
//
// A block with a box of its own (a cabinet's case, face frame, doors and drawers: build 2a) is
// explained from its own explain (whyForAxis on the block): its edges are one token each ("the case's
// left edge"), which opens how the engine put that edge where it is; an opening it is measured from
// reads "the opening's left edge"; a number expression reads its text ("0″ − slide side clearance");
// and a drawer box's depth, the longest slide that fits, is said in the engine's words (core's
// drawerBoxWhy) under its tokens. A mirror reflects about the block it names, reading that block's box.

import {
  alignedExtent,
  blockById,
  blockWords,
  divideLayout,
  drawerBoxWhy,
  evalNumberRule,
  findNumber,
  isFollowing,
  jointLayout,
  localAxisAlong,
  ruleText,
  scopeOfBoard,
} from '@tenon/core'
import type { Anchor, AxisExplain, AxisRule, Board, Explain, ExplainTerm, FittedPanel, Model, NumberSource, Scope } from '@tenon/core'
import { blockBoxesOf, groupOf, groupWord, partNoun, railOf } from './door.js'
import type { Door, RailWhich } from './door.js'
import { haunchDefault } from './doorOps.js'

export type Unit = 'in' | 'n' | 'pct'
export type Tok =
  | {
      t: 'num'
      v: number
      label: string
      kind: 'yours' | 'follows' | 'const' | 'result'
      unit: Unit
      key?: string /* a number name or SizeKey */
      why?: Why | null
    }
  | { t: 'op'; s: '+' | '−' | '×' | '÷' | '(' | ')' }
export type NumTok = Extract<Tok, { t: 'num' }>
export interface Why {
  title: string
  result: number
  unit: Unit
  tokens: Tok[]
  says?: string // the engine's own words for what the tokens can't add up to (a drawer box's depth)
}

type Axis = 0 | 1 | 2
type AxisKey = 'x' | 'y' | 'z'
type At = Anchor['at']
type Term<K extends ExplainTerm['kind']> = Extract<ExplainTerm, { kind: K }>

const AXES: readonly AxisKey[] = ['x', 'y', 'z']
const DIM_KEYS = ['l', 'w', 't'] as const
const OPPOSITE: Record<At, At> = { min: 'max', max: 'min', mid: 'mid' }

// The engine's words for where on a board an anchor sits (core rules/anchors.ts).
const EDGE_WORDS: Record<AxisKey, Record<At, string>> = {
  x: { min: 'left edge', max: 'right edge', mid: 'middle' },
  y: { min: 'bottom edge', max: 'top edge', mid: 'middle' },
  z: { min: 'back face', max: 'front face', mid: 'middle' },
}
const SIZE_WORDS = ['door width', 'door height', 'door thickness']
const CABINET_SIZE_WORDS = ['cabinet width', 'cabinet height', 'cabinet depth']
const BOX_SIZE_WORDS = ['width', 'height', 'depth'] // a block's box, along x, y and z
const WHY_KEYS = ['w', 'h', 'd'] as const // core's drawerBoxWhy, along x, y and z
const LONGEST = 'the longest slide that fits'
const RAIL_NAMES: Record<RailWhich, string> = { top: 'Top rail', bottom: 'Bottom rail', divider: 'Middle rail' }

// Nesting a chain of anchors deeper than this is not a door; the rest is one token.
const MAX_DEPTH = 16

// ── Tokens ──────────────────────────────────────────────────────────────────

const yours = (v: number, label: string, key: string, unit: Unit = 'in'): NumTok => ({
  t: 'num',
  v,
  label,
  kind: 'yours',
  unit,
  key,
})
const follows = (v: number, label: string, why: Why | null = null, unit: Unit = 'in'): NumTok => ({
  t: 'num',
  v,
  label,
  kind: 'follows',
  unit,
  why,
})
const konst = (v: number, label = '', unit: Unit = 'n'): NumTok => ({ t: 'num', v, label, kind: 'const', unit })
const op = (s: Extract<Tok, { t: 'op' }>['s']): Tok => ({ t: 'op', s })

// A sum as signed terms, written out "42 − 5 − 5". A negative value is written as its size
// with the sign turned, so every token shows a length.
type Signed = { sign: 1 | -1; tok: NumTok }
const plus = (tok: NumTok): Signed => ({ sign: 1, tok })
const minus = (tok: NumTok): Signed => ({ sign: -1, tok })
const negate = (terms: Signed[]): Signed[] => terms.map((t) => ({ sign: t.sign === 1 ? -1 : 1, tok: t.tok }))
const nonZero = (terms: Signed[]): Signed[] => terms.filter((t) => Math.abs(t.tok.v) > 1e-12)

function sumTokens(terms: Signed[]): Tok[] {
  const out: Tok[] = []
  for (const { sign, tok } of terms) {
    const s = tok.v < 0 ? -sign : sign
    if (out.length > 0) out.push(op(s > 0 ? '+' : '−'))
    else if (s < 0) out.push(op('−'))
    out.push(tok.v < 0 ? { ...tok, v: -tok.v } : tok)
  }
  return out
}

// ── The model, read ─────────────────────────────────────────────────────────

interface Ctx {
  model: Model
  explain: Explain
  door: Door | null
  byId: Map<string, Board>
  scope: Scope // the block the why is about (its board's, or its door's), whose numbers its tokens are
  piece: 'door' | 'cabinet' // what the piece is called in a token ("door width", "cabinet width")
}

const ctxOf = (model: Model, explain: Explain, door: Door | null, scope: Scope = door?.block.id ?? null): Ctx => ({
  model,
  explain,
  door,
  byId: new Map(model.boards.map((b) => [b.id, b])),
  scope,
  piece: (model.blocks ?? []).some((b) => b.type === 'case') ? 'cabinet' : 'door',
})

// The number a board's field follows, when the board's scope reads one of that name (core's
// findNumber: its own block's first, then the blocks it sits in, then the piece's).
function linkedName(ctx: Ctx, b: Board, path: string): string | null {
  const name = b.links?.[path]
  return name !== undefined && findNumber(ctx.model, scopeOfBoard(ctx.model, b.id), name) ? name : null
}

const numberLabel = (ctx: Ctx, name: string): string => (findNumber(ctx.model, ctx.scope, name)?.label ?? name).toLowerCase()

// The piece's size on an axis: always yours.
const pieceSize = (ctx: Ctx, i: Axis): NumTok =>
  yours(ctx.model.piece?.size[i] ?? 0, (ctx.piece === 'cabinet' ? CABINET_SIZE_WORDS : SIZE_WORDS)[i], `size.${i}`)

// A block as a token calls it: its words up to the first comma ("Drawer box, upper": "drawer box").
const blockNoun = (ctx: Ctx, id: string): string => blockWords(ctx.model, id).split(',')[0].trim().toLowerCase()
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)

// What a part is called inside a sum: its role on the door, else its name.
function roleWord(ctx: Ctx, b: Board): string {
  const part = ctx.door?.partById[b.id]
  switch (part?.role) {
    case 'stile':
      return 'stile'
    case 'rail':
      return RAIL_NAMES[part.which as RailWhich].toLowerCase()
    case 'panel':
      return 'panel'
    default:
      return b.name
  }
}

// A board's own size along a world axis: yours when it follows a number, follows otherwise.
function sizeTok(ctx: Ctx, b: Board, i: Axis): NumTok {
  const dim = DIM_KEYS[localAxisAlong(b, i)]
  const name = linkedName(ctx, b, `dims.${dim}`)
  return name ? yours(b.dims[dim], roleWord(ctx, b), name) : follows(b.dims[dim], roleWord(ctx, b))
}

function edgeValue(b: Board, at: At, i: Axis): number {
  const { min, max } = alignedExtent(b, i)
  return at === 'min' ? min : at === 'max' ? max : (min + max) / 2
}

// The rule that places a board on an axis: its axes rule, or a filling panel's `across`.
function placeRule(b: Board, axis: AxisKey): AxisRule | undefined {
  const p = b.place
  if (p?.kind === 'axes') return p[axis]
  if (p?.kind === 'fills') return p.across
  return undefined
}

// ── Anchors ─────────────────────────────────────────────────────────────────

// An anchor's coordinate as signed tokens. The piece's min is nothing and its max its size; a
// block whose box is the piece's (a door on its own) reads the same way, and a block with a box of its
// own is one token for its edge (blockEdgeTok), its box the engine's (the engine's own: rules/anchors.ts).
// On a door, a board's edge is worked out from that board's own explain on the axis:
//   at     — its mine edge is its anchor plus its offset, the other edge that ± its size;
//   mirror — the box it reflects about (the piece's, or a block's: its two edges added) less the
//            source's opposite edge (on the mirror's axis; on any other axis it sits where its
//            source does);
// anything else (span, repeat, fills, a middle, a board left as it was) is one follows token.
function edgeExpr(ctx: Ctx, of: string, at: At, i: Axis, depth = 0): Signed[] {
  const box = of === 'piece' ? undefined : ownBox(ctx, of, i)
  if (box) return [plus(blockEdgeTok(ctx, of, at, i, at === 'min' ? box.min[i] : at === 'max' ? box.max[i] : (box.min[i] + box.max[i]) / 2, depth))]
  if (of === 'piece' || blockById(ctx.model, of)) {
    if (at === 'min') return []
    const size = pieceSize(ctx, i)
    return [plus(at === 'max' ? size : follows(size.v / 2, `${ctx.piece} ${EDGE_WORDS[AXES[i]].mid}`))]
  }
  const b = ctx.byId.get(of)
  if (!b) return []
  const whole = [plus(follows(edgeValue(b, at, i), `${b.name} ${EDGE_WORDS[AXES[i]][at]}`))]
  const own = ctx.explain[b.id]
  if (!ctx.door || !own || depth >= MAX_DEPTH) return whole

  const p = b.place
  if (p?.kind === 'mirror') {
    if (p.axis !== AXES[i]) return edgeExpr(ctx, p.of, at, i, depth + 1)
    return [...aboutTerms(ctx, b, i, depth + 1), ...negate(edgeExpr(ctx, p.of, OPPOSITE[at], i, depth + 1))]
  }
  const rule = placeRule(b, AXES[i])
  const ax = own[AXES[i]]
  if (rule?.rule !== 'at' || ax?.rule !== 'at') return whole
  // its anchor, as the engine found it (the explain's first term: the piece, a board, a block or an opening)
  const mine = [...termExpr(ctx, ax.terms[0], i, depth + 1), ...offsetTerms(ctx, rule, ax)]
  if (at === rule.mine) return mine
  if (rule.mine === 'min' && at === 'max') return [...mine, plus(sizeTok(ctx, b, i))]
  if (rule.mine === 'max' && at === 'min') return [...mine, minus(sizeTok(ctx, b, i))]
  return whole
}

// The box of a block that has one of its own on an axis (the engine explains it, and worked it out);
// undefined for anything else: the piece, a board, a block whose box is the piece's.
function ownBox(ctx: Ctx, id: string, i: Axis) {
  return ctx.explain[id]?.[AXES[i]] && blockById(ctx.model, id) ? blockBoxesOf(ctx.model).get(id) : undefined
}

// The two ends of the box a mirror reflects about, added: its max edge and its min edge. The mirror's
// explain names them when it reflects about a block (the engine's own terms, rules/evaluate.ts); about
// the piece, the piece's size (its min edge is nothing).
function aboutTerms(ctx: Ctx, b: Board, i: Axis, depth: number): Signed[] {
  const ax = ctx.explain[b.id]?.[AXES[i]]
  const [, lo, hi] = ax?.rule === 'mirror' ? ax.terms : []
  if (lo && hi) return [...termExpr(ctx, hi, i, depth), ...termExpr(ctx, lo, i, depth)]
  return [plus(pieceSize(ctx, i))]
}

// An `at` rule's offset: the number it follows (the explain names it), or its own offset.
function offsetTerms(ctx: Ctx, rule: Extract<AxisRule, { rule: 'at' }>, ax: AxisExplain): Signed[] {
  const n = ax.terms.find((t): t is Term<'number'> => t.kind === 'number')
  if (n) return [plus(yours(n.value, numberLabel(ctx, n.name), n.name))]
  return rule.offset ? [plus(konst(rule.offset, 'offset', 'in'))] : []
}

// An explain's anchor term as signed tokens: the piece's or a board's edge (edgeExpr), a block's own
// box's edge (blockEdgeTok, at the engine's value), or an opening's edge, "the opening's left edge".
function termExpr(ctx: Ctx, t: ExplainTerm | undefined, i: Axis, depth = 0): Signed[] {
  switch (t?.kind) {
    case 'piece':
      return edgeExpr(ctx, 'piece', t.at, i, depth)
    case 'anchor':
      return edgeExpr(ctx, t.board, t.at, i, depth)
    case 'block':
      return [plus(blockEdgeTok(ctx, t.block, t.at, i, t.value, depth))]
    case 'opening':
      return [plus(follows(t.value, `the opening's ${EDGE_WORDS[AXES[i]][t.at]}`))]
    default:
      return []
  }
}

// The clear distance between two anchors: the far one less the near one, zero terms dropped.
const clearTerms = (ctx: Ctx, lo: ExplainTerm | undefined, hi: ExplainTerm | undefined, i: Axis, depth = 0): Signed[] =>
  nonZero([...termExpr(ctx, hi, i, depth), ...negate(termExpr(ctx, lo, i, depth))])

// A box's number expression (an extend, an offset, a size, a clear) as one token, in its own words.
const exprTerms = (t: ExplainTerm | undefined): Signed[] => (t?.kind === 'expr' ? [plus(follows(t.value, t.text))] : [])

// ── A block's own box ───────────────────────────────────────────────────────

const near = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9

// One edge of a block's own box, `value` the engine's: "the case's left edge", opening how the engine
// put it there (blockEdgeWhy).
function blockEdgeTok(ctx: Ctx, id: string, at: At, i: Axis, value: number, depth: number): NumTok {
  const label = `the ${blockNoun(ctx, id)}'s ${EDGE_WORDS[AXES[i]][at]}`
  return follows(value, label, depth >= MAX_DEPTH ? null : blockEdgeWhy(ctx, id, at, i, value, capital(label), depth + 1))
}

// The tokens of a why, or the value itself when every token was nothing (an edge at the piece's 0).
const orItself = (terms: Signed[], value: number, label: string): Tok[] => (terms.length > 0 ? sumTokens(terms) : [konst(value, label, 'in')])

// Where an edge of a block's box comes from, by the rule of its box on that axis (core's boxRules.ts):
//   span    — its min edge is its `from` less the extend there, its max edge its `to` plus the other;
//   at      — its mine edge is its anchor plus the offset, the other edge that ± its size;
//   longest — its mine edge is on its anchor, the other edge that ± the length chosen (blockAxisWhy).
// Which edge is the mine edge the engine's values say. Null for a middle, or a box the engine gave no
// explain for.
function blockEdgeWhy(ctx: Ctx, id: string, at: At, i: Axis, value: number, title: string, depth: number): Why | null {
  const ax = ctx.explain[id]?.[AXES[i]]
  if (!ax || at === 'mid') return null
  const [first, second, third, fourth] = ax.terms
  const why = (terms: Signed[]): Why => ({ title, result: value, unit: 'in', tokens: orItself(nonZero(terms), value, title.toLowerCase()) })
  switch (ax.rule) {
    case 'span':
      return at === 'min' ? why([...termExpr(ctx, first, i, depth), ...negate(exprTerms(third))]) : why([...termExpr(ctx, second, i, depth), ...exprTerms(fourth)])
    case 'at': {
      const mine = [...termExpr(ctx, first, i, depth), ...exprTerms(second)]
      const away = value - ax.value
      if (near(away, 0)) return why(mine)
      const size = third?.kind === 'expr' ? third : null
      if (!size || !near(Math.abs(away), size.value)) return null
      return why([...mine, ...(away > 0 ? exprTerms(size) : negate(exprTerms(size)))])
    }
    case 'longest': {
      if (!first) return null
      const away = value - first.value
      if (near(away, 0)) return why(termExpr(ctx, first, i, depth))
      if (!near(Math.abs(away), ax.value)) return null
      const words = `${blockNoun(ctx, id)} ${BOX_SIZE_WORDS[i]}`
      const length = follows(ax.value, words, blockAxisWhy(ctx, id, i, capital(words), depth))
      return why([...termExpr(ctx, first, i, depth), away > 0 ? plus(length) : minus(length)])
    }
    default:
      return null
  }
}

// A block's box on an axis, from its explain (core's boxRules.ts): its size (span), the place of its
// mine edge (at), or the length chosen (longest), each `value` the engine's:
//   span    — `to` less `from`, plus the extend at each end (each in its own words);
//   at      — its anchor plus the offset;
//   longest — the longest slide that fits, which opens the room it was chosen for (its anchors less
//             what is kept clear); the engine's sentence (drawerBoxWhy) says the rest. Runners have no
//             lengths: the room itself.
function blockAxisWhy(ctx: Ctx, id: string, i: Axis, title: string, depth = 0): Why | null {
  const ax = ctx.explain[id]?.[AXES[i]]
  if (!ax) return null
  const [first, second, third, fourth] = ax.terms
  const why = (tokens: Tok[], says?: string): Why => ({ title, result: ax.value, unit: 'in', tokens, ...(says ? { says } : {}) })
  switch (ax.rule) {
    case 'span':
      return why(orItself(nonZero([...clearTerms(ctx, first, second, i, depth), ...exprTerms(third), ...exprTerms(fourth)]), ax.value, title.toLowerCase()))
    case 'at':
      return why(orItself(nonZero([...termExpr(ctx, first, i, depth), ...exprTerms(second)]), ax.value, title.toLowerCase()))
    case 'longest': {
      const lengths = ax.terms.find((t): t is Term<'lengths'> => t.kind === 'lengths')
      if (!first || !second || !lengths) return null
      // the room: the far anchor less the near one, less what is kept clear
      const [lo, hi] = first.value <= second.value ? [first, second] : [second, first]
      const room = sumTokens(nonZero([...clearTerms(ctx, lo, hi, i, depth), ...negate(exprTerms(third))]))
      const says = drawerBoxWhy(ctx.model, ctx.explain, id)[WHY_KEYS[i]] || undefined
      if (lengths.lengths.length === 0) return why(room, says)
      const fits: Why = { title: 'The room for it', result: lengths.room, unit: 'in', tokens: room }
      return why([follows(ax.value, LONGEST, fits)], says)
    }
    default:
      return why([follows(ax.value, title.toLowerCase())])
  }
}

// ── Joints ──────────────────────────────────────────────────────────────────

type EndKind = 'mt' | 'twin' | 'stub' | 'through' | 'loose' | 'butt' | 'housing' | 'other'

const END_WORDS: Record<EndKind, string> = {
  mt: 'tenon',
  twin: 'double tenons',
  stub: 'stub tenon, as deep as the groove',
  through: 'through tenon, the stile width',
  loose: 'loose tenon, square end',
  butt: 'butt joint',
  housing: 'housing',
  other: 'joint',
}

// The kind of joint at a span's end, in the order the engine reads it (rules/hidden.ts).
function endKind(ctx: Ctx, jointId: string): EndKind {
  const j = ctx.model.joints.find((x) => x.id === jointId)
  if (!j) return 'other'
  if (j.type === 'butt') return 'butt'
  if (j.type === 'housing') return 'housing'
  if (j.type !== 'mortise_tenon') return 'other'
  const p = j.params
  if (p.loose) return 'loose'
  if (p.stub) return 'stub'
  if (p.through === true) return 'through'
  return p.twin ? 'twin' : 'mt'
}

// The ends whose number the engine reads from the anchor's links (rules/hidden.ts): a stub's
// groove depth and a through tenon's anchor width. A tenon's length is read from each joint's
// own links, so it is never borrowed.
const ANCHOR_NUMBERED: readonly EndKind[] = ['stub', 'through']

// What each end of a span hides in its mate: one token per engagement, captioned by the joint's
// kind. A number right after an engagement is the number it follows. For a stub or a through
// tenon, a mirrored anchor follows its source's numbers (its dims and grooves are its source's),
// so the right stile's end takes the left stile's stile_w or groove_d when the explain names it
// only there.
function engagementTerms(ctx: Ctx, ax: AxisExplain): Signed[] {
  const ends: { e: Term<'engagement'>; n: Term<'number'> | null }[] = []
  ax.terms.forEach((t, k) => {
    if (t.kind !== 'engagement') return
    const next = ax.terms[k + 1]
    ends.push({ e: t, n: next?.kind === 'number' ? next : null })
  })
  const anchorAt = (end: 'lo' | 'hi'): Board | undefined => {
    const t = ax.terms[end === 'lo' ? 0 : 1]
    return t?.kind === 'anchor' ? ctx.byId.get(t.board) : undefined
  }
  const mirrors = (a: Board | undefined, b: Board | undefined): boolean =>
    !!a && !!b && ((a.place?.kind === 'mirror' && a.place.of === b.id) || (b.place?.kind === 'mirror' && b.place.of === a.id))
  for (const end of ends) {
    const kind = endKind(ctx, end.e.joint)
    if (end.n || !ANCHOR_NUMBERED.includes(kind)) continue
    const twin = ends.find(
      (o) =>
        o !== end &&
        o.n &&
        endKind(ctx, o.e.joint) === kind &&
        Math.abs(o.e.value - end.e.value) < 1e-9 &&
        mirrors(anchorAt(end.e.end), anchorAt(o.e.end)),
    )
    if (twin) end.n = twin.n
  }
  return ends.map(({ e, n }) => plus(engagementTok(ctx, e, n, anchorAt(e.end))))
}

// `into` is the part the end goes into: a through tenon is as wide as it, whatever it is called.
function engagementTok(ctx: Ctx, e: Term<'engagement'>, n: Term<'number'> | null, into: Board | undefined): NumTok {
  const kind = endKind(ctx, e.joint)
  const width = `${partNoun(into && ctx.door?.partById[into.id])} width`
  const label = kind === 'through' ? `through tenon, the ${width}` : END_WORDS[kind]
  if (!n && Math.abs(e.value) < 1e-12) return konst(e.value, label, 'in') // a square end
  if (kind === 'through') {
    const why: Why | null = n
      ? { title: 'Through tenon length', result: e.value, unit: 'in', tokens: [yours(e.value, width, n.name)] }
      : null
    return follows(e.value, label, why)
  }
  return n ? yours(e.value, label, n.name) : follows(e.value, label)
}

// What a span runs past its anchors at each end that does (short of them, when negative): the number
// it follows, when it follows one, else its own, said by the side it is on. Read from the explain's
// extend terms, which come after the engagements.
const END_SIDES: Record<AxisKey, [string, string]> = { x: ['left', 'right'], y: ['bottom', 'top'], z: ['back', 'front'] }
function extendTerms(ctx: Ctx, ax: AxisExplain, i: Axis): Signed[] {
  const out: Signed[] = []
  ax.terms.forEach((t, k) => {
    if (t.kind !== 'extend') return
    const next = ax.terms[k + 1]
    if (next?.kind === 'number') {
      out.push(plus(yours(t.value, numberLabel(ctx, next.name), next.name)))
      return
    }
    const side = END_SIDES[AXES[i]][t.end === 'lo' ? 0 : 1]
    out.push(plus(konst(t.value, `${t.value < 0 ? 'short of' : 'past'} the ${side} end`, 'in')))
  })
  return out
}

// What a rail's span is between, by what the parts at its ends are: "the stiles", or "the stile and
// the mullion" for a rail between a stile and a mullion.
function betweenWords(ctx: Ctx, lo: ExplainTerm | undefined, hi: ExplainTerm | undefined): string {
  const noun = (t: ExplainTerm | undefined): string =>
    t?.kind === 'anchor' ? partNoun(ctx.door?.partById[t.board]) : t?.kind === 'piece' ? 'edge' : 'part'
  const [a, b] = [noun(lo), noun(hi)]
  return a === b ? `the ${a}s` : `the ${a} and the ${b}`
}

// ── Repeats ─────────────────────────────────────────────────────────────────

// The board a repeat's gaps come from: the repeated board itself, or the one whose gaps a
// filling panel's opening names.
function repeatedBoard(ctx: Ctx, b: Board): Board | undefined {
  const p = b.place
  if (p?.kind === 'axes') return b
  if (p?.kind !== 'fills') return undefined
  const o = ctx.model.openings.find((x) => x.id === p.opening)
  return o?.kind === 'repeat_gaps' ? ctx.byId.get(o.of) : undefined
}

// The room the copies (or dividers) leave, "(to − from − copies)", and the gaps it is shared among.
// On a door's middle rails: "2 middle rails", which drills to "Middle rails together", and "panels",
// which drills to "Panels".
function sharedRoom(ctx: Ctx, ax: AxisExplain, b: Board, i: Axis): { room: Tok[]; copies: NumTok; gaps: NumTok } {
  const [lo, hi, copies, division] = ax.terms as [ExplainTerm, ExplainTerm, Term<'gap'>, Term<'gap'>]
  const rb = repeatedBoard(ctx, b)
  const part = rb && ctx.door?.partById[rb.id]
  let copiesTok: NumTok
  let gapsTok: NumTok
  if (rb && part?.role === 'rail' && part.which === 'divider') {
    const c = copies.count
    const countKey = linkedName(ctx, rb, `place.${AXES[i]}.count`)
    const count = countKey ? yours(c, 'middle rails', countKey, 'n') : konst(c, 'middle rails')
    const dim = DIM_KEYS[localAxisAlong(rb, i)]
    const widthKey = linkedName(ctx, rb, `dims.${dim}`)
    const width = widthKey ? yours(rb.dims[dim], 'middle rail width', widthKey) : follows(rb.dims[dim], 'middle rail width')
    copiesTok = follows(copies.value, `${c} middle rail${c === 1 ? '' : 's'}`, {
      title: 'Middle rails together',
      result: copies.value,
      unit: 'in',
      tokens: [count, op('×'), width],
    })
    const panels: Why = { title: 'Panels', result: division.count, unit: 'n', tokens: [count, op('+'), konst(1)] }
    gapsTok = follows(division.count, 'panels', panels, 'n')
  } else {
    copiesTok = follows(copies.value, `${copies.count} × ${rb?.name ?? b.name}`)
    gapsTok = follows(division.count, 'gaps', null, 'n')
  }
  return { room: [op('('), ...sumTokens([...clearTerms(ctx, lo, hi, i), minus(copiesTok)]), op(')')], copies: copiesTok, gaps: gapsTok }
}

// (to − from − copies) ÷ gaps.
function gapTokens(ctx: Ctx, ax: AxisExplain, b: Board, i: Axis): Tok[] {
  const { room, gaps } = sharedRoom(ctx, ax, b, i)
  return [...room, op('÷'), gaps]
}

// The opening just below a divider whose split is spaced other than evenly, as what the spacing is,
// not as the even share it isn't: the dividers' own `divide` rule says how, and the engine's layout
// (divideLayout) gives the size. With a graduated step the openings are the even share plus the step
// for each step they are from the middle of the row: with an even number of dividers (an odd number
// of openings) the middle opening is the even share, so it reads as it, and the others are whole
// steps from it; with an odd number there is a middle divider, not a middle opening, the even share
// sits at that divider, and each opening is half a step, then one and a half, and so on, from it.
//   step     — the even share, and the step for each opening this one is from the middle;
//   ratio    — what the openings share, this opening's power of the ratio over all of them added;
//   openings — the size set for it, or, for the one left over, what the sizes set leave.
// `from` says which end the spacing counts from; `j` is this opening's place counted from there.
function spacedOpening(ctx: Ctx, ax: AxisExplain, b: Board, rule: Extract<AxisRule, { rule: 'divide' }>, i: Axis): { result: number; tokens: Tok[] } | null {
  const spacing = rule.spacing
  if (spacing.kind === 'even') return null
  const [lo, hi] = ax.terms
  if (!lo || !hi) return null
  const size = b.dims[DIM_KEYS[localAxisAlong(b, i)]]
  const lay = divideLayout(lo.value, hi.value, rule.count, size, spacing)
  if ('problem' in lay) return null
  const result = lay.openings[rule.index]
  const { room, gaps } = sharedRoom(ctx, ax, b, i)
  const j = spacing.from === 'max' ? rule.count - rule.index : rule.index
  const sizeTok = (v: number): NumTok => konst(v, 'opening you set', 'in')
  if (spacing.kind === 'openings') {
    if (j < spacing.sizes.length) return { result, tokens: [sizeTok(spacing.sizes[j])] }
    return { result, tokens: [...room, ...spacing.sizes.flatMap((v) => [op('−'), sizeTok(v)])] }
  }
  if (spacing.ratio !== undefined) {
    const powers = Array.from({ length: rule.count + 1 }, (_, p) => spacing.ratio! ** p)
    const power = konst(powers[j], j === 0 ? 'ratio, the first opening' : `ratio over ${j} step${j === 1 ? '' : 's'}`)
    return { result, tokens: [...room, op('×'), power, op('÷'), konst(powers.reduce((a, c) => a + c, 0), 'all the ratios added')] }
  }
  const evenShare = ax.terms[3]?.value ?? 0 // each opening, if the room were shared out evenly
  const even: Why = { title: 'Even share of the room', result: evenShare, unit: 'in', tokens: [...room, op('÷'), gaps] }
  const share = follows(evenShare, 'even share', even)
  const step = spacing.step ?? 0
  const away = j - rule.count / 2 // steps from the middle of the row: whole with a middle opening, else 0.5, 1.5, …
  if (away === 0 || step === 0) return { result, tokens: [share] }
  const steps = Math.abs(away)
  const where = rule.count % 2 === 0 ? `${steps === 1 ? 'step' : 'steps'} from the middle opening` : 'steps from the middle divider'
  return { result, tokens: [share, op(away > 0 ? '+' : '−'), konst(step, 'step', 'in'), op('×'), konst(steps, where)] }
}

// ── Trees ───────────────────────────────────────────────────────────────────

// A board's explain on an axis. A mirror is explained on its mirror axis only; on the other
// two it sits, and is sized, as its source is.
function axisExplain(ctx: Ctx, b: Board, axis: AxisKey): AxisExplain | undefined {
  const own = ctx.explain[b.id]
  if (!own) return undefined
  if (own[axis]) return own[axis]
  const p = b.place
  return p?.kind === 'mirror' && p.axis !== axis ? ctx.explain[p.of]?.[axis] : undefined
}

// Why a board has its size (span, repeat, fills) or place (at, mirror) on a world axis; or, for a
// block (`boardId` a block's id), its own box on that axis (blockAxisWhy). Null when the rules don't
// drive that axis: a free board, a v1 model, a panel's thickness, a block whose box is the piece's.
export function whyForAxis(
  model: Model,
  explain: Explain,
  door: Door | null,
  boardId: string,
  axis: 'x' | 'y' | 'z',
  title: string,
): Why | null {
  if (blockById(model, boardId)) return blockAxisWhy(ctxOf(model, explain, door, boardId), boardId, AXES.indexOf(axis) as Axis, title)
  const ctx = ctxOf(model, explain, door, scopeOfBoard(model, boardId))
  const b = ctx.byId.get(boardId)
  const ax = b && axisExplain(ctx, b, axis)
  if (!b || !ax) return null
  const i = AXES.indexOf(axis) as Axis
  const [first, second, third, fourth] = ax.terms
  // A divide is explained as a repeat is (the room between its anchors shared out), so its result
  // is that share, not the position its own value gives; spaced other than evenly, it is the opening
  // just below the divider that the spacing gives it.
  const rule = placeRule(b, axis)
  const spaced = ax.rule === 'divide' && rule?.rule === 'divide' ? spacedOpening(ctx, ax, b, rule, i) : null
  const result = spaced ? spaced.result : ax.rule === 'divide' && fourth?.kind === 'gap' ? fourth.value : ax.value
  const why = (tokens: Tok[]): Why => ({ title, result, unit: 'in', tokens })
  if (spaced) return why(spaced.tokens)

  switch (ax.rule) {
    case 'span':
      return why(sumTokens([...clearTerms(ctx, first, second, i), ...engagementTerms(ctx, ax), ...extendTerms(ctx, ax, i)]))
    case 'repeat':
    case 'divide':
    case 'fills':
      return why(third?.kind === 'gap' ? gapTokens(ctx, ax, b, i) : sumTokens(clearTerms(ctx, first, second, i)))
    case 'mirror':
      // the box it reflects about (the piece's, or its block's), its two edges added, less the source's middle
      return why(sumTokens(nonZero([...aboutTerms(ctx, b, i, 0), ...negate(termExpr(ctx, first, i))])))
    case 'longest':
      // a block's box, not a board's (blockAxisWhy)
      return why([follows(ax.value, title)])
    case 'at': {
      const terms = nonZero([...termExpr(ctx, first, i), ...(rule?.rule === 'at' ? offsetTerms(ctx, rule, ax) : [])])
      if (terms.length > 0) return why(sumTokens(terms))
      // at the piece's min (or a box's edge at 0): the edge itself, at 0
      const where =
        first?.kind === 'anchor'
          ? `${ctx.byId.get(first.board)?.name ?? first.board} `
          : first?.kind === 'block'
            ? `the ${blockNoun(ctx, first.block)}'s `
            : first?.kind === 'opening'
              ? "the opening's "
              : `${ctx.piece} `
      const at = first?.kind === 'piece' || first?.kind === 'anchor' || first?.kind === 'block' || first?.kind === 'opening' ? first.at : 'min'
      return why([konst(ax.value, `${where}${EDGE_WORDS[axis][at]}`, 'in')])
    }
  }
}

// A rail's length: the clear distance between the stiles (which drills to the door's width
// less the stiles) plus what each end hides in its stile. A middle rail is always "Middle rail
// length", whichever it is.
export function railLengthWhy(model: Model, explain: Explain, door: Door, railId: string): Why {
  const ctx = ctxOf(model, explain, door)
  const rail = groupOf(door, railId)
  const b = ctx.byId.get(railId)
  const title = `${rail ? groupWord(rail) : (b?.name ?? 'Rail')} length`
  const ax = ctx.explain[railId]?.x
  if (!ax || ax.rule !== 'span') return { title, result: b?.dims.l ?? 0, unit: 'in', tokens: [] }
  const [lo, hi] = ax.terms
  const into = betweenWords(ctx, lo, hi) // "the stiles", or the mullion a rail between mullions goes into
  const between: Why = {
    title: `Between ${into}`,
    result: (hi?.value ?? 0) - (lo?.value ?? 0),
    unit: 'in',
    tokens: sumTokens(clearTerms(ctx, lo, hi, 0)),
  }
  return {
    title,
    result: ax.value,
    unit: 'in',
    tokens: sumTokens([plus(follows(between.result, `between ${into}`, between)), ...engagementTerms(ctx, ax), ...extendTerms(ctx, ax, 0)]),
  }
}

// The haunch's width while it follows (no width of your own): a quarter of the rail inside its
// far shoulder, "(rail width − groove depth) ÷ 4". The result is the engine's (haunchDefault, from
// jointLayout); so is the shoulder, which is the rail's groove depth unless a wider width
// shoulder is set.
export function haunchWhy(model: Model, door: Door, which: 'top' | 'bottom'): Why {
  const ctx = ctxOf(model, {}, door)
  const result = haunchDefault(model, door, which)
  const empty: Why = { title: 'Haunch width', result, unit: 'in', tokens: [] }
  const rail = railOf(door, which)
  const b = rail && ctx.byId.get(rail.ids[0])
  const j = rail && model.joints.find((x) => x.id === rail.joints[0]?.left)
  const stile = j && ctx.byId.get(j.a)
  if (!b || !j || j.type !== 'mortise_tenon' || !stile) return empty
  const lay = jointLayout(stile, b, j.params)
  if (!lay?.haunchBand || lay.tenonBands.length === 0) return empty

  const dim = DIM_KEYS[localAxisAlong(b, 1)] // the rail's width runs up the door
  const widthKey = linkedName(ctx, b, `dims.${dim}`)
  const widthLabel = `${RAIL_NAMES[which].toLowerCase()} width`
  const width = widthKey ? yours(b.dims[dim], widthLabel, widthKey) : follows(b.dims[dim], widthLabel)

  // the shoulder away from the haunch
  const last = lay.tenonBands[lay.tenonBands.length - 1][1]
  const far = lay.haunchBand[0] >= last - 1e-6 ? lay.shoulders.lo : lay.shoulders.hi
  const g = b.edge_grooves.findIndex((x) => Math.abs(x.depth - far) < 1e-9)
  const grooveKey = g === -1 ? null : linkedName(ctx, b, `edge_grooves.${g}.depth`)
  let shoulder = follows(far, 'shoulder') // a width shoulder wider than the groove
  if (g !== -1) shoulder = grooveKey ? yours(far, 'groove depth', grooveKey) : follows(far, 'groove depth')

  return { ...empty, tokens: [op('('), width, op('−'), shoulder, op(')'), op('÷'), konst(4)] }
}

// How far the panel sits in its groove at its driest: the groove depth less half the movement
// (fitPanel's bearing). The movement drills to the shrinkage sum, rounded up to 1/16″: the
// opening across the grain × the species' shrinkage ÷ 30 (fibre saturation) × the seasonal swing.
// `grooveKey` is the number the stile groove's depth follows (groove_d), or null when it follows
// none: then the groove depth is a follows token.
export function bearingWhy(
  fitted: FittedPanel,
  opening: number,
  shrinkPct: number,
  swing: number,
  grooveKey: string | null,
): Why {
  const depth = fitted.grooveDepth
  const groove = grooveKey === null ? follows(depth, 'groove depth') : yours(depth, 'groove depth', grooveKey)
  const movement: Why = {
    title: 'Movement, rounded up to 1/16″',
    result: fitted.movement,
    unit: 'in',
    tokens: [
      follows(opening, 'across the grain'),
      op('×'),
      konst(shrinkPct, 'shrinkage', 'pct'),
      op('÷'),
      konst(30),
      op('×'),
      konst(swing, 'swing', 'pct'),
    ],
  }
  return {
    title: 'In the groove at its driest',
    result: fitted.bearing,
    unit: 'in',
    tokens: [
      groove,
      op('−'),
      follows(fitted.movement, 'movement', movement),
      op('÷'),
      konst(2),
    ],
  }
}

// ── Numbers with rules ──────────────────────────────────────────────────────

// Where a number's starting value came from (furniture design §5.5), as a line; null says nothing.
export function sourceLine(source: NumberSource | null): string | null {
  switch (source) {
    case 'how_i_build':
      return 'From How I build.'
    case 'piece':
      return "From this door's own numbers."
    case 'block':
      return "The door's built-in starting value."
    default:
      return null
  }
}

// A number of a why that has a rule (rules/numberRules.ts): the rule in words, whether it still
// follows it, what it started from. The popover says it; the number itself stays a violet token.
export interface RuleNote {
  key: string // the number's name
  label: string
  value: number
  following: boolean // false once typed over: it keeps the rule, so it can follow it again
  rule: string // "0.6 × stile width, rounded down to 1/16″"
  wouldGive: number | null // for one typed over, what its rule gives now; null when it gives nothing
  source: NumberSource | null // where its starting value came from
}

// The numbers in `why`'s own tokens that have a rule, in the order they stand, each once: the
// engine's words for the rule (ruleText) and its value for it (evalNumberRule, in the number's own
// block). `scope`: in a cabinet, the block the pick is in; each token is the number that block reads
// (core's findNumber), and so is each name its rule reads. Without one (a door on its own), by name.
export function ruleNotes(model: Model | null, why: Why, scope?: Scope): RuleNote[] {
  const numbers = model?.piece?.numbers ?? []
  const find = (name: string) => (model && scope !== undefined ? findNumber(model, scope, name) : numbers.find((n) => n.name === name))
  const out: RuleNote[] = []
  for (const t of why.tokens) {
    if (!model || t.t !== 'num' || t.kind !== 'yours' || !t.key || out.some((o) => o.key === t.key)) continue
    const n = find(t.key)
    if (!n?.rule) continue
    const labelOf = (name: string): string => (scope !== undefined ? findNumber(model, n.block ?? null, name) : find(name))?.label ?? name
    const following = isFollowing(n)
    const gives = following ? null : evalNumberRule(n.rule, model, n.block ?? null)
    out.push({
      key: n.name,
      label: n.label,
      value: n.value,
      following,
      rule: ruleText(n.rule, labelOf),
      wouldGive: typeof gives === 'number' && Number.isFinite(gives) ? gives : null,
      source: n.source,
    })
  }
  return out
}
