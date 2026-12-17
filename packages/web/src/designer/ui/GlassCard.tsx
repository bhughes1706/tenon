// What a picked pane of glass's card holds (build 1, door layouts, Task 17; door design §5.5, §5.6),
// and the "Holds" choice a panel's card shares: what the section holds (a panel or glass), and how
// the glass is held (groove then rout, rabbet first, or in the groove). The card's title, its size
// line and its words are PartCard's (Card.tsx); a pane's stops show these same choices, since they
// are the glass section's. Every choice is one commit through core's setSectionFill (useBlockEdit),
// and a way the corner joints can't take is refused in shop words by the engine, as any layout edit
// is ("Not changed", the door as it was). The glass always starts held the way the loaded How I
// build says (R46): the controls wait for it, as the other layout edits do.

import { findSection, setSectionFill } from '@tenon/core'
import type { Fill, GlassHeld } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import type { Door, DoorPart } from '../model/door.js'
import { inT } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { useBlockEdit, useBlockEditReady } from './useBlockEdit.js'

type GlassFill = Extract<Fill, { kind: 'glass' }>

export const HELD_BY: readonly (readonly [string, GlassHeld])[] = [
  ['Groove, then rout', 'rout_after'],
  ['Rabbet first', 'rabbet_first'],
  ['In the groove', 'in_groove'],
]

// What each way means in the shop, under the card's size line.
export const GLASS_PLACE: Record<GlassHeld, string> = {
  rout_after: 'Grooved like a panel. After glue-up, rout the back of the groove away and square the corners.',
  rabbet_first: 'Rabbeted before glue-up. The rails get long-and-short shoulders.',
  in_groove: "Set in the groove. It can't be replaced without taking the door apart.",
}

// The glass the section of a pane, or one of its stops, holds. Null for any other part.
export function glassOf(door: Door, part: DoorPart): GlassFill | null {
  if (door.block.type !== 'frame' || !part.section || (part.role !== 'glass' && part.role !== 'stop')) return null
  const fill = findSection(door.block, part.section)?.section.fill
  return fill?.kind === 'glass' ? fill : null
}

// "11 1/8″ × 25 5/8″, 1/8″ glass": the pane across the door, up it, and through its thickness, from
// the evaluated board's box.
export function glassSub(part: DoorPart): string {
  const [w, h, t] = [0, 1, 2].map((i) => part.box.max[i] - part.box.min[i])
  return `${inT(w)} × ${inT(h)}, ${inT(t)} glass`
}

// Changing what a section holds takes its panel, or its pane and stops, away and puts a new one in
// (the section keeps its id): the new one is what is picked, so the card carries on.
function pickFill(blockId: string, sectionId: string): void {
  const block = useModelStore.getState().model?.blocks.find((b) => b.id === blockId)
  const fill = block?.type === 'frame' ? findSection(block, sectionId)?.section.fill : null
  if (fill?.kind === 'panel' || fill?.kind === 'glass') useScreenStore.getState().set({ pick: { part: fill.board }, noteEdit: false })
}

// "Holds   Panel | Glass". Glass is held the way the shop's How I build says.
export function Holds({ blockId, section, holds }: { blockId: string; section: string; holds: 'panel' | 'glass' }) {
  const edit = useBlockEdit()
  const wait = !useBlockEditReady() // the layout edits wait for How I build
  const choose = (to: 'panel' | 'glass') => {
    if (to === holds) return
    const taken = edit((m, shop, ids) =>
      setSectionFill(m, blockId, section, to === 'glass' ? { kind: 'glass', held: shop.doors.glass_held } : { kind: 'panel' }, shop, ids),
    )
    if (taken) pickFill(blockId, section)
  }
  return (
    <>
      <h3 className="ch">Holds</h3>
      <div className="segs" role="group" aria-label="What the section holds">
        {(['Panel', 'Glass'] as const).map((name) => (
          <button key={name} aria-pressed={holds === name.toLowerCase()} disabled={wait} onClick={() => choose(name === 'Glass' ? 'glass' : 'panel')}>
            {name}
          </button>
        ))}
      </div>
    </>
  )
}

function HeldBy({ blockId, section, held }: { blockId: string; section: string; held: GlassHeld }) {
  const edit = useBlockEdit()
  const wait = !useBlockEditReady()
  const choose = (to: GlassHeld) => {
    if (to === held) return
    if (edit((m, shop, ids) => setSectionFill(m, blockId, section, { kind: 'glass', held: to }, shop, ids))) pickFill(blockId, section)
  }
  return (
    <>
      <h3 className="ch">Held by</h3>
      <div className="segs" role="group" aria-label="How the glass is held">
        {HELD_BY.map(([name, way]) => (
          <button key={way} aria-pressed={held === way} disabled={wait} onClick={() => choose(way)}>
            {name}
          </button>
        ))}
      </div>
    </>
  )
}

// A pane's, or one of its stops', choices.
export function GlassCard({ door, part }: { door: Door; part: DoorPart }) {
  const fill = glassOf(door, part)
  if (!fill || !part.section) return null
  return (
    <>
      <Holds blockId={door.block.id} section={part.section} holds="glass" />
      <HeldBy blockId={door.block.id} section={part.section} held={fill.held} />
    </>
  )
}
