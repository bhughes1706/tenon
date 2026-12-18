// What a picked divider's card holds (build 1, door layouts, Task 16; door design §5.3, §5.6): a
// middle rail or a mullion a split made. The card is the split's: how many dividers it has (− and +,
// or the count alone when the opening sizes hold it; a divider at a set position has no count, only
// "Space evenly again"), their shared width, whether they are spaced evenly or the picked one is set
// at a position, their joint (and the divider tenon length, when they have one), the same split in
// the panel's row-mates, and taking the split away. Every number the split owns is here; the numbers
// column keeps the door-wide ones. The title is the part's name (PartCard). Every choice is one commit through core's layout edits (useBlockEdit), which end
// with the names that follow; a change the engine refuses shows as "Not changed" and leaves the
// door as it was. The screen says what the engine gives and works out none of it.
//
// On a cabinet (build 2a, Task 18) its words follow the block: a face frame's middle rails and mullions
// divide it into openings ("Do the same in the other opening"), and their joint is the face frame's
// (FaceFrameJoint); a case's shelves and partitions divide its inside into spaces, as thick as the
// case's stock, with no joint to choose here (the case's card has its joints).

import { useMemo } from 'react'
import { blockById, findNumber, isFaceFrame, removeSplit, sameInSiblings, sectionPlaces, setDividerPosition, setSplitCount, siblingsToMatch, spaceEvenly } from '@tenon/core'
import type { CaseBlock, FrameBlock, Model } from '@tenon/core'
import { useHowIBuild } from '../../lib/useHowIBuild.js'
import { countHeld, dividerCentre, OPENINGS_NOTE, splitsInside, splitsLost } from '../model/dividers.js'
import type { Door, DoorRail } from '../model/door.js'
import { inT } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { FaceFrameJoint } from './FaceFrameCard.js'
import { Inches } from './Inches.js'
import { InlineInch } from './InlineInch.js'
import { TENON_KINDS, useNumberActions } from './NumbersColumn.js'
import type { NumberActions } from './NumbersColumn.js'
import { JointChoices } from './RailCard.js'
import { useBlockEdit, useBlockEditReady } from './useBlockEdit.js'
import type { DesignerData } from './useDesignerData.js'

export const REMOVED_SPLIT_TOAST = 'Removed: undo brings it back.'

type Holder = 'door' | 'face_frame' | 'case'

// What each kind of divider is called, and where its centre is measured from: a door's and a face
// frame's middle rails and mullions, a case's shelves and partitions.
const WORDS = {
  rails: { one: 'middle rail', many: 'middle rails', head: 'Middle rails here', every: 'Every middle rail here', from: 'bottom' },
  mullions: { one: 'mullion', many: 'mullions', head: 'Mullions here', every: 'Every mullion here', from: 'left' },
  shelves: { one: 'shelf', many: 'shelves', head: 'Shelves here', every: 'Every shelf here', from: 'bottom' },
  partitions: { one: 'partition', many: 'partitions', head: 'Partitions here', every: 'Every partition here', from: 'left' },
} as const

// What the sections a split makes are called (a door's panels, a face frame's openings, a case's
// spaces), and what a divider's centre is measured from the edge of.
const SPACES: Record<Holder, { one: string; many: string; of: string }> = {
  door: { one: 'panel', many: 'panels', of: 'door' },
  face_frame: { one: 'opening', many: 'openings', of: 'face frame' },
  case: { one: 'space', many: 'spaces', of: 'case' },
}

// A number of the block as a violet chip that types in place on the card (digest §2.1): the width a
// split's dividers share, the position of a divider set at one, or their tenon length. The block's own:
// the one it reads (core's findNumber), never another block's of the same name.
function NumberChip({ model, blockId, name, act }: { model: Model; blockId: string; name: string; act: NumberActions }) {
  const editing = useScreenStore((s) => s.editing)
  const n = findNumber(model, blockId, name)
  const label = n?.label
  const value = n?.value ?? NaN
  if (label === undefined || !Number.isFinite(value)) return null
  if (editing && 'key' in editing && editing.src === 'card' && editing.key === name) {
    return (
      <InlineInch
        value={value}
        ariaLabel={label}
        onCommit={(v) => act.commit(name, v)}
        onCancel={act.cancel}
        onParseError={(msg) => act.refuse(name, msg)}
      />
    )
  }
  return (
    <button className="chip yours" aria-label={`${label}, ${inT(value)}. Click to change.`} onClick={() => act.start(name, 'card')}>
      <Inches v={value} mark />
    </button>
  )
}

// The block a divider is in: a door, a cabinet's face frame or its case.
const holderOf = (block: FrameBlock | CaseBlock): Holder => (block.type === 'case' ? 'case' : isFaceFrame(block) ? 'face_frame' : 'door')
const layoutBlock = (model: Model, id: string): FrameBlock | CaseBlock | null => {
  const b = blockById(model, id)
  return b?.type === 'frame' || b?.type === 'case' ? b : null
}

// `blockId` and `section`: the block and the split section of the picked divider; `door`, that block
// read as a door (a door, or a face frame: door.ts), with `rail` its joint group (door.ts groupOf);
// null for a case's. The divider picked is the card's; the screen's pick says which.
export function DividerCard({ data, door, blockId, section: sectionId, rail }: { data: DesignerData; door: Door | null; blockId: string; section: string; rail: DoorRail | null }) {
  const { model } = data
  const edit = useBlockEdit()
  const wait = !useBlockEditReady() // the layout edits wait for How I build
  const act = useNumberActions()
  const { shop } = useHowIBuild()
  const pick = useScreenStore((s) => s.pick)
  const block = model ? layoutBlock(model, blockId) : null
  const section = block ? sectionPlaces(block).find((p) => p.section.id === sectionId)?.section : undefined
  const split = section?.split ?? null
  const count = split?.dividers.length ?? 0
  const held = split ? countHeld(split) : null
  const holder = block ? holderOf(block) : 'door'
  const spaces = SPACES[holder]

  // The divided sections − would take with it, as the engine's own edit says.
  const lost = useMemo(
    () => (model && block && section && split && !held ? splitsLost(model, block, section, count - 1, shop) : []),
    [model, block, section, split, held, count, shop],
  )
  if (!model || !block || !section || !split) return null

  const words = WORDS[holder === 'case' ? (split.dir === 'rails' ? 'shelves' : 'partitions') : split.dir]
  const dividerId = pick && 'part' in pick && split.dividers.includes(pick.part) ? pick.part : split.dividers[0]
  const kind = split.spacing.kind
  const dropsLine = splitsInside(block, lost, spaces.one)
  const inside = splitsInside(block, split.sections.filter((s) => s.split), spaces.one)
  const others = siblingsToMatch(model, block.id, sectionId).length

  const step = (dir: -1 | 1) =>
    edit(
      (m, shop, ids) => {
        const b = layoutBlock(m, blockId)
        const n = b ? sectionPlaces(b).find((p) => p.section.id === sectionId)?.section.split?.dividers.length : undefined
        return b && n ? setSplitCount(m, b.id, sectionId, n + dir, shop, ids) : []
      },
      { toast: dir === -1 && count === 1 ? REMOVED_SPLIT_TOAST : undefined },
    )
  const evenAgain = () => edit((m) => spaceEvenly(m, block.id, dividerId))
  const space = (to: 'even' | 'set') => {
    if (to === kind) return
    if (to === 'set') {
      // Set where it is now: nothing moves.
      edit((m, shop, ids) => {
        const centre = dividerCentre(m, dividerId, split.dir)
        return centre === null ? [] : setDividerPosition(m, block.id, dividerId, centre, shop, ids)
      })
    } else evenAgain()
  }

  const removeLabel = [
    count === 1 ? `Remove this ${words.one}` : `Remove these ${count} ${words.many}`,
    ...(inside ? [`and ${inside}`] : []),
  ].join(' ')

  return (
    <>
      {held !== 'set' && (
        <div className="crow">
          <span className="clab">{words.head}</span>
          <div className="step" role="group" aria-label={`${words.head}, ${count}`}>
            {!held && (
              <button className="sb" aria-label={`One fewer ${words.one} here`} disabled={wait} onClick={() => step(-1)}>
                −
              </button>
            )}
            <span className="cnt">{count}</span>
            {!held && (
              <button className="sb" aria-label={`One more ${words.one} here`} disabled={wait} onClick={() => step(1)}>
                +
              </button>
            )}
          </div>
        </div>
      )}
      {dropsLine && <p className="place">{`− also removes ${dropsLine}.`}</p>}
      {held === 'set' && (
        <p className="place">
          <button className="lnk" disabled={wait} onClick={evenAgain}>
            Space evenly again
          </button>
        </p>
      )}
      {held === 'openings' && <p className="place">{OPENINGS_NOTE}</p>}

      <div className="crow">
        <span className="clab">{holder === 'case' ? 'Thickness' : 'Width'}</span>
        <NumberChip model={model} blockId={blockId} name={split.width} act={act} />
      </div>
      <p className="cnote">{words.every}</p>

      {(kind === 'even' || kind === 'set') && (
        <>
          <div className="crow">
            <span className="clab">Spacing</span>
            <div className="cval">
              <div className="segs" role="group" aria-label="Spacing">
                <button aria-pressed={kind === 'even'} disabled={wait} onClick={() => space('even')}>
                  Even
                </button>
                <button aria-pressed={kind === 'set'} disabled={wait} onClick={() => space('set')}>
                  Set
                </button>
              </div>
              {split.spacing.kind === 'set' && <NumberChip model={model} blockId={blockId} name={split.spacing.at} act={act} />}
            </div>
          </div>
          {kind === 'set' && <p className="cnote">{`Centre, from the ${words.from} of the ${spaces.of}`}</p>}
        </>
      )}

      {holder === 'face_frame' && door && <FaceFrameJoint model={model} door={door} readOnly={false} />}
      {holder === 'door' && door && rail && (
        <>
          <h3 className="ch">Joint</h3>
          <JointChoices model={model} door={door} rail={rail} />
        </>
      )}
      {split.tenon && rail && TENON_KINDS.includes(rail.kind) && (
        <div className="crow">
          <span className="clab">Tenon</span>
          <NumberChip model={model} blockId={blockId} name={split.tenon} act={act} />
        </div>
      )}

      {others > 0 && (
        <div className="rowbtns">
          <button
            className="btn"
            disabled={wait}
            onClick={() => edit((m, shop, ids) => sameInSiblings(m, block.id, sectionId, shop, ids))}
          >
            {`Do the same in the other ${others === 1 ? spaces.one : `${others} ${spaces.many}`}`}
          </button>
        </div>
      )}
      <div className="rowbtns">
        <button
          className="btn danger"
          disabled={wait}
          onClick={() => edit((m, shop, ids) => removeSplit(m, block.id, sectionId, shop, ids), { toast: REMOVED_SPLIT_TOAST })}
        >
          {removeLabel}
        </button>
      </div>
    </>
  )
}
