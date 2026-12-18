// "How I build" (build 1, door layouts; build 2a, cabinets): the shop's defaults, the numbers and
// methods every new part starts from (furniture design §5.5, cabinets design §5.6). Four topics of
// rows, each a setting with its control and a line on what it is used for, each topic ending with the
// common-practice note. A row saves its own change as a partial PUT (useHowIBuild's save): while that
// is on its way the row says so and its control waits; if the server refuses, the row says "Not
// saved: …" and the old value comes back. What is typed is read here first, so a value no setting
// takes is refused in words before anything is sent. On a phone the page is read, not changed.
// It copies SettingsPage's look.
//
// The cabinet door style, the hinge and the slide name Doors and Hardware shelf entries, so the page
// reads both shelves as it opens: a door is offered only when core's doorEntryRefusal takes it, a
// hinge or a slide only when its `what` (read through whatOf) is one and it has the figures. The case
// and drawer stock is a select of the species list.
//
// The rows (Row, the typed fields, the select) and the page's frame are the Hardware page's too.

import { Fragment, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { ModelSchema, STARTER_SLIDE_KEY, doorEntryRefusal, starterHingeKey, whatOf } from '@tenon/core'
import type { HardwareType, ShopDefaults } from '@tenon/core'
import { CUT_AT } from '../designer/model/cutAt.js'
import { inT, parseIn, r32 } from '../designer/model/inches.js'
import { INCHES_PARSE_ERROR } from '../designer/ui/InlineInch.js'
import type { ShopPatch } from '../lib/howIBuildApi.js'
import { getLibraryItem, listLibrary } from '../lib/libraryApi.js'
import type { LibrarySummary } from '../lib/libraryApi.js'
import { useSpecies } from '../lib/speciesApi.js'
import type { Species } from '../lib/speciesApi.js'
import { useHowIBuild } from '../lib/useHowIBuild.js'
import { useIsMobile } from '../lib/useIsMobile.js'
import { NumChrome, Note, SegmentedControl, Select } from '../ui/kit.js'

type Doors = ShopDefaults['doors']
type Cases = ShopDefaults['cases']
type Drawers = ShopDefaults['drawers']
type Opt<T extends string = string> = { value: T; label: string }

const GLASS_HELD: Opt<Doors['glass_held']>[] = [
  { value: 'rout_after', label: 'Groove, then rout' },
  { value: 'rabbet_first', label: 'Rabbet first' },
  { value: 'in_groove', label: 'In the groove' },
]
const PANEL_CUT_AT = CUT_AT.map(([label, value]) => ({ value, label }))
const STILE = 'Same as the stiles'

// The cabinet's choices, in the words its cards use (CaseCard, FaceFrameCard, DrawerCard).
const FIT: Opt<Doors['cabinet_fit']>[] = [
  { value: 'overlay', label: 'Overlay' },
  { value: 'inset', label: 'Inset' },
]
const BACK: Opt<Cases['back']>[] = [
  { value: 'inset', label: 'Inset' },
  { value: 'full', label: 'Full' },
]
const CASE_JOINTS: Opt<Cases['joint']>[] = [
  { value: 'dado', label: 'Dado' },
  { value: 'rabbet', label: 'Rabbet' },
  { value: 'screws', label: 'Screws' },
  { value: 'dowels', label: 'Dowels' },
  { value: 'pocket_screws', label: 'Pocket screws' },
  { value: 'dovetails', label: 'Dovetails' },
]
const BASE: Opt<Cases['base']>[] = [
  { value: 'separate', label: 'Separate base' },
  { value: 'notched', label: 'Notched sides' },
]
const FACE_FRAME_JOINTS: Opt<Cases['ff_joint']>[] = [
  { value: 'pocket_screws', label: 'Pocket screws' },
  { value: 'mt', label: 'Mortise and tenon' },
  { value: 'loose', label: 'Loose tenons' },
  { value: 'dowels', label: 'Dowels' },
]
const FRONT_JOINTS: Opt<Drawers['front_joint']>[] = [
  { value: 'half_blind', label: 'Half-blind dovetails' },
  { value: 'through', label: 'Through dovetails' },
  { value: 'box', label: 'Box joints' },
  { value: 'rabbet', label: 'Rabbet' },
  { value: 'dowels', label: 'Dowels' },
]
const BACK_JOINTS: Opt<Drawers['back_joint']>[] = [
  { value: 'dado', label: 'Dado' },
  { value: 'through', label: 'Through dovetails' },
  { value: 'box', label: 'Box joints' },
  { value: 'rabbet', label: 'Rabbet' },
]
const FRONT_ATTACHED: Opt<Drawers['front']>[] = [
  { value: 'applied', label: 'Applied' },
  { value: 'integral', label: 'Integral' },
]

// The library settings' default choice (null), and the slide's wooden runners ('runners'). The door's
// default is the built-in Shaker door; the hinge's and the slide's are the Hardware shelf's starter
// entries (starterLabel).
const BUILT_IN = ''
const SHAKER = 'Shaker cabinet door (built in)'
const FIT_HINGE = 'Concealed hinge for the fit'
const SIDE_SLIDE = 'Side-mount slide, full extension'
const RUNNERS: Opt = { value: 'runners', label: 'Wooden runners' }

const COMMON = 'Common practice: check against your own. A change reaches new parts only.'

const labelOf = <T extends string>(opts: Opt<T>[], value: T): string => opts.find((o) => o.value === value)?.label ?? value

// ── Writing and reading values ───────────────────────────────────────────────

// A length as the screen writes it ("1/4″"); one off the 1/32″ marks is written as it is, not rounded
// to a mark it isn't on.
export const inchText = (v: number): string => (Math.abs(v - r32(v)) < 1e-9 ? inT(v) : `${v}″`)

// A share the way it was stored: a short decimal as it is ("0.6"), otherwise the plain fraction it is
// ("1/3" for 0.3333…), and failing both the number whole.
function shareText(x: number): string {
  const plain = String(x)
  if (/^\d*\.?\d{0,4}$/.test(plain)) return plain
  for (let q = 2; q <= 12; q++) {
    const p = Math.round(x * q)
    if (p > 0 && Math.abs(p / q - x) < 1e-9) return `${p}/${q}`
  }
  return plain
}

// What typing makes: the number, or the words for why it can't be one.
export type Read = (text: string) => number | string

// Inches: more than nothing (`over`) or nothing or more (`from`). A share is typed as inches are
// (1/3, 3/5, 0.6), so the same reader serves it.
export const readInches =
  (label: string, floor: 'over' | 'from'): Read =>
  (text) => {
    const v = parseIn(text)
    if (Number.isNaN(v)) return INCHES_PARSE_ERROR
    if (floor === 'over' ? v > 0 : v >= 0) return v
    return `${INCHES_PARSE_ERROR} ${label} ${floor === 'over' ? 'has to be more than 0″' : "can't be less than 0″"}.`
  }

const readShare =
  (refusal: string, inRange: (v: number) => boolean): Read =>
  (text) => {
    const v = parseIn(text)
    if (Number.isNaN(v)) return 'Tenon reads a share like 1/3, 3/5 or 0.6.'
    return inRange(v) ? v : refusal
  }

const readThickness = readShare('Tenon thickness is a share of the stock, more than 0 and less than 1, like 1/3.', (v) => v > 0 && v < 1)
const readLength = readShare("Tenon length is a share of the stile's width, more than 0 and at most 1, like 0.6.", (v) => v > 0 && v <= 1)

export const say = (e: unknown): string => (e instanceof Error ? e.message : String(e))

// ── A row ────────────────────────────────────────────────────────────────────

// What the rows of a page share: whether it is read only (a phone), whether what is shown isn't to be
// changed yet (`shut`: the saved set hasn't been read), and how a change is saved.
export interface Page<P> {
  readOnly: boolean
  shut: boolean
  save(patch: P): Promise<void>
}

// What a row gives its controls.
export interface RowApi<P> {
  label: string
  busy: boolean // a save is on its way, or the page is shut
  put(patch: P): Promise<boolean> // true once saved; false after saying why not
  refuse(words: string): void
}

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'refused'; words: string }
const IDLE: Status = { kind: 'idle' }

export function Row<P>({ page, label, used, said, children }: {
  page: Page<P>
  label: string
  used?: string
  said: string // the value in words, for the phone
  children(row: RowApi<P>): ReactNode
}) {
  const [status, setStatus] = useState<Status>(IDLE)
  const row: RowApi<P> = {
    label,
    busy: page.shut || status.kind === 'saving',
    async put(patch) {
      setStatus({ kind: 'saving' })
      try {
        await page.save(patch)
        setStatus(IDLE)
        return true
      } catch (e) {
        setStatus({ kind: 'refused', words: `Not saved: ${say(e)}` })
        return false
      }
    },
    refuse: (words) => setStatus({ kind: 'refused', words }),
  }

  return (
    <div>
      <div style={{ fontSize: 'var(--text-sm)', color: 'var(--text-muted)', marginBottom: 'var(--sp-2)' }}>{label}</div>
      {page.readOnly ? (
        <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text)' }}>{said}</span>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 'var(--sp-3)' }}>
          {children(row)}
          {status.kind === 'saving' && (
            <span role="status" style={{ fontSize: 'var(--text-xs)', color: 'var(--text-faint)' }}>Saving…</span>
          )}
        </div>
      )}
      {status.kind === 'refused' && !page.readOnly && (
        <div role="alert" style={{ marginTop: 'var(--sp-2)' }}>
          <Note tone="danger">{status.words}</Note>
        </div>
      )}
      {used && (
        <div style={{ marginTop: 'var(--sp-2)' }}>
          <Note>{used}</Note>
        </div>
      )}
    </div>
  )
}

// One of a row's controls with a word before it ("Inset", "up to"), where the row has more than one.
export function Part({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 'var(--sp-2)' }}>
      <span style={{ fontSize: 'var(--text-sm)', color: 'var(--text-faint)' }}>{caption}</span>
      {children}
    </span>
  )
}

// What typing makes: the value, or the words for why it can't be one.
export type Got<V> = { value: V } | { refusal: string }

// A typed value. Enter or leaving the box commits it; Escape puts the old value back. What can't be
// read is refused in the row's words and the old value comes back; the same value as before saves
// nothing. While the save is on its way the typed text stays; a refusal by the server puts the old
// value back. `label` names the box where its row has more than one; the row's label otherwise.
export function TextField<P, V>({ row, label, shown, read, same, patch, suffix, placeholder, width = 96, align = 'right' }: {
  row: RowApi<P>
  label?: string
  shown: string // what is stored, as written
  read(text: string): Got<V>
  same(v: V): boolean // the value stored already
  patch(v: V): P
  suffix?: string
  placeholder?: string
  width?: number
  align?: 'left' | 'right'
}) {
  const [text, setText] = useState(shown)
  const cancelled = useRef(false) // Escape, then the blur as the box goes: one answer
  useEffect(() => setText(shown), [shown])

  const finish = () => {
    if (cancelled.current) {
      cancelled.current = false
      setText(shown)
      return
    }
    if (text.trim() === shown) return
    const got = read(text)
    if ('refusal' in got) {
      setText(shown)
      row.refuse(got.refusal)
    } else if (same(got.value)) {
      setText(shown)
    } else {
      void row.put(patch(got.value)).then((saved) => saved || setText(shown))
    }
  }

  return (
    <>
      <input
        type="text"
        aria-label={label ?? row.label}
        placeholder={placeholder}
        value={text}
        disabled={row.busy}
        onChange={(e) => setText(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          } else if (e.key === 'Escape') {
            cancelled.current = true
            e.currentTarget.blur()
          }
        }}
        style={{ ...NumChrome, width, textAlign: align }}
      />
      {suffix && <span style={{ color: 'var(--text-faint)', fontSize: 'var(--text-sm)' }}>{suffix}</span>}
    </>
  )
}

// A typed number (`value`: what is stored, null for none, a mullion that follows the stiles).
export function NumField<P>({ row, label, value, shown, read, patch, suffix, placeholder }: {
  row: RowApi<P>
  label?: string
  value: number | null
  shown: string
  read: Read
  patch(v: number): P
  suffix?: string
  placeholder?: string
}) {
  return (
    <TextField<P, number>
      row={row}
      label={label}
      shown={shown}
      read={(text) => {
        const v = read(text)
        return typeof v === 'string' ? { refusal: v } : { value: v }
      }}
      same={(v) => v === value}
      patch={patch}
      suffix={suffix}
      placeholder={placeholder}
    />
  )
}

export function InchField<P>({ row, label, value, floor = 'over', patch }: {
  row: RowApi<P>
  label?: string
  value: number | null
  floor?: 'over' | 'from'
  patch(v: number): P
}) {
  return (
    <NumField
      row={row}
      label={label}
      value={value}
      shown={value === null ? '' : inchText(value)}
      read={readInches(label ?? row.label, floor)}
      patch={patch}
      placeholder={value === null ? 'inches' : undefined}
    />
  )
}

// A choice from a list (in groups, each with its heading where it has one), saved as it is picked.
type OptGroup = { label?: string; options: Opt[] }
function Pick<P>({ row, label, value, groups, wait = false, patch }: {
  row: RowApi<P>
  label?: string
  value: string
  groups: OptGroup[]
  wait?: boolean // the list is still being read
  patch(v: string): P
}) {
  const options = (opts: Opt[]) =>
    opts.map((o) => (
      <option key={o.value} value={o.value}>
        {o.label}
      </option>
    ))
  return (
    <Select
      aria-label={label ?? row.label}
      value={value}
      disabled={row.busy || wait}
      onChange={(e) => {
        if (e.target.value !== value) void row.put(patch(e.target.value))
      }}
      style={{ maxWidth: '100%' }}
    >
      {groups.map((g, i) =>
        g.label ? (
          <optgroup key={g.label} label={g.label}>
            {options(g.options)}
          </optgroup>
        ) : (
          <Fragment key={i}>{options(g.options)}</Fragment>
        ),
      )}
    </Select>
  )
}

// ── The page's frame ─────────────────────────────────────────────────────────

export const heading = { fontSize: 'var(--text-md)', fontWeight: 600, marginBottom: 'var(--sp-6)', color: 'var(--text)' } as const
export const stack = { display: 'flex', flexDirection: 'column', gap: 'var(--sp-6)' } as const

// A settings page: its title in the bar, then a column with what the page is for, why it couldn't be
// read (when it couldn't), and its topics.
export function PageFrame({ title, intro, error, width = 480, children }: {
  title: string
  intro: string
  error: string | null
  width?: number
  children: ReactNode
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div style={{
        padding: '0 var(--sp-6)', height: 56,
        display: 'flex', alignItems: 'center',
        borderBottom: '1px solid var(--border)', background: 'var(--surface)',
      }}>
        <h1 style={{ fontSize: 'var(--text-md)', fontWeight: 600, color: 'var(--text)', margin: 0 }}>{title}</h1>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', maxWidth: width, padding: 'var(--sp-8) var(--sp-6)' }}>
        <p style={{ margin: '0 0 var(--sp-8)', fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>{intro}</p>
        {error && (
          <div role="alert" style={{
            background: 'var(--accent-subtle)', color: 'var(--danger)',
            border: '1px solid var(--danger)', borderRadius: 'var(--radius-m)',
            padding: 'var(--sp-3) var(--sp-4)', marginBottom: 'var(--sp-6)', fontSize: 'var(--text-sm)',
          }}>
            {error}
          </div>
        )}
        {children}
      </div>
    </div>
  )
}

// A topic: its heading, its rows, and the common-practice note last.
export function Topic({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <section style={{ marginBottom: 'var(--sp-8)' }}>
      <h2 style={heading}>{title}</h2>
      <div style={stack}>{children}</div>
      <div style={{ marginTop: 'var(--sp-6)' }}>
        <Note>{note}</Note>
      </div>
    </section>
  )
}

// ── The shelves and species the cabinet settings choose from ─────────────────

type Named = { id: string; name: string }
// A shelf as read for a select: the entries a setting can name (`usable`), those a new cabinet takes
// when one is named (`taken`: the sources' test, which `usable`'s is stricter than), every entry, to
// name one stored, and the starter entry a setting of null takes for each starter key (`starters`).
type Shelf =
  | { state: 'reading' }
  | { state: 'read'; usable: Named[]; taken: Named[]; all: Named[]; starters: Map<string, Named> }
  | { state: 'failed'; why: string }
type Listing = { state: 'reading' } | { state: 'read'; items: LibrarySummary[] } | { state: 'failed'; why: string }
const READING = { state: 'reading' } as const
const named = ({ id, name }: Named): Named => ({ id, name })

// Whether the Doors shelf entry `id` is one door a cabinet can hang (core's doorEntryRefusal).
async function isDoor(id: string): Promise<boolean> {
  try {
    const parsed = ModelSchema.safeParse((await getLibraryItem(id)).doc)
    return parsed.success && doorEntryRefusal(parsed.data) === null
  } catch {
    return false
  }
}

// What a new cabinet takes as a hinge or a slide (server lib/sources.ts, useCabinetSources), and what
// the page offers: one with its figures.
const takesHinge = (t: HardwareType): boolean => whatOf(t) === 'hinge'
const takesSlide = (t: HardwareType): boolean => ['slide', 'runners'].includes(whatOf(t) ?? '')
const isHinge = (t: HardwareType): boolean => takesHinge(t) && (t.hinge ?? null) !== null
const isSlide = (t: HardwareType): boolean => takesSlide(t) && (t.slide ?? null) !== null

// The Doors shelf (each entry read, to ask whether it is one door) and the Hardware shelf, read as the
// page opens: they may have changed since it was last open.
function useShelves(): { doors: Shelf; hinges: Shelf; slides: Shelf } {
  const [doors, setDoors] = useState<Shelf>(READING)
  const [hardware, setHardware] = useState<Listing>(READING)
  useEffect(() => {
    let live = true
    listLibrary('hardware').then(
      (items) => live && setHardware({ state: 'read', items }),
      (e: unknown) => live && setHardware({ state: 'failed', why: say(e) }),
    )
    listLibrary('doors')
      .then(async (listed) => {
        const doors = await Promise.all(listed.map(async (d) => ((await isDoor(d.id)) ? named(d) : null)))
        const usable = doors.filter((d): d is Named => d !== null)
        if (live) setDoors({ state: 'read', usable, taken: usable, all: listed.map(named), starters: new Map() })
      })
      .catch((e: unknown) => live && setDoors({ state: 'failed', why: say(e) }))
    return () => {
      live = false
    }
  }, [])
  const of = (keep: (t: HardwareType) => boolean, take: (t: HardwareType) => boolean): Shelf => {
    if (hardware.state !== 'read') return hardware
    const taken = hardware.items.filter((i) => i.hardware_type && take(i.hardware_type))
    // The first listed that is each starter (the listing is in the order the server keeps), when it can be taken.
    const starters = new Map<string, Named>()
    const seen = new Set<string>()
    for (const i of hardware.items) {
      if (!i.starter_key || seen.has(i.starter_key)) continue
      seen.add(i.starter_key)
      if (taken.includes(i)) starters.set(i.starter_key, named(i))
    }
    return {
      state: 'read',
      usable: hardware.items.filter((i) => i.hardware_type && keep(i.hardware_type)).map(named),
      taken: taken.map(named),
      all: hardware.items.map(named),
      starters,
    }
  }
  return { doors, hinges: of(isHinge, takesHinge), slides: of(isSlide, takesSlide) }
}

// What a hinge or slide setting of null is: the Hardware shelf's starter entry for the role, by its
// name (spec §5.5–5.6, final review I2 and M12), and the copy in code, "(built in)", only when the shelf
// has none a cabinet can take. `role` says which, and `extra` what follows the name.
function starterLabel(shelf: Shelf, key: string, role: string, extra = ''): string {
  if (shelf.state !== 'read') return `${role}, from the Hardware shelf`
  const entry = shelf.starters.get(key)
  return entry ? `${entry.name} (from the Hardware shelf${extra})` : `${role} (built in)`
}

// A library setting's choices: the default one, any others (wooden runners), the usable entries, and
// the stored one where it is none of them.
function entryOptions(shelf: Shelf, value: string, first: Opt[]): Opt[] {
  const opts = [...first, ...(shelf.state === 'read' ? shelf.usable.map((n) => ({ value: n.id, label: n.name })) : [])]
  if (opts.some((o) => o.value === value)) return opts
  const stored = shelf.state === 'read' ? shelf.all.find((n) => n.id === value) : undefined
  const label =
    shelf.state === 'reading'
      ? '…'
      : shelf.state === 'failed'
        ? "The entry it names (the shelf couldn't be read)"
        : stored
          ? shelf.taken.some((n) => n.id === value)
            ? stored.name // a new cabinet takes it, though the page doesn't offer it (it has no figures)
            : `${stored.name}: can't be used, so the built-in one is`
          : 'An entry no longer on the shelf'
  return [...opts, { value, label }]
}

// The words under a select whose shelf couldn't be read.
function ShelfFailed({ shelf, name }: { shelf: Shelf; name: string }) {
  return shelf.state === 'failed' ? <Note tone="danger">{`Couldn't read the ${name} shelf (${shelf.why}).`}</Note> : null
}

// Stock: the species of `kinds`, a group each in that order (one kind: no heading), and the stored one
// where it is none of them.
const KIND_WORDS: Record<Species['kind'], string> = { solid: 'Solid wood', sheet: 'Sheet goods' }
function stockGroups(species: Species[], value: string, kinds: Species['kind'][]): OptGroup[] {
  const groups: OptGroup[] = kinds.map((kind) => ({
    label: kinds.length > 1 ? KIND_WORDS[kind] : undefined,
    options: species.filter((s) => s.kind === kind).map((s) => ({ value: s.id, label: s.common_name })),
  }))
  if (groups.some((g) => g.options.some((o) => o.value === value))) return groups
  return [...groups, { options: [{ value, label: stockName(species, value) }] }]
}
const stockName = (species: Species[], id: string): string =>
  species.find((s) => s.id === id)?.common_name ?? (species.length === 0 ? '…' : 'A stock not in your species list')

// ── The page ─────────────────────────────────────────────────────────────────

const INTRO = "Changes here apply to parts you make from now on. Doors you've already drawn keep their numbers."

export function HowIBuildPage() {
  const { shop, loading, error, save } = useHowIBuild({ revalidate: true }) // it may have been changed in another tab
  const readOnly = useIsMobile()
  const species = useSpecies()
  const shelves = useShelves()
  const page: Page<ShopPatch> = { readOnly, shut: loading || error !== null, save }
  const { joints, doors, cases, drawers } = shop
  const mullion = doors.mullion_w === 'stile' ? null : doors.mullion_w
  const glass = labelOf(GLASS_HELD, doors.glass_held)
  const cutAt = labelOf(PANEL_CUT_AT, doors.panel_cut_at)

  // An inch row: one setting of one topic, typed.
  const inch = <S extends 'doors' | 'cases' | 'drawers'>(
    section: S,
    key: keyof ShopDefaults[S] & string,
    label: string,
    used: string,
    floor: 'over' | 'from' = 'over',
  ) => {
    const value = (shop[section] as Record<string, unknown>)[key] as number
    return (
      <Row page={page} label={label} said={inchText(value)} used={used}>
        {(row) => <InchField row={row} value={value} floor={floor} patch={(v) => ({ [section]: { [key]: v } }) as ShopPatch} />}
      </Row>
    )
  }
  // A choice of a few, as buttons.
  const choice = <S extends 'doors' | 'cases' | 'drawers', T extends string>(
    section: S,
    key: keyof ShopDefaults[S] & string,
    label: string,
    used: string,
    opts: Opt<T>[],
  ) => {
    const value = (shop[section] as Record<string, unknown>)[key] as T
    return (
      <Row page={page} label={label} said={labelOf(opts, value)} used={used}>
        {(row) => (
          <SegmentedControl
            label={row.label}
            value={value}
            disabled={row.busy}
            options={opts}
            onChange={(v) => {
              if (v !== value) void row.put({ [section]: { [key]: v } } as ShopPatch)
            }}
          />
        )}
      </Row>
    )
  }
  // A choice of many, as a select.
  const select = <S extends 'cases' | 'drawers', T extends string>(
    section: S,
    key: keyof ShopDefaults[S] & string,
    label: string,
    used: string,
    opts: Opt<T>[],
  ) => {
    const value = (shop[section] as Record<string, unknown>)[key] as T
    return (
      <Row page={page} label={label} said={labelOf(opts, value)} used={used}>
        {(row) => <Pick row={row} value={value} groups={[{ options: opts }]} patch={(v) => ({ [section]: { [key]: v } }) as ShopPatch} />}
      </Row>
    )
  }
  // A library setting: an entry's id, or null for the built-in one.
  const entry = (
    label: string,
    used: string,
    shelf: Shelf,
    shelfName: string,
    value: string | null,
    first: Opt[],
    patch: (v: string | null) => ShopPatch,
  ) => {
    const opts = entryOptions(shelf, value ?? BUILT_IN, first)
    return (
      <Row page={page} label={label} said={opts.find((o) => o.value === (value ?? BUILT_IN))!.label} used={used}>
        {(row) => (
          <>
            <Pick row={row} value={value ?? BUILT_IN} groups={[{ options: opts }]} wait={shelf.state === 'reading'} patch={(v) => patch(v === BUILT_IN ? null : v)} />
            <ShelfFailed shelf={shelf} name={shelfName} />
          </>
        )}
      </Row>
    )
  }
  // A stock: a species of the kinds offered.
  const stock = (value: string, kinds: Species['kind'][], label: string | undefined, row: RowApi<ShopPatch>, patch: (v: string) => ShopPatch) => (
    <Pick row={row} label={label} value={value} groups={stockGroups(species, value, kinds)} wait={species.length === 0} patch={patch} />
  )
  const SHEET: Species['kind'][] = ['sheet']

  return (
    <PageFrame
      title="How I build"
      intro={INTRO}
      error={error && `Couldn't read your saved settings (${error}). The standard ones are shown; reload to try again.`}
    >
      <Topic title="Joints" note={COMMON}>
        <Row
          page={page}
          label="Tenon thickness"
          said={`${shareText(joints.tenon_t_fraction)} of the stock`}
          used="New mortise-and-tenon joints start this share of the stock's thickness, to the nearest 1/16″."
        >
          {(row) => (
            <NumField
              row={row}
              value={joints.tenon_t_fraction}
              shown={shareText(joints.tenon_t_fraction)}
              read={readThickness}
              patch={(v) => ({ joints: { tenon_t_fraction: v } })}
              suffix="of the stock"
            />
          )}
        </Row>
        <Row
          page={page}
          label="Tenon length"
          said={`${shareText(joints.tenon_len_fraction)} of the stile`}
          used="New tenons into a stile start this share of the stile's width, rounded down to 1/16″."
        >
          {(row) => (
            <NumField
              row={row}
              value={joints.tenon_len_fraction}
              shown={shareText(joints.tenon_len_fraction)}
              read={readLength}
              patch={(v) => ({ joints: { tenon_len_fraction: v } })}
              suffix="of the stile"
            />
          )}
        </Row>
        <Row
          page={page}
          label="Double tenons over"
          said={inchText(joints.double_tenon_over)}
          used="A new rail wider than this starts with double tenons."
        >
          {(row) => <InchField row={row} value={joints.double_tenon_over} patch={(v) => ({ joints: { double_tenon_over: v } })} />}
        </Row>
        <Row
          page={page}
          label="Gap between meeting tenons"
          said={inchText(joints.divider_tenon_clear)}
          used="Tenons entering a mullion or middle rail from both sides stop this far apart."
        >
          {(row) => (
            <InchField
              row={row}
              value={joints.divider_tenon_clear}
              floor="from"
              patch={(v) => ({ joints: { divider_tenon_clear: v } })}
            />
          )}
        </Row>
      </Topic>

      <Topic title="Doors" note={COMMON}>
        <Row
          page={page}
          label="Mullion width"
          said={mullion === null ? STILE : inchText(mullion)}
          used="New mullions start this wide."
        >
          {(row) => (
            <>
              <SegmentedControl
                label={row.label}
                value={mullion === null ? 'stile' : undefined}
                disabled={row.busy}
                options={[{ value: 'stile', label: STILE }]}
                onChange={() => {
                  if (mullion !== null) void row.put({ doors: { mullion_w: 'stile' } })
                }}
              />
              <InchField row={row} value={mullion} patch={(v) => ({ doors: { mullion_w: v } })} />
            </>
          )}
        </Row>
        {choice('doors', 'glass_held', 'Glass held by', 'New glass sections start this way.', GLASS_HELD)}
        {inch('doors', 'glass_t', 'Glass thickness', 'New panes start this thick.')}
        {inch('doors', 'glass_clear', 'Glass clearance', 'Room left around a pane on each side.', 'from')}
        <Row page={page} label="Panels cut at" said={cutAt} used="New panels are sized for wood cut in this season.">
          {(row) => (
            <SegmentedControl
              label={row.label}
              value={doors.panel_cut_at}
              disabled={row.busy}
              options={PANEL_CUT_AT}
              onChange={(v) => {
                if (v !== doors.panel_cut_at) void row.put({ doors: { panel_cut_at: v } })
              }}
            />
          )}
        </Row>
        {choice('doors', 'cabinet_fit', 'Cabinet door fit', "A new cabinet door or drawer front starts over its opening, or inside it.", FIT)}
        {inch('doors', 'overlay', 'Overlay', 'An overlay front covers its opening this much on each side.')}
        {inch('doors', 'inset_gap', 'Inset gap', "An inset front's gap to its opening, on each side.", 'from')}
        {inch('doors', 'pair_gap', 'Gap between a pair', 'The gap between the two doors of a pair.', 'from')}
        {entry(
          'Cabinet door style',
          'New cabinet doors start as this door from the Doors shelf.',
          shelves.doors,
          'Doors',
          doors.cabinet_door,
          [{ value: BUILT_IN, label: SHAKER }],
          (v) => ({ doors: { cabinet_door: v } }),
        )}
        {entry(
          'Hinge',
          'New cabinet doors hang on this hinge from the Hardware shelf. Left as it is, they hang on its concealed hinge for the fit.',
          shelves.hinges,
          'Hardware',
          doors.hinge,
          [{ value: BUILT_IN, label: starterLabel(shelves.hinges, starterHingeKey(shop), FIT_HINGE, ', for the fit') }],
          (v) => ({ doors: { hinge: v } }),
        )}
      </Topic>

      <Topic title="Cases" note={COMMON}>
        <Row
          page={page}
          label="Case stock"
          said={`${stockName(species, cases.stock)}, ${inchText(cases.stock_t)}`}
          used="New cases are made of this sheet, this thick."
        >
          {(row) => (
            <>
              {stock(cases.stock, SHEET, undefined, row, (v) => ({ cases: { stock: v } }))}
              <InchField row={row} label="Case stock thickness" value={cases.stock_t} patch={(v) => ({ cases: { stock_t: v } })} />
            </>
          )}
        </Row>
        <Row
          page={page}
          label="Back"
          said={`${labelOf(BACK, cases.back)}. Inset backs: ${stockName(species, cases.back_stock)}; full backs: ${stockName(species, cases.full_back_stock)}`}
          used="New cases start with this back: inset, in a rabbet in the sides, or full, over the case. Each is cut from its own sheet."
        >
          {(row) => (
            <>
              <SegmentedControl
                label={row.label}
                value={cases.back}
                disabled={row.busy}
                options={BACK}
                onChange={(v) => {
                  if (v !== cases.back) void row.put({ cases: { back: v } })
                }}
              />
              <Part caption="Inset">{stock(cases.back_stock, SHEET, 'Inset back stock', row, (v) => ({ cases: { back_stock: v } }))}</Part>
              <Part caption="Full">{stock(cases.full_back_stock, SHEET, 'Full back stock', row, (v) => ({ cases: { full_back_stock: v } }))}</Part>
            </>
          )}
        </Row>
        <Row
          page={page}
          label="Back thickness"
          said={`Inset ${inchText(cases.back_t)}, full ${inchText(cases.full_back_t)}`}
          used="How thick each back is."
        >
          {(row) => (
            <>
              <Part caption="Inset">
                <InchField row={row} label="Inset back thickness" value={cases.back_t} patch={(v) => ({ cases: { back_t: v } })} />
              </Part>
              <Part caption="Full">
                <InchField row={row} label="Full back thickness" value={cases.full_back_t} patch={(v) => ({ cases: { full_back_t: v } })} />
              </Part>
            </>
          )}
        </Row>
        {inch('cases', 'back_rabbet', 'Back rabbet depth', "An inset back's rabbet in the sides is cut this deep.")}
        {select('cases', 'joint', 'Case joints', "A new case's sides meet its bottom, stretchers and top this way.", CASE_JOINTS)}
        {inch('cases', 'dado_d', 'Dado depth', 'Dadoes in the sides are cut this deep.')}
        {inch('cases', 'stretcher_w', 'Stretcher width', "A base cabinet's stretchers are this wide.")}
        {choice('cases', 'base', 'Base', 'A cabinet that stands on a base starts with this one.', BASE)}
        {inch('cases', 'base_h', 'Base height', 'The base, or the toe kick, is this tall.')}
        {inch('cases', 'base_setback', 'Toe-kick depth', 'The toe kick is set back this far from the front.', 'from')}
        {inch('cases', 'nailer_w', 'Nailer width', 'The nailer, screwed through to the wall, is this wide.')}
        {inch('cases', 'ff_t', 'Face frame thickness', 'New face frames are this thick.')}
        {inch('cases', 'ff_stile_w', 'Face frame stile width', 'New face frame stiles start this wide.')}
        {inch('cases', 'ff_rail_w', 'Face frame rail width', 'New face frame rails start this wide.')}
        {select('cases', 'ff_joint', 'Face frame joint', "A new face frame's rails meet its stiles this way.", FACE_FRAME_JOINTS)}
        {inch('cases', 'ff_overhang', 'Face frame overhang', 'The face frame stands past the case this much on each side.', 'from')}
        {inch('cases', 'shelf_clear', 'Shelf end clearance', 'An adjustable shelf is this much short of the case at each end.', 'from')}
        {inch('cases', 'shelf_setback', 'Shelf setback', 'An adjustable shelf sits this far back from the front.', 'from')}
      </Topic>

      <Topic title="Drawers" note={COMMON}>
        <Row page={page} label="Box stock" said={stockName(species, drawers.stock)} used="A new drawer box's front, back and sides are made of this.">
          {(row) => stock(drawers.stock, ['solid', 'sheet'], undefined, row, (v) => ({ drawers: { stock: v } }))}
        </Row>
        {inch('drawers', 'stock_t', 'Box thickness', "The box's front, back and sides are this thick.")}
        <Row page={page} label="Bottom" said={stockName(species, drawers.bottom_stock)} used="Drawer bottoms are cut from this.">
          {(row) => stock(drawers.bottom_stock, ['sheet', 'solid'], undefined, row, (v) => ({ drawers: { bottom_stock: v } }))}
        </Row>
        {inch('drawers', 'bottom_t', 'Bottom thickness', 'Drawer bottoms are this thick.')}
        {inch('drawers', 'bottom_up', 'Bottom up from the edge', "The bottom's groove is this far up from the box's lower edge, unless the slide asks for its own recess.", 'from')}
        {inch('drawers', 'dado_d', 'Dado and groove depth', "The box's dadoes and the bottom's groove are cut this deep.")}
        {inch('drawers', 'back_in', 'Back in from the end', "The box's back sits this far in from the sides' back ends.", 'from')}
        {select('drawers', 'front_joint', 'Front joint', "The box's front meets its sides this way.", FRONT_JOINTS)}
        {select('drawers', 'back_joint', 'Back joint', "The box's back meets its sides this way.", BACK_JOINTS)}
        {choice('drawers', 'front', 'Front attached', "A drawer front is screwed to its box (applied), or is the box's own front (integral).", FRONT_ATTACHED)}
        {entry(
          'Slide',
          'New drawers ride on this slide from the Hardware shelf, or on wooden runners.',
          shelves.slides,
          'Hardware',
          drawers.slide,
          [{ value: BUILT_IN, label: starterLabel(shelves.slides, STARTER_SLIDE_KEY, SIDE_SLIDE) }, RUNNERS],
          (v) => ({ drawers: { slide: v } }),
        )}
        {inch('drawers', 'runner_side', 'Runner side clearance', 'A drawer on wooden runners has this much room each side of its box.', 'from')}
        {inch('drawers', 'runner_top', 'Runner top clearance', 'A drawer on wooden runners has this much room above its box.', 'from')}
      </Topic>
    </PageFrame>
  )
}
