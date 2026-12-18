import { describe, it, expect } from 'vitest'
import type { Vec3 } from '@tenon/core'
import { drawCabinet } from '../drawing/cabinetScene.js'
import { boundsOf, cam, corners, dot, sortShapes } from '../drawing/projection.js'
import type { Cam, Shape } from '../drawing/projection.js'
import { readCabinet } from '../model/cabinet.js'
import { cabinet } from './fixtures.js'
import type { CabinetKey } from './fixtures.js'

// The painter's order on a cabinet (final review C1): a part in front on the screen is painted after
// the part it covers, in every StageBar view, on every starter cabinet, its fronts shown or hidden.

const must = <T,>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}

const drawn = (key: CabinetKey, fronts: boolean) => {
  const m = cabinet(key)
  const cab = must(readCabinet(m))
  const shapes = drawCabinet(m, cab, { apart: false, pick: null, hoverPart: null, lit: new Set(), dropFace: null, fronts }).shapes
  return { m, cab, shapes }
}

// The StageBar's views (Corner, Front, Side, Top) and the close-up's.
const VIEWS: [string, Cam][] = [
  ['Corner 30/14', cam(30, 14)],
  ['Front 0/0', cam(0, 0)],
  ['Side 90/0', cam(90, 0)],
  ['Top 0/88', cam(0, 88)],
  ['close-up −32/22', cam(-32, 22)],
]

describe('the paint order of the 18″ base cabinet at Corner', () => {
  for (const fronts of [true, false]) {
    it(`paints the case's Right side over the right slide spacer and the drawer box's right side (fronts ${fronts ? 'shown' : 'hidden'})`, () => {
      const { m, cab, shapes } = drawn('base_drawer_door', fronts)
      const blockType = (board: string): string | undefined => {
        const block = cab.blockOfPart.get(board)
        return cab.blocks.find((b) => b.id === block)?.type
      }
      const named = (name: string, type: string) => m.boards.filter((b) => b.name === name && blockType(b.id) === type)
      const caseRight = must(named('Right side', 'case')[0])
      const boxRight = must(named('Right side', 'drawer_box')[0])
      const midX = (id: string): number => {
        const { min, max } = boundsOf(must(shapes.find((s) => s.id === id)))
        return (min[0] + max[0]) / 2
      }
      const spacers = m.boards.filter((b) => b.name === 'Slide spacer').map((b) => b.id)
      expect(spacers.length).toBeGreaterThanOrEqual(2)
      const rightSpacer = spacers.reduce((a, b) => (midX(b) > midX(a) ? b : a))

      const order = sortShapes(shapes, cam(30, 14)).map((s) => s.id)
      const at = (id: string): number => {
        const i = order.indexOf(id)
        expect(i, id).toBeGreaterThanOrEqual(0)
        return i
      }
      expect(at(caseRight.id)).toBeGreaterThan(at(rightSpacer))
      expect(at(caseRight.id)).toBeGreaterThan(at(boxRight.id))
    })
  }
})

// ── The property: worked out here on its own, not with the painter's code ──────────────────

type P2 = [number, number]

// The convex hull of points on the screen (Andrew's monotone chain), anticlockwise.
function hull(pts: P2[]): P2[] {
  const ps = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const cross = (o: P2, a: P2, b: P2): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower: P2[] = []
  for (const p of ps) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 1e-12) lower.pop()
    lower.push(p)
  }
  const upper: P2[] = []
  for (const p of [...ps].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 1e-12) upper.pop()
    upper.push(p)
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)]
}

// Whether two convex outlines on the screen overlap by more than a hair (0.01″ on every axis).
function overlap(a: P2[], b: P2[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]
      const q = poly[(i + 1) % poly.length]
      const len = Math.hypot(q[0] - p[0], q[1] - p[1])
      if (len < 1e-9) continue
      const n: P2 = [-(q[1] - p[1]) / len, (q[0] - p[0]) / len]
      const span = (ps: P2[]) => {
        const d = ps.map((r) => r[0] * n[0] + r[1] * n[1])
        return [Math.min(...d), Math.max(...d)]
      }
      const [a0, a1] = span(a)
      const [b0, b1] = span(b)
      if (a1 <= b0 + 1e-2 || b1 <= a0 + 1e-2) return false
    }
  }
  return true
}

// Which of two boxes is behind along every axis that separates them: 1 when A is, −1 when B is, 0
// when no axis separates them or two disagree.
function behind(a: { min: Vec3; max: Vec3 }, b: { min: Vec3; max: Vec3 }, v: Vec3): number {
  let verdict = 0
  for (let i = 0; i < 3; i++) {
    if (Math.abs(v[i]) < 1e-6) continue
    let r = 0
    if (a.max[i] <= b.min[i] + 1e-6) r = v[i] > 0 ? 1 : -1
    else if (a.min[i] >= b.max[i] - 1e-6) r = v[i] > 0 ? -1 : 1
    if (r === 0) continue
    if (verdict !== 0 && verdict !== r) return 0
    verdict = r
  }
  return verdict
}

const KEYS: CabinetKey[] = ['base_drawer_door', 'base_drawers_pair', 'drawer_bank', 'sink_base', 'wall_pair']

describe('the paint order of every starter cabinet', () => {
  for (const key of KEYS) {
    for (const fronts of [true, false]) {
      it(`paints the part behind first wherever two parts overlap on the screen: ${key}, fronts ${fronts ? 'shown' : 'hidden'}`, () => {
        const { shapes } = drawn(key, fronts)
        const wrong: string[] = []
        for (const [view, c] of VIEWS) {
          const order = new Map(sortShapes(shapes, c).map((s, i) => [s, i]))
          const placed = shapes.map((sh: Shape) => {
            const box = boundsOf(sh)
            const outline = hull(corners(box.min, box.max).map((p): P2 => [dot(p, c.r), -dot(p, c.u)]))
            return { sh, box, outline }
          })
          for (let i = 0; i < placed.length; i++) {
            for (let j = i + 1; j < placed.length; j++) {
              const A = placed[i]
              const B = placed[j]
              const r = behind(A.box, B.box, c.v)
              if (r === 0 || !overlap(A.outline, B.outline)) continue
              const [back, front] = r === 1 ? [A.sh, B.sh] : [B.sh, A.sh]
              if (must(order.get(back)) > must(order.get(front))) wrong.push(`${view}: ${back.id} over ${front.id}`)
            }
          }
        }
        expect(wrong).toEqual([])
      })
    }
  }
})
