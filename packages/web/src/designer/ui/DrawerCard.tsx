// The card for a picked drawer of a cabinet (build 2a, Task 18; cabinets design §6.3): its front or its
// box picked. Its title says where it is ("Drawer · upper"), and it shows:
//   - the box's size, the engine's box, each size a button that says where it comes from (core's
//     drawerBoxWhy: the opening less the slide's clearances, the longest slide that fits);
//   - the slide, from the Hardware shelf's slides or wooden runners (setDrawerSlide), which resizes
//     the box;
//   - the front applied to the box or the box's own (setDrawerFront), the box's front and back joints
//     (setDrawerJoint), and the front's style, a slab or a door from the Doors shelf (setDrawerFront);
//   - a step to its opening.
// Each choice is one edit, one undo step; a choice the engine can't make says why. Read-only (a
// phone): the box's size and the choices as words.

import { useState } from 'react'
import { HardwareTypeSchema, holderOf, setDrawerFront, setDrawerJoint, setDrawerSlide, whatOf, woodenRunners, drawerBoxWhy } from '@tenon/core'
import type { DrawerBackJoint, DrawerFrontJoint, HardwareType, Model, RuleResult } from '@tenon/core'
import { useHowIBuild } from '../../lib/useHowIBuild.js'
import { Select } from '../../ui/kit.js'
import type { Cabinet } from '../model/cabinet.js'
import { frac, inT } from '../model/inches.js'
import { BlockLine, Chips, SELECT_STYLE, Segs, stepUp, useShelf, whereWords } from './BlockLine.js'
import type { Choice } from './BlockLine.js'
import { DoorsSelect, notASlide } from './OpeningCard.js'
import { pickOpening } from './transitions.js'
import { useBlockEditReady, useCabinetEdit } from './useBlockEdit.js'

const FRONT: readonly Choice<'applied' | 'integral'>[] = [
  { key: 'applied', label: 'Applied' },
  { key: 'integral', label: 'Integral' },
]
const FRONT_JOINTS: readonly Choice<DrawerFrontJoint>[] = [
  { key: 'half_blind', label: 'Half-blind dovetails' },
  { key: 'through', label: 'Through dovetails' },
  { key: 'box', label: 'Box joints' },
  { key: 'rabbet', label: 'Rabbet' },
  { key: 'dowels', label: 'Dowels' },
]
const BACK_JOINTS: readonly Choice<DrawerBackJoint>[] = [
  { key: 'dado', label: 'Dado' },
  { key: 'through', label: 'Through dovetails' },
  { key: 'box', label: 'Box joints' },
  { key: 'rabbet', label: 'Rabbet' },
]
const RUNNERS = 'runners' // the slide select's wooden runners
const INTEGRAL = "Only a slab drawer front can be the box's own front (integral): give it a slab front too, or keep the front applied."
const AXES = [
  { i: 0, says: 'wide', why: 'w' },
  { i: 1, says: 'tall', why: 'h' },
  { i: 2, says: 'deep', why: 'd' },
] as const

// The Hardware shelf's slides, by library id.
function useSlides(on: boolean): { id: string; type: HardwareType }[] {
  return useShelf('hardware', on).flatMap((item) => {
    const parsed = HardwareTypeSchema.safeParse(item.hardware_type)
    return parsed.success && whatOf(parsed.data) === 'slide' ? [{ id: item.id, type: parsed.data }] : []
  })
}

// The same slide: by its key, else its name.
const sameSlide = (a: HardwareType, b: HardwareType): boolean => (a.key && b.key ? a.key === b.key : a.name === b.name)

export function DrawerCard({ model, result, cabinet, blockId, readOnly }: { model: Model; result: RuleResult | null; cabinet: Cabinet; blockId: string; readOnly: boolean }) {
  const edit = useCabinetEdit()
  const wait = !useBlockEditReady()
  const { shop } = useHowIBuild()
  const slides = useSlides(!readOnly)
  const [why, setWhy] = useState<'w' | 'h' | 'd' | null>(null)
  const held = holderOf(model, blockId)
  const fill = held?.section.fill
  const ff = held?.block.id ?? ''
  const section = held?.section.id ?? ''
  const where = held ? whereWords(model, ff, section) : ''
  const head = <BlockLine title={`Drawer${where ? ` · ${where}` : ''}`} {...stepUp(cabinet, blockId)} />
  if (fill?.kind !== 'drawer') return <section className="card">{head}</section>

  const boxBlock = model.blocks?.find((b) => b.id === fill.box)
  const frontBlock = model.blocks?.find((b) => b.id === fill.front)
  const choices = boxBlock?.type === 'drawer_box' ? boxBlock.choices : null
  const box = cabinet.blocks.find((b) => b.id === fill.box)?.box ?? null
  const whys = result ? drawerBoxWhy(model, result.explain, fill.box) : { w: '', h: '', d: '' }
  const sizes = box ? AXES.map((a) => ({ ...a, v: box.max[a.i] - box.min[a.i] })) : []

  const slideValue = whatOf(fill.slide) === 'runners' ? RUNNERS : (slides.find((s) => sameSlide(s.type, fill.slide))?.id ?? '')
  const chooseSlide = (value: string) => {
    const slide = value === RUNNERS ? woodenRunners(shop) : slides.find((s) => s.id === value)?.type
    if (slide) edit((m, shop, ids) => setDrawerSlide(m, ff, section, slide, shop, ids), notASlide(slide))
  }
  const frontEdit = (change: Parameters<typeof setDrawerFront>[3], why: string) =>
    edit((m, shop, ids) => setDrawerFront(m, ff, section, change, shop, ids), why)

  return (
    <section className="card">
      {head}
      {sizes.length === 3 && (
        <p className="sub">
          {'Box '}
          {sizes.map((s, k) => (
            <span key={s.i}>
              {k > 0 && ' × '}
              {readOnly ? (
                frac(s.v).s
              ) : (
                <button className="lnk" aria-label={`Why the box is ${inT(s.v)} ${s.says}`} aria-expanded={why === s.why} onClick={() => setWhy(why === s.why ? null : s.why)}>
                  {frac(s.v).s}
                </button>
              )}
            </span>
          ))}
          {' (from the opening and the slide)'}
        </p>
      )}
      {!readOnly && why && whys[why] && <p className="place">{whys[why]}</p>}
      {readOnly ? (
        <div className="crow">
          <span className="clab">Slide</span>
          <span className="cval">{fill.slide.name}</span>
        </div>
      ) : (
        <>
          <h3 className="ch">Slide</h3>
          <Select aria-label="Slide" value={slideValue} disabled={wait} style={SELECT_STYLE} onChange={(e) => chooseSlide(e.target.value)}>
            {slideValue === '' && <option value="">{fill.slide.name}</option>}
            {slides.map((s) => (
              <option key={s.id} value={s.id}>
                {s.type.name}
              </option>
            ))}
            <option value={RUNNERS}>Wooden runners</option>
          </Select>
        </>
      )}
      <Segs label="Front" choices={FRONT} on={fill.attached} wait={wait} readOnly={readOnly} onPick={(attached) => frontEdit({ attached }, attached === 'integral' ? INTEGRAL : "The front can't be applied to this box.")} />
      {choices && (
        <>
          <Chips
            label="Front joint"
            choices={FRONT_JOINTS}
            on={choices.front_joint}
            wait={wait}
            readOnly={readOnly}
            onPick={(j) => edit((m, _shop, ids) => setDrawerJoint(m, ff, section, 'front', j, ids), "The box's front can't take that joint.")}
          />
          <Chips
            label="Back joint"
            choices={BACK_JOINTS}
            on={choices.back_joint}
            wait={wait}
            readOnly={readOnly}
            onPick={(j) => edit((m, _shop, ids) => setDrawerJoint(m, ff, section, 'back', j, ids), "The box's back can't take that joint.")}
          />
        </>
      )}
      {!readOnly && (
        <>
          <DoorsSelect
            label="Front style"
            first={frontBlock?.type === 'slab' ? { key: 'slab', label: 'Slab' } : { key: '', label: 'Pick a style' }}
            extra={[{ key: 'slab', label: 'Slab' }]}
            onOther={() => frontEdit({ style: 'slab' }, 'The front is a slab already.')}
            onDoor={(door) => frontEdit({ style: door }, "The front can't take that style.")}
          />
          <div className="rowbtns">
            <button className="lnk" onClick={() => pickOpening(ff, section)}>
              This opening
            </button>
          </div>
        </>
      )}
    </section>
  )
}
