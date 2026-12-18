// The whole door as shapes for the stage (digest §2.6, §2.7, §7.3), ported from the scene block
// of the approved mockup (Main.dc.html, the whole-door branch; the joint close-up is
// jointScene's). Every box comes from the engine: each part's box from readDoor (worldAABB), the
// tenons from jointLayout's bands, hardware from hardwareBox. Pure: no React. The stage sorts the
// shapes for its camera (sortShapes) and draws them.
//
// What the screen decides, and only that:
//   - A rail's box runs into the stiles as far as its tenons go; it is drawn between the stiles'
//     faces, and its tenons as their own boxes (stuck out when pulled apart, dashed when hidden).
//   - Pulled apart, the stiles move out along x by 2 1/2″ past the tips of the deepest tenon, the
//     panels forward by the door's thickness and 2 1/2″; the rails stay. Hardware moves with its
//     part.
//   - Colours and outlines: the wood's colour (the panels 0.96 of it, a pane of glass the glass colour,
//     translucent, and its stops wood like any other part), lilac when picked, mixed toward lilac when
//     lit, a dark outline when hovered. A pane keeps its fill when picked, lit or hovered: the outline
//     says which.

import { hardwareBox, worldOBB } from '@tenon/core'
import type { Board, Model, Vec3 } from '@tenon/core'
import { blockBoxOf, groupOf } from '../model/door.js'
import type { Door, DoorPart, DoorRail } from '../model/door.js'
import { boardEnds, haunchDepth } from '../model/joinery.js'
import type { BoardEnd, RailEnd } from '../model/joinery.js'
import { LOOSE_RGB, METAL_RGB, PICK_RGB, panelRgb, woodRgb } from './paint.js'
import { boxEdges, boxFaces, mix, nearestAxis, prismFaces, shade, showsTo } from './projection.js'
import type { Cam, Face, RGB, Shape } from './projection.js'

export { LOOSE_RGB, METAL_RGB, PICK_RGB, woodRgb }

const VIOLET = '#5B3FD1' // the picked part's outline
const LIT = '#6A50DA' // a lit part's outline
const HOVER = '#20252B' // the hovered part's outline
const DROP_FILL = 'rgb(176,160,240)' // the face hardware would drop on
const DECAL_TONE = 0.62 // grooves and glue lines
const APART_GAP = 2.5 // in — between parts pulled apart
const GLASS_FILL = 'var(--dz-glass)' // designer.css: #cfe0e6, a pale blue-grey
const GLASS_OPACITY = 0.6
const GLASS_RGB: RGB = [207, 224, 230] // #cfe0e6 again: the base its outline is shaded from
const ROUND = new Set(['flush_pull', 'knob']) // hardware drawn as a 20-sided prism; any other kind (a slide, a concealed hinge) as a box

// How the stage draws `hidden` (digest §7.3): never violet.
export const HIDDEN_LINE = { stroke: '#56606B', width: 1.4, dash: '5 4' } as const

export interface DoorDrawOpts {
  apart: boolean
  // what is picked (screenStore Pick): the drawing marks a picked part or piece of hardware, and a
  // cabinet's opening its outline (cabinetScene); a block picked marks nothing
  pick: { part?: string; hw?: string; block?: string; opening?: { block: string; section: string } } | null
  hoverPart: string | null // a face's part: a board id, or hwPart(id) for hardware
  lit: Set<string> // the parts a hovered number or cut row lights
  dropFace: { part: string; axis: number; sign: number } | null
  cam?: Cam // the stage's view: hidden outlines keep only the faces turned toward it
}

// - shapes: unsorted; the stage sorts them for its camera.
// - hidden: segments the stage draws dashed (a picked rail's tenons inside the stiles).
// - decals: drawn on a part's face right after that face, so later shapes cover them: each
//   decal's faces name the part (the shape with that id), axis and sign of the face it lies on.
//   A groove is one filled face, shaded like the face (`rgb` is already darkened); a face's
//   glue lines are one decal of two-point faces, stroked in `stroke`.
// - badges: "Shaped later" marks, at the centre of a part's front face.
export interface DoorDrawing {
  shapes: Shape[]
  hidden: [Vec3, Vec3][]
  decals: Shape[]
  badges: { part: string; at: Vec3; text: string }[]
}

type Box = { min: Vec3; max: Vec3 }
type Look = Pick<Shape, 'rgb' | 'stroke' | 'strokeW'>

const ZERO: Vec3 = [0, 0, 0]
const moved = (b: Box, d: Vec3): Box => ({
  min: [b.min[0] + d[0], b.min[1] + d[1], b.min[2] + d[2]],
  max: [b.max[0] + d[0], b.max[1] + d[1], b.max[2] + d[2]],
})

// The face part id a piece of hardware's faces carry.
export const hwPart = (id: string): string => `hw:${id}`

// ── Colour ──────────────────────────────────────────────────────────────────

// How a shape is drawn: picked, lit, hovered or plain (digest §7.3).
export function paint(base: RGB, who: { part: string } | { hw: string }, o: DoorDrawOpts): Look {
  const part = 'part' in who ? who.part : null
  const hw = 'hw' in who ? who.hw : null
  const picked = (part !== null && o.pick?.part === part) || (hw !== null && o.pick?.hw === hw)
  if (picked) return { rgb: [...PICK_RGB], stroke: VIOLET, strokeW: 1.7 }
  if (part !== null && o.lit.has(part)) return { rgb: mix(base, PICK_RGB, 0.55), stroke: LIT, strokeW: 1.4 }
  if (o.hoverPart !== null && o.hoverPart === (hw !== null ? hwPart(hw) : part)) return { rgb: base, stroke: HOVER, strokeW: 1.5 }
  return { rgb: base, stroke: shade(base, 0.48), strokeW: 0.8 }
}

// Fills the face hardware would drop on.
export function markDrop(faces: Face[], drop: DoorDrawOpts['dropFace']): Face[] {
  if (drop) for (const f of faces) if (f.part === drop.part && f.axis === drop.axis && f.sign === drop.sign) f.fill = DROP_FILL
  return faces
}

// ── Hardware ────────────────────────────────────────────────────────────────

// Every piece of hardware at the engine's box, moved as the board it sits on was moved. One the
// engine can't place (its board is gone) is left out, and so is one on a board `shows` leaves out (a
// cabinet's hidden fronts). Each box is placed from the block boxes worked out once for the model
// (door.ts blockBoxOf): a cabinet's many hinges are not an evaluation each.
export function hardwareShapes(
  model: Model,
  o: DoorDrawOpts,
  offsetOf: (boardId: string) => Vec3,
  shows: (boardId: string) => boolean = () => true,
): Shape[] {
  const out: Shape[] = []
  const boxOf = blockBoxOf(model)
  for (const p of model.hardware ?? []) {
    if (!shows(p.on)) continue
    let hb: ReturnType<typeof hardwareBox>
    try {
      hb = hardwareBox(model, p, boxOf)
    } catch {
      continue
    }
    const d = offsetOf(p.on)
    const c: Vec3 = [hb.center[0] + d[0], hb.center[1] + d[1], hb.center[2] + d[2]]
    const { axis } = nearestAxis(hb.normal)
    const across = ([0, 1, 2] as const).filter((i) => i !== axis)[0]
    const part = hwPart(p.id)
    const faces = ROUND.has(p.type.kind)
      ? prismFaces(c, axis, hb.size[across] / 2, hb.size[axis], 20, part)
      : boxFaces(
          [c[0] - hb.size[0] / 2, c[1] - hb.size[1] / 2, c[2] - hb.size[2] / 2],
          [c[0] + hb.size[0] / 2, c[1] + hb.size[1] / 2, c[2] + hb.size[2] / 2],
          part,
        )
    out.push({ id: p.id, kind: 'hw', faces, ...paint(METAL_RGB, { hw: p.id }, o) })
  }
  return out
}

// ── Parts ───────────────────────────────────────────────────────────────────

const overlaps = (a: Box, b: Box): boolean =>
  [0, 1, 2].every((i) => a.min[i] < b.max[i] - 1e-9 && b.min[i] < a.max[i] - 1e-9)

// What shows of each part: its box, but a rail's or a mullion's only as far as the faces of the
// parts its ends go into (a rail's the stiles, a mullion's the rails).
function bodies(model: Model, door: Door): Map<string, Box> {
  const out = new Map<string, Box>()
  for (const p of door.parts) out.set(p.id, { min: [...p.box.min], max: [...p.box.max] })
  for (const g of door.groups) {
    const axis = g.dir === 'rails' ? 0 : 1 // the way the group's boards run
    g.ids.forEach((id, i) => {
      const own = door.partById[id]
      const b = out.get(id)
      if (!own || !b) return
      for (const jid of [g.joints[i].left, g.joints[i].right]) {
        const into = door.partById[model.joints.find((j) => j.id === jid)?.a ?? '']
        if (!into || !overlaps(own.box, into.box)) continue
        const below = into.box.min[axis] + into.box.max[axis] < own.box.min[axis] + own.box.max[axis] // at the low end
        if (below) b.min[axis] = Math.max(b.min[axis], into.box.max[axis])
        else b.max[axis] = Math.min(b.max[axis], into.box.min[axis])
      }
    })
  }
  return out
}

// The groups of rails across the door: their tenons are the ones drawn pulled apart.
const railGroups = (door: Door): DoorRail[] => door.groups.filter((g) => g.dir === 'rails')

// Both ends of every rail running across the door, each laid out from its own joint.
const railEnds = (model: Model, door: Door): BoardEnd[] =>
  railGroups(door).flatMap((r) => r.ids.flatMap((id) => boardEnds(model, door, r, id) ?? []))

// How far each part moves when the door is pulled apart (digest §2.7): the stiles clear the deepest
// tenon that goes into a stile, whichever end of whichever rail it is.
export function apartOffsets(model: Model, door: Door, apart: boolean): (p: DoorPart) => Vec3 {
  if (!apart || door.kind !== 'frame') return () => ZERO
  const intoStile = railEnds(model, door).filter((e) => e.into?.role === 'stile')
  const deepest = Math.max(0, ...intoStile.map((e) => e.end?.lay.depth ?? 0))
  const dx = deepest + APART_GAP
  const dz = door.size[2] + APART_GAP
  return (p) => {
    if (p.role === 'stile') return p.which === 'left' ? [-dx, 0, 0] : [dx, 0, 0]
    if (p.role === 'panel' || p.role === 'glass') return [0, 0, dz] // a pane comes forward like a panel; its stops stay
    return ZERO
  }
}

const rect = (axis: 0 | 1 | 2, at: number, range: Record<number, [number, number]>): Vec3[] => {
  const j = (axis + 1) % 3
  const k = (axis + 2) % 3
  return [
    [range[j][0], range[k][0]],
    [range[j][1], range[k][0]],
    [range[j][1], range[k][1]],
    [range[j][0], range[k][1]],
  ].map(([pj, pk]) => {
    const p: Vec3 = [0, 0, 0]
    p[axis] = at
    p[j] = pj
    p[k] = pk
    return p
  })
}

// The board's edge grooves, as darker strips on the faces they are cut in: as wide as the
// groove, where it sits across the thickness, the length of what shows.
function grooveDecals(part: string, board: Board, b: Box, rgb: RGB): Shape[] {
  const { axes } = worldOBB(board)
  const thick = nearestAxis(axes[2]).axis
  const out: Shape[] = []
  board.edge_grooves.forEach((g, i) => {
    const local = g.edge === 'left' || g.edge === 'right' ? 0 : 1
    const outward = g.edge === 'right' || g.edge === 'top' ? 1 : -1
    const { axis, sign } = nearestAxis([axes[local][0] * outward, axes[local][1] * outward, axes[local][2] * outward])
    if (axis === thick) return
    const along = 3 - axis - thick
    const mid = (b.min[thick] + b.max[thick]) / 2 + g.offset * axes[2][thick]
    const range: Record<number, [number, number]> = {
      [along]: [b.min[along], b.max[along]],
      [thick]: [mid - g.width / 2, mid + g.width / 2],
    }
    const n: Vec3 = [0, 0, 0]
    n[axis] = sign
    out.push({
      id: `${part}:groove:${i}`,
      kind: 'part',
      faces: [{ pts: rect(axis, sign > 0 ? b.max[axis] : b.min[axis], range), n, part, axis, sign }],
      rgb: rgb.map((c) => c * DECAL_TONE) as RGB,
      stroke: 'none',
      strokeW: 0,
    })
  })
  return out
}

// A glued-up board's joints between its strips, along the grain, on its two faces.
function glueDecals(part: string, board: Board, b: Box, rgb: RGB): Shape[] {
  const strips = board.glue_up?.strips ?? 1
  if (!(strips > 1)) return []
  const { axes } = worldOBB(board)
  const thick = nearestAxis(axes[2]).axis
  const grain = nearestAxis(axes[board.grain === 'x' ? 0 : 1]).axis
  if (grain === thick) return []
  const across = 3 - thick - grain
  return ([1, -1] as const).map((sign) => {
    const at = sign > 0 ? b.max[thick] : b.min[thick]
    const n: Vec3 = [0, 0, 0]
    n[thick] = sign
    const faces: Face[] = []
    for (let s = 1; s < strips; s++) {
      const p0: Vec3 = [0, 0, 0]
      p0[thick] = at
      p0[across] = b.min[across] + ((b.max[across] - b.min[across]) * s) / strips
      p0[grain] = b.min[grain]
      const p1: Vec3 = [...p0]
      p1[grain] = b.max[grain]
      faces.push({ pts: [p0, p1], n, part, axis: thick, sign })
    }
    return { id: `${part}:glue:${sign}`, kind: 'part' as const, faces, rgb, stroke: shade(rgb, DECAL_TONE), strokeW: 0.9 }
  })
}

// ── Tenons ──────────────────────────────────────────────────────────────────

// The boxes a rail's ends carry, each end from the engine's layout of its own joint (a rail from a
// stile into a mullion has the door's tenon at one end and the shorter divider tenon at the other):
// each tenon band as deep as the mortise, the haunch (and the stub between double tenons) as long as
// the model says the haunch runs, all as thick as the tenon, centred where the rail and the part it
// goes into overlap. `b` is the rail as drawn: its ends are the shoulders. A loose tenon runs as far
// back into the rail, unless pulled apart (it is glued into the rail first). A butt end has none.
function tenonBoxes(door: Door, [low, high]: [BoardEnd, BoardEnd], b: Box, apart: boolean): (Box & { loose: boolean })[] {
  return [...(low.end ? endBoxes(door, low.end, b, 'low', apart) : []), ...(high.end ? endBoxes(door, high.end, b, 'high', apart) : [])]
}

// The boxes one end carries: at the rail's left end (`low`) or its right.
function endBoxes(door: Door, end: RailEnd, b: Box, side: 'low' | 'high', apart: boolean): (Box & { loose: boolean })[] {
  const { lay } = end
  const rail = door.partById[end.board.id]?.box ?? b
  const stile = door.partById[end.stile.id]?.box ?? rail
  const mid = (Math.max(rail.min[2], stile.min[2]) + Math.min(rail.max[2], stile.max[2])) / 2
  const z: [number, number] = [mid - lay.tenonThk / 2, mid + lay.tenonThk / 2]
  const bands = lay.tenonBands.map((y) => ({ y, len: lay.depth }))
  const hd = haunchDepth(end)
  if (lay.haunchBand && hd !== null) {
    bands.push({ y: lay.haunchBand, len: hd })
    if (lay.gapBand) bands.push({ y: lay.gapBand, len: hd })
  }
  return bands.map(({ y, len }) => {
    const back = lay.loose && !apart ? len : 0
    return side === 'low'
      ? { min: [b.min[0] - len, y[0], z[0]] as Vec3, max: [b.min[0] + back, y[1], z[1]] as Vec3, loose: lay.loose }
      : { min: [b.max[0] - back, y[0], z[0]] as Vec3, max: [b.max[0] + len, y[1], z[1]] as Vec3, loose: lay.loose }
  })
}

// The picked rail's tenons, hidden in the stiles, as segments for the stage to dash, each once
// (a tenon and its haunch share an edge). With the stage's camera, the outlines of the faces
// turned toward the viewer, as the mockup dashed them; without one, every edge of each box.
function hiddenTenons(model: Model, door: Door, o: DoorDrawOpts, drawn: Map<string, Box>): [Vec3, Vec3][] {
  const id = o.pick?.part
  if (o.apart || !id || door.partById[id]?.role !== 'rail') return []
  const rail = groupOf(door, id)
  const ends = rail && boardEnds(model, door, rail, id)
  const b = drawn.get(id)
  if (!ends || !b) return []
  const c = o.cam
  const segs = tenonBoxes(door, ends, b, false).flatMap((t) => (c ? facingEdges(t, c) : boxEdges(t.min, t.max)))
  const seen = new Set<string>()
  return segs.filter(([p, q]) => {
    const key = [p.join(','), q.join(',')].sort().join(' ')
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// The edges of a box's faces turned toward the camera.
function facingEdges(t: Box, c: Cam): [Vec3, Vec3][] {
  return boxFaces(t.min, t.max, '')
    .filter((f) => showsTo(f, c))
    .flatMap((f) => f.pts.map((p, i): [Vec3, Vec3] => [p, f.pts[(i + 1) % f.pts.length]]))
}

// ── The door ────────────────────────────────────────────────────────────────

export function drawDoor(model: Model, door: Door, o: DoorDrawOpts): DoorDrawing {
  const { drawing, offset } = doorParts(model, door, o)
  drawing.shapes.push(...hardwareShapes(model, o, (boardId) => {
    const p = door.partById[boardId]
    return p ? offset(p) : ZERO
  }))
  return drawing
}

// A door's own parts, as drawDoor draws them, without the piece's hardware: a cabinet draws each of its
// doors this way, and its hardware once (cabinetScene).
export const drawDoorParts = (model: Model, door: Door, o: DoorDrawOpts): DoorDrawing => doorParts(model, door, o).drawing

function doorParts(model: Model, door: Door, o: DoorDrawOpts): { drawing: DoorDrawing; offset: (p: DoorPart) => Vec3 } {
  const body = bodies(model, door)
  const offset = apartOffsets(model, door, o.apart)
  const drawn = new Map<string, Box>()
  const shapes: Shape[] = []
  const decals: Shape[] = []

  for (const p of door.parts) {
    const b = moved(body.get(p.id) ?? p.box, offset(p))
    drawn.set(p.id, b)
    const glass = p.role === 'glass'
    const look = paint(glass ? GLASS_RGB : p.role === 'panel' ? panelRgb(p.board.species) : woodRgb(p.board.species), { part: p.id }, o)
    shapes.push({
      id: p.id,
      kind: 'part',
      faces: markDrop(boxFaces(b.min, b.max, p.id), o.dropFace),
      ...look,
      ...(glass ? { fill: GLASS_FILL, fillOpacity: GLASS_OPACITY } : {}),
    })
    decals.push(...grooveDecals(p.id, p.board, b, look.rgb), ...glueDecals(p.id, p.board, b, look.rgb))
  }

  if (o.apart && door.kind === 'frame') {
    for (const rail of railGroups(door)) {
      for (const id of rail.ids) {
        const ends = boardEnds(model, door, rail, id)
        const b = drawn.get(id)
        if (!ends || !b) continue
        const wood = woodRgb(door.partById[id].board.species)
        tenonBoxes(door, ends, b, true).forEach((t, i) => {
          shapes.push({
            id: `${id}:t${i}`,
            kind: t.loose ? 'loose' : 'tenon',
            faces: boxFaces(t.min, t.max, id),
            ...paint(t.loose ? LOOSE_RGB : wood, { part: id }, o),
          })
        })
      }
    }
  }

  const badges: DoorDrawing['badges'] = []
  for (const p of door.parts) {
    const note = (door.partById[p.source] ?? p).board.shape_note // a copy or mirror shows its source's
    const b = drawn.get(p.id)
    if (!note || !b) continue
    badges.push({ part: p.id, at: [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, b.max[2]], text: `Shaped later: ${note}` })
  }

  return { drawing: { shapes, hidden: hiddenTenons(model, door, o, drawn), decals, badges }, offset }
}
