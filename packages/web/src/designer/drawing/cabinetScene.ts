// A cabinet as shapes for the stage (build 2a, Task 19; cabinets design §5.9): every board as the
// engine places it, its doors and drawer fronts drawn as doors, its hardware with the hinges and
// pulls, and the openings that can be picked as faint outlines. Pure: no React. The stage sorts the
// shapes for its camera (sortShapes) and draws them, as it does a door's.
//
// What it draws:
//   - Each front (a door, a pair's two doors, a fixed front, a drawer front: core's door blocks) through
//     the door's own drawing (doorScene drawDoorParts, with readDoor's Door), so its panels, glass,
//     grooves and glue lines look as on a door. Every other board (the case, the face frame, the drawer
//     boxes, the supports) is drawn as genericScene draws a board, at the engine's place.
//   - The hardware once, each piece at the engine's box (doorScene hardwareShapes).
//   - With the fronts hidden (`fronts` false), no board of a front is drawn, nor the hardware on one: the
//     case's inside shows.
//   - Each open opening of the face frame, and with the fronts hidden each section of the case's inside,
//     as a faint outline: one face, the engine's rectangle (CabinetOpening.rect) in the front plane of its
//     block's box (the engine's too). Its face names no part; it carries the opening, "<block>:<section>",
//     which a click on it picks. A picked opening's outline is marked as a picked part is.
// The screen works out no size or place: every box, rectangle and plane is the engine's.
//
// An outline lies in the front plane of its block, in front of what sits in the opening, yet what sits in
// it must stay on top, to be seen and picked through it (layOutlines). Which boards bound an opening and
// which sit in it is read from the engine's records, never from the order the camera paints them in:
//   - bounding it: the case's carcass (its parts but the slide supports), and for a section of the face
//     frame the face frame's stiles and rails, and the dividers of the splits round the section;
//   - in it: everything else (the shelves and the partitions a section holds, the slide supports, the
//     drawer boxes with their spacers and runners, the face frame in front of the case's inside, the
//     fronts and the hardware).
// The stage paints the drawing in its order, then each outline over it, then, clipped to the opening,
// everything in it once more in the same order: in the opening the outline is over what bounds it and
// under what sits in it, whichever way the drawing is turned, and outside it nothing changes. A click
// where the opening is empty picks the opening; a click on what sits in it picks that. The opening is
// what is seen through it: the case's inside through its front (what is in it is in front of its
// carcass, which closes round it); a face frame's opening through the face frame's thickness, its
// rectangle in the frame's front plane and in its back plane both (the engine's box), so the frame's
// own edges, which are in front of what is behind it, stay on top.
//
// A cabinet is never pulled apart: its doors stay hung, as its sizes on the drawing are (dims.ts).

import { blockById, blockParts, sectionPlaces } from '@tenon/core'
import type { Model, Section, Vec3 } from '@tenon/core'
import type { Cabinet, CabinetBlock, CabinetOpening } from '../model/cabinet.js'
import { readDoor } from '../model/door.js'
import { drawDoorParts, hardwareShapes } from './doorScene.js'
import type { DoorDrawing, DoorDrawOpts } from './doorScene.js'
import { boardShape } from './genericScene.js'
import { PICK_RGB } from './paint.js'
import type { RGB, Shape } from './projection.js'

export type CabinetDrawOpts = DoorDrawOpts & { fronts: boolean }

const ZERO: Vec3 = [0, 0, 0]
const OUTLINE_FILL = 'var(--dz-violet)' // designer.css: #5B3FD1
const OUTLINE_RGB: RGB = [91, 63, 209] // #5B3FD1 again, for a shape's base colour
const OUTLINE = { plain: { stroke: '#9C8FD6', strokeW: 1, fillOpacity: 0.08 }, picked: { stroke: '#5B3FD1', strokeW: 1.7, fillOpacity: 0.24 } }

// A front: a door (one on its own, or one of a pair), a fixed front or a drawer front. Read from the
// cabinet's blocks, whose `use` is read with its default.
const isFront = (b: CabinetBlock): boolean => b.type === 'slab' || (b.type === 'frame' && b.use === 'door')

// Whether what is picked is a front, or on one, so hiding the fronts takes it off the drawing: a front, a
// board of one, or the hardware on one. An opening, the case's inside among them, stays picked.
export function pickOnFront(model: Model, cabinet: Cabinet, pick: DoorDrawOpts['pick']): boolean {
  if (!pick) return false
  const front = (block: string | undefined): boolean => cabinet.blocks.some((b) => b.id === block && isFront(b))
  const boardOn = (id: string | undefined): boolean => id !== undefined && front(cabinet.blockOfPart.get(id))
  if (pick.block !== undefined) return front(pick.block)
  if (pick.part !== undefined) return boardOn(pick.part)
  if (pick.hw !== undefined) return boardOn(model.hardware.find((h) => h.id === pick.hw)?.on)
  return false
}

// The openings drawn as outlines: the face frame's open ones, and with the fronts hidden the case's.
const outlined = (cabinet: Cabinet, o: CabinetDrawOpts): CabinetOpening[] =>
  cabinet.openings.filter((op) => (op.block === cabinet.faceFrameId && op.fill.kind === 'open') || (!o.fronts && op.block === cabinet.caseId))

// An opening's outline: its rectangle in the front plane of its block's box. None when the engine gave
// the block no box.
function outlineOf(cabinet: Cabinet, op: CabinetOpening, o: CabinetDrawOpts): Shape[] {
  const box = cabinet.blocks.find((b) => b.id === op.block)?.box
  if (!box) return []
  const z = box.max[2]
  const [x0, y0] = op.rect.min
  const [x1, y1] = op.rect.max
  const opening = `${op.block}:${op.section}`
  const picked = o.pick?.opening?.block === op.block && o.pick.opening.section === op.section
  const look = picked ? OUTLINE.picked : OUTLINE.plain
  return [
    {
      id: `opening:${opening}`,
      kind: 'opening',
      faces: [{ pts: [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], n: [0, 0, 1], part: '', axis: 2, sign: 1, opening }],
      rgb: picked ? [...PICK_RGB] : OUTLINE_RGB,
      stroke: look.stroke,
      strokeW: look.strokeW,
      fill: OUTLINE_FILL,
      fillOpacity: look.fillOpacity,
    },
  ]
}

export function drawCabinet(model: Model, cabinet: Cabinet, o: CabinetDrawOpts): DoorDrawing {
  const hung = { ...o, apart: false }
  const fronts = cabinet.blocks.filter(isFront).map((b) => b.id)
  const frontIds = new Set(fronts)
  const hidden = (boardId: string): boolean => !o.fronts && frontIds.has(cabinet.blockOfPart.get(boardId) ?? '')

  const out: DoorDrawing = { shapes: [], hidden: [], decals: [], badges: [] }
  const asDoor = new Set<string>() // the boards drawn as a door's parts
  if (o.fronts) {
    for (const id of fronts) {
      const door = readDoor(model, id)
      if (!door) continue // a front the screen can't read as a door: its boards are drawn as boards
      const drawn = drawDoorParts(model, door, hung)
      out.shapes.push(...drawn.shapes)
      out.hidden.push(...drawn.hidden)
      out.decals.push(...drawn.decals)
      out.badges.push(...drawn.badges)
      for (const p of door.parts) asDoor.add(p.id)
    }
  }
  for (const b of model.boards) if (!asDoor.has(b.id) && !hidden(b.id)) out.shapes.push(boardShape(b, hung))
  out.shapes.push(...hardwareShapes(model, hung, () => ZERO, (on) => !hidden(on)))
  for (const op of outlined(cabinet, o)) out.shapes.push(...outlineOf(cabinet, op, o))
  return out
}

// The boards that bound the opening `<block>:<section>`, from the engine's records (see above): the case's
// carcass, and for a section of another block (the face frame) that block's own parts; then the dividers
// of every split the section is in. Read as the screen reads a stored record: a list it lacks is none.
export function boundingBoards(model: Model, cabinet: Cabinet, block: string, section: string): Set<string> {
  const out = new Set<string>()
  const caseRecord = blockById(model, cabinet.caseId)
  if (caseRecord?.type === 'case') {
    const supports = new Set((caseRecord.parts.supports ?? []).map((s) => s.board))
    for (const id of blockParts(caseRecord)) if (!supports.has(id)) out.add(id)
  }
  const own = blockById(model, block)
  if (own?.type !== 'frame' && own?.type !== 'case') return out
  if (own.type === 'frame') for (const id of blockParts(own)) out.add(id)
  const parentOf = new Map<string, Section | null>(sectionPlaces(own).map((p) => [p.section.id, p.parent]))
  for (let up = parentOf.get(section) ?? null; up; up = parentOf.get(up.id) ?? null) for (const id of up.split?.dividers ?? []) out.add(id)
  return out
}

// What the stage paints, in order: the drawing, then for each outline (the case's first: its plane is
// behind the face frame's) the outline, and clipped to its opening (`clips`, each a shape whose face the
// layer is clipped to, all of them at once) every shape that doesn't bound it, in the drawing's order.
// `ordered` is sortShapes' (back to front). A drawing with no outline is one layer.
export interface Layer {
  shapes: Shape[]
  clips: Shape[]
}

export function layOutlines(model: Model, cabinet: Cabinet, ordered: Shape[]): Layer[] {
  const drawing = ordered.filter((s) => s.kind !== 'opening')
  const outlines = ordered.filter((s) => s.kind === 'opening')
  if (outlines.length === 0) return [{ shapes: ordered, clips: [] }]
  const keyOf = (s: Shape): string => s.faces[0]?.opening ?? ''
  const blockOf = (s: Shape): string => keyOf(s).slice(0, keyOf(s).indexOf(':'))
  const inCase = (s: Shape): boolean => blockOf(s) === cabinet.caseId
  // The outline's rectangle in the back plane of its block's box: the far end of a face frame's opening.
  const atBack = (outline: Shape): Shape[] => {
    const box = cabinet.blocks.find((b) => b.id === blockOf(outline))?.box
    if (!box || inCase(outline)) return []
    const z = box.min[2]
    return [{ ...outline, faces: outline.faces.map((f) => ({ ...f, pts: f.pts.map(([x, y]): Vec3 => [x, y, z]) })) }]
  }
  const layers: Layer[] = [{ shapes: drawing, clips: [] }]
  for (const outline of [...outlines.filter(inCase), ...outlines.filter((s) => !inCase(s))]) {
    const key = keyOf(outline)
    const bounding = boundingBoards(model, cabinet, blockOf(outline), key.slice(key.indexOf(':') + 1))
    layers.push({ shapes: [outline], clips: [] })
    layers.push({ shapes: drawing.filter((s) => !(s.kind === 'part' && bounding.has(s.id))), clips: [outline, ...atBack(outline)] })
  }
  return layers
}
