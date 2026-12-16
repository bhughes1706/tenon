// Reads a model as a door. The designer screen's door-specific parts (the numbers column, middle
// rails, the close-up, the story stick) only work on a model that is a frame-and-panel door or a
// slab door, so this is the one place that decides, from the model's own placements and joints.
// Anything else comes back null and the screen draws it as plain boards.
//
// Frame of reference: x across the door, y up, z through the thickness (max = front face). Stiles
// stand along y, rails run along x. Pure: no React, and it never throws on a model it can't read.

import { localAxisAlong, worldAABB } from '@tenon/core'
import type { Anchor, AxisRule, Board, Joint, Model, Vec3 } from '@tenon/core'

export type RailWhich = 'top' | 'bottom' | 'mid'
export type JointKind = 'mt' | 'twin' | 'stub' | 'loose' | 'butt'
export type PartRole = 'stile' | 'rail' | 'panel' | 'slab' | 'other'

export interface DoorPart {
  id: string
  name: string
  role: PartRole
  which: RailWhich | 'left' | 'right' | null
  copyOf: string | null // the board a repeat or fill copied this from
  mirrorOf: string | null // the board this one is reflected from
  source: string // the id an edit of this part goes to: copyOf ?? mirrorOf ?? id
  box: { min: Vec3; max: Vec3 } // world bounding box
  board: Board
}

export interface DoorRail {
  which: RailWhich
  ids: string[] // the source rail first, then its copies in index order
  joints: { left: string; right: string } // the source rail's two joint ids
  kind: JointKind
  through: boolean // a tenon or double tenon through the stile; never a stub, loose or butt joint
  haunchLen: number | null
}

export interface Door {
  kind: 'frame' | 'slab'
  name: string
  size: [number, number, number]
  nums: Record<string, number>
  species: string
  stileL: string | null
  stileR: string | null
  rails: DoorRail[] // top, bottom, mid order; mid only when present
  panels: string[] // every panel board, each source followed by its copies
  panelSource: string | null // the first panel board that is not a copy
  slab: string | null
  parts: DoorPart[] // every board, in model order
  partById: Record<string, DoorPart>
}

export function railOf(door: Door, which: RailWhich): DoorRail | null {
  return door.rails.find((r) => r.which === which) ?? null
}

const RAIL_ORDER: RailWhich[] = ['top', 'bottom', 'mid']

const isAnchor = (a: Anchor, of: string, at: Anchor['at']): boolean => a.of === of && a.at === at
const axesOf = (b: Board) => (b.place?.kind === 'axes' ? b.place : null)

// A rule that runs from the piece's min to its max on its axis.
const spansPiece = (r: AxisRule): boolean => r.rule === 'span' && isAnchor(r.from, 'piece', 'min') && isAnchor(r.to, 'piece', 'max')

// The one board that fills the piece's whole box, on its own: a slab door.
function slabBoard(model: Model): Board | null {
  const own = model.boards.filter((b) => !b.generated)
  if (own.length !== 1) return null
  const [b] = own
  const p = axesOf(b)
  if (b.kind !== 'panel' || b.panel_fit || !p) return null
  return spansPiece(p.x) && spansPiece(p.y) && spansPiece(p.z) ? b : null
}

// Where a rail stands on the door, from its y rule: against the top, against the bottom, or
// repeated (or divided) between them.
function railWhich(b: Board): RailWhich | null {
  const y = axesOf(b)?.y
  if (!y) return null
  if (y.rule === 'repeat' || y.rule === 'divide') return 'mid'
  if (y.rule !== 'at') return null
  if (y.mine === 'max' && isAnchor(y.to, 'piece', 'max')) return 'top'
  if (y.mine === 'min' && isAnchor(y.to, 'piece', 'min')) return 'bottom'
  return null
}

function jointKind(j: Joint): JointKind | null {
  if (j.type === 'butt') return 'butt'
  if (j.type !== 'mortise_tenon') return null
  if (j.params.loose) return 'loose'
  if (j.params.stub) return 'stub'
  if (j.params.twin) return 'twin'
  return 'mt'
}

const copiesOf = (boards: Board[], source: Board): Board[] =>
  boards.filter((b) => b.generated?.from === source.id).sort((p, q) => p.generated!.index - q.generated!.index)

export function readDoor(model: Model): Door | null {
  const piece = model.piece
  if (!piece) return null

  const slab = slabBoard(model)
  const frame = slab ? null : readFrame(model)
  const lead = slab ?? frame?.stileL
  if (!lead) return null

  // Every board, with the role it plays; a copy plays its source's.
  const roles = new Map<string, Pick<DoorPart, 'role' | 'which'>>()
  if (slab) roles.set(slab.id, { role: 'slab', which: null })
  if (frame) {
    roles.set(frame.stileL.id, { role: 'stile', which: 'left' })
    roles.set(frame.stileR.id, { role: 'stile', which: 'right' })
    for (const r of frame.rails) roles.set(r.board.id, { role: 'rail', which: r.which })
    for (const p of frame.panelSources) roles.set(p.id, { role: 'panel', which: null })
  }
  const parts: DoorPart[] = model.boards.map((board) => {
    const copyOf = board.generated?.from ?? null
    const mirrorOf = board.place?.kind === 'mirror' ? board.place.of : null
    const role = roles.get(copyOf ?? board.id) ?? { role: 'other' as const, which: null }
    return {
      id: board.id,
      name: board.name,
      ...role,
      copyOf,
      mirrorOf,
      source: copyOf ?? mirrorOf ?? board.id,
      box: worldAABB(board),
      board,
    }
  })

  const rails: DoorRail[] = (frame?.rails ?? []).map((r) => ({
    which: r.which,
    ids: [r.board.id, ...copiesOf(model.boards, r.board).map((c) => c.id)],
    joints: { left: r.left.id, right: r.right.id },
    kind: r.kind,
    // A stub or loose tenon has no through form (the engine ignores the flag on one).
    through: (r.kind === 'mt' || r.kind === 'twin') && r.left.type === 'mortise_tenon' && r.left.params.through === true,
    haunchLen: r.left.type === 'mortise_tenon' ? (r.left.params.haunch_len ?? null) : null,
  }))
  const panelSources = frame?.panelSources ?? []

  return {
    kind: slab ? 'slab' : 'frame',
    name: model.name,
    size: [...piece.size],
    nums: Object.fromEntries(piece.numbers.map((n) => [n.name, n.value])),
    species: lead.species,
    stileL: frame?.stileL.id ?? null,
    stileR: frame?.stileR.id ?? null,
    rails,
    panels: panelSources.flatMap((p) => [p.id, ...copiesOf(model.boards, p).map((c) => c.id)]),
    panelSource: panelSources[0]?.id ?? null,
    slab: slab?.id ?? null,
    parts,
    partById: Object.fromEntries(parts.map((p) => [p.id, p])),
  }
}

type FrameRail = { which: RailWhich; board: Board; left: Joint; right: Joint; kind: JointKind }
type Frame = { stileL: Board; stileR: Board; rails: FrameRail[]; panelSources: Board[] }

// A frame door: a left stile fixed to the piece's left edge, its mirror, rails spanning
// between them, each joined to both stiles. Null when any of that is missing or ambiguous.
function readFrame(model: Model): Frame | null {
  const own = model.boards.filter((b) => !b.generated) // a copy follows its source

  const lefts = own.filter((b) => {
    const p = axesOf(b)
    return p?.x.rule === 'at' && isAnchor(p.x.to, 'piece', 'min') && localAxisAlong(b, 1) === 0
  })
  if (lefts.length !== 1) return null
  const stileL = lefts[0]
  const rights = own.filter((b) => b.place?.kind === 'mirror' && b.place.of === stileL.id && b.place.axis === 'x')
  if (rights.length !== 1) return null
  const stileR = rights[0]

  const found = new Map<RailWhich, Board>()
  for (const b of own) {
    const x = axesOf(b)?.x
    if (x?.rule !== 'span' || !isAnchor(x.from, stileL.id, 'max') || !isAnchor(x.to, stileR.id, 'min')) continue
    const which = railWhich(b)
    if (!which || found.has(which) || localAxisAlong(b, 0) !== 0) return null // one a side, running along x
    found.set(which, b)
  }
  if (!found.has('top') || !found.has('bottom')) return null

  const rails: FrameRail[] = []
  for (const which of RAIL_ORDER) {
    const board = found.get(which)
    if (!board) continue
    const joint = (stile: Board) => model.joints.find((j) => !j.generated && j.a === stile.id && j.b === board.id)
    const left = joint(stileL)
    const right = joint(stileR)
    const kind = left && jointKind(left)
    if (!left || !right || !kind) return null
    rails.push({ which, board, left, right, kind })
  }

  return { stileL, stileR, rails, panelSources: own.filter((b) => b.place?.kind === 'fills') }
}
