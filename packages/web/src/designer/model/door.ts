// Reads a model as a door, from its block record (@tenon/core rules/blocks): a frame's stiles, its
// top and bottom rails and its tree of sections, each split by rails or mullions or filled with a
// panel or glass; or a slab. The screen's door parts (the numbers column, the joints and their
// close-up, the cut list's rows, the story stick) work from what this returns. A model with no
// block comes back null and the screen draws it as plain boards: the screen never works out what a
// door is from its boards.
//
// Frame of reference: x across the door, y up, z through the thickness (max = front face). Stiles
// and mullions stand along y, rails run along x. Pure: no React, and it never throws on a model it
// can't read.

import { findSection, partRoles, sectionBounds, worldAABB } from '@tenon/core'
import type { Block, Board, FrameBlock, Joint, Model, Section, Split, Vec3 } from '@tenon/core'

export type RailWhich = 'top' | 'bottom' | 'divider'
export type JointKind = 'mt' | 'twin' | 'stub' | 'loose' | 'butt'
export type PartRole = 'stile' | 'rail' | 'mullion' | 'panel' | 'glass' | 'stop' | 'slab' | 'other'

export interface DoorPart {
  id: string
  name: string
  role: PartRole
  which: RailWhich | 'left' | 'right' | null
  section: string | null // the section a divider's split divides, or a fill fills; null for the stiles, top and bottom rails
  copyOf: string | null // the board a repeat copied this from
  mirrorOf: string | null // the board this one is reflected from
  source: string // the id an edit of this part goes to: copyOf ?? mirrorOf ?? id
  box: { min: Vec3; max: Vec3 } // world bounding box
  board: Board
}

// A joint group: boards whose ends are joined one way, and are chosen together. The top rail, the
// bottom rail, or one split's dividers (its rails, or its mullions).
export interface DoorRail {
  key: string // 'top' | 'bottom' | the split's section id
  which: RailWhich
  dir: 'rails' | 'mullions' // rails run across the door, mullions up it
  ids: string[] // the boards, in layout order: from the bottom, or from the left
  joints: { left: string; right: string }[] // each board's two joints: its low end, then its high end (a mullion's bottom, then its top)
  kind: JointKind // the first board's low end's
  through: boolean // a tenon or double tenon through what it enters; never a stub, loose or butt joint
  haunchLen: number | null
}

export interface Door {
  kind: 'frame' | 'slab'
  block: Block
  name: string
  size: [number, number, number]
  nums: Record<string, number>
  species: string
  stileL: string | null
  stileR: string | null
  groups: DoorRail[] // the top rail, the bottom rail, then each split in layout order
  panels: string[] // every panel board, in layout order
  slab: string | null
  parts: DoorPart[] // every board, in model order
  partById: Record<string, DoorPart>
}

export function railOf(door: Door, key: string): DoorRail | null {
  return door.groups.find((g) => g.key === key) ?? null
}

// The group a board is one of, if any.
export function groupOf(door: Door, boardId: string): DoorRail | null {
  return door.groups.find((g) => g.ids.includes(boardId)) ?? null
}

// What a group's boards are, in the screen's words: "Top rail", "Middle rail", "Mullion".
export function groupWord(group: Pick<DoorRail, 'which' | 'dir'>): string {
  if (group.which === 'top') return 'Top rail'
  if (group.which === 'bottom') return 'Bottom rail'
  return group.dir === 'rails' ? 'Middle rail' : 'Mullion'
}

// What a part is called in a sentence about a joint it makes: what it is in the door (its block role),
// never a word of a name Brian may have typed. A "Left stile", a "Hinge stile" and a stile renamed
// "Stile B" are each a "stile"; "Mullion, top section" and "Centre post" (renamed) are each a
// "mullion". "part" for one that is not on the door.
const NOUNS: Record<PartRole, string> = {
  stile: 'stile',
  rail: 'rail',
  mullion: 'mullion',
  panel: 'panel',
  glass: 'glass',
  stop: 'glass stop',
  slab: 'door',
  other: 'part',
}
export function partNoun(part: Pick<DoorPart, 'role'> | undefined): string {
  return part ? NOUNS[part.role] : 'part'
}

// The part a group's low end goes into: a stile or a mullion for a rail (its left end), a rail for a
// mullion (its bottom end). Undefined when the group's first joint isn't on the model.
export function enteredPart(model: Model, door: Door, group: DoorRail): DoorPart | undefined {
  const joint = model.joints.find((j) => j.id === group.joints[0]?.left)
  return joint ? door.partById[joint.a] : undefined
}

// The group whose joint the close-up shows: a rail running across the door into the part at its
// left end (the top and bottom rails, and every split of rails). Null for any other key.
export function closeUpRail(door: Door, key: string): DoorRail | null {
  const group = railOf(door, key)
  return group?.dir === 'rails' ? group : null
}

// The split a group's key names (the section it divides); null for the top and bottom rails.
export function splitOf(door: Door, key: string): Split | null {
  if (door.block.type !== 'frame') return null
  return findSection(door.block, key)?.section.split ?? null
}

// A panel next to a board: the first panel, in layout order, whose section the board bounds.
export function panelBeside(door: Door, boardId: string): DoorPart | undefined {
  const block = door.block
  if (block.type !== 'frame') return undefined
  return door.panels
    .map((id) => door.partById[id])
    .find((p) => p?.section && Object.values(sectionBounds(block, p.section)).includes(boardId))
}

const RAILS: readonly JointKind[] = ['mt', 'twin']

function jointKind(j: Joint): JointKind | null {
  if (j.type === 'butt') return 'butt'
  if (j.type !== 'mortise_tenon') return null
  if (j.params.loose) return 'loose'
  if (j.params.stub) return 'stub'
  if (j.params.twin) return 'twin'
  return 'mt'
}

// The joint between a board's end and the part it goes into: `into` mortised, `board` tenoned.
const jointAt = (model: Model, into: string, board: string): Joint | undefined =>
  model.joints.find((j) => !j.generated && j.a === into && j.b === board)

// A group of boards running between `ends` (low, high), each joined to both. Null when a board
// lacks a joint at an end, or its first joint is of a kind the screen doesn't choose.
function readGroup(model: Model, key: string, which: RailWhich, dir: DoorRail['dir'], ids: string[], ends: [string, string]): DoorRail | null {
  const joints: { left: Joint; right: Joint }[] = []
  for (const id of ids) {
    const left = jointAt(model, ends[0], id)
    const right = jointAt(model, ends[1], id)
    if (!left || !right) return null
    joints.push({ left, right })
  }
  const first = joints[0]?.left
  const kind = first && jointKind(first)
  if (!first || !kind) return null
  const tenon = first.type === 'mortise_tenon' ? first.params : null
  return {
    key,
    which,
    dir,
    ids: [...ids],
    joints: joints.map((j) => ({ left: j.left.id, right: j.right.id })),
    kind,
    // A stub or loose tenon has no through form (the engine ignores the flag on one).
    through: RAILS.includes(kind) && tenon?.through === true,
    haunchLen: tenon?.haunch_len ?? null,
  }
}

// Every section of a frame, parents before the sections they hold, each split's from the low
// coordinate (the order core's sectionPlaces walks).
const sectionsOf = (s: Section): Section[] => [s, ...(s.split?.sections ?? []).flatMap(sectionsOf)]

// The frame's groups: the top rail and the bottom rail between the stiles, then each split's
// dividers between the two parts that bound its section along them.
function frameGroups(model: Model, block: FrameBlock): DoorRail[] {
  const { stile_l, stile_r, rail_top, rail_bottom } = block.parts
  const groups = [
    readGroup(model, 'top', 'top', 'rails', [rail_top], [stile_l, stile_r]),
    readGroup(model, 'bottom', 'bottom', 'rails', [rail_bottom], [stile_l, stile_r]),
  ]
  for (const s of sectionsOf(block.root)) {
    if (!s.split) continue
    const b = sectionBounds(block, s.id)
    const ends: [string, string] = s.split.dir === 'rails' ? [b.left, b.right] : [b.bottom, b.top]
    groups.push(readGroup(model, s.id, 'divider', s.split.dir, s.split.dividers, ends))
  }
  return groups.filter((g): g is DoorRail => g !== null)
}

// Every board a block names.
function namedBoards(block: Block): string[] {
  if (block.type === 'slab') return [block.parts.slab]
  const inside = sectionsOf(block.root).flatMap((s) => [
    ...(s.split?.dividers ?? []),
    ...(s.fill ? [s.fill.board, ...(s.fill.kind === 'glass' ? s.fill.stops : [])] : []),
  ])
  return [...Object.values(block.parts), ...inside]
}

// A board's part on the door, from its role in the block.
function roleOf(block: Block, roles: ReturnType<typeof partRoles>, id: string): Pick<DoorPart, 'role' | 'which' | 'section'> {
  if (block.type === 'slab') return block.parts.slab === id ? { role: 'slab', which: null, section: null } : OTHER
  const r = roles.get(id)
  switch (r?.role) {
    case 'stile':
      return { role: 'stile', which: r.side, section: null }
    case 'rail':
      return { role: 'rail', which: r.which, section: null }
    case 'divider':
      return { role: r.dir === 'rails' ? 'rail' : 'mullion', which: 'divider', section: r.section }
    case 'panel':
    case 'glass':
    case 'stop':
      return { role: r.role, which: null, section: r.section }
    default:
      return OTHER
  }
}
const OTHER = { role: 'other', which: null, section: null } as const

export function readDoor(model: Model): Door | null {
  const piece = model.piece
  const block = (model.blocks ?? [])[0]
  if (!piece || !block) return null
  const byId = new Map(model.boards.map((b) => [b.id, b]))
  if (!namedBoards(block).every((id) => byId.has(id))) return null

  const roles = partRoles(block)
  const parts: DoorPart[] = model.boards.map((board) => {
    const copyOf = board.generated?.from ?? null
    const mirrorOf = board.place?.kind === 'mirror' ? board.place.of : null
    return {
      id: board.id,
      name: board.name,
      ...roleOf(block, roles, copyOf ?? board.id), // a copy plays its source's part
      copyOf,
      mirrorOf,
      source: copyOf ?? mirrorOf ?? board.id,
      box: worldAABB(board),
      board,
    }
  })

  const frame = block.type === 'frame' ? block : null
  const lead = byId.get(frame ? frame.parts.stile_l : (block as Extract<Block, { type: 'slab' }>).parts.slab)!
  const panels = frame
    ? sectionsOf(frame.root).flatMap((s) => (s.fill?.kind === 'panel' ? [s.fill.board] : []))
    : []

  return {
    kind: block.type,
    block,
    name: model.name,
    size: [...piece.size],
    nums: Object.fromEntries(piece.numbers.map((n) => [n.name, n.value])),
    species: lead.species,
    stileL: frame?.parts.stile_l ?? null,
    stileR: frame?.parts.stile_r ?? null,
    groups: frame ? frameGroups(model, frame) : [],
    panels,
    slab: block.type === 'slab' ? block.parts.slab : null,
    parts,
    partById: Object.fromEntries(parts.map((p) => [p.id, p])),
  }
}
