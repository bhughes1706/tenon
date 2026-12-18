// The card for a picked opening of a cabinet (build 2a, Task 18; cabinets design §6): a section of the
// face frame, or of the case's interior, and what it holds. Its title says where it is ("Opening ·
// lower"; a case's "Inside · lower"), its size is the engine's rectangle, and every choice is one of
// core's cabinet edits, one undo step:
//   - a face frame's: what it holds (setOpeningFill, with How I build's door, hinge and slide:
//     useCabinetSources), the front's fit (setFit; the fit it has shows its own number, the other How
//     I build's), a door's side (setHinged), the front's style from the Doors shelf (setDoorStyle), the
//     hinge's note (hingeNote), a rail or a mullion across it (splitSection), and its height or width
//     in a row (setOpeningSize);
//   - a case's: nothing or adjustable shelves, and how many (setShelves), a shelf or a partition
//     across it (splitSection), and its size in a row.
// A choice the engine can't make is never silent: it says why on screen ("Not changed." and the
// words), the library entry's own refusal for a door style that isn't one door. Read-only (a phone):
// where it is, its size and what it holds; nothing to change.

import { blockById, doorEntryRefusal, findNumber, hingeNote, ModelSchema, sectionPlaces, setDoorStyle, setFit, setHinged, setOpeningFill, setOpeningSize, setShelves, splitSection } from '@tenon/core'
import type { Fill, HardwareType, Model, Sources } from '@tenon/core'
import { getLibraryItem } from '../../lib/libraryApi.js'
import { useHowIBuild } from '../../lib/useHowIBuild.js'
import { Select } from '../../ui/kit.js'
import type { Cabinet, CabinetOpening } from '../model/cabinet.js'
import { frac, inT } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { BlockLine, SELECT_STYLE, Segs, whereWords, wordsOf, useShelf } from './BlockLine.js'
import type { Choice } from './BlockLine.js'
import { Inches } from './Inches.js'
import { InlineInch } from './InlineInch.js'
import { dismissRefusals, pickBlock } from './transitions.js'
import { refuse, useBlockEditReady, useCabinetEdit } from './useBlockEdit.js'

type Holds = 'door' | 'pair' | 'drawer' | 'fixed' | 'open'
const FACE_FRAME_HOLDS: readonly Choice<Holds>[] = [
  { key: 'door', label: 'Door' },
  { key: 'pair', label: 'Pair' },
  { key: 'drawer', label: 'Drawer' },
  { key: 'fixed', label: 'Fixed' },
  { key: 'open', label: 'Nothing' },
]
type CaseHolds = 'open' | 'shelves'
const CASE_HOLDS: readonly Choice<CaseHolds>[] = [
  { key: 'open', label: 'Nothing' },
  { key: 'shelves', label: 'Adjustable shelves' },
]
const HINGED: readonly Choice<'left' | 'right'>[] = [
  { key: 'left', label: 'Left' },
  { key: 'right', label: 'Right' },
]
const SIZE_KEY = 'opening_size' // the card's own field (screenStore editing)

// A slide entry with no slide figures, refused as the connector refuses it.
export const notASlide = (slide: HardwareType): string =>
  `"${slide.name}" isn't a drawer slide: it has no slide figures (the clearances and lengths a drawer box is sized from). Pick a slide from the Hardware shelf.`

// What a fill holds, in the words of the choice that would make it ("a pair").
const ARTICLE: Record<Holds, string> = { door: 'a door', pair: 'a pair', drawer: 'a drawer', fixed: 'a fixed front', open: 'nothing' }

// The front blocks a fill holds, its first one owning their numbers.
const frontOf = (fill: Fill): string | null =>
  fill.kind === 'door' || fill.kind === 'fixed' ? fill.block : fill.kind === 'pair' ? fill.blocks[0] : fill.kind === 'drawer' ? fill.front : null

// The Doors shelf entry `id` as a door to hang: its model, or why it can't be hung (the library's
// refusal, or core's doorEntryRefusal for an entry that isn't one door).
export async function doorEntry(id: string): Promise<{ door: Model } | { refusal: string }> {
  try {
    const item = await getLibraryItem(id)
    const parsed = ModelSchema.safeParse(item.doc)
    if (!parsed.success) return { refusal: `"${item.name}" can't be read as a door. Pick another from the Doors shelf.` }
    const no = doorEntryRefusal(parsed.data)
    return no ? { refusal: no } : { door: parsed.data }
  } catch (e) {
    return { refusal: e instanceof Error ? e.message : String(e) }
  }
}

// A select of the Doors shelf (the door style of a front): choosing one sends `onDoor` the entry's
// door, or says why it can't be one. `first` is the option it shows before a choice.
export function DoorsSelect({ label, first, extra = [], onDoor, onOther }: { label: string; first: Choice<string> | null; extra?: readonly Choice<string>[]; onDoor(door: Model): void; onOther?(key: string): void }) {
  const doors = useShelf('doors')
  const wait = !useBlockEditReady()
  const choose = (id: string) => {
    if (!id || id === first?.key) return
    if (extra.some((c) => c.key === id)) return onOther?.(id)
    void doorEntry(id).then((got) => ('refusal' in got ? refuse(got.refusal) : onDoor(got.door)))
  }
  return (
    <>
      <h3 className="ch">{label}</h3>
      <Select aria-label={label} value={first?.key ?? ''} disabled={wait} style={SELECT_STYLE} onChange={(e) => choose(e.target.value)}>
        {first && <option value={first.key}>{first.label}</option>}
        {extra
          .filter((c) => c.key !== first?.key)
          .map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
        {doors.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name}
          </option>
        ))}
      </Select>
    </>
  )
}

// An opening's height in a row of rails, or its width in a row of mullions: a field that types in
// place. The same size, to within a millionth of an inch (the engine lays a typed 5.1 out as
// 5.100000000000001), changes nothing and says nothing; another is setOpeningSize, refused in the
// engine's words when the row has no room for it.
const SAME = 1e-6 // inches: a typed size this close to the opening's is the size it has

function OpeningSize({ opening, dir }: { opening: CabinetOpening; dir: 'rails' | 'mullions' }) {
  const edit = useCabinetEdit()
  const editing = useScreenStore((s) => s.editing)
  const { rect } = opening
  const axis = dir === 'rails' ? 1 : 0
  const value = rect.max[axis] - rect.min[axis]
  const label = dir === 'rails' ? 'Opening height' : 'Opening width'
  const typing = !!editing && 'key' in editing && editing.src === 'card' && editing.key === SIZE_KEY
  const screen = () => useScreenStore.getState()
  const commit = (v: number) => {
    screen().set({ editing: null })
    if (Math.abs(v - value) < SAME) return
    edit(
      (m, shop, ids) => setOpeningSize(m, opening.block, opening.section, v, shop, ids),
      `The opening can't be made ${inT(v)} ${dir === 'rails' ? 'tall' : 'wide'}.`,
    )
  }
  return (
    <div className="crow">
      <span className="clab">{label}</span>
      {typing ? (
        <InlineInch value={value} ariaLabel={label} onCommit={commit} onCancel={() => screen().set({ editing: null })} onParseError={(msg) => refuse(msg)} />
      ) : (
        <button
          className="chip yours"
          aria-label={`${label}, ${inT(value)}. Click to change.`}
          onClick={() => {
            dismissRefusals()
            screen().set({ why: null, editing: { key: SIZE_KEY, src: 'card' } })
          }}
        >
          <Inches v={value} mark />
        </button>
      )}
    </div>
  )
}

export function OpeningCard({ model, cabinet, block, section, readOnly }: { model: Model; cabinet: Cabinet; block: string; section: string; readOnly: boolean }) {
  const edit = useCabinetEdit()
  const wait = !useBlockEditReady()
  const { shop } = useHowIBuild()
  const opening = cabinet.openings.find((o) => o.block === block && o.section === section)
  const b = blockById(model, block)
  const inCase = b?.type === 'case'
  const where = whereWords(model, block, section)
  const title = `${inCase ? 'Inside' : 'Opening'}${where ? ` · ${where}` : ''}`
  const owner = wordsOf(cabinet, block)
  const head = <BlockLine title={title} up={owner} onUp={() => pickBlock(block)} />
  if (!opening || !b || (b.type !== 'case' && b.type !== 'frame')) return <section className="card">{head}</section>

  const { fill, rect } = opening
  const size = `${frac(rect.max[0] - rect.min[0]).s} × ${frac(rect.max[1] - rect.min[1]).s}`
  const place = sectionPlaces(b).find((p) => p.section.id === section)
  const row = place?.parent?.split?.dir ?? null
  const split = (dir: 'rails' | 'mullions') =>
    edit((m, shop, ids) => splitSection(m, block, section, dir, 1, shop, ids), `This ${inCase ? 'space' : 'opening'} can't be divided.`)

  if (inCase) {
    const shelves = fill.kind === 'shelves' ? fill.boards.length : 0
    const setCount = (n: number) => edit((m, shop, ids) => setShelves(m, block, section, n, shop, ids), `This space can't hold ${n} shelves.`)
    return (
      <section className="card">
        {head}
        <p className="sub">{size}</p>
        <Segs label="Holds" choices={CASE_HOLDS} on={fill.kind === 'shelves' ? 'shelves' : 'open'} wait={wait} readOnly={readOnly} onPick={(k) => setCount(k === 'shelves' ? 1 : 0)} />
        {fill.kind === 'shelves' && (
          <div className="crow">
            <span className="clab">Adjustable shelves</span>
            {readOnly ? (
              <span className="cval">{shelves}</span>
            ) : (
              <div className="step">
                <button className="sb" aria-label="One fewer shelf" disabled={wait} onClick={() => setCount(shelves - 1)}>
                  −
                </button>
                <span className="cnt">{shelves}</span>
                <button className="sb" aria-label="One more shelf" disabled={wait} onClick={() => setCount(shelves + 1)}>
                  +
                </button>
              </div>
            )}
          </div>
        )}
        {!readOnly && (
          <>
            {row && <OpeningSize opening={opening} dir={row} />}
            <h3 className="ch">Divide this space</h3>
            <div className="rowbtns" role="group" aria-label="Divide this space">
              <button className="btn" disabled={wait} onClick={() => split('rails')}>
                Add a shelf
              </button>
              <button className="btn" disabled={wait} onClick={() => split('mullions')}>
                Add a partition
              </button>
            </div>
          </>
        )}
      </section>
    )
  }

  const holds: Holds | null = FACE_FRAME_HOLDS.find((c) => c.key === fill.kind)?.key ?? null
  const front = frontOf(fill)
  const fit = fill.kind === 'door' || fill.kind === 'pair' || fill.kind === 'fixed' ? fill.fit : null
  // The fit it has shows its own number; the other, How I build's.
  const fitValue = (f: 'overlay' | 'inset'): number => {
    const name = f === 'overlay' ? 'overlay' : 'inset_gap'
    const own = f === fit && front ? findNumber(model, front, name)?.value : undefined
    return own ?? shop.doors[name]
  }
  const fits: Choice<'overlay' | 'inset'>[] = [
    { key: 'overlay', label: `Overlay ${inT(fitValue('overlay'))}` },
    { key: 'inset', label: `Inset ${inT(fitValue('inset'))}` },
  ]
  const note = hingeNote(model, block, section)
  const fillWith = (kind: Holds) =>
    edit(
      (m, shop, ids, sources: Sources) => {
        const ops = setOpeningFill(m, block, section, { kind }, sources, shop, ids)
        if (ops.length > 0) return ops
        const no = kind === 'door' || kind === 'pair' ? doorEntryRefusal(sources.door) : null
        if (no) return { refusal: no }
        return kind === 'drawer' ? { refusal: notASlide(sources.slide) } : []
      },
      `This opening can't hold ${ARTICLE[kind]}.`,
    )

  return (
    <section className="card">
      {head}
      <p className="sub">{size}</p>
      {note && <p className="sub">{note}</p>}
      <Segs label="Holds" choices={FACE_FRAME_HOLDS} on={holds} wait={wait} readOnly={readOnly} onPick={fillWith} />
      {fit && (
        <Segs
          label="Fit"
          choices={fits}
          on={fit}
          wait={wait}
          readOnly={readOnly}
          onPick={(f) => edit((m, shop, ids) => setFit(m, block, section, f, shop, ids), `This front can't be made ${f}.`)}
        />
      )}
      {fill.kind === 'door' && (
        <Segs
          label="Hinged"
          choices={HINGED}
          on={fill.hinged}
          wait={wait}
          readOnly={readOnly}
          onPick={(side) => edit((m) => setHinged(m, block, section, side), `This door can't be hung on the ${side}.`)}
        />
      )}
      {!readOnly && (
        <>
          {fit && (
            <DoorsSelect
              label="Door style"
              first={{ key: '', label: 'Pick a style' }}
              onDoor={(door) => edit((m, _shop, ids) => setDoorStyle(m, block, section, door, ids), "This opening's front can't take that style.")}
            />
          )}
          {row && <OpeningSize opening={opening} dir={row} />}
          <h3 className="ch">Divide this opening</h3>
          <div className="rowbtns" role="group" aria-label="Divide this opening">
            <button className="btn" disabled={wait} onClick={() => split('rails')}>
              Add a rail
            </button>
            <button className="btn" disabled={wait} onClick={() => split('mullions')}>
              Add a mullion
            </button>
          </div>
        </>
      )}
    </section>
  )
}

