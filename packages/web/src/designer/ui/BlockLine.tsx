// The first line of every card on a cabinet (build 2a, Task 18): what is picked and where it is ("Left
// stile · Door, lower", "Opening · lower", "Face frame"), and a step up: from a part, an opening or a
// piece of hardware to the block it is in ("‹ Door, lower"), from a block to the block it sits in
// ("‹ Face frame"), and from the face frame or the case to the whole cabinet ("‹ Cabinet": nothing
// picked). A step up changes nothing, so the phone has it too.
//
// And the pieces the cabinet's cards are made of: a row of segments and a row of chips, each a group
// named by its label with the choice it has pressed (read-only, a phone: the choice in words), the
// place words of a section for a card's title, and a shelf of the library for a card's select. The
// card says what each choice does; every choice is one edit, the card's.

import { useEffect, useState } from 'react'
import { blockById, isFaceFrame, sectionPlaces } from '@tenon/core'
import type { Model } from '@tenon/core'
import { listLibrary } from '../../lib/libraryApi.js'
import type { LibraryShelf, LibrarySummary } from '../../lib/libraryApi.js'
import type { Cabinet } from '../model/cabinet.js'
import { pickBlock, unpick } from './transitions.js'

export const CABINET = 'Cabinet'

// How a select on a cabinet's card looks: as the door's Wood select does.
export const SELECT_STYLE = { minWidth: 220, height: 34, background: 'var(--dz-white)', color: 'var(--dz-text)', border: '1px solid var(--dz-ring)', borderRadius: 8 }

export function BlockLine({ title, up, onUp }: { title: string; up?: string; onUp?: () => void }) {
  return (
    <div className="cardhead">
      <h2>{title}</h2>
      {up && onUp && (
        <button className="lnk" onClick={onUp}>
          {`‹ ${up}`}
        </button>
      )}
    </div>
  )
}

// A block's words, as the cards and the cut list name it (core's blockWords, read with the cabinet).
export const wordsOf = (cabinet: Cabinet, blockId: string): string => cabinet.blocks.find((b) => b.id === blockId)?.words ?? ''

// Where a block's card steps up to: the block it sits in, or the whole cabinet from a block that sits
// in the case or in nothing (the face frame, the case).
export function stepUp(cabinet: Cabinet, blockId: string): { up: string; onUp: () => void } {
  const parent = cabinet.blocks.find((b) => b.id === blockId)?.parent ?? null
  if (parent === null || parent === cabinet.caseId) return { up: CABINET, onUp: unpick }
  return { up: wordsOf(cabinet, parent), onUp: () => pickBlock(parent) }
}

// Where a section of the face frame or the case is, for a card's title: its place words from the root
// down without "section" ("lower", "upper, left"); '' for the root.
export function whereWords(model: Model, blockId: string, sectionId: string): string {
  const block = blockById(model, blockId)
  if (!block || (block.type !== 'case' && !(block.type === 'frame' && isFaceFrame(block)))) return ''
  const words = sectionPlaces(block).find((p) => p.section.id === sectionId)?.words ?? []
  return words.map((w) => w.replace(/ section$/, '')).join(', ')
}

export type Choice<K extends string> = { key: K; label: string }

// A choice as a row of segments (Holds, Fit, Hinged, Top, Back, Base, Front): the one it has pressed,
// another sent to `onPick`. Read-only: the label and the choice in words.
export function Segs<K extends string>(p: { label: string; choices: readonly Choice<K>[]; on: K | null; wait?: boolean; readOnly?: boolean; onPick(key: K): void }) {
  if (p.readOnly) return <Said label={p.label} choices={p.choices} on={p.on} />
  return (
    <>
      <h3 className="ch">{p.label}</h3>
      <div className="segs wide" role="group" aria-label={p.label}>
        {p.choices.map((c) => (
          <button key={c.key} aria-pressed={c.key === p.on} disabled={p.wait} onClick={() => c.key !== p.on && p.onPick(c.key)}>
            {c.label}
          </button>
        ))}
      </div>
    </>
  )
}

// A choice as a row of chips (the joints): the one it has, dark; the others, plain.
export function Chips<K extends string>(p: { label: string; choices: readonly Choice<K>[]; on: K | null; wait?: boolean; readOnly?: boolean; onPick(key: K): void }) {
  if (p.readOnly) return <Said label={p.label} choices={p.choices} on={p.on} />
  return (
    <>
      <h3 className="ch">{p.label}</h3>
      <div className="chips" role="group" aria-label={p.label}>
        {p.choices.map((c) => (
          <button
            key={c.key}
            className={c.key === p.on ? 'chip result sm' : 'chip follows sm'}
            aria-pressed={c.key === p.on}
            disabled={p.wait}
            onClick={() => c.key !== p.on && p.onPick(c.key)}
          >
            {c.label}
          </button>
        ))}
      </div>
    </>
  )
}

function Said<K extends string>({ label, choices, on }: { label: string; choices: readonly Choice<K>[]; on: K | null }) {
  const said = choices.find((c) => c.key === on)?.label
  if (!said) return null
  return (
    <div className="crow">
      <span className="clab">{label}</span>
      <span className="cval">{said}</span>
    </div>
  )
}

// A shelf of the library, listed once the card shows (`on`); empty until it lands, or if it can't be
// read.
export function useShelf(shelf: LibraryShelf, on = true): LibrarySummary[] {
  const [items, setItems] = useState<LibrarySummary[]>([])
  useEffect(() => {
    if (!on) return
    let live = true
    listLibrary(shelf)
      .then((listed) => live && setItems(listed))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [shelf, on])
  return items
}
