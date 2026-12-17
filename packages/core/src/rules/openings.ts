// Openings (designer part A): the rectangles that panels fill, resolved on an evaluated model
// from the boards around them.
//   rect        — its `lo` and `hi` anchors on the plane's two axes, in the plane's letter
//                 order (for `xz`, x then z): one opening, index 0.
//   repeat_gaps — the count + 1 gaps of board R's repeat (rules/repeat.ts), in order from its
//                 `from` anchor. Along the repeat, the bounds run between `from`, each copy's
//                 edges and `to`; across it, they are R's span anchors, the clear distance
//                 without the tenons. The plane is the repeat axis plus that span's axis.
// An opening with a size ≤ 0 is refused (RULE_OPENING_EMPTY).
//
// The evaluator (rules/evaluate.ts) fills an opening as soon as the boards around it are
// placed (openingDetails), and seats the panel on the groove grooveSeat finds.

import type { Model } from '../model.js'
import type { Board, EdgeGroove } from '../board.js'
import { alignedExtent, eulerXYZToMat3, localAxisAlong, type Vec3 } from '../geometry/aabb.js'
import { grooveFacing } from '../geometry/jointLayout.js'
import type { Opening } from './schema.js'
import type { AxisExplain, RuleError } from './evaluate.js'
import {
  AXES,
  DIM_KEYS,
  PLANE_AXES,
  ROOM_EPS,
  SIZE_WORDS,
  boardsOf,
  describeBound,
  isMiss,
  locateAnchor,
  shrinkParts,
  type AnchorMiss,
  type Axis,
  type BoxOf,
  type Located,
} from './anchors.js'
import { blockBoxes, type Box3 } from './blockBoxes.js'
import { isRepeatProblem, repeatAxes, repeatLayout, repeatNeedsSpan, repeatTerms, repeatTooShort } from './repeat.js'
import { badCount } from './links.js'

export type Plane = 'xy' | 'xz' | 'yz'
export type ResolvedOpening = { id: string; index: number; plane: Plane; min: [number, number]; max: [number, number] }

const planeOf = (a: Axis, b: Axis): Plane => (a + b === 1 ? 'xy' : a + b === 2 ? 'xz' : 'yz')

// The boxes of an evaluated model's blocks (rules/blockBoxes.ts), worked out the first time one is
// asked for: what an opening bounded by a block reads when no evaluator gives its boxes.
function boxesOf(model: Model): BoxOf {
  let boxes: Map<string, Box3> | undefined
  return (id) => (boxes ??= blockBoxes(model)).get(id)
}

// An opening ready for a panel. Beyond ResolvedOpening: its plane axes; its size on each
// (the explain's value, so a panel's dims are exactly what its explain adds up to); the
// boards around it, in the order a groove is looked for; and each plane axis's explain.
export type OpeningDetail = ResolvedOpening & {
  axes: [Axis, Axis]
  size: [number, number]
  around: { board: Board; axis: Axis }[]
  explain: [AxisExplain, AxisExplain]
}

type Resolved<T> = { openings: T[]; errors: RuleError[] }
const fail = (...errors: RuleError[]): Resolved<OpeningDetail> => ({ openings: [], errors })

// `boxOf` gives the boxes of the blocks an opening may be bounded by; left out, those of the
// evaluated model's blocks.
export function resolveOpenings(model: Model, boxOf: BoxOf = boxesOf(model)): { openings: ResolvedOpening[]; errors: RuleError[] } {
  const openings: ResolvedOpening[] = []
  const errors: RuleError[] = []
  for (const o of model.openings) {
    const r = openingDetails(model, o, boxOf)
    openings.push(...r.openings.map(({ id, index, plane, min, max }) => ({ id, index, plane, min, max })))
    errors.push(...r.errors)
  }
  return { openings, errors }
}

export function openingDetails(model: Model, opening: Opening, boxOf: BoxOf = boxesOf(model)): Resolved<OpeningDetail> {
  const byId = new Map(model.boards.map((b) => [b.id, b]))
  const boards: Boards = {
    find: (id) => {
      const b = byId.get(id)
      return b?.generated ? undefined : b // copies are not anchors
    },
    copy: (r, j) => {
      const b = byId.get(`${r.id}__${j}`)
      return b?.generated?.from === r.id && b.generated.index === j ? b : undefined
    },
    boxOf,
  }
  return opening.kind === 'rect' ? rect(model, boards, opening) : gaps(model, boards, opening)
}

type Find = (id: string) => Board | undefined
// The user's boards by id, copy j of a repeated board once the evaluator has made it, and the boxes
// of the blocks.
type Boards = { find: Find; copy: (r: Board, j: number) => Board | undefined; boxOf: BoxOf }

const sizeOf = ([lo, hi]: [Located, Located]): AxisExplain => ({
  rule: 'fills',
  value: hi.value - lo.value,
  terms: [{ ...lo.term }, { ...hi.term }],
})

const sides = (axis: Axis, bounds: (Board | null | undefined)[]) =>
  bounds.filter((b): b is Board => b != null).map((board) => ({ board, axis }))

function rect(model: Model, { find, boxOf }: Boards, o: Extract<Opening, { kind: 'rect' }>): Resolved<OpeningDetail> {
  const axes = PLANE_AXES[o.plane]
  const bounds: [Located, Located][] = []
  const errors: RuleError[] = []
  for (const k of [0, 1] as const) {
    const lo = locateAnchor(model, find, o.lo[k], axes[k], boxOf)
    const hi = locateAnchor(model, find, o.hi[k], axes[k], boxOf)
    if (isMiss(lo)) errors.push(missed(model, o, lo))
    if (isMiss(hi)) errors.push(missed(model, o, hi))
    if (!isMiss(lo) && !isMiss(hi)) bounds.push([lo, hi])
  }
  if (errors.length > 0) return fail(...errors)
  for (const k of [0, 1] as const) {
    if (bounds[k][1].value - bounds[k][0].value <= ROOM_EPS) errors.push(empty(o, axes[k], bounds[k]))
  }
  if (errors.length > 0) return fail(...errors)
  const explain: [AxisExplain, AxisExplain] = [sizeOf(bounds[0]), sizeOf(bounds[1])]
  return {
    openings: [
      {
        id: o.id,
        index: 0,
        plane: o.plane,
        min: [bounds[0][0].value, bounds[1][0].value],
        max: [bounds[0][1].value, bounds[1][1].value],
        axes,
        size: [explain[0].value, explain[1].value],
        around: [0, 1].flatMap((k) => sides(axes[k], bounds[k].map((b) => b.board))),
        explain,
      },
    ],
    errors: [],
  }
}

function gaps(model: Model, boards: Boards, o: Extract<Opening, { kind: 'repeat_gaps' }>): Resolved<OpeningDetail> {
  const { find, boxOf } = boards
  const r = find(o.of)
  if (!r) {
    return fail({
      code: 'RULE_UNKNOWN_ANCHOR',
      boards: [],
      msg:
        `The opening “${o.name}” is the gaps between the copies of ${o.of}, which isn't in this piece. ` +
        `Set it to the gaps of a part that repeats, or remove the opening.`,
    })
  }
  const ax = repeatAxes(r)
  const place = r.place
  if (!ax || place?.kind !== 'axes') {
    return fail({
      code: 'RULE_OPENING_EMPTY',
      boards: [r.id],
      msg:
        `The opening “${o.name}” is the gaps between ${r.name}'s copies, but ${r.name} doesn't repeat, so ` +
        `there are none. Set ${r.name} to repeat, or make the opening a rectangle between parts.`,
    })
  }
  if (isRepeatProblem(ax)) return fail(repeatNeedsSpan(r, ax))
  const rule = place[AXES[ax.along]]
  const span = place[AXES[ax.across]]
  if (rule.rule !== 'repeat' || span.rule !== 'span') return fail() // repeatAxes chose them by these rules

  const located = [
    locateAnchor(model, find, rule.from, ax.along, boxOf),
    locateAnchor(model, find, rule.to, ax.along, boxOf),
    locateAnchor(model, find, span.from, ax.across, boxOf),
    locateAnchor(model, find, span.to, ax.across, boxOf),
  ]
  const misses = located.filter(isMiss)
  if (misses.length > 0) return fail(...misses.map((m) => missed(model, o, m)))
  const [from, to, lo, hi] = located as Located[]
  if (!Number.isInteger(rule.count) || rule.count < 1) return fail(badCount(r, rule.count))
  const lay = repeatLayout(from.value, to.value, rule.count, r.dims[DIM_KEYS[localAxisAlong(r, ax.along)]])
  if (lay.gap <= ROOM_EPS) return fail(repeatTooShort(model, r, ax.along, from, to, lay))
  if (hi.value - lo.value <= ROOM_EPS) return fail(empty(o, ax.across, [lo, hi]))

  // Copy j of the repeat (copy 0 is R), when the evaluator has made it.
  const copy = (j: number): Board | undefined => (j === 0 ? r : boards.copy(r, j))
  // The plane's letter order puts the lower axis first.
  const swap = ax.across < ax.along
  const axes: [Axis, Axis] = swap ? [ax.across, ax.along] : [ax.along, ax.across]
  const ordered = <T>(along: T, across: T): [T, T] => (swap ? [across, along] : [along, across])
  const openings: OpeningDetail[] = []
  for (let k = 0; k <= lay.count; k++) {
    const a0 = k === 0 ? from.value : lay.lo[k - 1] + lay.size
    const a1 = k === lay.count ? to.value : lay.lo[k]
    const alongExplain: AxisExplain = { rule: 'fills', value: lay.gap, terms: repeatTerms(from, to, lay).map((t) => ({ ...t })) }
    const acrossExplain = sizeOf([lo, hi])
    openings.push({
      id: o.id,
      index: k,
      plane: planeOf(axes[0], axes[1]),
      min: ordered(a0, lo.value),
      max: ordered(a1, hi.value),
      axes,
      size: ordered(alongExplain.value, acrossExplain.value),
      // across first: the same boards (a door's stiles) for every gap
      around: [
        ...sides(ax.across, [lo.board, hi.board]),
        ...sides(ax.along, [k === 0 ? from.board : copy(k - 1), k === lay.count ? to.board : copy(k)]),
      ],
      explain: ordered(alongExplain, acrossExplain),
    })
  }
  return { openings, errors: [] }
}

// ── The groove a panel sits on ───────────────────────────────────────────────

// Where a panel sits across its opening when its `across` is left out: on the edge groove
// that faces the opening in a board around it, the first found going round `around`. A probe
// board standing in the opening, entering that board along the side's axis, lets
// geometry/jointLayout.ts grooveFacing pick the groove, the way a stub tenon finds one.
// `band` is the groove's back and front walls on the axis normal to the opening; `front` is
// that board's front face there.
export type GrooveSeat = { board: Board; groove: EdgeGroove; band: [number, number]; front: number }

export function grooveSeat(detail: OpeningDetail): GrooveSeat | null {
  const [u, v] = detail.axes
  const n = (3 - u - v) as Axis
  for (const { board, axis } of detail.around) {
    const k = axis === u ? 0 : 1
    const { min, max } = alignedExtent(board, n)
    const pos: Vec3 = [0, 0, 0]
    pos[u] = (detail.min[0] + detail.max[0]) / 2
    pos[v] = (detail.min[1] + detail.max[1]) / 2
    pos[n] = (min + max) / 2
    const probe: Board = {
      ...board,
      id: 'brd_probe',
      name: 'the panel',
      edge_grooves: [],
      dims: { l: detail.size[k], w: detail.size[1 - k], t: max - min },
      transform: { pos, rot: probeRotation(axis, n) },
    }
    const groove = grooveFacing(board, probe)
    if (!groove) continue
    // the groove's offset runs along the board's thickness, which lies along n
    const m = eulerXYZToMat3(...board.transform.rot)
    const c = board.transform.pos[n] + Math.round(m[n][2]) * groove.offset
    return { board, groove, band: [c - groove.width / 2, c + groove.width / 2], front: max }
  }
  return null
}

const QUARTERS = [0, 90, 180, 270]
const probeRotations = new Map<string, [number, number, number]>()

// The first quarter-turn rotation that lays a board's length along `along` and its thickness
// along `normal`.
function probeRotation(along: Axis, normal: Axis): [number, number, number] {
  const key = `${along}${normal}`
  const known = probeRotations.get(key)
  if (known) return known
  for (const rx of QUARTERS) {
    for (const ry of QUARTERS) {
      for (const rz of QUARTERS) {
        const m = eulerXYZToMat3(rx, ry, rz) // columns: the world directions of local x, y, z
        if (Math.abs(m[along][0]) > 0.5 && Math.abs(m[normal][2]) > 0.5) {
          probeRotations.set(key, [rx, ry, rz])
          return [rx, ry, rz]
        }
      }
    }
  }
  return [0, 0, 0] // unreachable: two different axes always have one
}

// ── Refusals ─────────────────────────────────────────────────────────────────
// About the opening, named in “quotes”; the evaluator adds the panel that fills it.

function missed(model: Model, o: Opening, m: AnchorMiss): RuleError {
  const opening = `The opening “${o.name}”`
  switch (m.miss) {
    case 'no_piece':
      return {
        code: 'RULE_NO_PIECE',
        boards: [],
        msg: `${opening} is bounded by the piece's outside box, but the piece has no size yet. Set the piece's size first.`,
      }
    case 'unknown':
      return {
        code: 'RULE_UNKNOWN_ANCHOR',
        boards: [],
        msg: `${opening} is bounded by ${m.id}, which isn't in this piece. Set its bounds against parts that exist, or remove the opening.`,
      }
    case 'off_square':
      return {
        code: 'RULE_NOT_AXIS_ALIGNED',
        boards: [m.other.id],
        msg:
          `${opening} is bounded by ${m.other.name}, which is turned off square. Make ${m.other.name} square ` +
          `to the piece (rotation in multiples of 90°), or bound the opening by other parts.`,
      }
    case 'off_plane': {
      const other = model.openings.find((x) => x.id === m.opening)?.name ?? m.opening
      return {
        code: 'RULE_UNKNOWN_ANCHOR',
        boards: [],
        msg: `${opening} is bounded by ${other} across its plane, but an opening has no depth: bound it by parts or blocks.`,
      }
    }
  }
}

function empty(o: Opening, axis: Axis, bounds: [Located, Located]): RuleError {
  const key = AXES[axis]
  const parts = boardsOf(bounds)
  // each part in its own words (its width, say); the piece in the world's (taller)
  const larger = SIZE_WORDS[key][1]
  const fix =
    parts.length > 0 ? `Make ${shrinkParts(parts, axis)}, or make the piece ${larger}.` : `Make the piece ${larger}.`
  return {
    code: 'RULE_OPENING_EMPTY',
    boards: parts.map((b) => b.id),
    msg: `The opening “${o.name}” has no room between ${describeBound(bounds[0], key)} and ${describeBound(bounds[1], key)}. ${fix}`,
  }
}
