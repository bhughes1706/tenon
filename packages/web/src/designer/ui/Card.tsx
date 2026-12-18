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
// On a cabinet (build 2a, Task 18) the card follows the pick, and its first line says where the pick
// is and steps up a block (BlockLine):
//   - a part of a door, a drawer front or the face frame: build 1's part card, with that block read as
//     a door ("Left stile · Door, lower"); a part of the case or a drawer box: the plain part card, its
//     block named ("Left side · Case"), and a case's shelf or partition its split's card;
//   - a block: a door's card (with its opening and saving it as a style of its own), the drawer's
//     card (DrawerCard, for its front or its box), the case's (CaseCard) or the face frame's
//     (FaceFrameCard);
//   - an opening: OpeningCard;
//   - a piece of hardware on a door: its card, measured from that door; on a part of no door (the case,
//     a drawer box), its facts and its block, with no distances and nothing to move it by;
//   - nothing: the cabinet, its name and its overall size.

import { blockById, holderOf, isFaceFrame, sectionPlaces } from '@tenon/core'
import type { Board, Model } from '@tenon/core'
import { Select } from '../../ui/kit.js'
import { useModelStore } from '../../lib/modelStore.js'
import { useSpecies } from '../../lib/speciesApi.js'
import type { Cabinet } from '../model/cabinet.js'
import { lower, sentence } from '../model/cutView.js'
import { closeUpRail, groupOf } from '../model/door.js'
import type { Door, DoorPart } from '../model/door.js'
import { speciesOps } from '../model/doorOps.js'
import { frac, inT } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { BlockLine, stepUp, wordsOf } from './BlockLine.js'
import { CaseCard } from './CaseCard.js'
import { DividerCard } from './DividerCard.js'
import { DrawerCard } from './DrawerCard.js'
import { FaceFrameCard } from './FaceFrameCard.js'
import { GLASS_PLACE, GlassCard, glassOf, glassSub } from './GlassCard.js'
import { HardwareCard, HardwareFacts } from './HardwareCard.js'
import { JointCard } from './JointCard.js'
import { NoteEditor } from './NoteEditor.js'
import { OpeningCard } from './OpeningCard.js'
import { PanelCard, Strips } from './PanelCard.js'
import { RailCard } from './RailCard.js'
import { RenamePart } from './RenamePart.js'
import { SaveCabinetDoor } from './SaveStyle.js'
import { pickBlock, pickOpening, unpick } from './transitions.js'
import { useDoorEdit } from './useCommit.js'
import { useDesignerData, woodOf } from './useDesignerData.js'
import type { DesignerData } from './useDesignerData.js'

const HINT = 'Click a part on the drawing, or a row below, to see its sizes and choices.'
const CABINET_HINT = 'Pick a part, an opening or the case.'
const WHOLE_DOOR = 'Show the whole door'
const WHOLE_PIECE = 'Show the whole piece' // a model that is not a door
// Where a part sits, on a door (`of` "door") or a cabinet's face frame (`of` "face frame").
const PLACES = {
  left: (of: string) => `Runs the full height of the ${of} on the left. The right stile mirrors it.`,
  right: 'Mirrors the left stile. Change either one and both change.',
  top: (of: string) => `Runs between the stiles, at the top of the ${of}.`,
  bottom: (of: string) => `Runs between the stiles, at the bottom of the ${of}.`,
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
  const of = isFaceFrame(door.block) ? 'face frame' : 'door'
  switch (part.role) {
    case 'stile':
      return part.which === 'right' ? PLACES.right : PLACES.left(of)
    case 'rail': {
      if (part.which !== 'divider') return part.which === 'bottom' ? PLACES.bottom(of) : PLACES.top(of)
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

// A picked part of a door. In a cabinet its first line names the block it is in and steps up to it.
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
      {inCabinet(door) ? (
        <BlockLine title={`${part.name} · ${door.name}`} up={door.name} onUp={() => pickBlock(door.block.id)} />
      ) : (
        <Head title={part.name} link={WHOLE_DOOR} />
      )}
      {!readOnly && <RenamePart key={part.id} part={part} />}
      <p className="sub">{sub}</p>
      {place && <p className="place">{place}</p>}
      {!readOnly && (
        <>
          {(part.role === 'rail' || part.role === 'mullion') &&
            group &&
            (group.which === 'divider' ? (
              <DividerCard data={data} door={door} blockId={door.block.id} section={group.key} rail={group} />
            ) : (
              <RailCard model={model} door={door} group={group.key} />
            ))}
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
// cabinet's, as the face frame and the other fronts do. It steps up to the face frame, to its opening,
// and saves as a door style of its own.
function DoorCard({ data, model, door, cabinet, readOnly }: { data: DesignerData; model: Model; door: Door; cabinet: Cabinet | null; readOnly: boolean }) {
  const modelId = useModelStore((s) => s.model?.id)
  const [w, h, t] = door.size
  const from = inCabinet(door) ? undefined : model.piece?.from?.name
  const sub = `${inT(w)} × ${inT(h)} × ${inT(t)}, ${lower(woodOf(data, door.species))}.`
  const holder = cabinet ? holderOf(model, door.block.id) : null
  return (
    <section className="card">
      {cabinet ? <BlockLine title={door.name} {...stepUp(cabinet, door.block.id)} /> : <Head title={door.name} />}
      <p className="sub">{sub + (from ? ` Started from the ${from} on the Doors shelf.` : '')}</p>
      {!readOnly && (
        <>
          <p className="place">{HINT}</p>
          {!inCabinet(door) && <Wood data={data} door={door} />}
          {holder && (
            <div className="rowbtns">
              <button className="lnk" onClick={() => pickOpening(holder.block.id, holder.section.id)}>
                This opening
              </button>
            </div>
          )}
          {cabinet && modelId && (
            <SaveCabinetDoor key={door.block.id} modelId={modelId} blockId={door.block.id} start={`${door.name}, ${frac(w).s} × ${frac(h).s}`} />
          )}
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

// A part of a cabinet's case or of a drawer box: its name and its block's, its wood and size, and a step
// up to its block. A case's shelf or partition has its split's card.
function BoardCard({ data, model, cabinet, board, readOnly }: { data: DesignerData; model: Model; cabinet: Cabinet; board: Board; readOnly: boolean }) {
  const blockId = cabinet.blockOfPart.get(board.id) ?? cabinet.caseId
  const words = wordsOf(cabinet, blockId)
  const { l, w, t } = board.dims
  const block = blockById(model, blockId)
  const split = block?.type === 'case' ? sectionPlaces(block).find((p) => p.section.split?.dividers.includes(board.id)) : undefined
  return (
    <section className="card">
      <BlockLine title={`${board.name} · ${words}`} up={words} onUp={() => pickBlock(blockId)} />
      <p className="sub">{`${sentence(woodOf(data, board.species))}, ${inT(l)} × ${inT(w)} × ${inT(t)}`}</p>
      {!readOnly && split && <DividerCard data={data} door={null} blockId={blockId} section={split.section.id} rail={null} />}
    </section>
  )
}

// The cabinet with nothing picked: its name and its overall size.
function WholeCabinet({ model }: { model: Model }) {
  const size = model.piece?.size
  return (
    <section className="card">
      <BlockLine title={model.name} />
      {size && <p className="sub">{size.map((v) => inT(v)).join(' × ')}</p>}
      <p className="place">{CABINET_HINT}</p>
    </section>
  )
}

// The card for a pick on a cabinet (see above). `door` is the picked block read as a door (useDesignerData).
function CabinetCard({ data, model, cabinet, readOnly }: { data: DesignerData; model: Model; cabinet: Cabinet; readOnly: boolean }) {
  const pick = useScreenStore((s) => s.pick)
  const joint = useScreenStore((s) => s.joint)
  const { door } = data
  if (door && joint && closeUpRail(door, joint.key)) {
    return <JointCard data={data} model={model} door={door} group={joint.key} readOnly={readOnly} />
  }
  if (pick && 'hw' in pick && model.hardware.some((h) => h.id === pick.hw)) {
    if (door) return <HardwareCard model={model} door={door} id={pick.hw} readOnly={readOnly} cabinet />
    const blockId = data.scope?.block ?? cabinet.caseId // the block of the part it is on (blockOfPick)
    return <HardwareFacts model={model} id={pick.hw} blockId={blockId} words={wordsOf(cabinet, blockId)} />
  }
  if (pick && 'part' in pick) {
    const part = door?.partById[pick.part]
    if (door && part) return <PartCard data={data} model={model} door={door} part={part} readOnly={readOnly} />
    const board = model.boards.find((b) => b.id === pick.part)
    if (board) return <BoardCard data={data} model={model} cabinet={cabinet} board={board} readOnly={readOnly} />
  }
  if (pick && 'block' in pick) {
    const block = blockById(model, pick.block)
    if (block?.type === 'case') return <CaseCard model={model} cabinet={cabinet} readOnly={readOnly} />
    const drawer = block?.type === 'drawer_box' || holderOf(model, pick.block)?.section.fill?.kind === 'drawer'
    if (block && drawer) return <DrawerCard model={model} result={data.result} cabinet={cabinet} blockId={block.id} readOnly={readOnly} />
    if (block && door && isFaceFrame(block)) return <FaceFrameCard model={model} cabinet={cabinet} door={door} readOnly={readOnly} />
    if (door) return <DoorCard data={data} model={model} door={door} cabinet={cabinet} readOnly={readOnly} />
  }
  if (pick && 'opening' in pick) {
    return <OpeningCard model={model} cabinet={cabinet} block={pick.opening.block} section={pick.opening.section} readOnly={readOnly} />
  }
  return <WholeCabinet model={model} />
}

export function Card({ readOnly }: { readOnly: boolean }) {
  const data = useDesignerData()
  const pick = useScreenStore((s) => s.pick)
  const joint = useScreenStore((s) => s.joint)
  const { model, door, cabinet } = data
  if (!model) return null
  if (cabinet) return <CabinetCard data={data} model={model} cabinet={cabinet} readOnly={readOnly} />

  if (door && joint && closeUpRail(door, joint.key)) {
    return <JointCard data={data} model={model} door={door} group={joint.key} readOnly={readOnly} />
  }
  const hw = pick && 'hw' in pick ? pick.hw : null
  if (door && hw && model.hardware.some((h) => h.id === hw)) return <HardwareCard model={model} door={door} id={hw} readOnly={readOnly} />
  const id = pick && 'part' in pick ? pick.part : null
  const part = id && door ? door.partById[id] : undefined
  if (door && part) return <PartCard data={data} model={model} door={door} part={part} readOnly={readOnly} />
  if (door) return <DoorCard data={data} model={model} door={door} cabinet={null} readOnly={readOnly} />
  return <PlainCard data={data} model={model} id={id} readOnly={readOnly} />
}
