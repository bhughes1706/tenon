import { describe, it, expect } from 'vitest'
import { evaluateRules, hardwareBox, STARTER_HARDWARE, validateOps } from '@tenon/core'
import type { HardwarePlacementInput, HardwareType, Model, Op } from '@tenon/core'
import { cam, project } from '../drawing/projection.js'
import type { Shape } from '../drawing/projection.js'
import { readDoor } from '../model/door.js'
import {
  faceOf,
  hardwareDistanceOps,
  hardwareWords,
  hitOnFace,
  otherFaceOps,
  placeFromHit,
  trayNote,
} from '../model/hardwarePlace.js'
import type { FaceHit } from '../model/hardwarePlace.js'
import { change, starter } from './fixtures.js'

// Hardware on the door (digest §2.12, §4.6): where a click on a face puts an item, snapped as the
// mockup snaps it; its twin on the other face; the card's words; a typed distance; the tray's
// names. On the pocket door: the three-panel door, 42 × 80 × 1 3/4, 5″ stiles, a 5″ top rail.

const pocket = (): Model => evaluateRules(starter('Three-panel door')).model
const type = (kind: HardwareType['kind']): HardwareType => STARTER_HARDWARE.find((t) => t.kind === kind)!
const CUP = type('flush_pull')
const BAR = type('bar_pull')
const EDGE = type('edge_pull')

type Placed = HardwarePlacementInput & { id: string }
const placementOf = (ops: Op[]): Placed => {
  expect(ops).toHaveLength(1)
  const [op] = ops
  if (op.op !== 'add_hardware') throw new Error(`expected add_hardware, got ${op.op}`)
  return op.placement as Placed
}

// Places `t` at a hit and returns the model with it on, and the placement.
function place(m: Model, hit: FaceHit, t: HardwareType): { model: Model; p: Placed } {
  const out = placeFromHit(m, readDoor(m), hit, t)
  if (!('ops' in out)) throw new Error(`refused: ${out.refusal}`)
  return { model: evaluateRules(change(m, out.ops)).model, p: placementOf(out.ops) }
}

const front = (part: string, x: number, y: number): FaceHit => ({ part, axis: 2, sign: 1, point: [x, y, 1.75] })

describe('placeFromHit (digest §2.12)', () => {
  it('a flush pull on the left stile’s front at (2.2, 36.9) snaps to the stile’s centre line and to 36″ up (run.cjs #70)', () => {
    const m = pocket()
    const out = placeFromHit(m, readDoor(m), front('brd_stile_l', 2.2, 36.9), CUP)
    expect('ops' in out).toBe(true)
    const p = placementOf((out as { ops: Op[] }).ops)
    expect(p).toEqual({
      id: expect.stringMatching(/^hwp_/),
      type: CUP,
      on: 'brd_stile_l',
      face: 'front',
      u: { from: 'min', dist: 2.5 },
      v: { from: 'min', dist: 36 },
    })
    const after = evaluateRules(change(m, [{ op: 'add_hardware', placement: p }])).model
    const box = hardwareBox(after, after.hardware[0])
    expect(box.center[0]).toBeCloseTo(2.5, 9)
    expect(box.center[1]).toBeCloseTo(36, 9)
    expect(box.normal).toEqual([0, 0, 1])
  })

  it('a bar pull on the top rail at (20, 77.5): 20″ from the left edge, on the rail’s centre line', () => {
    const m = pocket()
    const { p } = place(m, front('brd_rail_top', 20, 77.5), BAR)
    expect([p.face, p.u, p.v]).toEqual(['front', { from: 'min', dist: 20 }, { from: 'min', dist: 77.5 }])
    // 0.4″ off the rail's centre line still lands on it; 1″ off the door's centre doesn't snap to it
    expect(place(m, front('brd_rail_top', 20, 77.9), BAR).p.v).toEqual({ from: 'min', dist: 77.5 })
  })

  it('across, it snaps to the door’s centre and measures from the nearer edge; up, from the bottom, to 1/16″', () => {
    const m = pocket()
    expect(place(m, front('brd_rail_top', 20.4, 77.5), BAR).p.u).toEqual({ from: 'min', dist: 21 })
    // the right stile's centre line, 2 1/2″ in from the right edge (the digest's x 40)
    expect(place(m, front('brd_stile_r', 40, 50), CUP).p.u).toEqual({ from: 'max', dist: 2.5 })
    // 1.6″ from 36″ is too far to snap; away from a snap it rounds to 1/16″
    expect(place(m, front('brd_stile_l', 2.5, 37.6), CUP).p.v).toEqual({ from: 'min', dist: 37.625 })
    expect(place(m, front('brd_rail_bottom', 12.03, 4.97), BAR).p).toMatchObject({
      u: { from: 'min', dist: 12 },
      v: { from: 'min', dist: 5 },
    })
  })

  it('an edge pull on the right stile’s outer edge: the face its rotation names, up the door, centred in the thickness', () => {
    const m = pocket()
    const { model, p } = place(m, { part: 'brd_stile_r', axis: 0, sign: 1, point: [42, 40, 1.2] }, EDGE)
    // The stile stands turned a quarter about z (and the right one is the left one's mirror image),
    // so the door's right edge is its local bottom.
    expect(p.face).toBe('bottom')
    expect([p.u, p.v]).toEqual([{ from: 'min', dist: 40 }, { from: 'min', dist: 0.875 }])
    const box = hardwareBox(model, model.hardware[0])
    expect(box.normal).toEqual([1, 0, 0])
    expect(box.center[0]).toBeCloseTo(42 + 0.0625, 9)
    expect(box.center[1]).toBeCloseTo(40, 9)
    expect(box.center[2]).toBeCloseTo(0.875, 9)
  })

  it('a panel or a copy is refused in the engine’s words: the first error validateOps gives', () => {
    const m = pocket()
    const engine = (on: string): string =>
      validateOps([{ op: 'add_hardware', placement: { type: CUP, on, face: 'front', u: { from: 'min', dist: 20 }, v: { from: 'min', dist: 20 } } }], m)
        .errors[0]
    const panel = placeFromHit(m, readDoor(m), front('brd_panel', 20, 20), CUP)
    expect(panel).toEqual({ refusal: engine('brd_panel') })
    expect(engine('brd_panel')).toMatch(/Panel is a floating panel/)
    const copy = placeFromHit(m, readDoor(m), front('brd_rail_mid__1', 20, 54), CUP)
    expect(copy).toEqual({ refusal: engine('brd_rail_mid__1') })
    expect(engine('brd_rail_mid__1')).toMatch(/Middle rail 2 is copy 1 of Middle rail/)
  })
})

describe('otherFaceOps (run.cjs #72–73)', () => {
  it('puts a twin on the back face, in the same place, until one is there', () => {
    const { model, p } = place(pocket(), front('brd_stile_l', 2.2, 36.9), CUP)
    const ops = otherFaceOps(model, p.id)
    expect(ops).not.toBeNull()
    const twin = placementOf(ops!)
    expect(twin).toEqual({ ...p, id: expect.stringMatching(/^hwp_/), face: 'back' })
    expect(twin.id).not.toBe(p.id)

    const both = evaluateRules(change(model, ops!)).model
    expect(hardwareBox(both, both.hardware[1]).normal).toEqual([0, 0, -1])
    expect(otherFaceOps(both, p.id)).toBeNull()
    expect(otherFaceOps(both, twin.id)).toBeNull()
  })

  it('an item on an edge, or one the model doesn’t have, has no other face', () => {
    const { model, p } = place(pocket(), { part: 'brd_stile_r', axis: 0, sign: 1, point: [42, 40, 1] }, EDGE)
    expect(otherFaceOps(model, p.id)).toBeNull()
    expect(otherFaceOps(model, 'hwp_nothing')).toBeNull()
  })
})

describe('hardwareWords (digest §4.6, run.cjs #71)', () => {
  it('a cup on the left stile: the face, then up the stile, then across it', () => {
    const { model, p } = place(pocket(), front('brd_stile_l', 2.2, 36.9), CUP)
    expect(hardwareWords(model, readDoor(model), p.id)).toEqual({
      sub: 'On the left stile, front face',
      place: '36″ up from the bottom of the door, 2 1/2″ from the left edge of the door.',
    })
  })

  it('a bar pull on the top rail: along the rail first; an edge pull: up, then centred in the thickness', () => {
    const bar = place(pocket(), front('brd_rail_top', 20, 77.5), BAR)
    expect(hardwareWords(bar.model, readDoor(bar.model), bar.p.id)).toEqual({
      sub: 'On the top rail, front face',
      place: '20″ from the left edge of the door, 77 1/2″ up from the bottom of the door.',
    })
    const edge = place(pocket(), { part: 'brd_stile_r', axis: 0, sign: 1, point: [42, 40, 1.2] }, EDGE)
    expect(hardwareWords(edge.model, readDoor(edge.model), edge.p.id)).toEqual({
      sub: 'On the right stile, right edge',
      place: '40″ up from the bottom of the door, centred in the thickness.',
    })
  })

  it('distances from the far edges: from the right edge, and down from the top', () => {
    const { model, p } = place(pocket(), front('brd_stile_r', 39.5, 36), CUP)
    const moved = evaluateRules(change(model, [{ op: 'update_hardware', id: p.id, patch: { v: { from: 'max', dist: 44 } } }])).model
    expect(hardwareWords(moved, readDoor(moved), p.id)).toEqual({
      sub: 'On the right stile, front face',
      place: '44″ down from the top of the door, 2 1/2″ from the right edge of the door.',
    })
  })
})

describe('hardwareDistanceOps', () => {
  it('moves one distance, keeping the edge it is measured from', () => {
    const { model, p } = place(pocket(), front('brd_stile_l', 2.2, 36.9), CUP)
    expect(hardwareDistanceOps(model, p.id, 'v', 30)).toEqual([
      { op: 'update_hardware', id: p.id, patch: { v: { from: 'min', dist: 30 } } },
    ])
    expect(hardwareDistanceOps(model, p.id, 'u', 3)).toEqual([
      { op: 'update_hardware', id: p.id, patch: { u: { from: 'min', dist: 3 } } },
    ])
    expect(hardwareDistanceOps(model, 'hwp_nothing', 'u', 3)).toEqual([])
  })
})

describe('trayNote (digest §1.6)', () => {
  it('splits a name at its comma; a hanger goes on the top edge, an edge pull on the leading edge', () => {
    expect(trayNote(CUP)).toEqual({ name: 'Flush cup pull', note: '2″ round', round: true })
    expect(trayNote(type('pocket_hanger'))).toEqual({ name: 'Pocket door hanger', note: 'Top edge', round: false })
    expect(trayNote(EDGE)).toEqual({ name: 'Edge pull', note: 'Leading edge', round: false })
    expect(trayNote(type('butt_hinge'))).toEqual({ name: 'Butt hinge', note: '3″', round: false })
    expect(trayNote(type('knob'))).toEqual({ name: 'Knob', note: '1¼″', round: true })
    expect(trayNote(BAR)).toEqual({ name: 'Bar pull', note: '5″', round: false })
  })
})

describe('reading the pointer', () => {
  it('faceOf reads a face path’s part, axis and sign; hardware and the background are no face', () => {
    const path = (attrs: Record<string, string>) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'path')
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v)
      return el
    }
    expect(faceOf(path({ 'data-part': 'brd_stile_l', 'data-axis': '2', 'data-sign': '1' }))).toEqual({ part: 'brd_stile_l', axis: 2, sign: 1 })
    expect(faceOf(path({ 'data-part': 'brd_stile_r', 'data-axis': '0', 'data-sign': '-1' }))).toEqual({ part: 'brd_stile_r', axis: 0, sign: -1 })
    expect(faceOf(path({ 'data-part': 'hw:hwp_1', 'data-axis': '2', 'data-sign': '1' }))).toBeNull()
    expect(faceOf(path({ 'data-part': 'brd_stile_l' }))).toBeNull()
    expect(faceOf(document.createElement('div'))).toBeNull()
    expect(faceOf(null)).toBeNull()
  })

  it('hitOnFace takes a point on the stage back to where it lies on the face, as if not pulled apart', () => {
    const m = pocket()
    const door = readDoor(m)!
    const c = cam(30, 14)
    const pr = { s: 7, ox: 300, oy: 650 }
    // the left stile's box as drawn, pulled apart: out along x by the tenon's 3″ and 2 1/2″
    const shapes: Shape[] = [{ id: 'brd_stile_l', kind: 'part', faces: [{ pts: [[-5.5, 0, 0], [-0.5, 80, 1.75]], n: [0, 0, 1], part: 'brd_stile_l', axis: 2, sign: 1 }], rgb: [0, 0, 0], stroke: '', strokeW: 0 }]
    const [sx, sy] = project([-3, 36, 1.75], c, pr)
    const hit = hitOnFace(shapes, m, door, true, { part: 'brd_stile_l', axis: 2, sign: 1 }, [sx, sy], c, pr)
    expect(hit?.part).toBe('brd_stile_l')
    expect(hit!.point[0]).toBeCloseTo(2.5, 9)
    expect(hit!.point[1]).toBeCloseTo(36, 9)
    expect(hit!.point[2]).toBeCloseTo(1.75, 9)
    expect(hitOnFace(shapes, m, door, true, { part: 'brd_rail_top', axis: 2, sign: 1 }, [sx, sy], c, pr)).toBeNull()
    // seen edge on, a face has no point to give
    expect(hitOnFace(shapes, m, door, true, { part: 'brd_stile_l', axis: 2, sign: 1 }, [sx, sy], cam(90, 0), pr)).toBeNull()
  })
})
