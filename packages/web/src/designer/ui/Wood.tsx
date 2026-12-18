// The Wood select: a select of the solid woods (sheet goods are a case's stock, never its wood), the
// one a door on its own has on its card (build 1: Card.tsx) and the one a cabinet has (build 2a, Task
// 18b; plan D3), on the cabinet's card with nothing picked and on the face frame's card.
//
// A cabinet is one wood, its face frame's left stile's (core's cabinetWoodOf): the face frame, the
// doors and the fronts take it, and so do the slide supports, spacers and runners. Choosing one is
// core's setCabinetWood, one edit and one undo step; the case's sheet goods and the drawer boxes keep
// their own stock, which the line under it says. A locked part keeps its own wood, and a second line
// says which (core's lockedWoodNote). A phone changes nothing, so its cards have no select: the caller
// leaves CabinetWood out when read-only.

import { cabinetWoodOf, lockedWoodNote, setCabinetWood } from '@tenon/core'
import type { Model } from '@tenon/core'
import { Select } from '../../ui/kit.js'
import { useSpecies } from '../../lib/speciesApi.js'
import { useBlockEditReady, useCabinetEdit } from './useBlockEdit.js'
import { woodOf } from './useDesignerData.js'
import type { DesignerData } from './useDesignerData.js'

export const CABINET_WOOD = 'The face frame, the doors and the fronts. The case and the drawer boxes keep their own stock.'
const SAME_WOOD = 'It is that wood already.'

// "Wood" and a select of the solid woods, `value` among them (first, when it isn't one); `onPick` is
// given the species chosen.
export function WoodSelect({ data, value, disabled, onPick }: { data: DesignerData; value: string; disabled?: boolean; onPick: (species: string) => void }) {
  const species = useSpecies()
  const solid = species.filter((s) => s.kind === 'solid')
  return (
    <>
      <h3 className="ch">Wood</h3>
      <Select
        aria-label="Wood"
        value={value}
        disabled={disabled}
        style={{ minWidth: 220, height: 34, background: 'var(--dz-white)', color: 'var(--dz-text)', border: '1px solid var(--dz-ring)', borderRadius: 8 }}
        onChange={(e) => onPick(e.target.value)}
      >
        {!solid.some((s) => s.id === value) && <option value={value}>{woodOf(data, value)}</option>}
        {solid.map((s) => (
          <option key={s.id} value={s.id}>
            {s.common_name}
          </option>
        ))}
      </Select>
    </>
  )
}

// The cabinet's wood, with what takes it and what a lock kept. Nothing for a piece with no face frame.
// A choice that changes nothing (every part that would change is locked) says so as a refusal.
export function CabinetWood({ data, model }: { data: DesignerData; model: Model }) {
  const edit = useCabinetEdit()
  const wait = !useBlockEditReady()
  const wood = cabinetWoodOf(model)
  if (wood === null) return null
  const locked = lockedWoodNote(model)
  return (
    <>
      <WoodSelect
        data={data}
        value={wood}
        disabled={wait}
        onPick={(species) => edit((m, _shop, ids) => setCabinetWood(m, species, ids), (m) => lockedWoodNote(m) ?? SAME_WOOD)}
      />
      <p className="sub">{CABINET_WOOD}</p>
      {locked && <p className="sub">{locked}</p>}
    </>
  )
}
