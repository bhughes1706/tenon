// The rules evaluator (designer part A). A pure function from a model to a model: it applies
// the named-number links, then rewrites each ruled board's size and position from its
// placement, in dependency order, so everything downstream keeps reading plain boards.
//
//   1. Strip the generated boards and joints (repeats make them again, Task 6).
//   2. applyLinks.
//   3. Order the ruled boards by what they depend on; a cycle is refused, naming every board
//      in it.
//   4. Evaluate each ruled board against the already-evaluated state:
//        axes   — `at` places an edge, `span` sizes and places with the joints' hidden
//                 lengths (rules/hidden.ts); `repeat` is Task 6;
//        mirror — a reflected copy of another board;
//        fills  — Task 6.
//   5. Refuse grooves as deep as the board they're cut into.
//
// A board an error stops is left as it was (never a NaN or a non-positive size), its
// dependents are left too, and independent boards still evaluate; every error is returned.
// Rotations are never changed (a mirror takes its source's). Joints are never added,
// removed or reordered.

import type { Model } from '../model.js'
import type { Board, EdgeGroove, EdgeProfile } from '../board.js'
import { isAxisAligned, alignedExtent, localAxisAlong } from '../geometry/aabb.js'
import { fmtInches } from '../cutlist/format.js'
import type { Anchor, AxisRule, Placement } from './schema.js'
import { applyLinks, linkedNumber } from './links.js'
import { engagementAt } from './hidden.js'

export type RuleErrorCode =
  | 'RULE_NO_PIECE' | 'RULE_UNKNOWN_NUMBER' | 'RULE_BAD_LINK' | 'RULE_UNKNOWN_ANCHOR'
  | 'RULE_NOT_AXIS_ALIGNED' | 'RULE_CYCLE' | 'RULE_SPAN_TOO_SHORT' | 'RULE_TENON_DEPTH_MISSING'
  | 'RULE_TENON_TOO_LONG' | 'RULE_GROOVE_TOO_DEEP'
  | 'RULE_SPAN_JOINT_UNSUPPORTED' | 'RULE_STUB_NO_GROOVE' | 'RULE_REPEAT_NEEDS_SPAN' | 'RULE_OPENING_EMPTY'
  | 'RULE_FILL_NEEDS_PANEL_FIT' | 'RULE_PANEL_PROUD' | 'RULE_BAD_COUNT' | 'RULE_TOO_MANY_BOARDS'

// Each error names the parts (by name in `msg`, by id in `boards`/`joints`) and says what to
// change (spec §11.4).
export type RuleError = { code: RuleErrorCode; msg: string; boards?: string[]; joints?: string[] }

// Why a size follows: the terms the evaluator used for each driven axis of a board.
//   at     — value = the coordinate of the board's `mine` edge = the anchor + its offset; a
//            `number` term is the offset when it is linked.
//   span   — value = the board's size on the axis = (second anchor − first anchor) + each
//            `engagement`; a `number` term right after an engagement is the number that
//            engagement follows (tenon length, groove depth), not another summand.
//   mirror — value = the reflected centre (piece size − the source's centre); the term is the
//            source's centre.
export type ExplainTerm =
  | { kind: 'piece'; axis: 'x' | 'y' | 'z'; at: 'min' | 'max' | 'mid'; value: number }
  | { kind: 'anchor'; board: string; at: 'min' | 'max' | 'mid'; value: number }
  | { kind: 'number'; name: string; value: number }
  | { kind: 'engagement'; joint: string; end: 'lo' | 'hi'; value: number } // a tenon, stub or housing
  | { kind: 'gap'; count: number; value: number } // repeats and fills (Task 6)
export type AxisExplain = { rule: 'at' | 'span' | 'repeat' | 'mirror' | 'fills'; value: number; terms: ExplainTerm[] }
export type Explain = Record<string, Partial<Record<'x' | 'y' | 'z', AxisExplain>>>

export type RuleResult = { model: Model; errors: RuleError[]; explain: Explain }

type Axis = 0 | 1 | 2
type AxisKey = 'x' | 'y' | 'z'
const AXES: readonly AxisKey[] = ['x', 'y', 'z']
const DIM_KEYS = ['l', 'w', 't'] as const

const ROOM_EPS = 1e-9 // in — a span this short or shorter has no room

// The evaluation in progress. `model` is the evaluator's own copy; boards are replaced in it
// as they are evaluated.
interface EvalState {
  model: Model
  byId: Map<string, number> // board id → index in model.boards
  failed: Set<string> // boards an error (or a failed dependency) left as they were
  errors: RuleError[]
  explain: Explain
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
  }
  // A board whose own link failed still holds its old value there: it is evaluated (so its
  // own placement errors show), but nothing that depends on it is.
  const linkFailed = new Set(linked.errors.filter((e) => !e.joints).flatMap((e) => e.boards ?? []))
  for (const id of orderRuledBoards(st)) {
    evaluateBoard(st, id)
    if (linkFailed.has(id)) st.failed.add(id)
  }
  checkGrooves(st)
  return { model: st.model, errors: st.errors, explain: st.explain }
}

// ── Order ────────────────────────────────────────────────────────────────────

const anchorsOf = (r: AxisRule | undefined): Anchor[] => (!r ? [] : r.rule === 'at' ? [r.to] : [r.from, r.to])

// The boards a placement reads: its anchors, a mirror's source, and for `fills` the boards
// around its opening.
function dependencies(m: Model, b: Board): string[] {
  const p = b.place
  if (!p) return []
  let ids: string[] = []
  switch (p.kind) {
    case 'axes':
      ids = AXES.flatMap((k) => anchorsOf(p[k])).map((a) => a.of)
      break
    case 'mirror':
      ids = [p.of]
      break
    case 'fills': {
      const o = m.openings.find((x) => x.id === p.opening)
      if (o) ids = o.kind === 'rect' ? [...o.lo, ...o.hi].map((a) => a.of) : [o.of]
      ids.push(...anchorsOf(p.across).map((a) => a.of))
      break
    }
  }
  return [...new Set(ids.filter((id) => id !== 'piece'))]
}

// Ruled boards in dependency order (Tarjan's strongly connected components: each component
// comes out after everything it depends on). A component of more than one board, or a board
// that depends on itself, is a cycle: refused, and its boards are left as they were.
function orderRuledBoards(st: EvalState): string[] {
  const ruled = st.model.boards.filter((b) => b.place)
  const ruledIds = new Set(ruled.map((b) => b.id))
  const deps = new Map(ruled.map((b) => [b.id, dependencies(st.model, b).filter((d) => ruledIds.has(d))]))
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
      const members = ruled.filter((b) => component.has(b.id))
      for (const b of members) st.failed.add(b.id)
      st.errors.push(cycleError(members))
    } else {
      order.push(v)
    }
  }

  for (const b of ruled) if (!index.has(b.id)) visit(b.id)
  return order
}

// ── Per board ────────────────────────────────────────────────────────────────

function evaluateBoard(st: EvalState, id: string): void {
  const board = boardById(st, id)
  if (!board?.place) return
  if (dependencies(st.model, board).some((d) => st.failed.has(d))) {
    st.failed.add(id) // the error that stopped its dependency already explains it
    return
  }
  const place = board.place
  let errors: RuleError[] = []
  switch (place.kind) {
    case 'axes':
      if (AXES.some((k) => place[k].rule === 'repeat')) return // repeats: Task 6
      errors = evaluateAxes(st, board, place)
      break
    case 'mirror':
      errors = evaluateMirror(st, board, place)
      break
    case 'fills':
      return // fills: Task 6
  }
  if (errors.length > 0) {
    // one error per cause: a board placed against a missing piece on three axes is told once
    const seen = new Set<string>()
    st.errors.push(...errors.filter((e) => !seen.has(e.msg) && seen.add(e.msg)))
    st.failed.add(id)
  }
}

type Resolved = { value: number; at: Anchor['at']; term: ExplainTerm; board: Board | null }

// The world coordinate an anchor names on axis `i`: the piece's outside box, or an already
// evaluated board's extent.
function resolveAnchor(st: EvalState, board: Board, anchor: Anchor, i: Axis): Resolved | RuleError {
  if (anchor.of === 'piece') {
    const piece = st.model.piece
    if (!piece) {
      return {
        code: 'RULE_NO_PIECE',
        boards: [board.id],
        msg: `${board.name} is placed against the piece's outside box, but the piece has no size yet. Set the piece's size first.`,
      }
    }
    const s = piece.size[i]
    const value = anchor.at === 'min' ? 0 : anchor.at === 'max' ? s : s / 2
    return { value, at: anchor.at, term: { kind: 'piece', axis: AXES[i], at: anchor.at, value }, board: null }
  }
  const other = boardById(st, anchor.of)
  if (!other) return unknownAnchor(board, anchor.of)
  if (!isAxisAligned(other)) return anchorNotAligned(board, other)
  const { min, max } = alignedExtent(other, i)
  const value = anchor.at === 'min' ? min : anchor.at === 'max' ? max : (min + max) / 2
  return { value, at: anchor.at, term: { kind: 'anchor', board: other.id, at: anchor.at, value }, board: other }
}

type SpanAxis = { i: Axis; key: AxisKey; dim: 'l' | 'w' | 't'; lo: Resolved; hi: Resolved }

function evaluateAxes(st: EvalState, board: Board, place: Extract<Placement, { kind: 'axes' }>): RuleError[] {
  if (!isAxisAligned(board)) return [notAligned(board)]
  const dims = { ...board.dims }
  const pos: [number, number, number] = [...board.transform.pos]
  const explain: Partial<Record<AxisKey, AxisExplain>> = {}
  const errors: RuleError[] = []
  const spans: SpanAxis[] = []
  const isError = (r: Resolved | RuleError): r is RuleError => 'code' in r

  for (const i of [0, 1, 2] as const) {
    const key = AXES[i]
    const rule = place[key]
    const dim = DIM_KEYS[localAxisAlong(board, i)]
    if (rule.rule === 'at') {
      const a = resolveAnchor(st, board, rule.to, i)
      if (isError(a)) {
        errors.push(a)
        continue
      }
      const edge = a.value + (rule.offset ?? 0)
      const size = dims[dim]
      pos[i] = rule.mine === 'min' ? edge + size / 2 : rule.mine === 'max' ? edge - size / 2 : edge
      const terms: ExplainTerm[] = [a.term]
      const n = linkedNumber(st.model, board.links, `place.${key}.offset`)
      if (n) terms.push({ kind: 'number', name: n.name, value: n.value })
      explain[key] = { rule: 'at', value: edge, terms }
    } else if (rule.rule === 'span') {
      const lo = resolveAnchor(st, board, rule.from, i)
      const hi = resolveAnchor(st, board, rule.to, i)
      if (isError(lo)) errors.push(lo)
      if (isError(hi)) errors.push(hi)
      if (!isError(lo) && !isError(hi)) spans.push({ i, key, dim, lo, hi })
    }
  }
  if (errors.length > 0) return errors

  // The anchors as given, never sorted: a `to` below its `from` is a span with no room.
  for (const s of spans) {
    if (s.hi.value - s.lo.value <= ROOM_EPS) errors.push(spanTooShort(board, s))
  }
  if (errors.length > 0) return errors

  // The joints are found from where the board will be: a provisional box between the
  // anchors (no hidden lengths yet), so a stub finds the groove that faces it.
  for (const s of spans) {
    dims[s.dim] = s.hi.value - s.lo.value
    pos[s.i] = (s.lo.value + s.hi.value) / 2
  }
  const provisional: Board = { ...board, dims: { ...dims }, transform: { pos: [...pos], rot: board.transform.rot } }
  for (const s of spans) {
    const terms: ExplainTerm[] = [s.lo.term, s.hi.term]
    let lo = s.lo.value
    let hi = s.hi.value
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
    dims[s.dim] = hi - lo
    pos[s.i] = (lo + hi) / 2
    explain[s.key] = { rule: 'span', value: hi - lo, terms }
  }
  if (errors.length > 0) return errors

  replaceBoard(st, { ...board, dims, transform: { pos, rot: board.transform.rot } })
  st.explain[board.id] = explain
  return []
}

// A copy of the source reflected across the piece's mid plane on `axis`, keeping the source's
// rotation; the feature sides along that axis swap.
function evaluateMirror(st: EvalState, board: Board, place: Extract<Placement, { kind: 'mirror' }>): RuleError[] {
  const piece = st.model.piece
  if (!piece) {
    return [
      {
        code: 'RULE_NO_PIECE',
        boards: [board.id],
        msg: `${board.name} is mirrored across the middle of the piece, but the piece has no size yet. Set the piece's size first.`,
      },
    ]
  }
  const src = boardById(st, place.of)
  if (!src) return [unknownAnchor(board, place.of, 'mirror')]
  if (!isAxisAligned(src)) return [anchorNotAligned(board, src)]
  const i = AXES.indexOf(place.axis) as Axis
  const local = localAxisAlong(src, i)
  const pos: [number, number, number] = [...src.transform.pos]
  pos[i] = piece.size[i] - src.transform.pos[i]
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
      terms: [{ kind: 'anchor', board: src.id, at: 'mid', value: src.transform.pos[i] }],
    },
  }
  return []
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
// in two. A mirror's grooves are its source's, so only the source is checked.
function checkGrooves(st: EvalState): void {
  for (const b of st.model.boards) {
    if (!b.place) continue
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

// ── Errors ───────────────────────────────────────────────────────────────────

const EDGE_WORDS: Record<AxisKey, Record<Anchor['at'], string>> = {
  x: { min: 'left edge', max: 'right edge', mid: 'middle' },
  y: { min: 'bottom edge', max: 'top edge', mid: 'middle' },
  z: { min: 'back face', max: 'front face', mid: 'middle' },
}
const SIZE_WORDS: Record<AxisKey, [string, string]> = {
  x: ['narrower', 'wider'],
  y: ['shorter', 'taller'],
  z: ['thinner', 'deeper'],
}

const listNames = (names: string[]): string =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

function spanTooShort(board: Board, s: SpanAxis): RuleError {
  const describe = (r: Resolved) =>
    `${r.board ? `${r.board.name}'s` : "the piece's"} ${EDGE_WORDS[s.key][r.at]} (${fmtInches(r.value)})`
  const anchors = [...new Map([s.lo.board, s.hi.board].filter((b): b is Board => b !== null).map((b) => [b.id, b])).values()]
  const [smaller, larger] = SIZE_WORDS[s.key]
  const fix =
    anchors.length > 0
      ? `Make ${listNames(anchors.map((b) => b.name))} ${smaller}, or make the piece ${larger}.`
      : `Make the piece ${larger}.`
  return {
    code: 'RULE_SPAN_TOO_SHORT',
    boards: [board.id, ...anchors.map((b) => b.id)],
    msg: `${board.name} has no room between ${describe(s.lo)} and ${describe(s.hi)}. ${fix}`,
  }
}

function cycleError(members: Board[]): RuleError {
  const names = members.map((b) => b.name)
  return {
    code: 'RULE_CYCLE',
    boards: members.map((b) => b.id),
    msg:
      members.length === 1
        ? `${names[0]} is placed against itself. Set its placement against the piece or another part.`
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

const replaceBoard = (st: EvalState, board: Board): void => {
  st.model.boards[st.byId.get(board.id)!] = board
}
