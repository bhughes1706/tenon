// Sizes on the drawing (digest §2.4, §3.4, §3.5, §3.9): which dimensions the stage shows for what
// is picked on the whole door, and for a rail's joint in the close-up, and where their labels go.
// Ported from the approved mockup (Main.dc.html lines 1758-1935: the dimensions block and the
// label placement). Pure: no React; the stage (StageLabels) draws what these return.
//
// Every value, and whether it is yours, comes from the engine:
//   - yours (violet, click to type): the size follows a number of the piece (the board's or the
//     joint's links), or is one of the piece's own three sizes. `key` names what an edit changes:
//     a number name, a SizeKey ('size.0'), 'haunch:{top|bottom}', or a board's own size (boardDimKey).
//   - follows (white, click for the arithmetic): the rules size it (a span or a fill, the
//     explain says so); its `why` is Task 4's tree. A size nothing drives and no number names is
//     the board's own, so it is yours, typed through update_board.
//   - short (orange): the panel's hold in its groove at its driest, under 1/4″ (fitPanel).
//
// A dimension runs from `a` to `b` (door frame: x across, y up, z front) and stands off the part
// toward `off`, `level` steps out. placeLabels projects it, sizes its label from the digest's
// estimates (jsdom can't measure the DOM) and keeps the labels inside the stage and, in the
// close-up, off the joint and off each other.

import { findNumber, fitPanel, hardwareBox, localAxisAlong, scopeOfBoard, scopeOfJoint, worldAABB } from '@tenon/core'
import type { Board, CutlistSpecies, Explain, ExplainTerm, Model, Op, Scope, Vec3 } from '@tenon/core'
import { isCabinet } from '../model/cabinet.js'
import { blockBoxOf, closeUpRail, groupOf, groupWord, panelBeside, partNoun } from '../model/door.js'
import type { Door, DoorPart, DoorRail } from '../model/door.js'
import { frac, r32 } from '../model/inches.js'
import { haunchDepth, railEnd } from '../model/joinery.js'
import { bearingWhy, haunchWhy, railLengthWhy, whyForAxis } from '../model/why.js'
import type { NumTok, Why } from '../model/why.js'
import { apartOffsets } from './doorScene.js'
import { groovesOf } from './jointScene.js'
import type { JointMode, JointScene } from './jointScene.js'
import { boundsOf, corners, dot, nearestAxis, project } from './projection.js'
import type { Cam, Projected, Shape } from './projection.js'

export type LabelKind = 'yours' | 'follows' | 'short'

export interface Dim {
  id: string // unique among the dimensions shown together
  a: Vec3
  b: Vec3
  off: Vec3 // the way the dimension stands off the part
  level: number // 0 beside the part, 1 one step further out
  kind: LabelKind
  value: number
  title: string
  key?: string // number name, SizeKey, 'haunch:top'…, or boardDimKey
  editHw?: { id: string; axis: 'u' | 'v' } // a hardware distance: typing it moves the hardware
  why?: Why | null
  stepper?: string // the stepper's name, close-up only
  under?: boolean // short and shown rounded up: the chip says "under"
  outside?: 'a' | 'b' // too short for its label: the label goes past this end
}

// What is picked (screenStore Pick): a part or a piece of hardware has its sizes shown; a block or an
// opening picked shows the piece's own, as nothing picked does.
export type PickState = { part?: string; hw?: string; block?: string; opening?: { block: string; section: string } } | null

type Axis = 0 | 1 | 2
type Box = { min: Vec3; max: Vec3 }
type Label = Pick<Dim, 'kind' | 'value' | 'title' | 'key' | 'why'>
type Engagement = Extract<ExplainTerm, { kind: 'engagement' }>

const AXES = ['x', 'y', 'z'] as const
const DIM_KEYS = ['l', 'w', 't'] as const
const DIM_WORDS = ['length', 'width', 'thickness'] as const
const ZERO: Vec3 = [0, 0, 0]

// Where hardware is measured from (the mockup's DOOR_EDGE).
const DOOR_EDGE: Record<0 | 1, Record<'min' | 'max', string>> = {
  0: { min: 'left edge of the door', max: 'right edge of the door' },
  1: { min: 'bottom of the door', max: 'top of the door' },
}

// The close-up's steppers (digest §3.4), by what they measure.
const STEPPER = {
  tenonLen: 'Tenon length, all rails',
  tenonT: 'Tenon thickness, all rails',
  haunch: 'Haunch width',
  grooveD: 'Groove depth',
  grooveW: 'Groove width',
  panelT: 'Panel thickness',
} as const

const yours = (value: number, title: string, key: string): Label => ({ kind: 'yours', value, title, key })
const follows = (value: number, title: string, why: Why | null): Label => ({ kind: 'follows', value, title, why })

const moved = (b: Box, d: Vec3): Box => ({
  min: [b.min[0] + d[0], b.min[1] + d[1], b.min[2] + d[2]],
  max: [b.max[0] + d[0], b.max[1] + d[1], b.max[2] + d[2]],
})
const plus = (p: Vec3, d: Vec3): Vec3 => [p[0] + d[0], p[1] + d[1], p[2] + d[2]]

// ── Whose size it is ────────────────────────────────────────────────────────

// A board's own size, edited through update_board: the key a Dim carries for it.
const BOARD_DIM = /^dims:(.+):([lwt])$/
export const boardDimKey = (boardId: string, dim: 'l' | 'w' | 't'): string => `dims:${boardId}:${dim}`

// The board and the size a boardDimKey names, and the size's word ("Plank length"); null for any
// other key, or a board the model doesn't have.
export function boardDimOf(model: Model, key: string): { board: Board; dim: 'l' | 'w' | 't'; title: string } | null {
  const m = BOARD_DIM.exec(key)
  const board = m && model.boards.find((b) => b.id === m[1])
  if (!m || !board) return null
  const dim = m[2] as 'l' | 'w' | 't'
  return { board, dim, title: `${board.name} ${DIM_WORDS[DIM_KEYS.indexOf(dim)]}` }
}

// The update_board that sets a board's own size to `value`; null for any other key.
export function boardDimOps(model: Model, key: string, value: number): Op[] | null {
  const own = boardDimOf(model, key)
  if (!own) return null
  const { board, dim } = own
  return [{ op: 'update_board', id: board.id, patch: { dims: { ...board.dims, [dim]: value } } }]
}

// The number a field follows, when its scope reads one of that name (core's findNumber: a board's or a
// joint's own block first, then the blocks it sits in, then the piece).
function linked(model: Model, scope: Scope, links: Record<string, string> | undefined, path: string): string | null {
  const name = links?.[path]
  return name !== undefined && findNumber(model, scope, name) !== undefined ? name : null
}

// The board a copy or a mirror follows: its edits, and its links, are its source's.
function sourceOf(model: Model, b: Board): Board {
  const id = b.generated?.from ?? (b.place?.kind === 'mirror' ? b.place.of : b.id)
  return model.boards.find((x) => x.id === id) ?? b
}

// Whether the rules size a board on a world axis (a span, or a panel filling its opening); a
// mirror is sized as its source is, off its mirror axis. `at`, `repeat`, `divide` and `mirror` place it.
function rulesSize(explain: Explain, b: Board, axis: Axis): boolean {
  const key = AXES[axis]
  const p = b.place
  const ax = explain[b.id]?.[key] ?? (p?.kind === 'mirror' && p.axis !== key ? explain[p.of]?.[key] : undefined)
  return ax?.rule === 'span' || ax?.rule === 'fills'
}

// A size nothing drives: the number it follows, else the board's own.
function ownSize(model: Model, b: Board, axis: Axis, title: string): Label {
  const dim = DIM_KEYS[localAxisAlong(b, axis)]
  const src = sourceOf(model, b)
  const name = linked(model, scopeOfBoard(model, src.id), src.links, `dims.${dim}`)
  return yours(b.dims[dim], title, name ?? boardDimKey(src.id, dim))
}

// A board's size along a world axis: follows when the rules size it, else ownSize.
function sizeLabel(model: Model, explain: Explain, door: Door | null, b: Board, axis: Axis, title: string): Label {
  if (!rulesSize(explain, b, axis)) return ownSize(model, b, axis, title)
  const dim = DIM_KEYS[localAxisAlong(b, axis)]
  return follows(b.dims[dim], title, whyForAxis(model, explain, door, b.id, AXES[axis], title))
}

const dimOf = (id: string, a: Vec3, b: Vec3, off: Vec3, level: number, label: Label, extra: Partial<Dim> = {}): Dim => ({
  id,
  a,
  b,
  off,
  level,
  ...label,
  ...extra,
})

// ── The whole door ──────────────────────────────────────────────────────────

// The piece's three sizes: Width along the bottom front edge, Height up the left front edge,
// Thickness at the bottom right (a cabinet's Depth, front to back, as the numbers column says it).
// None on a model with no piece.
function pieceDims(model: Model): Dim[] {
  if (!model.piece) return []
  const [W, H, T] = model.piece.size
  return [
    dimOf('size.0', [0, 0, T], [W, 0, T], [0, -1, 0], 0, yours(W, 'Width', 'size.0')),
    dimOf('size.1', [0, 0, T], [0, H, T], [-1, 0, 0], 0, yours(H, 'Height', 'size.1')),
    dimOf('size.2', [W, 0, 0], [W, 0, T], [1, 0, 0], 0, yours(T, isCabinet(model) ? 'Depth' : 'Thickness', 'size.2')),
  ]
}

function stileDims(model: Model, explain: Explain, door: Door, part: DoorPart, box: Box): Dim[] {
  const { min: mn, max: mx } = box
  const side = part.which === 'left' ? -1 : 1
  const xo = side < 0 ? mn[0] : mx[0]
  const size = (axis: Axis, title: string) => sizeLabel(model, explain, door, part.board, axis, title)
  return [
    dimOf('stile-length', [xo, mn[1], mx[2]], [xo, mx[1], mx[2]], [side, 0, 0], 0, size(1, 'Stile length')),
    dimOf('stile-width', [mn[0], mx[1], mx[2]], [mx[0], mx[1], mx[2]], [0, 1, 0], 0, size(0, 'Stile width')),
    dimOf('stile-thickness', [xo, mn[1], mn[2]], [xo, mn[1], mx[2]], [0, -1, 0], 0, size(2, 'Stile thickness')),
  ]
}

// The label for what one end of a rail hides in its stile; null for a square end (loose, butt).
function endLabel(rail: DoorRail | undefined, tok: NumTok): Label | null {
  if (tok.kind === 'const' || !(tok.v > 1e-9)) return null
  const title =
    rail?.kind === 'stub' ? 'Stub tenon length (the groove depth)' : rail?.through ? 'Through tenon length' : 'Tenon length'
  return tok.kind === 'yours' && tok.key ? yours(tok.v, title, tok.key) : follows(tok.v, title, tok.why ?? null)
}

// A rail: what each end hides (outside the ends when short), the clear span between the stiles,
// the whole length one level out, and its width at the door's right edge. From railLengthWhy,
// whose end tokens are the explain's engagements in order.
function railDims(model: Model, explain: Explain, door: Door, part: DoorPart, box: Box, rightEdge: number): Dim[] {
  const ax = explain[part.id]?.x
  if (ax?.rule !== 'span') return boardDims(model, explain, door, part.board, box)
  const rail = groupOf(door, part.id) ?? undefined
  const why = railLengthWhy(model, explain, door, part.id)
  const toks = why.tokens.filter((t): t is NumTok => t.t === 'num')
  const engagements = ax.terms.filter((t): t is Engagement => t.kind === 'engagement')
  const lo = ax.terms[0]?.value ?? box.min[0]
  const hi = ax.terms[1]?.value ?? box.max[0]
  const ends: Record<'lo' | 'hi', { v: number; label: Label | null }> = { lo: { v: 0, label: null }, hi: { v: 0, label: null } }
  engagements.forEach((e, k) => {
    const tok = toks[k + 1]
    const label = tok && endLabel(rail, tok)
    if (label) ends[e.end] = { v: tok.v, label }
  })

  const top = part.which !== 'bottom'
  const ye = top ? box.max[1] : box.min[1]
  const zf = box.max[2]
  const off: Vec3 = [0, top ? 1 : -1, 0]
  const x0 = lo - ends.lo.v
  const x1 = hi + ends.hi.v
  const out: Dim[] = []
  if (ends.lo.label) out.push(dimOf('tenon-a', [x0, ye, zf], [lo, ye, zf], off, 0, ends.lo.label, { outside: 'a' }))
  if (ends.hi.label) out.push(dimOf('tenon-b', [hi, ye, zf], [x1, ye, zf], off, 0, ends.hi.label, { outside: 'b' }))
  const between = toks[0]
  // "Between the stiles", or the mullion a rail between mullions goes into: the why's own words
  const span = follows(between?.v ?? hi - lo, between?.why?.title ?? 'Between the stiles', between?.why ?? null)
  out.push(dimOf('between', [lo, ye, zf], [hi, ye, zf], off, 0, span))
  if (ends.lo.label || ends.hi.label) {
    out.push(dimOf('rail-length', [x0, ye, zf], [x1, ye, zf], off, 1, follows(why.result, `${part.name} length`, why)))
  }
  const width = sizeLabel(model, explain, door, part.board, 1, `${rail ? groupWord(rail) : 'Top rail'} width`)
  out.push(dimOf('rail-width', [rightEdge, box.min[1], zf], [rightEdge, box.max[1], zf], [1, 0, 0], 0, width))
  return out
}

function panelDims(model: Model, explain: Explain, door: Door, part: DoorPart, box: Box): Dim[] {
  const { min: mn, max: mx } = box
  const size = (axis: Axis, title: string) => sizeLabel(model, explain, door, part.board, axis, title)
  return [
    dimOf('opening-width', [mn[0], mx[1], mx[2]], [mx[0], mx[1], mx[2]], [0, 1, 0], 0, size(0, 'Opening width')),
    dimOf('opening-height', [mx[0], mn[1], mx[2]], [mx[0], mx[1], mx[2]], [1, 0, 0], 0, size(1, 'Opening height')),
    dimOf('panel-thickness', [mn[0], mn[1], mn[2]], [mn[0], mn[1], mx[2]], [-1, 0, 0], 0, size(2, 'Panel thickness')),
  ]
}

// Any other board: its length, width and thickness, each along the world axis it runs on, on
// the box's front edges as the door's own sizes are.
function boardDims(model: Model, explain: Explain, door: Door | null, b: Board, box: Box): Dim[] {
  const { min: mn, max: mx } = box
  const at: Record<Axis, { a: Vec3; b: Vec3; off: Vec3 }> = {
    0: { a: [mn[0], mn[1], mx[2]], b: [mx[0], mn[1], mx[2]], off: [0, -1, 0] },
    1: { a: [mn[0], mn[1], mx[2]], b: [mn[0], mx[1], mx[2]], off: [-1, 0, 0] },
    2: { a: [mx[0], mn[1], mn[2]], b: [mx[0], mn[1], mx[2]], off: [1, 0, 0] },
  }
  return DIM_KEYS.flatMap((dim, d) => {
    const axis = ([0, 1, 2] as const).find((i) => localAxisAlong(b, i) === d)
    if (axis === undefined) return []
    const p = at[axis]
    return [dimOf(`board-${dim}`, p.a, p.b, p.off, 0, sizeLabel(model, explain, door, b, axis, `${b.name} ${DIM_WORDS[d]}`))]
  })
}

// A piece of hardware: from the door's edge to its centre, on the face it sits on, one per
// distance it is placed by. The thickness is never measured on the drawing: the screen centres
// hardware in it (digest §2.4, §2.12). Null when the model has no such hardware. Its box is placed
// from the block boxes worked out once for the model (door.ts blockBoxOf).
//   - Brian's own (one he placed from the tray) is his: violet, typed in place, it moves.
//   - One an opening's fill placed (its `placed_by`: a cabinet door's hinges) is placed by its door's
//     hinge side and size, and the fill places it again as the door changes: its distances follow,
//     with nothing to type (build 2a, Task 19; the hardware card says so, HardwareCard PLACED_NOTE).
function hardwareDims(model: Model, door: Door | null, id: string, offsetOf: (boardId: string) => Vec3): Dim[] | null {
  const p = model.hardware?.find((h) => h.id === id)
  const board = p && model.boards.find((b) => b.id === p.on)
  if (!p || !board) return null
  let hb: ReturnType<typeof hardwareBox>
  try {
    hb = hardwareBox(model, p, blockBoxOf(model))
  } catch {
    return null
  }
  const d = offsetOf(p.on)
  const box = moved(door?.partById[p.on]?.box ?? worldAABB(board), d)
  const { axis: n, sign } = nearestAxis(hb.normal)
  const [u, v] = ([0, 1, 2] as const).filter((i) => i !== n)
  const c = plus(hb.center, d)
  const face = c[n] - (sign * hb.size[n]) / 2
  const placed = (p.placed_by ?? null) !== null // read with its default: a stored placement has none
  const out: Dim[] = []
  for (const [which, A, B] of [['u', u, v], ['v', v, u]] as const) {
    if (A === 2) continue
    const o = p[which]
    const p1: Vec3 = [0, 0, 0]
    const p2: Vec3 = [0, 0, 0]
    p1[n] = p2[n] = face
    p1[A] = o.from === 'min' ? c[A] - o.dist : c[A] + o.dist
    p2[A] = c[A]
    p1[B] = p2[B] = c[B]
    const off: Vec3 = [0, 0, 0]
    off[B] = c[B] - (box.min[B] + box.max[B]) / 2 >= 0 ? 1 : -1
    const title = `From the ${DOOR_EDGE[A][o.from]}`
    if (placed) out.push(dimOf(`hw-${which}`, p1, p2, off, 0, follows(o.dist, title, null)))
    else out.push(dimOf(`hw-${which}`, p1, p2, off, 0, { kind: 'yours', value: o.dist, title }, { editHw: { id, axis: which } }))
  }
  return out
}

// The dimensions for what is picked on the whole door (digest §2.4): hardware, then a part, else
// the door's own three sizes (the slab too). On a model that isn't a door, a picked board shows
// its own three sizes. `apart`: the parts pulled apart, as the stage draws them (doorScene).
export function doorDims(model: Model, door: Door | null, explain: Explain, pick: PickState, apart = false): Dim[] {
  const offset = door ? apartOffsets(model, door, apart) : () => ZERO
  const offsetOf = (id: string): Vec3 => {
    const part = door?.partById[id]
    return part ? offset(part) : ZERO
  }
  if (pick?.hw) {
    const hw = hardwareDims(model, door, pick.hw, offsetOf)
    if (hw) return hw
  }
  const id = pick?.part
  if (id && door) {
    const part = door.partById[id]
    if (part) {
      const box = moved(part.box, offsetOf(id))
      switch (part.role) {
        case 'stile':
          return stileDims(model, explain, door, part, box)
        case 'rail': {
          const stileR = door.stileR ? door.partById[door.stileR] : undefined
          const right = stileR ? stileR.box.max[0] + offsetOf(stileR.id)[0] : (model.piece?.size[0] ?? box.max[0])
          return railDims(model, explain, door, part, box, right)
        }
        case 'panel':
          return panelDims(model, explain, door, part, box)
        case 'mullion':
        case 'glass':
        case 'stop':
        case 'other':
          return boardDims(model, explain, door, part.board, box)
        case 'slab':
          break
      }
    }
  } else if (id) {
    const b = model.boards.find((x) => x.id === id)
    if (b) return boardDims(model, explain, null, b, worldAABB(b))
  }
  return pieceDims(model)
}

// ── The joint close-up ──────────────────────────────────────────────────────

const DEEP = ['mt', 'twin', 'loose']

// The sizes in the joint close-up (digest §3.4), in its order: the tenon's length and thickness
// (a tenon, double tenons or a loose tenon), the haunch (top and bottom rails), the groove's
// depth, the stile's width, the groove's width, the panel's thickness and the panel's hold in
// its groove at its driest. Cut in half, the sizes through the thickness drop out. A joint size
// that follows a number carries its stepper; the haunch always does (stepping it makes it
// yours). `scene` is jointScene's for the same rail and mode; `species` and `swing` are what the
// cut list is built with.
export function jointDims(
  model: Model,
  door: Door,
  key: string,
  mode: JointMode,
  scene: JointScene,
  species: Record<string, CutlistSpecies>,
  swing: number,
): Dim[] {
  const rail = closeUpRail(door, key)
  const joint = rail && model.joints.find((j) => j.id === rail.joints[0]?.left)
  const stile = joint ? door.partById[joint.a] : undefined // what the rail's left end goes into
  const railPart = rail ? door.partById[rail.ids[0]] : undefined
  if (door.kind !== 'frame' || !rail || !stile || !railPart) return []
  const { which } = rail
  const into = partNoun(stile) // what the rail goes into, by its role: "stile", or "mullion"

  const m = scene.meta
  const S = stile.box
  const R = railPart.box
  const cutM = mode === 'cut'
  const zc = (S.min[2] + S.max[2]) / 2
  const sw = m.sIn - m.sx // the stile's inside face, where the rail's shoulders are
  const rs = m.rx0 - sw // how far the rail is moved (apart, beside a loose tenon)
  const [y0, y1] = [R.min[1], R.max[1]]
  const out: Dim[] = []
  // a stepper steps a number (set_number), so only a size that follows one has it
  const step = (label: Label, name: string): Partial<Dim> =>
    label.kind === 'yours' && label.key !== undefined && findNumber(model, door.block.id, label.key) !== undefined ? { stepper: name } : {}
  const numberOr = (name: string | null, value: number, title: string): Label =>
    name ? yours(value, title, name) : follows(value, title, null)

  // The stile's groove up its inside edge, and the numbers it follows.
  const grooves = groovesOf(stile.board, S)
  const gi = grooves.findIndex((g) => g.axis === 0 && g.sign === 1)
  const sg = gi === -1 ? null : grooves[gi]
  const grooveKey = (field: 'depth' | 'width'): string | null =>
    gi === -1 ? null : linked(model, scopeOfBoard(model, stile.board.id), stile.board.links, `edge_grooves.${gi}.${field}`)

  // The tenon, centred where rail and stile overlap across the thickness (as jointScene draws it).
  const end = railEnd(model, door, rail)
  if (end && joint) {
    const { lay } = end
    const mid = (Math.max(R.min[2], S.min[2]) + Math.min(R.max[2], S.max[2])) / 2
    const TZ = [mid - lay.tenonThk / 2, mid + lay.tenonThk / 2]
    const zt = cutM ? zc : TZ[1]
    if (DEEP.includes(rail.kind) && lay.tenonBands.length > 0) {
      const L = lay.depth
      const yb = Math.min(...lay.tenonBands.map((band) => band[0]))
      let len: Label
      if (rail.through) {
        // a through tenon goes the stile's width, so it follows the number that width does (the
        // tree why.ts gives a through end)
        const width = linked(model, scopeOfBoard(model, sourceOf(model, stile.board).id), sourceOf(model, stile.board).links, `dims.${DIM_KEYS[localAxisAlong(stile.board, 0)]}`)
        const tok = (key: string): NumTok => ({ t: 'num', v: L, label: `${into} width`, kind: 'yours', unit: 'in', key })
        const why: Why | null = width ? { title: 'Through tenon length', result: L, unit: 'in', tokens: [tok(width)] } : null
        len = follows(L, 'Through tenon length', why)
      } else {
        len = numberOr(linked(model, scopeOfJoint(model, joint), joint.links, 'params.depth'), L, 'Tenon length')
      }
      out.push(dimOf('tenon-length', [sw - L, yb, zt], [sw, yb, zt], [0, -1, 0], 0, len, step(len, STEPPER.tenonLen)))
      if (!cutM) {
        const t = numberOr(linked(model, scopeOfJoint(model, joint), joint.links, 'params.thickness'), lay.tenonThk, 'Tenon thickness')
        out.push(dimOf('tenon-thickness', [sw - L, yb, TZ[0]], [sw - L, yb, TZ[1]], [-1, 0, 0], 0, t, step(t, STEPPER.tenonT)))
      }
    }

    // The haunch, up the rail's end at its tip. Left out when the model doesn't say how long it
    // runs, as jointScene leaves it out.
    const hd = haunchDepth(end)
    if (lay.haunchBand && hd !== null && which !== 'divider') {
      const [h0, h1] = lay.haunchBand
      const hkey = `haunch:${which}`
      const label: Label =
        rail.haunchLen !== null
          ? yours(h1 - h0, 'Haunch width', hkey)
          : { ...follows(h1 - h0, 'Haunch width', haunchWhy(model, door, which)), key: hkey }
      out.push(dimOf('haunch-width', [sw - hd, h0, zt], [sw - hd, h1, zt], [-1, 0, 0], 0, label, { stepper: STEPPER.haunch }))
    }
  }

  if (sg) {
    const zq = cutM ? zc : sg.z[1]
    const d = numberOr(grooveKey('depth'), sg.depth, 'Groove depth')
    out.push(dimOf('groove-depth', [m.sIn - sg.depth, m.sy1, zq], [m.sIn, m.sy1, zq], [0, 1, 0], 0, d, step(d, STEPPER.grooveD)))
  }
  const sx0 = S.min[0] + m.sx
  const stileW = ownSize(model, stile.board, 0, `${into.charAt(0).toUpperCase()}${into.slice(1)} width`)
  out.push(dimOf('stile-width', [sx0, m.sy1, S.min[2]], [m.sIn, m.sy1, S.min[2]], [0, 1, 0], 1, stileW))

  const panel = panelBeside(door, railPart.id) // the one jointScene draws
  const pEnd = which !== 'bottom' ? m.sy0 : m.sy1
  const pOff: Vec3 = [0, which !== 'bottom' ? -1 : 1, 0]
  const PZ = panel ? [panel.box.min[2], panel.box.max[2]] : null
  if (!cutM) {
    if (sg) {
      const w = numberOr(grooveKey('width'), sg.z[1] - sg.z[0], 'Groove width')
      out.push(dimOf('groove-width', [m.sIn, m.sy1, sg.z[0]], [m.sIn, m.sy1, sg.z[1]], [1, 0, 0], 0, w, step(w, STEPPER.grooveW)))
    }
    if (panel && PZ) {
      const t = ownSize(model, panel.board, 2, 'Panel thickness')
      out.push(dimOf('panel-thickness', [m.rx1, pEnd, PZ[0]], [m.rx1, pEnd, PZ[1]], pOff, 0, t, step(t, STEPPER.panelT)))
    }
  }

  // The panel's hold at its driest (fitPanel): in the rail's groove when it moves up and down,
  // else in the stile's, one level out.
  const fit = panel && fitPanel(panel.board, species[panel.board.species], swing)
  if (panel && PZ && fit && fit.crossGrainAxis !== null) {
    // the shrinkage figure fitPanel moved it by (core cutlist/panel.ts), shown in the movement's tree
    const sp = species[panel.board.species]
    const shrink = panel.board.sawn === 'quarter' ? (sp?.shrink_rad_pct ?? sp?.shrink_tan_pct) : sp?.shrink_tan_pct
    const why = bearingWhy(fit, panel.board.dims[fit.crossGrainAxis], shrink ?? 0, swing, grooveKey('depth'))
    const label: Label = { kind: m.short ? 'short' : 'follows', value: fit.bearing, title: 'Panel in the groove at its driest', why }
    const under = m.short && r32(fit.bearing) > fit.bearing + 1e-4
    const zb = cutM ? zc : fit.rabbet ? PZ[0] + fit.rabbet.tongue : PZ[1]
    const extra = { under }
    if (m.horiz) {
      const [b0, b1] = which !== 'bottom' ? [y0, y0 + m.bearing] : [y1 - m.bearing, y1]
      out.push(dimOf('bearing', [m.rx1, b0, zb], [m.rx1, b1, zb], [1, 0, 0], 0, label, extra))
    } else {
      out.push(dimOf('bearing', [sw - m.bearing + rs, pEnd, zb], [sw + rs, pEnd, zb], pOff, 1, label, extra))
    }
  }
  return out
}

// ── Label placement ─────────────────────────────────────────────────────────

export interface PlacedLabel {
  dim: Dim
  x: number // the label's centre on the stage
  y: number
  w: number
  h: number
  leader: [number, number, number, number] | null // a moved label's line back to its dimension
  line: string // the dimension's SVG path: extension lines, the line, its ticks (and a stub to an outside label)
}

const BAR_H = { door: 56, joint: 64 } // the stage bar and the joint bar
const HINT_H = 40 // the hint along the stage's bottom
const PAD = 3 // kept clear round a placed label

const fmtPt = (q: [number, number]): string => `${q[0].toFixed(1)} ${q[1].toFixed(1)}`

// The digest §3.4 estimates, since the DOM can't be measured here: a chip 22 + 8.8 a whole digit
// + 17 for a fraction + 8 (+40 for "under"), 30 high; a stepper as wide as the chip and its
// buttons or its name, 58 high; the label being typed in, 96 × 36.
export function labelSize(dim: Dim, editing: boolean): { w: number; h: number } {
  if (editing) return { w: 96, h: 36 }
  const f = frac(dim.value)
  const chip = (under: boolean): number => 22 + 8.8 * f.whole.length + (f.num ? 17 : 0) + 8 + (under ? 40 : 0)
  if (dim.stepper) return { w: Math.max(chip(false) + 70, dim.stepper.length * 6.3 + 18), h: 58 }
  return { w: chip(dim.under === true), h: 30 }
}

type Pending = { dim: Dim; x: number; y: number; w: number; h: number; o: [number, number]; ax: number; ay: number; line: string }
type Rect = [number, number, number, number]

// Projects each dimension, draws its line 22px (and 32px a level) off the part, and puts its label
// at the line's middle, past an end when the line is too short for it (or beside it, for a
// stepper). Then keeps every label inside the stage, clear of the bar and the hint; in the close-up
// (`joint`) also off the joint's shapes and the labels already placed, taking the nearest free spot
// out along the dimension's offset (8px steps to 200px), sliding sideways (20px steps to 120px)
// when it must. A label moved more than 10px gets a leader. `editing`: the id of the dimension
// being typed in. A dimension under 1.5px long on screen is left out.
export function placeLabels(
  dims: Dim[],
  shapes: Shape[],
  c: Cam,
  pr: Projected,
  stage: { w: number; h: number },
  opts: { joint?: boolean; editing?: string | null } = {},
): PlacedLabel[] {
  const joint = opts.joint === true
  const cx0 = stage.w / 2
  const cy0 = stage.h / 2
  const labels: Pending[] = []
  for (const dm of dims) {
    const A = project(dm.a, c, pr)
    const B = project(dm.b, c, pr)
    const len = Math.hypot(B[0] - A[0], B[1] - A[1])
    if (!(len >= 1.5)) continue
    let o: [number, number] = [dot(dm.off, c.r), -dot(dm.off, c.u)]
    const ol = Math.hypot(o[0], o[1])
    if (ol < 0.3) {
      // the offset runs at the viewer: stand off square to the line, away from the stage's centre
      o = [-(B[1] - A[1]) / len, (B[0] - A[0]) / len]
      const mid = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2]
      if ((mid[0] - cx0) * o[0] + (mid[1] - cy0) * o[1] < 0) o = [-o[0], -o[1]]
    } else o = [o[0] / ol, o[1] / ol]
    const at = (p: [number, number], k: number): [number, number] => [p[0] + o[0] * k, p[1] + o[1] * k]
    const dist = 22 + dm.level * 32
    const A2 = at(A, dist)
    const B2 = at(B, dist)
    const t: [number, number] = [(B2[0] - A2[0]) / len, (B2[1] - A2[1]) / len]
    let wv: [number, number] = [t[0] + o[0], t[1] + o[1]]
    const wl = Math.hypot(wv[0], wv[1]) || 1
    wv = [(wv[0] / wl) * 5, (wv[1] / wl) * 5]
    let line =
      `M${fmtPt(at(A, 4))}L${fmtPt(at(A, dist + 6))}M${fmtPt(at(B, 4))}L${fmtPt(at(B, dist + 6))}` +
      `M${fmtPt(A2)}L${fmtPt(B2)}` +
      `M${fmtPt([A2[0] - wv[0], A2[1] - wv[1]])}L${fmtPt([A2[0] + wv[0], A2[1] + wv[1]])}` +
      `M${fmtPt([B2[0] - wv[0], B2[1] - wv[1]])}L${fmtPt([B2[0] + wv[0], B2[1] + wv[1]])}`
    const ax = (A2[0] + B2[0]) / 2
    const ay = (A2[1] + B2[1]) / 2
    let x = ax
    let y = ay
    const { w, h } = labelSize(dm, opts.editing === dm.id)
    const step = dm.stepper !== undefined
    if (len < 34 || step) {
      if (dm.outside === 'a' && !step) {
        ;[x, y] = [A2[0] - t[0] * 22, A2[1] - t[1] * 22]
        line += `M${fmtPt(A2)}L${fmtPt([A2[0] - t[0] * 10, A2[1] - t[1] * 10])}`
      } else if (dm.outside === 'b' && !step) {
        ;[x, y] = [B2[0] + t[0] * 22, B2[1] + t[1] * 22]
        line += `M${fmtPt(B2)}L${fmtPt([B2[0] + t[0] * 10, B2[1] + t[1] * 10])}`
      } else {
        const push = 8 + (Math.abs(o[0]) * w) / 2 + (Math.abs(o[1]) * h) / 2
        x += o[0] * push
        y += o[1] * push
      }
    }
    labels.push({ dim: dm, x, y, w, h, o, ax, ay, line })
  }

  const barH = joint ? BAR_H.joint : BAR_H.door
  const clamp = (l: Pending, x: number, y: number): [number, number] => [
    Math.max(l.w / 2 + 6, Math.min(stage.w - l.w / 2 - 6, x)),
    Math.max(barH + l.h / 2, Math.min(stage.h - HINT_H - l.h / 2, y)),
  ]
  const rectOf = (l: Pending, x: number, y: number): Rect => [x - l.w / 2 - PAD, y - l.h / 2 - PAD, x + l.w / 2 + PAD, y + l.h / 2 + PAD]
  const hit = (a: Rect, b: Rect): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
  const obstacles: Rect[] = joint ? shapes.map((sh) => screenBox(sh, c, pr)) : []
  const placed: Rect[] = []

  // The nearest spot clear of `avoid`, out along the label's offset and to either side.
  const search = (l: Pending, avoid: Rect[]): [number, number] | null => {
    for (let dd = 0; dd <= 200; dd += 8) {
      for (let sd = 0; sd <= 120; sd += 20) {
        for (const sg of sd === 0 ? [1] : [1, -1]) {
          const q = clamp(l, l.x + l.o[0] * dd - l.o[1] * sd * sg, l.y + l.o[1] * dd + l.o[0] * sd * sg)
          const r = rectOf(l, q[0], q[1])
          if (!avoid.some((b) => hit(r, b))) return q
        }
      }
    }
    return null
  }

  return labels.map((l) => {
    // Off the joint and the other labels; where the joint leaves no room, off the other labels
    // at least (the mockup stopped at the first search, so a crowded close-up could stack two).
    const best = joint ? (search(l, [...obstacles, ...placed]) ?? search(l, placed)) : null
    const q = best ?? clamp(l, l.x, l.y)
    const x = Math.round(q[0])
    const y = Math.round(q[1])
    placed.push(rectOf(l, x, y))
    const leader: PlacedLabel['leader'] = Math.hypot(q[0] - l.x, q[1] - l.y) > 10 ? [l.ax, l.ay, x, y] : null
    return { dim: l.dim, x, y, w: l.w, h: l.h, leader, line: l.line }
  })
}

// A shape's box on the stage: every corner of its bounds, projected.
function screenBox(sh: Shape, c: Cam, pr: Projected): Rect {
  const { min, max } = boundsOf(sh)
  const r: Rect = [Infinity, Infinity, -Infinity, -Infinity]
  for (const p of corners(min, max)) {
    const [x, y] = project(p, c, pr)
    r[0] = Math.min(r[0], x)
    r[1] = Math.min(r[1], y)
    r[2] = Math.max(r[2], x)
    r[3] = Math.max(r[3], y)
  }
  return r
}
