// The card for a cabinet's case (build 2a, Task 18; cabinets design §6.4): its size, the engine's box,
// and how it is built: its top (stretchers or a solid top: setCaseTop), its back (inset in a rabbet or
// full: setCaseBack, each as thick as the case's back or How I build says), its base (a separate base,
// notched sides, or none: setCaseBase) and the joints of its sides (setCaseJoint). Each choice is one
// edit, one undo step. Notched sides are drawn plain until shapes come (build 3), which the card says.
// A step to its inside: the case's first opening. Read-only (a phone): its size and its choices in
// words.

import { blockById, findNumber, setCaseBack, setCaseBase, setCaseJoint, setCaseTop } from '@tenon/core'
import type { CaseJoint, Model } from '@tenon/core'
import { useHowIBuild } from '../../lib/useHowIBuild.js'
import type { Cabinet } from '../model/cabinet.js'
import { inT } from '../model/inches.js'
import { BlockLine, Chips, Segs, stepUp, wordsOf } from './BlockLine.js'
import type { Choice } from './BlockLine.js'
import { pickOpening } from './transitions.js'
import { useBlockEditReady, useCabinetEdit } from './useBlockEdit.js'

const TOP: readonly Choice<'stretchers' | 'solid'>[] = [
  { key: 'stretchers', label: 'Stretchers' },
  { key: 'solid', label: 'Solid top' },
]
const BASE: readonly Choice<'separate' | 'notched' | 'none'>[] = [
  { key: 'separate', label: 'Separate base' },
  { key: 'notched', label: 'Notched sides' },
  { key: 'none', label: 'None' },
]
const JOINTS: readonly Choice<CaseJoint>[] = [
  { key: 'dado', label: 'Dado' },
  { key: 'rabbet', label: 'Rabbet' },
  { key: 'screws', label: 'Screws' },
  { key: 'dowels', label: 'Dowels' },
  { key: 'pocket_screws', label: 'Pocket screws' },
  { key: 'dovetails', label: 'Dovetails' },
]
export const NOTCHED_NOTE = 'Notched sides are drawn plain until shapes come.'

export function CaseCard({ model, cabinet, readOnly }: { model: Model; cabinet: Cabinet; readOnly: boolean }) {
  const edit = useCabinetEdit()
  const wait = !useBlockEditReady()
  const { shop } = useHowIBuild()
  const id = cabinet.caseId
  const block = blockById(model, id)
  const head = <BlockLine title={wordsOf(cabinet, id)} {...stepUp(cabinet, id)} />
  if (block?.type !== 'case') return <section className="card">{head}</section>

  const { choices } = block
  const box = cabinet.blocks.find((b) => b.id === id)?.box
  // The back it has shows its own thickness; the other, How I build's.
  const backT = findNumber(model, id, 'back_t')?.value
  const backs: Choice<'inset' | 'full'>[] = [
    { key: 'inset', label: `Inset ${inT(choices.back === 'inset' && backT !== undefined ? backT : shop.cases.back_t)}` },
    { key: 'full', label: `Full ${inT(choices.back === 'full' && backT !== undefined ? backT : shop.cases.full_back_t)}` },
  ]
  const inside = cabinet.openings.find((o) => o.block === id)

  return (
    <section className="card">
      {head}
      {box && <p className="sub">{[0, 1, 2].map((i) => inT(box.max[i] - box.min[i])).join(' × ')}</p>}
      <Segs label="Top" choices={TOP} on={choices.top} wait={wait} readOnly={readOnly} onPick={(top) => edit((m, shop, ids) => setCaseTop(m, id, top, shop, ids), "The case's top can't be changed.")} />
      <Segs label="Back" choices={backs} on={choices.back} wait={wait} readOnly={readOnly} onPick={(back) => edit((m, shop, ids) => setCaseBack(m, id, back, shop, ids), "The case's back can't be changed.")} />
      <Segs label="Base" choices={BASE} on={choices.base} wait={wait} readOnly={readOnly} onPick={(base) => edit((m, shop, ids) => setCaseBase(m, id, base, shop, ids), "The case's base can't be changed.")} />
      {choices.base === 'notched' && <p className="place">{NOTCHED_NOTE}</p>}
      <Chips label="Case joints" choices={JOINTS} on={choices.joint} wait={wait} readOnly={readOnly} onPick={(joint) => edit((m, _shop, ids) => setCaseJoint(m, id, joint, ids), "The case's sides can't take that joint.")} />
      {!readOnly && inside && (
        <div className="rowbtns">
          <button className="lnk" onClick={() => pickOpening(id, inside.section)}>
            The inside
          </button>
        </div>
      )}
    </section>
  )
}
