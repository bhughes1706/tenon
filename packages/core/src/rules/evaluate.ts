// The rules evaluator (designer part A). A pure function from a model to a model: it applies
// the named-number links, then rewrites each ruled board's size and position from its
// placement, in dependency order, so everything downstream keeps reading plain boards.
//
//   1. Strip the generated boards and joints; repeats and fills make them again.
//   2. applyLinks (which first works out the numbers that follow a rule, numberRules.ts).
//   3. Refuse a repeat that would take the model past MAX_BOARDS, or the user's own boards past it
//      (rules/repeat.ts).
//   4. Order the ruled boards and the blocks with a box of their own (`axes`) by what they depend
//      on; a cycle is refused, naming every board and block in it. A block whose box is the piece
//      has the piece's outside box from the start.
//   5. Work out each block's box (rules/boxRules.ts), and evaluate each ruled board, against the
//      already-evaluated state:
//        axes   — `at` places an edge, `span` sizes and places with the joints' hidden
//                 lengths along the board's length (rules/hidden.ts) and its `extend` past the
//                 anchors, `repeat` places the board as copy 0 and makes copies 1..count−1,
//                 each with copies of its joints (rules/repeat.ts), `divide` places the board
//                 as one part of a split, each part its own board (rules/divide.ts);
//        mirror — a reflected copy of another board, about the piece's middle or a block's;
//        fills  — a panel sized to its opening (rules/openings.ts), and a copy for each
//                 further opening, sitting on the frame's groove or where `across` puts it.
//   6. Refuse grooves as deep as the board they're cut into, and blind tenons whose mortises
//      would meet inside a part (rules/tenons.ts).
//   7. Put each copy right after its source.
//
// A board or block an error stops is left as it was (never a NaN or a non-positive size; a block
// then has no box) and makes no copies; its dependents are left too, and independent boards still
// evaluate; every error is returned. Rotations are never changed (a mirror takes its source's).
// Joints are never added, removed or reordered, except the copies a repeat makes of its source's
// joints. Anchors name the user's boards: a board anchored to a repeated board is anchored to copy 0.

import type { Model } from '../model.js'
import type { Board, EdgeGroove, EdgeProfile } from '../board.js'
import { isAxisAligned, localAxisAlong } from '../geometry/aabb.js'
import { fmtInches } from '../cutlist/format.js'
import type { Anchor, AxisRule, Placement } from './schema.js'
import type { Block } from './blocks/schema.js'
import { applyLinks, badCount, linkedNumber } from './links.js'
import { scopeOfBoard } from './scope.js'
import { engagementAt } from './hidden.js'
import {
  AXES,
  DIM_KEYS,
  ROOM_EPS,
  SIZE_WORDS,
  boardsOf,
  describeBound,
  isMiss,
  listNames,
  locateAnchor,
  offPlaneWords,
  shrinkParts,
  type Axis,
  type AxisKey,
  type BoxOf,
  type Located,
} from './anchors.js'
import { boxAnchors, evaluateBlockBox, type Box3 } from './boxRules.js'
import {
  boardLimit,
  isRepeatProblem,
  repeatAxes,
  repeatLayout,
  repeatNeedsSpan,
  repeatTerms,
  repeatTooShort,
  type RepeatLayout,
} from './repeat.js'
import {
  divideLayout,
  divideNotAPart,
  divideRefusal,
  divideTerms,
  isDivideProblem,
  type DivideLayout,
  type DivideRule,
} from './divide.js'
import { grooveSeat, openingDetails, type GrooveSeat, type OpeningDetail } from './openings.js'
import { tenonsMeet } from './tenons.js'

export type RuleErrorCode =
  | 'RULE_NO_PIECE' | 'RULE_UNKNOWN_NUMBER' | 'RULE_BAD_LINK' | 'RULE_UNKNOWN_ANCHOR'
  | 'RULE_NOT_AXIS_ALIGNED' | 'RULE_CYCLE' | 'RULE_SPAN_TOO_SHORT' | 'RULE_TENON_DEPTH_MISSING'
  | 'RULE_TENON_TOO_LONG' | 'RULE_GROOVE_TOO_DEEP'
  | 'RULE_SPAN_JOINT_UNSUPPORTED' | 'RULE_STUB_NO_GROOVE' | 'RULE_REPEAT_NEEDS_SPAN' | 'RULE_OPENING_EMPTY'
  | 'RULE_FILL_NEEDS_PANEL_FIT' | 'RULE_FILL_NO_GROOVE' | 'RULE_PANEL_PROUD' | 'RULE_BAD_COUNT'
  | 'RULE_TOO_MANY_BOARDS' | 'RULE_NUMBER_LOOP' | 'RULE_BAD_RULE' | 'RULE_DIVIDE_TOO_SHORT' | 'RULE_TENONS_MEET'
  | 'RULE_NO_LENGTH_FITS' | 'RULE_BOX_TOO_SMALL' | 'RULE_LAP_TOO_DEEP'

// Each error names the parts (by name in `msg`, by id in `boards`/`joints`) and says what to
// change (spec §11.4). An error about named numbers (a loop, a rule that can't be worked out)
// names them by name in `numbers`; one about a block's box names the block in `blocks`.
export type RuleError = {
  code: RuleErrorCode
  msg: string
  boards?: string[]
  joints?: string[]
  numbers?: string[]
  blocks?: string[]
}

// Why a size follows: the terms the evaluator used for each driven axis of a board.
//   at     — value = the coordinate of the board's `mine` edge = the anchor + its offset; a
//            `number` term is the offset when it is linked.
//   span   — value = the board's size on the axis = (second anchor − first anchor) + each
//            `engagement` + each `extend`; a `number` term right after an engagement or an
//            extend is the number that one follows (tenon length, groove depth, a linked
//            extend), not another summand. An extend of 0 has no term.
//   mirror — value = the reflected centre (piece size − the source's centre); the term is the
//            source's centre. About a block: min + max of the block's box − the source's centre,
//            the terms [the source's centre, the box's min, the box's max].
//   repeat — value = the gap between `from`, the copies and `to` (each copy's place follows
//            from it). terms = [from anchor, to anchor, copies, division]: the first `gap`
//            term is the copies (`count` of them, `value` their sizes together), the second
//            the division (`count` = copies + 1 gaps, `value` = each gap). So value =
//            (to − from − copies.value) ÷ division.count: "(75 − 10 − 2 × 5) ÷ 3".
//   divide — value = where the board's low edge stands on the axis. terms are a repeat's:
//            [from anchor, to anchor, the dividers (`count` of them, `value` their sizes
//            together), the openings (`count` = dividers + 1, `value` = the even share of the
//            room, each opening's size only when the spacing is even)].
//   fills  — on the two axes of the opening, value = its size there, which is the panel's
//            dim: [lo anchor, hi anchor] for a rect opening and across a repeat's gaps, and
//            the repeat's own terms (above) along them. The axis across the opening is
//            explained only when `across` places it (as `at` or `span`).
// A copy carries its source's explain, naming its own copies of the joints. A block with a box of its
// own is explained under its id, each axis by its box rule (rules/boxRules.ts evaluateBlockBox):
// span, at, or longest (value = the length chosen; terms [to, room_to, clear, the lengths]).
// A `number` term after a linked field that follows a number's negative (`-name`) has the value the
// field took, the negative.
export type ExplainTerm =
  | { kind: 'piece'; axis: 'x' | 'y' | 'z'; at: 'min' | 'max' | 'mid'; value: number }
  | { kind: 'anchor'; board: string; at: 'min' | 'max' | 'mid'; value: number }
  | { kind: 'block'; block: string; axis: 'x' | 'y' | 'z'; at: 'min' | 'max' | 'mid'; value: number } // a block's own box
  | { kind: 'opening'; opening: string; axis: 'x' | 'y' | 'z'; at: 'min' | 'max' | 'mid'; value: number }
  | { kind: 'number'; name: string; value: number }
  | { kind: 'engagement'; joint: string; end: 'lo' | 'hi'; value: number } // a tenon, stub or housing
  | { kind: 'extend'; end: 'lo' | 'hi'; value: number } // a span's run past (or short of, negative) an anchor
  | { kind: 'gap'; count: number; value: number } // a repeat's copies, or its division into gaps
  | { kind: 'expr'; text: string; value: number } // a box's extend, offset, size or clear, in words
  | { kind: 'lengths'; lengths: number[]; room: number; value: number } // a longest box rule's choice
export type AxisExplain = {
  rule: 'at' | 'span' | 'repeat' | 'divide' | 'mirror' | 'fills' | 'longest'
  value: number
  terms: ExplainTerm[]
}
export type Explain = Record<string, Partial<Record<'x' | 'y' | 'z', AxisExplain>>>

// `boxes`: each block's box, by id, in the model's order (a block whose box couldn't be worked out
// has none, nor has a block that waits on a board or block an error stopped). rules/blockBoxes.ts
// blockBoxes gives these to everything outside the evaluator.
export type RuleResult = { model: Model; errors: RuleError[]; explain: Explain; boxes: Record<string, Box3> }

// The evaluation in progress. `model` is the evaluator's own copy; boards are replaced in it
// as they are evaluated, and copies are added to it as they are made.
interface EvalState {
  model: Model
  byId: Map<string, number> // board id → index in model.boards
  failed: Set<string> // boards and blocks an error (or a failed dependency) left as they were
  errors: RuleError[]
  explain: Explain
  boxes: Map<string, Box3> // each block's box, as it is worked out
}

export function evaluateRules(model: Model): RuleResult {
  const stripped: Model = {
    ...model,
    boards: model.boards.filter((b) => b.generated == null),
    joints: model.joints.filter((j) => j.generated == null),
  }
  const linked = applyLinks(stripped) // a fresh copy: the input is never touched
  const st: EvalState = {
    model: linked.model,
    byId: new Map(linked.model.boards.map((b, i) => [b.id, i])),
    failed: new Set(),
    errors: [...linked.errors],
    explain: {},
    boxes: new Map(),
  }
  // A board whose own link failed still holds its old value there: it is evaluated (so its
  // own placement errors show), but nothing that depends on it is.
  const linkFailed = new Set(linked.errors.filter((e) => !e.joints).flatMap((e) => e.boards ?? []))
  // Too many boards: the repeat to blame makes no copies, and what depends on it waits. With no
  // repeat to blame (the piece's own boards are too many), every board still evaluates.
  const limit = boardLimit(st.model)
  if (limit) {
    st.errors.push(limit.error)
    if (limit.board) st.failed.add(limit.board.id)
  }
  // A block whose box is the piece's has it from the start (none with no piece, as before).
  for (const block of st.model.blocks ?? []) {
    if (block.box.kind !== 'piece') continue
    const r = evaluateBlockBox(st.model, block, (id) => userBoard(st, id), boxOf(st))
    if ('box' in r) st.boxes.set(block.id, r.box)
  }
  for (const node of orderNodes(st)) {
    if (node.kind === 'block') {
      evaluateBlock(st, node.block)
      continue
    }
    evaluateBoard(st, node.id)
    if (linkFailed.has(node.id)) st.failed.add(node.id)
  }
  checkGrooves(st)
  checkTenons(st)
  const boxes: Record<string, Box3> = {}
  for (const block of st.model.blocks ?? []) {
    const box = st.boxes.get(block.id)
    if (box) boxes[block.id] = box
  }
  return { model: settleCopies(st.model), errors: st.errors, explain: st.explain, boxes }
}

// ── Order ────────────────────────────────────────────────────────────────────

const anchorsOf = (r: AxisRule | undefined): Anchor[] => (!r ? [] : r.rule === 'at' ? [r.to] : [r.from, r.to])

// The boards and blocks a list of anchored ids reads: each one itself, but an opening the boards
// and blocks that bound it (an opening anchor reads its rectangle, rules/anchors.ts).
function throughOpenings(m: Model, ids: string[], seen = new Set<string>()): string[] {
  return ids.flatMap((id) => {
    if (!id.startsWith('opn_')) return [id]
    if (seen.has(id)) return []
    seen.add(id)
    const o = m.openings.find((x) => x.id === id)
    return o?.kind === 'rect' ? throughOpenings(m, [...o.lo, ...o.hi].map((a) => a.of), seen) : []
  })
}

// The boards and blocks a placement reads: its anchors, a mirror's source and the block it
// mirrors about, and for `fills` the boards around its opening.
function dependencies(m: Model, b: Board): string[] {
  const p = b.place
  if (!p) return []
  let ids: string[] = []
  switch (p.kind) {
    case 'axes':
      ids = AXES.flatMap((k) => anchorsOf(p[k])).map((a) => a.of)
      break
    case 'mirror':
      ids = p.about ? [p.of, p.about] : [p.of]
      break
    case 'fills': {
      const o = m.openings.find((x) => x.id === p.opening)
      if (o) ids = o.kind === 'rect' ? [...o.lo, ...o.hi].map((a) => a.of) : [o.of]
      ids.push(...anchorsOf(p.across).map((a) => a.of))
      break
    }
  }
  return [...new Set(throughOpenings(m, ids).filter((id) => id !== 'piece'))]
}

// What a block's box reads: the boards and blocks its rules name.
const blockDependencies = (m: Model, block: Block): string[] => [
  ...new Set(throughOpenings(m, boxAnchors(block.box).map((a) => a.of)).filter((id) => id !== 'piece')),
]

// A node of the evaluation order: a ruled board, or a block with a box of its own.
type Node = { kind: 'board'; id: string; name: string } | { kind: 'block'; id: string; name: string; block: Block }

// Ruled boards and boxed blocks in dependency order (Tarjan's strongly connected components:
// each component comes out after everything it depends on). A component of more than one node,
// or a node that depends on itself, is a cycle: refused, and its boards and blocks are left as
// they were.
function orderNodes(st: EvalState): Node[] {
  const nodes: Node[] = [
    ...st.model.boards.filter((b) => b.place).map((b): Node => ({ kind: 'board', id: b.id, name: b.name })),
    ...(st.model.blocks ?? [])
      .filter((b) => b.box.kind === 'axes')
      .map((b): Node => ({ kind: 'block', id: b.id, name: b.name, block: b })),
  ]
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const reads = (n: Node): string[] =>
    n.kind === 'block' ? blockDependencies(st.model, n.block) : dependencies(st.model, boardById(st, n.id)!)
  const deps = new Map(nodes.map((n) => [n.id, reads(n).filter((d) => byId.has(d))]))
  const order: Node[] = []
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
    for (const w of deps.get(v) ?? []) {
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
      const members = nodes.filter((n) => component.has(n.id))
      for (const n of members) st.failed.add(n.id)
      st.errors.push(cycleError(members))
    } else {
      order.push(byId.get(v)!)
    }
  }

  for (const n of nodes) if (!index.has(n.id)) visit(n.id)
  return order
}

// ── Per block ────────────────────────────────────────────────────────────────

// A block's box, once every board and block it is measured from is (rules/boxRules.ts).
function evaluateBlock(st: EvalState, block: Block): void {
  if (st.failed.has(block.id)) return
  if (blockDependencies(st.model, block).some((d) => st.failed.has(d))) {
    st.failed.add(block.id) // the error that stopped its dependency already explains it
    return
  }
  const r = evaluateBlockBox(st.model, block, (id) => userBoard(st, id), boxOf(st))
  if ('errors' in r) {
    for (const e of r.errors) pushError(st, e)
    st.failed.add(block.id)
    return
  }
  st.boxes.set(block.id, r.box)
  st.explain[block.id] = r.explain
}

const boxOf =
  (st: EvalState): BoxOf =>
  (id) =>
    st.boxes.get(id)

// ── Per board ────────────────────────────────────────────────────────────────

function evaluateBoard(st: EvalState, id: string): void {
  const board = boardById(st, id)
  if (!board?.place || st.failed.has(id)) return
  if (dependencies(st.model, board).some((d) => st.failed.has(d))) {
    st.failed.add(id) // the error that stopped its dependency already explains it
    return
  }
  const place = board.place
  let errors: RuleError[] = []
  switch (place.kind) {
    case 'axes':
      errors = evaluateAxes(st, board, place)
      break
    case 'mirror':
      errors = evaluateMirror(st, board, place)
      break
    case 'fills':
      errors = evaluateFills(st, board, place)
      break
  }
  if (errors.length > 0) {
    // one error per cause: a board placed against a missing piece on three axes is told once
    const seen = new Set<string>()
    for (const e of errors.filter((x) => !seen.has(x.msg) && seen.add(x.msg))) pushError(st, e)
    st.failed.add(id)
  }
}

// The parts of one split share the room, their size and their count, so each of them comes to the
// same refusal: it is told once, naming every part it stopped.
const SHARED_CAUSE: RuleErrorCode[] = ['RULE_DIVIDE_TOO_SHORT']

function pushError(st: EvalState, e: RuleError): void {
  const told = SHARED_CAUSE.includes(e.code) ? st.errors.find((x) => x.code === e.code && x.msg === e.msg) : undefined
  if (!told) {
    st.errors.push(e)
    return
  }
  told.boards = [...new Set([...(told.boards ?? []), ...(e.boards ?? [])])]
}

const isError = <T extends object>(r: T | RuleError): r is RuleError => 'code' in r

// The world coordinate an anchor names on axis `i` (rules/anchors.ts): the piece's outside
// box, an already worked out block's box, an opening's rectangle, or an already evaluated board's
// extent. Copies are not anchors.
function resolveAnchor(st: EvalState, board: Board, anchor: Anchor, i: Axis): Located | RuleError {
  const r = locateAnchor(st.model, (id) => userBoard(st, id), anchor, i, boxOf(st))
  if (!isMiss(r)) return r
  switch (r.miss) {
    case 'no_piece':
      return {
        code: 'RULE_NO_PIECE',
        boards: [board.id],
        msg: `${board.name} is placed against the piece's outside box, but the piece has no size yet. Set the piece's size first.`,
      }
    case 'unknown':
      return unknownAnchor(board, r.id)
    case 'off_square':
      return anchorNotAligned(board, r.other)
    case 'off_plane':
      return { code: 'RULE_UNKNOWN_ANCHOR', boards: [board.id], msg: offPlaneWords(st.model, board.name, i, r.opening) }
  }
}

// An `at` rule: the board keeps its size on the axis, and its `mine` edge goes to the anchor
// plus the offset. `offsetPath` is where a linked offset would be (for the explain).
function placeAt(
  st: EvalState,
  board: Board,
  rule: Extract<AxisRule, { rule: 'at' }>,
  i: Axis,
  size: number,
  offsetPath: string,
): { pos: number; explain: AxisExplain } | RuleError {
  const a = resolveAnchor(st, board, rule.to, i)
  if (isError(a)) return a
  const edge = a.value + (rule.offset ?? 0)
  const pos = rule.mine === 'min' ? edge + size / 2 : rule.mine === 'max' ? edge - size / 2 : edge
  const terms: ExplainTerm[] = [a.term]
  const n = linkedNumber(st.model, board.links, offsetPath, scopeOfBoard(st.model, board.id))
  if (n) terms.push({ kind: 'number', name: n.name, value: n.value })
  return { pos, explain: { rule: 'at', value: edge, terms } }
}

type SpanAxis = { i: Axis; key: AxisKey; dim: 'l' | 'w' | 't'; lo: Located; hi: Located; extend: [number, number] }
type RepeatAxis = { i: Axis; key: AxisKey; dim: 'l' | 'w' | 't'; count: number; from: Located; to: Located }
type DivideAxis = { i: Axis; key: AxisKey; dim: 'l' | 'w' | 't'; rule: DivideRule; from: Located; to: Located }

function evaluateAxes(st: EvalState, board: Board, place: Extract<Placement, { kind: 'axes' }>): RuleError[] {
  if (!isAxisAligned(board)) return [notAligned(board)]
  const axes = repeatAxes(board)
  if (axes && isRepeatProblem(axes)) return [repeatNeedsSpan(board, axes)]
  const dims = { ...board.dims }
  const pos: [number, number, number] = [...board.transform.pos]
  const explain: Partial<Record<AxisKey, AxisExplain>> = {}
  const errors: RuleError[] = []
  const spans: SpanAxis[] = []
  const divides: DivideAxis[] = []
  let repeat: RepeatAxis | null = null

  for (const i of [0, 1, 2] as const) {
    const key = AXES[i]
    const rule = place[key]
    const dim = DIM_KEYS[localAxisAlong(board, i)]
    if (rule.rule === 'at') {
      const r = placeAt(st, board, rule, i, dims[dim], `place.${key}.offset`)
      if (isError(r)) {
        errors.push(r)
        continue
      }
      pos[i] = r.pos
      explain[key] = r.explain
    } else {
      const lo = resolveAnchor(st, board, rule.from, i)
      const hi = resolveAnchor(st, board, rule.to, i)
      if (isError(lo)) errors.push(lo)
      if (isError(hi)) errors.push(hi)
      if (isError(lo) || isError(hi)) continue
      if (rule.rule === 'span') spans.push({ i, key, dim, lo, hi, extend: rule.extend ?? [0, 0] })
      else if (rule.rule === 'divide') divides.push({ i, key, dim, rule, from: lo, to: hi })
      else repeat = { i, key, dim, count: rule.count, from: lo, to: hi }
    }
  }
  if (errors.length > 0) return errors

  // The anchors as given, never sorted: a `to` below its `from` is a span with no room.
  for (const s of spans) {
    if (s.hi.value - s.lo.value <= ROOM_EPS) errors.push(spanTooShort(board, s))
  }
  // A repeat stands as copy 0, nearest `from` (rules/repeat.ts). A count the schema would
  // refuse can still come from a hand-built document.
  let layout: RepeatLayout | null = null
  if (repeat) {
    if (!Number.isInteger(repeat.count) || repeat.count < 1) {
      errors.push(badCount(board, repeat.count))
    } else {
      layout = repeatLayout(repeat.from.value, repeat.to.value, repeat.count, dims[repeat.dim])
      if (layout.gap <= ROOM_EPS) errors.push(repeatTooShort(st.model, board, repeat.i, repeat.from, repeat.to, layout))
    }
  }
  // A divide stands as one part of its split (rules/divide.ts), with the board's own size.
  const parts: { d: DivideAxis; size: number; lay: DivideLayout }[] = []
  for (const d of divides) {
    const notAPart = divideNotAPart(board, d.rule)
    if (notAPart) {
      errors.push(notAPart)
      continue
    }
    const size = dims[d.dim]
    const lay = divideLayout(d.from.value, d.to.value, d.rule.count, size, d.rule.spacing)
    if (isDivideProblem(lay)) errors.push(divideRefusal(board, d.key, d.rule, d.from, d.to, size, lay))
    else parts.push({ d, size, lay })
  }
  if (errors.length > 0) return errors
  if (repeat && layout) {
    pos[repeat.i] = layout.lo[0] + layout.size / 2
    explain[repeat.key] = { rule: 'repeat', value: layout.gap, terms: repeatTerms(repeat.from, repeat.to, layout) }
  }
  for (const { d, size, lay } of parts) {
    const lo = lay.lo[d.rule.index]
    pos[d.i] = lo + size / 2
    explain[d.key] = { rule: 'divide', value: lo, terms: divideTerms(d.from, d.to, d.rule.count, size) }
  }

  // The joints are found from where the board will be: a provisional box between the
  // anchors (no hidden lengths yet), so a stub finds the groove that faces it.
  for (const s of spans) {
    dims[s.dim] = s.hi.value - s.lo.value
    pos[s.i] = (s.lo.value + s.hi.value) / 2
  }
  const provisional: Board = { ...board, dims: { ...dims }, transform: { pos: [...pos], rot: board.transform.rot } }
  for (const s of spans) {
    const terms: ExplainTerm[] = [s.lo.term, s.hi.term]
    let lo = s.lo.value - s.extend[0]
    let hi = s.hi.value + s.extend[1]
    for (const end of ['lo', 'hi'] as const) {
      const anchorBoard = s[end].board
      if (!anchorBoard) continue
      const e = engagementAt(st.model, provisional, anchorBoard, s.i)
      if ('code' in e) {
        errors.push(e)
        continue
      }
      if (end === 'lo') lo -= e.value
      else hi += e.value
      if (e.joint) terms.push({ kind: 'engagement', joint: e.joint, end, value: e.value })
      if (e.number) terms.push({ kind: 'number', name: e.number.name, value: e.number.value })
    }
    terms.push(...extendTerms(st.model, board, `place.${s.key}.extend`, s.extend))
    // a board that stops short of its anchors can stop short of having any length
    if (hi - lo <= ROOM_EPS) {
      errors.push(spanShortened(board, s))
      continue
    }
    dims[s.dim] = hi - lo
    pos[s.i] = (lo + hi) / 2
    explain[s.key] = { rule: 'span', value: hi - lo, terms }
  }
  if (errors.length > 0) return errors

  const evaluated: Board = { ...board, dims, transform: { pos, rot: board.transform.rot } }
  replaceBoard(st, evaluated)
  st.explain[board.id] = explain
  if (repeat && layout) makeCopies(st, evaluated, repeat.i, layout)
  return []
}

// Copies 1..count−1 of a repeated board: the evaluated source moved along the repeat, id
// `<sourceId>__<k>`, name "<source name> <k+1>"; each joint on the source is copied onto it
// (id `<jointId>__<k>`), and so is the source's explain.
function makeCopies(st: EvalState, src: Board, i: Axis, lay: RepeatLayout): void {
  const joints = st.model.joints.filter((j) => j.generated == null && (j.a === src.id || j.b === src.id))
  for (let k = 1; k < lay.count; k++) {
    const id = `${src.id}__${k}`
    const pos: [number, number, number] = [...src.transform.pos]
    pos[i] = lay.lo[k] + lay.size / 2
    addBoard(st, {
      ...clone(src),
      id,
      name: `${src.name} ${k + 1}`,
      generated: { from: src.id, index: k },
      transform: { pos, rot: [...src.transform.rot] },
    })
    const jointIds = new Map<string, string>()
    for (const j of joints) {
      jointIds.set(j.id, `${j.id}__${k}`)
      st.model.joints.push({
        ...clone(j),
        id: `${j.id}__${k}`,
        a: j.a === src.id ? id : j.a,
        b: j.b === src.id ? id : j.b,
        generated: { from: j.id, index: k },
      })
    }
    const explain = clone(st.explain[src.id] ?? {})
    for (const axis of Object.values(explain)) {
      for (const t of axis?.terms ?? []) if (t.kind === 'engagement') t.joint = jointIds.get(t.joint) ?? t.joint
    }
    st.explain[id] = explain
  }
}

// ── Fills ────────────────────────────────────────────────────────────────────

// A panel that fills an opening (rules/openings.ts): its size on the opening's two axes is the
// opening's (panel_fit reads dims as the opening; the cut list adds the groove depths), mapped
// to its own dims through its rotation, and its centre is the opening's. The board fills
// opening 0; a copy `<panelId>__<k>` fills each further one. Across the opening it sits where
// `across` puts it, or on the frame's groove: centred when it is no thicker than the groove,
// otherwise its back face on the groove's back wall and its front edges rabbeted down to the
// groove's width (the cut list's note), refused if it would then stand proud of the frame.
function evaluateFills(st: EvalState, board: Board, place: Extract<Placement, { kind: 'fills' }>): RuleError[] {
  const opening = st.model.openings.find((o) => o.id === place.opening)
  if (board.kind !== 'panel' || !board.panel_fit) return [fillNeedsPanelFit(board, opening?.name ?? place.opening)]
  if (!isAxisAligned(board)) return [notAligned(board)]
  if (!opening) {
    return [
      {
        code: 'RULE_UNKNOWN_ANCHOR',
        boards: [board.id],
        msg: `${board.name} fills ${place.opening}, which isn't an opening in this piece. Set it to fill an opening that exists, or set it free.`,
      },
    ]
  }
  const resolved = openingDetails(st.model, opening, boxOf(st))
  if (resolved.errors.length > 0) {
    return resolved.errors.map((e) => ({
      ...e,
      boards: [board.id, ...(e.boards ?? []).filter((id) => id !== board.id)],
      msg: `${board.name} can't fill its opening. ${e.msg}`,
    }))
  }
  const details = resolved.openings
  if (details.length === 0) return []
  const [u, v] = details[0].axes
  const n = (3 - u - v) as Axis
  // Its faces look out of the opening: the cut list reads l and w as the opening, t as the
  // panel's thickness (a quarter turn about the opening's normal is fine).
  if (localAxisAlong(board, n) !== 2) return [panelOnEdge(board, n)]
  const dimN = DIM_KEYS[2]

  let across: { pos: number; size: number; explain?: AxisExplain }
  if (place.across) {
    const r = placeAcross(st, board, place.across, n, board.dims[dimN])
    if ('errors' in r) return r.errors
    across = r
  } else {
    const r = onGroove(board, details[0], board.dims[dimN])
    if ('code' in r) return [r]
    across = r
  }

  details.forEach((d, k) => {
    const dims = { ...board.dims }
    dims[DIM_KEYS[localAxisAlong(board, u)]] = d.size[0]
    dims[DIM_KEYS[localAxisAlong(board, v)]] = d.size[1]
    dims[dimN] = across.size
    const pos: [number, number, number] = [0, 0, 0]
    pos[u] = (d.min[0] + d.max[0]) / 2
    pos[v] = (d.min[1] + d.max[1]) / 2
    pos[n] = across.pos
    const explain: Partial<Record<AxisKey, AxisExplain>> = { [AXES[u]]: d.explain[0], [AXES[v]]: d.explain[1] }
    if (across.explain) explain[AXES[n]] = clone(across.explain)
    const panel: Board = { ...board, dims, transform: { pos, rot: board.transform.rot } }
    if (k === 0) {
      replaceBoard(st, panel)
      st.explain[board.id] = explain
    } else {
      const id = `${board.id}__${k}`
      addBoard(st, {
        ...clone(panel),
        id,
        name: `${board.name} ${k + 1}`,
        generated: { from: board.id, index: k },
      })
      st.explain[id] = explain
    }
  })
  return []
}

// The axis across the opening, placed by the panel's `across` rule: `at` keeps the panel's
// thickness, `span` sets it (running past its anchors by its `extend`); a repeat or a divide across
// an opening makes no sense.
function placeAcross(
  st: EvalState,
  board: Board,
  rule: AxisRule,
  n: Axis,
  size: number,
): { pos: number; size: number; explain: AxisExplain } | { errors: RuleError[] } {
  if (rule.rule === 'at') {
    const r = placeAt(st, board, rule, n, size, 'place.across.offset')
    return isError(r) ? { errors: [r] } : { pos: r.pos, size, explain: r.explain }
  }
  if (rule.rule === 'repeat' || rule.rule === 'divide') {
    return {
      errors: [
        {
          code: 'RULE_REPEAT_NEEDS_SPAN',
          boards: [board.id],
          msg:
            `${board.name} fills an opening, so it can't ${rule.rule === 'repeat' ? 'repeat' : 'be one of several parts'} ` +
            `across it. Set where it sits across the opening to at or span, or leave that out so ` +
            `${board.name} sits on the frame's groove.`,
        },
      ],
    }
  }
  const lo = resolveAnchor(st, board, rule.from, n)
  const hi = resolveAnchor(st, board, rule.to, n)
  const errors = [lo, hi].filter(isError)
  if (isError(lo) || isError(hi)) return { errors }
  const key = AXES[n]
  const extend = rule.extend ?? [0, 0]
  const s: SpanAxis = { i: n, key, dim: DIM_KEYS[localAxisAlong(board, n)], lo, hi, extend }
  if (hi.value - lo.value <= ROOM_EPS) return { errors: [spanTooShort(board, s)] }
  const from = lo.value - extend[0]
  const to = hi.value + extend[1]
  if (to - from <= ROOM_EPS) return { errors: [spanShortened(board, s)] }
  return {
    pos: (from + to) / 2,
    size: to - from,
    explain: { rule: 'span', value: to - from, terms: [lo.term, hi.term, ...extendTerms(st.model, board, 'place.across.extend', extend)] },
  }
}

// The explain terms of a span's extend: one for each end that runs past or short of its anchor,
// with the number it follows right after it when it is linked (`path` is the placement's path
// to the extend, `.0` and `.1` the ends).
function extendTerms(model: Model, board: Board, path: string, extend: [number, number]): ExplainTerm[] {
  const terms: ExplainTerm[] = []
  ;(['lo', 'hi'] as const).forEach((end, k) => {
    if (extend[k] === 0) return
    terms.push({ kind: 'extend', end, value: extend[k] })
    const n = linkedNumber(model, board.links, `${path}.${k}`, scopeOfBoard(model, board.id))
    if (n) terms.push({ kind: 'number', name: n.name, value: n.value })
  })
  return terms
}

// On the frame's groove (rules/openings.ts grooveSeat).
function onGroove(board: Board, detail: OpeningDetail, thick: number): { pos: number; size: number } | RuleError {
  const seat = grooveSeat(detail)
  if (!seat) return noGroove(board, detail)
  const [back, front] = seat.band
  if (thick <= front - back + ROOM_EPS) return { pos: (back + front) / 2, size: thick }
  if (back + thick > seat.front + ROOM_EPS) return panelProud(board, seat, thick)
  return { pos: back + thick / 2, size: thick }
}

// The fields a mirror takes from its source (evaluateMirror below, which also takes its
// rotation and places it); validateOps refuses an edit to any of them on a mirror.
export const MIRROR_FIELDS = [
  'dims', 'species', 'kind', 'grain', 'sawn', 'edge_grooves', 'edge_profiles', 'panel_fit', 'glue_up', 'shape_note',
] as const

// A copy of the source reflected across the mid plane on `axis` of the piece, or of the block it
// mirrors about (a board's pos is its centre, so pos' = min + max − pos), keeping the source's
// rotation; the feature sides along that axis swap.
function evaluateMirror(st: EvalState, board: Board, place: Extract<Placement, { kind: 'mirror' }>): RuleError[] {
  const i = AXES.indexOf(place.axis) as Axis
  const about = place.about ? mirrorBounds(st, board, place.about, i) : pieceBounds(st, board, i)
  if (isError(about)) return [about]
  const src = boardById(st, place.of)
  if (!src) return [unknownAnchor(board, place.of, 'mirror')]
  if (!isAxisAligned(src)) return [anchorNotAligned(board, src)]
  const local = localAxisAlong(src, i)
  const pos: [number, number, number] = [...src.transform.pos]
  pos[i] = about.max - src.transform.pos[i] + about.min
  const copy = <T>(v: T): T => (v === undefined ? v : JSON.parse(JSON.stringify(v)))
  replaceBoard(st, {
    ...board,
    dims: { ...src.dims },
    species: src.species,
    kind: src.kind,
    grain: src.grain,
    sawn: src.sawn,
    edge_grooves: (src.edge_grooves ?? []).map((g) => mirrorGroove(copy(g), local)),
    edge_profiles: (src.edge_profiles ?? []).map((p) => mirrorProfile(copy(p), local)),
    panel_fit: copy(src.panel_fit),
    glue_up: copy(src.glue_up),
    shape_note: src.shape_note,
    transform: { pos, rot: [...src.transform.rot] },
  })
  st.explain[board.id] = {
    [place.axis]: {
      rule: 'mirror',
      value: pos[i],
      terms: [{ kind: 'anchor', board: src.id, at: 'mid', value: src.transform.pos[i] }, ...about.terms],
    },
  }
  return []
}

// The span a mirror reflects across: the piece's (no terms, as before), or a block's box.
type MirrorBounds = { min: number; max: number; terms: ExplainTerm[] }

function pieceBounds(st: EvalState, board: Board, i: Axis): MirrorBounds | RuleError {
  const piece = st.model.piece
  if (!piece) {
    return {
      code: 'RULE_NO_PIECE',
      boards: [board.id],
      msg: `${board.name} is mirrored across the middle of the piece, but the piece has no size yet. Set the piece's size first.`,
    }
  }
  return { min: 0, max: piece.size[i], terms: [] }
}

function mirrorBounds(st: EvalState, board: Board, about: string, i: Axis): MirrorBounds | RuleError {
  if (!(st.model.blocks ?? []).some((b) => b.id === about)) {
    return {
      code: 'RULE_UNKNOWN_ANCHOR',
      boards: [board.id],
      msg: `${board.name} is mirrored about ${about}, which isn't a block in this piece. Set it to mirror about a block that exists, or about the piece.`,
    }
  }
  const lo = resolveAnchor(st, board, { of: about, at: 'min' }, i)
  if (isError(lo)) return lo
  const hi = resolveAnchor(st, board, { of: about, at: 'max' }, i)
  if (isError(hi)) return hi
  return { min: lo.value, max: hi.value, terms: [lo.term, hi.term] }
}

const SWAP: Record<string, string> = { left: 'right', right: 'left', top: 'bottom', bottom: 'top', front: 'back', back: 'front' }
const ALONG_X = (edge: string) => edge === 'left' || edge === 'right' // an end edge (normal ±x)

// Reflecting along local x swaps the end edges and the run ends of a groove along x; along
// y, the long edges and the run ends of a groove along y; along z, the groove's offset.
function mirrorGroove(g: EdgeGroove, local: Axis): EdgeGroove {
  if (local === 2) return { ...g, offset: g.offset === 0 ? 0 : -g.offset }
  const crossesAxis = local === 0 ? ALONG_X(g.edge) : !ALONG_X(g.edge)
  if (crossesAxis) return { ...g, edge: SWAP[g.edge] as EdgeGroove['edge'] }
  return { ...g, stop_near: g.stop_far, stop_far: g.stop_near }
}

function mirrorProfile(p: EdgeProfile, local: Axis): EdgeProfile {
  if (local === 2) return { ...p, face: SWAP[p.face] as EdgeProfile['face'] }
  const crossesAxis = local === 0 ? ALONG_X(p.edge) : !ALONG_X(p.edge)
  return crossesAxis ? { ...p, edge: SWAP[p.edge] as EdgeProfile['edge'] } : p
}

// ── Grooves ──────────────────────────────────────────────────────────────────

// A groove as deep as the board is wide (top/bottom edges) or long (left/right) would cut it
// in two. A mirror's grooves are its source's, and a copy's are too, so only the source is
// checked.
function checkGrooves(st: EvalState): void {
  for (const b of st.model.boards) {
    if (!b.place || b.generated) continue
    if (b.place.kind === 'mirror' && boardById(st, b.place.of)?.place) continue
    for (const g of b.edge_grooves ?? []) {
      const across = !ALONG_X(g.edge)
      const into = across ? b.dims.w : b.dims.l
      if (g.depth < into - ROOM_EPS) continue
      const fits = Math.floor((into - ROOM_EPS) * 32) / 32
      st.errors.push({
        code: 'RULE_GROOVE_TOO_DEEP',
        boards: [b.id],
        msg:
          `The ${fmtInches(g.depth)} groove on ${b.name}'s ${g.edge} edge is as deep as the board is ` +
          `${across ? 'wide' : 'long'} (${fmtInches(into)}), so it would cut it in two. ` +
          (fits > 0 ? `Make the groove ${fmtInches(fits)} deep or less.` : `Make the groove shallower than ${fmtInches(into)}.`),
      })
    }
  }
}

// ── Tenons ───────────────────────────────────────────────────────────────────

// Two blind tenons whose mortises would meet inside one part (rules/tenons.ts), on the evaluated
// boards. A part an error left as it was stands where it was, not where its rules put it, so
// nothing is said about its tenons.
function checkTenons(st: EvalState): void {
  for (const e of tenonsMeet(st.model)) {
    if (!(e.boards ?? []).some((id) => st.failed.has(id))) st.errors.push(e)
  }
}

// ── Errors ───────────────────────────────────────────────────────────────────

function spanTooShort(board: Board, s: SpanAxis): RuleError {
  const anchors = boardsOf([s.lo, s.hi])
  // each part in its own words (its width, say); the piece in the world's (taller)
  const larger = SIZE_WORDS[s.key][1]
  const fix =
    anchors.length > 0 ? `Make ${shrinkParts(anchors, s.i)}, or make the piece ${larger}.` : `Make the piece ${larger}.`
  return {
    code: 'RULE_SPAN_TOO_SHORT',
    boards: [board.id, ...anchors.map((b) => b.id)],
    msg: `${board.name} has no room between ${describeBound(s.lo, s.key)} and ${describeBound(s.hi, s.key)}. ${fix}`,
  }
}

// A span whose extend stops it short of its anchors by more than it spans (and its tenons add).
function spanShortened(board: Board, s: SpanAxis): RuleError {
  const short = [
    s.extend[0] < 0 && `${fmtInches(-s.extend[0])} short of ${describeBound(s.lo, s.key)}`,
    s.extend[1] < 0 && `${fmtInches(-s.extend[1])} short of ${describeBound(s.hi, s.key)}`,
  ].filter((w): w is string => typeof w === 'string')
  return {
    code: 'RULE_SPAN_TOO_SHORT',
    boards: [board.id, ...boardsOf([s.lo, s.hi]).map((b) => b.id)],
    msg:
      `${board.name} would have no length left: it runs ${listNames(short)}, which leaves nothing of its span. ` +
      `Make it run less short of them, or make the parts it spans between further apart.`,
  }
}

const fillNeedsPanelFit = (board: Board, opening: string): RuleError => ({
  code: 'RULE_FILL_NEEDS_PANEL_FIT',
  boards: [board.id],
  msg:
    `${board.name} fills the opening “${opening}”, but only a panel with a panel fit can: it sits in the ` +
    `frame's groove, and the cut list sizes it from the opening. Make ${board.name} a panel and set its ` +
    `panel fit (the groove's depth), or set it free.`,
})

function panelOnEdge(board: Board, n: Axis): RuleError {
  const thickAlong = ([0, 1, 2] as const).find((i) => localAxisAlong(board, i) === 2) ?? n
  return {
    code: 'RULE_NOT_AXIS_ALIGNED',
    boards: [board.id],
    msg:
      `${board.name} is turned on its edge in its opening: its thickness runs along ${AXES[thickAlong]}, ` +
      `not out of the opening along ${AXES[n]}. Set its rotation so its faces look out of the opening ` +
      `(quarter turns about ${AXES[n]} only), or set it free.`,
  }
}

function noGroove(board: Board, detail: OpeningDetail): RuleError {
  const around = [...new Map(detail.around.map((s) => [s.board.id, s.board])).values()]
  return {
    code: 'RULE_FILL_NO_GROOVE',
    boards: [board.id, ...around.map((b) => b.id)],
    msg:
      around.length > 0
        ? `${board.name} sits in a groove, but none of the parts around its opening ` +
          `(${listNames(around.map((b) => b.name))}) has a groove facing it. Add a groove on their inner ` +
          `edges, or set where ${board.name} sits across the opening.`
        : `${board.name} sits in a groove, but its opening is bounded only by the piece's outside box, so ` +
          `there is no groove for it. Set where ${board.name} sits across the opening, or bound the opening by parts.`,
  }
}

// The brief's words, with the parts named: "A 1 1/4″ panel would stand 1/8″ proud of the
// door's front. Make the panel 1 1/8″ or thinner, or move the groove back."
function panelProud(board: Board, seat: GrooveSeat, thick: number): RuleError {
  const back = seat.band[0]
  const proud = Math.ceil((back + thick - seat.front) * 32 - 1e-9) / 32
  const fits = Math.floor((seat.front - back) * 32 + 1e-9) / 32
  return {
    code: 'RULE_PANEL_PROUD',
    boards: [board.id, seat.board.id],
    msg:
      `A ${fmtInches(thick)} panel would stand ${fmtInches(proud)} proud of the door's front ` +
      `(${board.name}, in the groove in ${seat.board.name}). Make the panel ${fmtInches(fits)} or thinner, ` +
      `or move the groove back.`,
  }
}

// Boards and blocks placed against each other in a circle, each named; a block by its name, its id
// in `blocks`.
function cycleError(members: Node[]): RuleError {
  const names = members.map((n) => n.name)
  const blocks = members.filter((n) => n.kind === 'block').map((n) => n.id)
  const alone =
    members[0].kind === 'block'
      ? `${names[0]}'s box is set against itself. Set it against the piece, a part or another block.`
      : `${names[0]} is placed against itself. Set its placement against the piece or another part.`
  return {
    code: 'RULE_CYCLE',
    boards: members.filter((n) => n.kind === 'board').map((n) => n.id),
    ...(blocks.length > 0 ? { blocks } : {}),
    msg:
      members.length === 1
        ? alone
        : `${listNames(names)} are placed against each other in a circle, so none of them can be worked ` +
          `out first. Set one of them free, or place it against the piece or another part.`,
  }
}

const unknownAnchor = (board: Board, id: string, how: 'anchor' | 'mirror' = 'anchor'): RuleError => ({
  code: 'RULE_UNKNOWN_ANCHOR',
  boards: [board.id],
  msg:
    how === 'mirror'
      ? `${board.name} mirrors ${id}, which isn't in this piece. Set it to mirror a part that exists, or set it free.`
      : `${board.name} is placed against ${id}, which isn't in this piece. Set its placement against a part that exists, or set it free.`,
})

const notAligned = (board: Board): RuleError => ({
  code: 'RULE_NOT_AXIS_ALIGNED',
  boards: [board.id],
  msg:
    `${board.name} is turned off square (rotation ${board.transform.rot.join(', ')}°), and a placed part ` +
    `must be square to the piece. Set its rotation to multiples of 90°, or set it free.`,
})

const anchorNotAligned = (board: Board, other: Board): RuleError => ({
  code: 'RULE_NOT_AXIS_ALIGNED',
  boards: [board.id, other.id],
  msg:
    `${board.name} is placed against ${other.name}, which is turned off square. Make ${other.name} square ` +
    `to the piece (rotation in multiples of 90°), or place ${board.name} against another part.`,
})

// ── State helpers ────────────────────────────────────────────────────────────

const boardById = (st: EvalState, id: string): Board | undefined => {
  const i = st.byId.get(id)
  return i === undefined ? undefined : st.model.boards[i]
}

// A board an anchor may name: not a copy.
const userBoard = (st: EvalState, id: string): Board | undefined => {
  const b = boardById(st, id)
  return b?.generated ? undefined : b
}

const replaceBoard = (st: EvalState, board: Board): void => {
  st.model.boards[st.byId.get(board.id)!] = board
}

const addBoard = (st: EvalState, board: Board): void => {
  st.byId.set(board.id, st.model.boards.length)
  st.model.boards.push(board)
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

// Each copy right after its source, in index order, so the order never depends on the
// evaluation order and evaluating again gives the same model.
function settleCopies(m: Model): Model {
  const after = <T extends { id: string; generated: { from: string; index: number } | null }>(items: T[]): T[] => {
    const copies = new Map<string, T[]>()
    for (const x of items) {
      if (!x.generated) continue
      const list = copies.get(x.generated.from) ?? []
      list.push(x)
      copies.set(x.generated.from, list)
    }
    const out: T[] = []
    for (const x of items) {
      if (x.generated) continue
      out.push(x, ...(copies.get(x.id) ?? []).sort((p, q) => p.generated!.index - q.generated!.index))
    }
    return out
  }
  return { ...m, boards: after(m.boards), joints: after(m.joints) }
}
