// The card for a cabinet's face frame (build 2a, Task 18; cabinets design §6.2): its size, the engine's
// box, and its joint, the same at every rail and mullion end (core's setFaceFrameJoint: pocket screws,
// mortise and tenon, loose tenons or dowels), one edit and one undo step. A face frame's rail or
// mullion has the same four on its card (RailCard, DividerCard: FaceFrameJoint), not a door rail's
// five, and no close-up. The face frame is fixed to the case as How I build has it, which the card
// says. Its wood is the cabinet's, chosen here as on the cabinet's card (Task 18b: Wood.tsx). Read-only
// (a phone): its size, its joint in words, and how it is fixed, and no wood to choose.

import type { Model } from '@tenon/core'
import type { Cabinet } from '../model/cabinet.js'
import { readFaceFrame } from '../model/door.js'
import type { Door } from '../model/door.js'
import { FACE_FRAME_JOINTS, faceFrameJoint, faceFrameJointOps } from '../model/doorOps.js'
import { inT } from '../model/inches.js'
import { BlockLine, Chips, stepUp, wordsOf } from './BlockLine.js'
import { useBlockEdit, useBlockEditReady } from './useBlockEdit.js'
import type { DesignerData } from './useDesignerData.js'
import { CabinetWood } from './Wood.js'

export const FIXED_NOTE = 'Fixed to the case with glue and pocket screws from inside the case.'

// The face frame's joint as four chips, on the face frame's card and on each of its rails' and
// mullions' cards. `door`: the face frame, read as a door (door.ts readFaceFrame).
export function FaceFrameJoint({ model, door, readOnly }: { model: Model; door: Door; readOnly: boolean }) {
  const edit = useBlockEdit()
  const wait = !useBlockEditReady()
  const id = door.block.id
  return (
    <Chips
      label="Joint"
      choices={FACE_FRAME_JOINTS}
      on={faceFrameJoint(model, door)}
      wait={wait}
      readOnly={readOnly}
      onPick={(joint) =>
        edit((m, shop, ids) => {
          const ff = readFaceFrame(m, id)
          return ff ? faceFrameJointOps(m, ff, joint, shop, ids) : []
        })
      }
    />
  )
}

export function FaceFrameCard({ data, model, cabinet, door, readOnly }: { data: DesignerData; model: Model; cabinet: Cabinet; door: Door; readOnly: boolean }) {
  const id = door.block.id
  const [w, h, t] = door.size
  return (
    <section className="card">
      <BlockLine title={wordsOf(cabinet, id)} {...stepUp(cabinet, id)} />
      <p className="sub">{`${inT(w)} × ${inT(h)} × ${inT(t)}`}</p>
      <FaceFrameJoint model={model} door={door} readOnly={readOnly} />
      <p className="place">{FIXED_NOTE}</p>
      {!readOnly && <CabinetWood data={data} model={model} />}
    </section>
  )
}
