// Any model as plain boards (Review Focus 1): a v1 model of free boards, a piece that isn't a
// door, a door turned on its side. Each board is drawn as the engine places it, a box at its
// worldOBB corners (turned however it is turned), with its hardware. Nothing is pulled apart and
// nothing is hidden. A cabinet's boards that are not a door's are drawn the same way (boardShape,
// cabinetScene). Pure: no React.

import { worldOBB } from '@tenon/core'
import type { Board, Model, OBB, Vec3 } from '@tenon/core'
import { hardwareShapes, markDrop, paint, woodRgb } from './doorScene.js'
import type { DoorDrawing, DoorDrawOpts } from './doorScene.js'
import { nearestAxis } from './projection.js'
import type { Face, Shape } from './projection.js'

// The six faces of a turned box, each tagged with the world axis its normal is nearest.
function obbFaces({ center, axes, halfExtents: h }: OBB, part: string): Face[] {
  const at = (q: Vec3): Vec3 =>
    [0, 1, 2].map((i) => center[i] + q[0] * axes[0][i] * h[0] + q[1] * axes[1][i] * h[1] + q[2] * axes[2][i] * h[2]) as Vec3
  const faces: Face[] = []
  for (const a of [0, 1, 2] as const) {
    for (const sign of [-1, 1] as const) {
      const j = (a + 1) % 3
      const k = (a + 2) % 3
      const pts = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([qj, qk]) => {
        const q: Vec3 = [0, 0, 0]
        q[a] = sign
        q[j] = qj
        q[k] = qk
        return at(q)
      })
      const n: Vec3 = [axes[a][0] * sign, axes[a][1] * sign, axes[a][2] * sign]
      faces.push({ pts, n, part, ...nearestAxis(n) })
    }
  }
  return faces
}

// One board as the engine places it.
export const boardShape = (b: Board, o: DoorDrawOpts): Shape => ({
  id: b.id,
  kind: 'part',
  faces: markDrop(obbFaces(worldOBB(b), b.id), o.dropFace),
  ...paint(woodRgb(b.species), { part: b.id }, o),
})

export function drawGeneric(model: Model, o: DoorDrawOpts): DoorDrawing {
  const shapes: Shape[] = model.boards.map((b) => boardShape(b, o))
  shapes.push(...hardwareShapes(model, o, () => [0, 0, 0]))
  return { shapes, hidden: [], decals: [], badges: [] }
}
