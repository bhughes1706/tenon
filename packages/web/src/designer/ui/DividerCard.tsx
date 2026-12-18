// What a picked divider's card holds (build 1, door layouts, Task 16; door design §5.3, §5.6): a
// middle rail or a mullion a split made. The card is the split's: how many dividers it has (− and +,
// or the count alone when the opening sizes hold it; a divider at a set position has no count, only
// "Space evenly again"), their shared width, whether they are spaced evenly or the picked one is set
// at a position, their joint (and the divider tenon length, when they have one), the same split in
// the panel's row-mates, and taking the split away. Every number the split owns is here; the numbers
// column keeps the door-wide ones. The title is the part's name (PartCard). Every choice is one commit through core's layout edits (useBlockEdit), which end
// with the names that follow; a change the engine refuses shows as "Not changed" and leaves the
// door as it was. The screen says what the engine gives and works out none of it.

import { useMemo } from 'react'
import { findNumber, findSection, frameBlock, removeSplit, sameInSiblings, setDividerPosition, setSplitCount, siblingsToMatch, spaceEvenly } from '@tenon/core'
import type { FrameBlock, Model } from '@tenon/core'
import { useHowIBuild } from '../../lib/useHowIBuild.js'
import { countHeld, dividerCentre, OPENINGS_NOTE, splitsInside, splitsLost } from '../model/dividers.js'
import type { Door, DoorRail } from '../model/door.js'
import { inT } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { Inches } from './Inches.js'
import { InlineInch } from './InlineInch.js'
import { TENON_KINDS, useNumberActions } from './NumbersColumn.js'
import type { NumberActions } from './NumbersColumn.js'
import { JointChoices } from './RailCard.js'
import { useBlockEdit, useBlockEditReady } from './useBlockEdit.js'
import type { DesignerData } from './useDesignerData.js'

export const REMOVED_SPLIT_TOAST = 'Removed: undo brings it back.'

// What each kind of divider is called, and where its centre is measured from.
const WORDS = {
  rails: { one: 'middle rail', many: 'middle rails', head: 'Middle rails here', every: 'Every middle rail here', from: 'bottom' },
  mullions: { one: 'mullion', many: 'mullions', head: 'Mullions here', every: 'Every mullion here', from: 'left' },
} as const

// A number of the door as a violet chip that types in place on the card (digest §2.1): the width a
// split's dividers share, the position of a divider set at one, or their tenon length. The door's own:
// the one its block reads (door.ts nums), never another block's of the same name.
function NumberChip({ model, door, name, act }: { model: Model; door: Door; name: string; act: NumberActions }) {
  const editing = useScreenStore((s) => s.editing)
  const label = findNumber(model, door.block.id, name)?.label
  const value = door.nums[name]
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

// `group`: the joint group of the picked divider (door.ts groupOf): its split's dividers. The
// divider picked is the card's; the screen's pick says which.
export function DividerCard({ data, door, group }: { data: DesignerData; door: Door; group: DoorRail }) {
  const { model } = data
  const edit = useBlockEdit()
  const wait = !useBlockEditReady() // the layout edits wait for How I build
  const act = useNumberActions()
  const { shop } = useHowIBuild()
  const pick = useScreenStore((s) => s.pick)
  const block: FrameBlock | null = door.block.type === 'frame' ? door.block : null
  const section = block ? findSection(block, group.key)?.section : undefined
  const split = section?.split ?? null
  const count = split?.dividers.length ?? 0
  const held = split ? countHeld(split) : null

  // The divided sections − would take with it, as the engine's own edit says.
  const lost = useMemo(
    () => (model && block && section && split && !held ? splitsLost(model, block, section, count - 1, shop) : []),
    [model, block, section, split, held, count, shop],
  )
  if (!model || !block || !section || !split) return null

  const words = WORDS[split.dir]
  const dividerId = pick && 'part' in pick && split.dividers.includes(pick.part) ? pick.part : split.dividers[0]
  const kind = split.spacing.kind
  const dropsLine = splitsInside(block, lost)
  const inside = splitsInside(block, split.sections.filter((s) => s.split))
  const others = siblingsToMatch(model, block.id, group.key).length

  const step = (dir: -1 | 1) =>
    edit(
      (m, shop, ids) => {
        const b = frameBlock(m, door.block.id)
        const n = b ? findSection(b, group.key)?.section.split?.dividers.length : undefined
        return b && n ? setSplitCount(m, b.id, group.key, n + dir, shop, ids) : []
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
        <span className="clab">Width</span>
        <NumberChip model={model} door={door} name={split.width} act={act} />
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
              {split.spacing.kind === 'set' && <NumberChip model={model} door={door} name={split.spacing.at} act={act} />}
            </div>
          </div>
          {kind === 'set' && <p className="cnote">{`Centre, from the ${words.from} of the door`}</p>}
        </>
      )}

      <h3 className="ch">Joint</h3>
      <JointChoices model={model} door={door} rail={group} />
      {split.tenon && TENON_KINDS.includes(group.kind) && (
        <div className="crow">
          <span className="clab">Tenon</span>
          <NumberChip model={model} door={door} name={split.tenon} act={act} />
        </div>
      )}

      {others > 0 && (
        <div className="rowbtns">
          <button
            className="btn"
            disabled={wait}
            onClick={() => edit((m, shop, ids) => sameInSiblings(m, block.id, group.key, shop, ids))}
          >
            {`Do the same in the other ${others === 1 ? 'panel' : `${others} panels`}`}
          </button>
        </div>
      )}
      <div className="rowbtns">
        <button
          className="btn danger"
          disabled={wait}
          onClick={() => edit((m, shop, ids) => removeSplit(m, block.id, group.key, shop, ids), { toast: REMOVED_SPLIT_TOAST })}
        >
          {removeLabel}
        </button>
      </div>
    </>
  )
}
