// The card for what is picked (digest §1.4, §4), at the top of the side column: the whole piece
// when nothing is picked, else the part. A part's card is its title, its wood, where it sits, and
// what can be chosen about it: a rail's joints, a middle rail's or mullion's split (DividerCard), a
// panel's stock and fit and how to divide it or fill it with glass, a pane of glass's (or its stops')
// way of being held (GlassCard), the slab's strips, and a "shaped later" note for any of them. Every choice is one commit. A model that is not a door
// gets a plain card (its name, or the board's). Hardware picked on a door has its own card
// (HardwareCard). While a joint is up close its own card (JointCard) stands in place of all of
// these. Read-only (a phone), each card says what the part is and where it sits, and offers no
// choice, stepper or note editor, nor the hint that promises choices.
//
// On a cabinet the door is the one the pick is in (useDesignerData): a part of a door or a drawer front
// in a face frame opening has its door's cards, which read that door's block and nothing else of the
// piece. Anything else picked on a cabinet (the face frame, the case, an opening) gets the plain card.

import type { Model } from '@tenon/core'
import { Select } from '../../ui/kit.js'
import { useSpecies } from '../../lib/speciesApi.js'
import { lower, sentence } from '../model/cutView.js'
import { closeUpRail, groupOf } from '../model/door.js'
import type { Door, DoorPart } from '../model/door.js'
import { speciesOps } from '../model/doorOps.js'
import { inT } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { DividerCard } from './DividerCard.js'
import { GLASS_PLACE, GlassCard, glassOf, glassSub } from './GlassCard.js'
import { HardwareCard } from './HardwareCard.js'
import { JointCard } from './JointCard.js'
import { NoteEditor } from './NoteEditor.js'
import { PanelCard, Strips } from './PanelCard.js'
import { RailCard } from './RailCard.js'
import { RenamePart } from './RenamePart.js'
import { pickBlock, unpick } from './transitions.js'
import { useDoorEdit } from './useCommit.js'
import { useDesignerData, woodOf } from './useDesignerData.js'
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
  stop: 'Holds the glass in its rabbet.',
  slab: 'One glued-up board the size of the whole door.',
} as const

function Head({ title, link, onLink = unpick }: { title: string; link?: string; onLink?: () => void }) {
  return (
    <div className="cardhead">
      <h2>{title}</h2>
      {link && (
        <button className="lnk" onClick={onLink}>
          {link}
        </button>
      )}
    </div>
  )
}

// Whether a door sits in another block (a cabinet's face frame): then it is not the whole piece.
const inCabinet = (door: Door): boolean => (door.block.parent ?? null) !== null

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

// Where a part sits on the door, in the digest's words. A middle rail is one of the rails evenly
// spaced across the whole door (its root split); the screen has no words yet for other dividers.
function placeOf(door: Door, part: DoorPart): string {
  switch (part.role) {
    case 'stile':
      return part.which === 'right' ? PLACES.right : PLACES.left
    case 'rail': {
      if (part.which !== 'divider') return part.which === 'bottom' ? PLACES.bottom : PLACES.top
      const root = door.block.type === 'frame' ? door.block.root : null
      if (!root || part.section !== root.id || root.split?.spacing.kind !== 'even') return ''
      const n = root.split.dividers.length
      return `${n} middle rail${n === 1 ? '' : 's'}, spaced evenly between the bottom and top rails.`
    }
    case 'panel':
      return PLACES.panel
    case 'glass': {
      const glass = glassOf(door, part)
      return glass ? GLASS_PLACE[glass.held] : ''
    }
    case 'stop':
      return PLACES.stop // a stop holds the pane in its rabbet; how the pane is held is the pane's to say
    case 'slab':
      return PLACES.slab
    default:
      return ''
  }
}

// A picked part of a door.
function PartCard({ data, model, door, part, readOnly }: { data: DesignerData; model: Model; door: Door; part: DoorPart; readOnly: boolean }) {
  const { board } = part
  const wood = sentence(woodOf(data, board.species))
  const thick = part.role === 'stile' || part.role === 'rail' || part.role === 'mullion' || part.role === 'slab' ? door.size[2] : board.dims.t
  const sub = part.role === 'glass' ? glassSub(part) : `${wood}, ${inT(thick)} thick${part.role === 'panel' ? `, ${board.sawn === 'quarter' ? 'quartersawn' : 'flat-sawn'}` : ''}`
  const place = placeOf(door, part)
  const source = door.partById[part.source]?.board ?? board
  const group = groupOf(door, part.id)
  return (
    <section className="card">
      {/* The whole door: on its own, the piece; in a cabinet, its block. */}
      <Head title={part.name} link={WHOLE_DOOR} onLink={inCabinet(door) ? () => pickBlock(door.block.id) : unpick} />
      {!readOnly && <RenamePart key={part.id} part={part} />}
      <p className="sub">{sub}</p>
      {place && <p className="place">{place}</p>}
      {!readOnly && (
        <>
          {(part.role === 'rail' || part.role === 'mullion') &&
            group &&
            (group.which === 'divider' ? <DividerCard data={data} door={door} group={group} /> : <RailCard model={model} door={door} group={group.key} />)}
          {part.role === 'slab' && <Strips board={source} />}
          {part.role === 'panel' && <PanelCard data={data} part={part} />}
          {(part.role === 'glass' || part.role === 'stop') && <GlassCard door={door} part={part} />}
          <NoteEditor door={door} partId={part.id} />
        </>
      )}
    </section>
  )
}

// The whole door: its size and wood, where it started, and the wood to choose. A door in a cabinet is
// named by its block's words, started from nothing of its own, and has no wood to choose: it takes the
// cabinet's, as the face frame and the other fronts do.
function DoorCard({ data, model, door, readOnly }: { data: DesignerData; model: Model; door: Door; readOnly: boolean }) {
  const [w, h, t] = door.size
  const from = inCabinet(door) ? undefined : model.piece?.from?.name
  const sub = `${inT(w)} × ${inT(h)} × ${inT(t)}, ${lower(woodOf(data, door.species))}.`
  return (
    <section className="card">
      <Head title={door.name} />
      <p className="sub">{sub + (from ? ` Started from the ${from} on the Doors shelf.` : '')}</p>
      {!readOnly && (
        <>
          <p className="place">{HINT}</p>
          {!inCabinet(door) && <Wood data={data} door={door} />}
        </>
      )}
    </section>
  )
}

// Any other model: its name and how to pick a board, or the board picked.
function PlainCard({ data, model, id, readOnly }: { data: DesignerData; model: Model; id: string | null; readOnly: boolean }) {
  const board = model.boards.find((b) => b.id === id)
  const { l, w, t } = board?.dims ?? { l: 0, w: 0, t: 0 }
  return (
    <section className="card">
      <Head title={board?.name ?? model.name} link={board ? WHOLE_PIECE : undefined} />
      {board && <p className="sub">{`${sentence(woodOf(data, board.species))}, ${inT(l)} × ${inT(w)} × ${inT(t)}`}</p>}
      {!board && !readOnly && model.boards.length > 0 && <p className="place">{HINT}</p>}
    </section>
  )
}

export function Card({ readOnly }: { readOnly: boolean }) {
  const data = useDesignerData()
  const pick = useScreenStore((s) => s.pick)
  const joint = useScreenStore((s) => s.joint)
  const { model, door } = data
  if (!model) return null

  if (door && joint && closeUpRail(door, joint.key)) {
    return <JointCard data={data} model={model} door={door} group={joint.key} readOnly={readOnly} />
  }
  const hw = pick && 'hw' in pick ? pick.hw : null
  if (door && hw && model.hardware.some((h) => h.id === hw)) return <HardwareCard model={model} door={door} id={hw} readOnly={readOnly} />
  const id = pick && 'part' in pick ? pick.part : null
  const part = id && door ? door.partById[id] : undefined
  if (door && part) return <PartCard data={data} model={model} door={door} part={part} readOnly={readOnly} />
  if (door) return <DoorCard data={data} model={model} door={door} readOnly={readOnly} />
  return <PlainCard data={data} model={model} id={id} readOnly={readOnly} />
}
