// The card for what is picked (digest §1.4, §4), at the top of the side column: the whole piece
// when nothing is picked, else the part. A part's card is its title, its wood, where it sits, and
// what can be chosen about it: a rail's joints, a panel's stock and fit, the slab's strips, and a
// "shaped later" note for any of them. Every choice is one commit. A model that is not a door
// gets a plain card (its name, or the board's). A hardware pick is the hardware card's (Task 15),
// and the joint up close has its own card, which replaces this one while it is open (Task 14).

import type { Model } from '@tenon/core'
import { Select } from '../../ui/kit.js'
import { useSpecies } from '../../lib/speciesApi.js'
import { lower, sentence } from '../model/cutView.js'
import { railOf } from '../model/door.js'
import type { Door, DoorPart, RailWhich } from '../model/door.js'
import { speciesOps } from '../model/doorOps.js'
import { inT } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { NoteEditor } from './NoteEditor.js'
import { PanelCard, Strips } from './PanelCard.js'
import { RailCard } from './RailCard.js'
import { useDoorEdit } from './useCommit.js'
import { useDesignerData } from './useDesignerData.js'
import type { DesignerData } from './useDesignerData.js'

const HINT = 'Click a part on the drawing, or a row below, to see its sizes and choices.'
const WHOLE_DOOR = 'Show the whole door'
const WHOLE_PIECE = 'Show the whole piece' // a model that is not a door
const PLACES = {
  left: 'Runs the full height of the door on the left. The right stile mirrors it.',
  right: 'Mirrors the left stile. Change either one and both change.',
  top: 'Runs between the stiles, at the top of the door.',
  bottom: 'Runs between the stiles, at the bottom of the door.',
  panel: 'Fills the space between the rails and sits in the grooves.',
  slab: 'One glued-up board the size of the whole door.',
} as const

// The wood as the species table names it ("White Oak"), else the id the board carries.
const woodOf = (data: DesignerData, id: string): string => data.species[id]?.common_name ?? id

// Back to the whole piece: nothing picked, nothing open on it.
const unpick = (): void => useScreenStore.getState().set({ pick: null, why: null, noteEdit: false, editing: null })

function Head({ title, link }: { title: string; link?: string }) {
  return (
    <div className="cardhead">
      <h2>{title}</h2>
      {link && (
        <button className="lnk" onClick={unpick}>
          {link}
        </button>
      )}
    </div>
  )
}

// The door's wood: a select of the solid woods.
function Wood({ data, door }: { data: DesignerData; door: Door }) {
  const species = useSpecies()
  const edit = useDoorEdit()
  const solid = species.filter((s) => s.kind === 'solid')
  return (
    <>
      <h3 className="ch">Wood</h3>
      <Select
        aria-label="Wood"
        value={door.species}
        style={{ minWidth: 220, height: 34, background: 'var(--dz-white)', color: 'var(--dz-text)', border: '1px solid var(--dz-ring)', borderRadius: 8 }}
        onChange={(e) => edit((m) => speciesOps(m, e.target.value))}
      >
        {!solid.some((s) => s.id === door.species) && <option value={door.species}>{woodOf(data, door.species)}</option>}
        {solid.map((s) => (
          <option key={s.id} value={s.id}>
            {s.common_name}
          </option>
        ))}
      </Select>
    </>
  )
}

// Where a part sits on the door, in the digest's words; a copy says it is one.
function placeOf(door: Door, part: DoorPart): string {
  const copy = part.copyOf !== null
  switch (part.role) {
    case 'stile':
      return part.which === 'right' ? PLACES.right : PLACES.left
    case 'rail': {
      if (part.which !== 'mid') return part.which === 'bottom' ? PLACES.bottom : PLACES.top
      const n = door.nums.mid_rails ?? railOf(door, 'mid')?.ids.length ?? 1
      const where = `${n} middle rail${n === 1 ? '' : 's'}, spaced evenly between the bottom and top rails.`
      return where + (copy ? ' This one is a copy: a change here changes all of them.' : '')
    }
    case 'panel':
      return PLACES.panel + (copy ? ' This one is a copy: a change here changes every panel.' : '')
    case 'slab':
      return PLACES.slab
    default:
      return ''
  }
}

// A picked part of a door.
function PartCard({ data, model, door, part }: { data: DesignerData; model: Model; door: Door; part: DoorPart }) {
  const { board } = part
  const wood = sentence(woodOf(data, board.species))
  const thick = part.role === 'panel' || part.role === 'other' ? board.dims.t : door.size[2]
  const sub = `${wood}, ${inT(thick)} thick${part.role === 'panel' ? `, ${board.sawn === 'quarter' ? 'quartersawn' : 'flat-sawn'}` : ''}`
  const place = placeOf(door, part)
  const source = door.partById[part.source]?.board ?? board
  return (
    <section className="card">
      <Head title={part.name} link={WHOLE_DOOR} />
      <p className="sub">{sub}</p>
      {place && <p className="place">{place}</p>}
      {part.role === 'rail' && part.which && <RailCard model={model} door={door} which={part.which as RailWhich} />}
      {part.role === 'slab' && <Strips board={source} />}
      {part.role === 'panel' && <PanelCard data={data} door={door} />}
      <NoteEditor door={door} partId={part.id} />
    </section>
  )
}

// The whole door: its size and wood, where it started, and the wood to choose.
function DoorCard({ data, model, door }: { data: DesignerData; model: Model; door: Door }) {
  const [w, h, t] = door.size
  const from = model.piece?.from?.name
  const sub = `${inT(w)} × ${inT(h)} × ${inT(t)}, ${lower(woodOf(data, door.species))}.`
  return (
    <section className="card">
      <Head title={model.name} />
      <p className="sub">{sub + (from ? ` Started from the ${from} on the Doors shelf.` : '')}</p>
      <p className="place">{HINT}</p>
      <Wood data={data} door={door} />
    </section>
  )
}

// Any other model: its name, or the board picked.
function PlainCard({ data, model, id }: { data: DesignerData; model: Model; id: string | null }) {
  const board = model.boards.find((b) => b.id === id)
  const { l, w, t } = board?.dims ?? { l: 0, w: 0, t: 0 }
  return (
    <section className="card">
      <Head title={board?.name ?? model.name} link={board ? WHOLE_PIECE : undefined} />
      {board && <p className="sub">{`${sentence(woodOf(data, board.species))}, ${inT(l)} × ${inT(w)} × ${inT(t)}`}</p>}
      {model.boards.length > 0 && <p className="place">{HINT}</p>}
    </section>
  )
}

export function Card() {
  const data = useDesignerData()
  const pick = useScreenStore((s) => s.pick)
  const { model, door } = data
  if (!model) return null

  const id = pick && 'part' in pick ? pick.part : null
  const part = id && door ? door.partById[id] : undefined
  if (door && part) return <PartCard data={data} model={model} door={door} part={part} />
  if (door) return <DoorCard data={data} model={model} door={door} />
  return <PlainCard data={data} model={model} id={id} />
}
