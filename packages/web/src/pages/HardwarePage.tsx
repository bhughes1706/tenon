// The Hardware page (build 2a, Task 21; cabinets design §5.5): the Hardware shelf's entries, grouped by
// what each is (read through core's whatOf: a type stored by build 1 has no `what`), each with its name,
// cost and supplier. An entry opens to change its figures: a slide's clearances, lengths and bottom
// recess, a hinge's overlays, gap, hinges per door and where it sits, and any entry's cost and supplier.
// "Copy" makes a new entry of his own from one, under a name he gives.
//
// It is How I build's page (HowIBuildPage's frame and rows): each field saves on its own as a PUT
// that sends only that field (a slide or a hinge figure inside its `slide` or `hinge`, which the
// server lays over the stored one; never the whole entry, never its key), saying "Saving…" while it
// is on its way and "Not saved: …" when it isn't. What is typed is read here first, so a figure the
// entry can't take is refused in words before anything is sent. Saves go one after another, so the
// last one sent is the one that stays. On a phone the page is read, not changed.
//
// A drawer or a door keeps its own copy of the entry it was made with, so a change here reaches new
// drawers and doors only (the designer reads the entries How I build names again as it opens).

import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { whatOf } from '@tenon/core'
import type { HardwareType, HingeSpec, SlideSpec } from '@tenon/core'
import { frac, inT, parseIn, r32 } from '../designer/model/inches.js'
import { copyHardwareEntry, updateHardwareEntry } from '../lib/hardwareApi.js'
import type { HardwarePatch } from '../lib/hardwareApi.js'
import { listLibrary } from '../lib/libraryApi.js'
import type { LibraryItem, LibrarySummary } from '../lib/libraryApi.js'
import { useIsMobile } from '../lib/useIsMobile.js'
import { Button, DialogShell, FormRow, Note, TextInput } from '../ui/kit.js'
import { InchField, PageFrame, Part, Row, TextField, heading, inchText, readInches, say } from './HowIBuildPage.js'
import type { Got, Page, RowApi } from './HowIBuildPage.js'

const NOTE = "Common practice: check against your own, and the maker's sheet. A change reaches new drawers and doors only."

// The groups the shelf is shown in, by what an entry is.
type GroupKey = 'hinges' | 'slides' | 'pulls' | 'other'
const GROUPS: { key: GroupKey; title: string }[] = [
  { key: 'hinges', title: 'Hinges' },
  { key: 'slides', title: 'Slides' },
  { key: 'pulls', title: 'Pulls and knobs' },
  { key: 'other', title: 'Other' },
]
function groupOf(t: HardwareType | undefined): GroupKey {
  const what = t ? whatOf(t) : null
  if (what === 'hinge') return 'hinges'
  if (what === 'slide' || what === 'runners') return 'slides'
  if (what === 'pull' || what === 'knob') return 'pulls'
  return 'other'
}

// A saved entry as the listing carries it.
const summaryOf = ({ doc, ...item }: LibraryItem): LibrarySummary => ({ ...item, hardware_type: doc as HardwareType })

// ── Writing and reading figures ──────────────────────────────────────────────

const costText = (cost: number | null): string => (cost === null ? 'No cost' : `$${cost.toFixed(2)}`)
const supplierText = (supplier: string | null): string => supplier ?? 'No supplier'

// A length in a list, as the slide's makers list them: "10", "18 1/2" (one off the 1/32″ marks as it is).
const lengthText = (v: number): string => (Math.abs(v - r32(v)) < 1e-9 ? frac(v).s : String(v))
const lengthsText = (ls: number[]): string => ls.map(lengthText).join(', ')
const overlaysText = (os: number[]): string => os.map(inchText).join(', ')

// The hinges per door in words: "2 up to 40″, 3 up to 60″, 4 above".
const countsText = (counts: HingeSpec['counts']): string =>
  counts.map((c, i) => (c.up_to !== null ? `${c.count} up to ${inT(c.up_to)}` : i === 0 ? `${c.count} on any door` : `${c.count} above`)).join(', ')

// A list of inches typed between commas; an empty list where nothing is typed.
function readList(text: string, what: string, example: string, floor: 'over' | 'from'): Got<number[]> {
  const t = text.trim()
  if (!t) return { value: [] }
  const parts = t.split(',').map((p) => p.trim())
  const vs = parts.map(parseIn)
  if (parts.some((p) => !p) || vs.some(Number.isNaN)) return { refusal: `Not saved: Tenon reads ${what} as inches between commas, like ${example}.` }
  if (vs.some((v) => (floor === 'over' ? v <= 0 : v < 0))) {
    return { refusal: `Not saved: ${floor === 'over' ? `each of the ${what} has to be more than 0″` : `none of the ${what} can be less than 0″`}.` }
  }
  return { value: vs }
}

function readLengths(text: string): Got<number[]> {
  const got = readList(text, 'lengths', '10, 12, 14', 'over')
  if ('refusal' in got || got.value.every((v, i) => i === 0 || v > got.value[i - 1])) return got
  return { refusal: 'Not saved: list the lengths shortest first, each longer than the one before, like 10, 12, 14.' }
}

function readOverlays(text: string): Got<number[]> {
  const got = readList(text, 'overlays', '1/2 or 0, 1/2', 'from')
  if ('refusal' in got || got.value.length > 0) return got
  return { refusal: 'Not saved: a hinge comes in at least one overlay, like 1/2 (0 for an inset hinge).' }
}

// An inch figure that may be none (empty).
const readMaybeInches =
  (label: string): ((text: string) => Got<number | null>) =>
  (text) => {
    if (!text.trim()) return { value: null }
    const v = readInches(label, 'from')(text)
    return typeof v === 'string' ? { refusal: v } : { value: v }
  }

// Dollars and cents, "$" or not; none where nothing is typed.
function readCost(text: string): Got<number | null> {
  const t = text.trim().replace(/^\$\s*/, '')
  if (!t) return { value: null }
  if (!/^(\d+(\.\d+)?|\.\d+)$/.test(t)) return { refusal: 'Not saved: Tenon reads a cost in dollars, like 18 or 18.50.' }
  return { value: Math.round(parseFloat(t) * 100) / 100 }
}

function readCount(text: string): Got<number> {
  const t = text.trim()
  const n = /^\d+$/.test(t) ? parseInt(t, 10) : NaN
  return n >= 1 ? { value: n } : { refusal: 'Not saved: a door takes a whole number of hinges, at least 1, like 2.' }
}

// A row's height in the hinges per door: inches, more than the row before's and less than the next's.
function readHeight(counts: HingeSpec['counts'], i: number, label: string): (text: string) => Got<number> {
  return (text) => {
    const v = readInches(label, 'over')(text)
    if (typeof v === 'string') return { refusal: v }
    const before = i > 0 ? counts[i - 1].up_to : null
    const after = counts[i + 1]?.up_to ?? null
    if ((before === null || v > before) && (after === null || v < after)) return { value: v }
    const bounds = [before !== null ? `more than ${inT(before)}` : null, after !== null ? `less than ${inT(after)}` : null].filter((b) => b !== null)
    return { refusal: `Not saved: the rows go up in height, so this one has to be ${bounds.join(' and ')}.` }
  }
}

const sameList = (a: number[], b: number[]): boolean => a.length === b.length && a.every((v, i) => v === b[i])

// ── An entry's figures ───────────────────────────────────────────────────────

const ROWS = { display: 'flex', flexDirection: 'column', gap: 'var(--sp-4)', marginTop: 'var(--sp-4)' } as const

function CommonFields({ page, t }: { page: Page<HardwarePatch>; t: HardwareType }) {
  const cost = t.unit_cost ?? null
  const supplier = t.supplier ?? null
  return (
    <>
      <Row page={page} label="Cost" said={costText(cost)} used="What one costs, for the cut list's hardware. A slide's is the pair, for one drawer.">
        {(row) => (
          <TextField<HardwarePatch, number | null>
            row={row}
            shown={cost === null ? '' : costText(cost)}
            read={readCost}
            same={(v) => v === cost}
            patch={(v) => ({ unit_cost: v })}
            placeholder="none"
          />
        )}
      </Row>
      <Row page={page} label="Supplier" said={supplier ?? 'None'} used="Where you buy it.">
        {(row) => (
          <TextField<HardwarePatch, string | null>
            row={row}
            shown={supplier ?? ''}
            read={(text) => ({ value: text.trim() || null })}
            same={(v) => v === supplier}
            patch={(v) => ({ supplier: v })}
            placeholder="none"
            width={220}
            align="left"
          />
        )}
      </Row>
    </>
  )
}

function SlideFields({ page, spec }: { page: Page<HardwarePatch>; spec: SlideSpec }) {
  const clearance = (key: 'side_clear' | 'top_clear' | 'bottom_clear' | 'back_clear', label: string, used: string) => (
    <Row page={page} label={label} said={inchText(spec[key])} used={used}>
      {(row) => <InchField row={row} value={spec[key]} floor="from" patch={(v) => ({ slide: { [key]: v } })} />}
    </Row>
  )
  const recess = spec.bottom_recess ?? null
  return (
    <>
      {clearance('side_clear', 'Side clearance', 'Room the slide takes on each side of the drawer box.')}
      {clearance('top_clear', 'Top clearance', 'Room left above the drawer box.')}
      {clearance('bottom_clear', 'Bottom clearance', 'Room left below the drawer box.')}
      {clearance('back_clear', 'Back clearance', 'Room left behind the drawer box.')}
      <Row page={page} label="Lengths" said={spec.lengths.length > 0 ? lengthsText(spec.lengths) : 'Any length'} used="The lengths it comes in, in inches, shortest first. A drawer box takes the longest that fits; none listed, any length.">
        {(row) => (
          <TextField<HardwarePatch, number[]>
            row={row}
            shown={lengthsText(spec.lengths)}
            read={readLengths}
            same={(v) => sameList(v, spec.lengths)}
            patch={(v) => ({ slide: { lengths: v } })}
            placeholder="any length"
            width={240}
            align="left"
          />
        )}
      </Row>
      <Row page={page} label="Bottom recess" said={recess === null ? 'None' : inchText(recess)} used="How far up the drawer bottom sits for the slide (an undermount slide's). None: How I build's.">
        {(row) => (
          <TextField<HardwarePatch, number | null>
            row={row}
            shown={recess === null ? '' : inchText(recess)}
            read={readMaybeInches(row.label)}
            same={(v) => v === recess}
            patch={(v) => ({ slide: { bottom_recess: v } })}
            placeholder="none"
          />
        )}
      </Row>
    </>
  )
}

// The hinges per door, a line for each of the count rule's rows: its count, and the height it goes up
// to (none on the last: any taller door). Each line saves the whole rule, the one field it is.
function Counts({ row, counts }: { row: RowApi<HardwarePatch>; counts: HingeSpec['counts'] }) {
  const put = (i: number, change: Partial<HingeSpec['counts'][number]>): HardwarePatch => ({
    hinge: { counts: counts.map((c, k) => (k === i ? { ...c, ...change } : { ...c })) },
  })
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 'var(--sp-2)' }}>
      {counts.map((c, i) => {
        const up = `Up to, row ${i + 1}`
        return (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 'var(--sp-3)' }}>
            <TextField<HardwarePatch, number>
              row={row}
              label={`Hinges, row ${i + 1}`}
              shown={String(c.count)}
              read={readCount}
              same={(v) => v === c.count}
              patch={(v) => put(i, { count: v })}
              width={56}
            />
            {c.up_to !== null ? (
              <Part caption="up to">
                <TextField<HardwarePatch, number>
                  row={row}
                  label={up}
                  shown={inchText(c.up_to)}
                  read={readHeight(counts, i, up)}
                  same={(v) => v === c.up_to}
                  patch={(v) => put(i, { up_to: v })}
                />
              </Part>
            ) : (
              <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-faint)' }}>{i === 0 ? 'on any door' : 'above'}</span>
            )}
          </div>
        )
      })}
    </div>
  )
}

function HingeFields({ page, spec }: { page: Page<HardwarePatch>; spec: HingeSpec }) {
  const figure = (key: 'gap' | 'from_ends' | 'cup_from_edge', label: string, used: string) => (
    <Row page={page} label={label} said={inchText(spec[key])} used={used}>
      {(row) => <InchField row={row} value={spec[key]} floor="from" patch={(v) => ({ hinge: { [key]: v } })} />}
    </Row>
  )
  return (
    <>
      <Row page={page} label="Overlays" said={overlaysText(spec.overlays)} used="The overlays it comes in, between commas: 0 for an inset hinge.">
        {(row) => (
          <TextField<HardwarePatch, number[]>
            row={row}
            shown={overlaysText(spec.overlays)}
            read={readOverlays}
            same={(v) => sameList(v, spec.overlays)}
            patch={(v) => ({ hinge: { overlays: v } })}
            width={160}
            align="left"
          />
        )}
      </Row>
      {figure('gap', 'Gap', 'The gap it is made to leave around the door.')}
      <Row page={page} label="Hinges per door" said={countsText(spec.counts)} used="How many hinges a door takes, by its height.">
        {(row) => <Counts row={row} counts={spec.counts} />}
      </Row>
      {figure('from_ends', 'From the ends', "The top and bottom hinges sit this far from the door's ends.")}
      {figure('cup_from_edge', 'Cup from the edge', "The hinge's cup is bored this far from the door's edge.")}
    </>
  )
}

// ── An entry ─────────────────────────────────────────────────────────────────

const entryStyle: CSSProperties = { padding: 'var(--sp-3) 0', borderBottom: '1px solid var(--border)' }
const meta: CSSProperties = { fontSize: 'var(--text-sm)', color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }
const nameStyle: CSSProperties = { fontSize: 'var(--text-sm)', fontWeight: 600, color: 'var(--text)' }
const opener: CSSProperties = {
  ...nameStyle, border: 'none', background: 'transparent', padding: 0, cursor: 'pointer',
  fontFamily: 'inherit', textAlign: 'left', display: 'inline-flex', alignItems: 'center', gap: 'var(--sp-2)',
}

function Entry({ item, readOnly, open, onToggle, onCopy, save }: {
  item: LibrarySummary
  readOnly: boolean
  open: boolean
  onToggle(): void
  onCopy(): void
  save(patch: HardwarePatch): Promise<void>
}) {
  const t = item.hardware_type
  const page: Page<HardwarePatch> = { readOnly, shut: false, save }
  const slide = t?.slide ?? null
  const hinge = t?.hinge ?? null
  return (
    <section aria-label={item.name} style={entryStyle}>
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--sp-3)' }}>
        {readOnly || !t ? (
          <span style={nameStyle}>{item.name}</span>
        ) : (
          <button aria-expanded={open} onClick={onToggle} style={opener}>
            <span aria-hidden="true" style={{ color: 'var(--text-faint)', width: '1em' }}>{open ? '▾' : '▸'}</span>
            {item.name}
          </button>
        )}
        {t && <span style={meta}>{costText(t.unit_cost ?? null)}</span>}
        {t && <span style={meta}>{supplierText(t.supplier ?? null)}</span>}
        <span style={{ flex: 1 }} />
        {!readOnly && t && (
          <Button aria-label={`Copy ${item.name}`} onClick={onCopy}>
            Copy
          </Button>
        )}
      </div>
      {!t && <Note tone="danger">This entry can't be read as hardware.</Note>}
      {t && (open || readOnly) && (
        <div style={ROWS}>
          <CommonFields page={page} t={t} />
          {slide && <SlideFields page={page} spec={slide} />}
          {hinge && <HingeFields page={page} spec={hinge} />}
        </div>
      )}
    </section>
  )
}

// "Copy": a name for the copy (the entry's, marked as a copy, to start), and the copy made.
function CopyDialog({ from, onClose, onCopied }: { from: LibrarySummary; onClose(): void; onCopied(item: LibraryItem): void }) {
  const [name, setName] = useState(`${from.name} (copy)`)
  const [refusal, setRefusal] = useState<string | null>(null)
  const busy = useRef(false)
  const copy = async () => {
    if (busy.current || !name.trim()) return
    busy.current = true
    setRefusal(null)
    try {
      onCopied(await copyHardwareEntry(from.id, name.trim()))
    } catch (e) {
      setRefusal(`Not copied: ${say(e)}`)
      busy.current = false
    }
  }
  return (
    <DialogShell
      open
      onOpenChange={(v) => !v && onClose()}
      title={`Copy ${from.name}`}
      description="The copy is your own entry, to change as you like. The one it comes from stays as it is."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!name.trim()} onClick={() => void copy()}>
            Copy
          </Button>
        </>
      }
    >
      <FormRow label="Name" labelWidth={56}>
        <TextInput
          aria-label="Name"
          value={name}
          autoFocus
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            e.preventDefault()
            void copy()
          }}
          style={{ flex: 1 }}
        />
      </FormRow>
      {refusal && (
        <div role="alert">
          <Note tone="danger">{refusal}</Note>
        </div>
      )}
    </DialogShell>
  )
}

// ── The page ─────────────────────────────────────────────────────────────────

const list: CSSProperties = { listStyle: 'none', margin: 0, padding: 0 }

export function HardwarePage() {
  const readOnly = useIsMobile()
  const [entries, setEntries] = useState<LibrarySummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const [copying, setCopying] = useState<LibrarySummary | null>(null)
  const queue = useRef<Promise<unknown>>(Promise.resolve()) // the saves, one after another

  // The shelf as it is now: it may have been changed in another tab, or by the connector.
  useEffect(() => {
    let live = true
    listLibrary('hardware').then(
      (items) => live && setEntries(items),
      (e: unknown) => live && setError(say(e)),
    )
    return () => {
      live = false
    }
  }, [])

  const kept = (item: LibraryItem) => setEntries((now) => now && now.map((e) => (e.id === item.id ? summaryOf(item) : e)))
  const save =
    (id: string) =>
    (patch: HardwarePatch): Promise<void> => {
      const run = queue.current.then(async () => kept(await updateHardwareEntry(id, patch)))
      queue.current = run.catch(() => undefined) // one that fails doesn't hold up the next
      return run
    }
  const toggle = (id: string) =>
    setOpened((now) => {
      const next = new Set(now)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const copied = (item: LibraryItem) => {
    setEntries((now) => [...(now ?? []), summaryOf(item)])
    setOpened((now) => new Set(now).add(item.id))
    setCopying(null)
  }

  return (
    <PageFrame
      title="Hardware"
      intro={NOTE}
      error={error && `Couldn't read the Hardware shelf (${error}). Reload to try again.`}
      width={560}
    >
      {entries === null && !error && <Note>Reading the Hardware shelf…</Note>}
      {entries &&
        GROUPS.map(({ key, title }) => {
          const mine = entries.filter((e) => groupOf(e.hardware_type) === key)
          if (mine.length === 0) return null
          return (
            <section key={key} style={{ marginBottom: 'var(--sp-8)' }}>
              <h2 style={{ ...heading, marginBottom: 'var(--sp-2)' }}>{title}</h2>
              <ul aria-label={title} style={list}>
                {mine.map((item) => (
                  <li key={item.id}>
                    <Entry
                      item={item}
                      readOnly={readOnly}
                      open={opened.has(item.id)}
                      onToggle={() => toggle(item.id)}
                      onCopy={() => setCopying(item)}
                      save={save(item.id)}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )
        })}
      {copying && !readOnly && <CopyDialog from={copying} onClose={() => setCopying(null)} onCopied={copied} />}
    </PageFrame>
  )
}
