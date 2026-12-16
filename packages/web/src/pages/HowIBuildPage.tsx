// "How I build" (build 1, door layouts): the shop's defaults, the numbers every new part starts
// from (furniture design §5.5). Two sections of rows, each a setting with its control and a line on
// what it is used for. A row saves its own change as a partial PUT (useHowIBuild's save): while that
// is on its way the row says so and its control waits; if the server refuses, the row says "Not
// saved: …" and the old value comes back. What is typed is read here first, so a value no setting
// takes is refused in words before anything is sent. On a phone the page is read, not changed.
// It copies SettingsPage's look.

import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { ShopDefaults } from '@tenon/core'
import { CUT_AT } from '../designer/model/cutAt.js'
import { inT, parseIn, r32 } from '../designer/model/inches.js'
import { INCHES_PARSE_ERROR } from '../designer/ui/InlineInch.js'
import type { ShopPatch } from '../lib/howIBuildApi.js'
import { useHowIBuild } from '../lib/useHowIBuild.js'
import { useIsMobile } from '../lib/useIsMobile.js'
import { NumChrome, Note, SegmentedControl } from '../ui/kit.js'

type Doors = ShopDefaults['doors']

const GLASS_HELD: { value: Doors['glass_held']; label: string }[] = [
  { value: 'rout_after', label: 'Groove, then rout' },
  { value: 'rabbet_first', label: 'Rabbet first' },
  { value: 'in_groove', label: 'In the groove' },
]
const PANEL_CUT_AT = CUT_AT.map(([label, value]) => ({ value, label }))
const STILE = 'Same as the stiles'

// ── Writing and reading values ───────────────────────────────────────────────

// A length as the screen writes it ("1/4″"); one off the 1/32″ marks is written as it is, not rounded
// to a mark it isn't on.
const inchText = (v: number): string => (Math.abs(v - r32(v)) < 1e-9 ? inT(v) : `${v}″`)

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
type Read = (text: string) => number | string

// Inches: more than nothing (`over`) or nothing or more (`from`). A share is typed as inches are
// (1/3, 3/5, 0.6), so the same reader serves it.
const readInches =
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

const say = (e: unknown): string => (e instanceof Error ? e.message : String(e))

// ── A row ────────────────────────────────────────────────────────────────────

interface Page {
  readOnly: boolean
  shut: boolean // the saved set hasn't been read, so what is shown isn't to be changed
  save(patch: ShopPatch): Promise<void>
}

// What a row gives its control.
interface RowApi {
  label: string
  busy: boolean // a save is on its way, or the page is shut
  put(patch: ShopPatch): Promise<boolean> // true once saved; false after saying why not
  refuse(words: string): void
}

type Status = { kind: 'idle' } | { kind: 'saving' } | { kind: 'refused'; words: string }
const IDLE: Status = { kind: 'idle' }

function Row({ page, label, used, said, children }: {
  page: Page
  label: string
  used: string
  said: string // the value in words, for the phone
  children(row: RowApi): ReactNode
}) {
  const [status, setStatus] = useState<Status>(IDLE)
  const row: RowApi = {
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
      <div style={{ marginTop: 'var(--sp-2)' }}>
        <Note>{used}</Note>
      </div>
    </div>
  )
}

// A typed number. Enter or leaving the box commits it; Escape puts the old value back. What can't be
// read or isn't in range is refused in the row's words and the old value comes back; the same value
// as before saves nothing. While the save is on its way the typed text stays; a refusal by the server
// puts the old value back.
function NumField({ row, value, shown, read, patch, suffix, placeholder }: {
  row: RowApi
  value: number | null // what is stored (null: none, a mullion that follows the stiles)
  shown: string // what is stored, as written
  read: Read
  patch(v: number): ShopPatch
  suffix?: string
  placeholder?: string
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
    const v = read(text)
    if (typeof v === 'string') {
      setText(shown)
      row.refuse(v)
    } else if (v === value) {
      setText(shown)
    } else {
      void row.put(patch(v)).then((saved) => saved || setText(shown))
    }
  }

  return (
    <>
      <input
        type="text"
        aria-label={row.label}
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
        style={{ ...NumChrome, width: 96, textAlign: 'right' }}
      />
      {suffix && <span style={{ color: 'var(--text-faint)', fontSize: 'var(--text-sm)' }}>{suffix}</span>}
    </>
  )
}

function InchField({ row, value, floor = 'over', patch }: {
  row: RowApi
  value: number | null
  floor?: 'over' | 'from'
  patch(v: number): ShopPatch
}) {
  return (
    <NumField
      row={row}
      value={value}
      shown={value === null ? '' : inchText(value)}
      read={readInches(row.label, floor)}
      patch={patch}
      placeholder={value === null ? 'inches' : undefined}
    />
  )
}

// ── The page ─────────────────────────────────────────────────────────────────

const heading = { fontSize: 'var(--text-md)', fontWeight: 600, marginBottom: 'var(--sp-6)', color: 'var(--text)' } as const
const stack = { display: 'flex', flexDirection: 'column', gap: 'var(--sp-6)' } as const

export function HowIBuildPage() {
  const { shop, loading, error, save } = useHowIBuild({ revalidate: true }) // it may have been changed in another tab
  const readOnly = useIsMobile()
  const page: Page = { readOnly, shut: loading || error !== null, save }
  const { joints, doors } = shop
  const mullion = doors.mullion_w === 'stile' ? null : doors.mullion_w
  const glass = GLASS_HELD.find((g) => g.value === doors.glass_held)!.label
  const cutAt = PANEL_CUT_AT.find((c) => c.value === doors.panel_cut_at)!.label

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', overflow: 'hidden' }}>
      <div style={{
        padding: '0 var(--sp-6)', height: 56,
        display: 'flex', alignItems: 'center',
        borderBottom: '1px solid var(--border)', background: 'var(--surface)',
      }}>
        <h1 style={{ fontSize: 'var(--text-md)', fontWeight: 600, color: 'var(--text)', margin: 0 }}>How I build</h1>
      </div>

      <div style={{ flex: 1, overflowY: 'auto', maxWidth: 480, padding: 'var(--sp-8) var(--sp-6)' }}>
        <p style={{ margin: '0 0 var(--sp-8)', fontSize: 'var(--text-sm)', color: 'var(--text-muted)' }}>
          Changes here apply to parts you make from now on. Doors you've already drawn keep their numbers.
        </p>
        {error && (
          <div role="alert" style={{
            background: 'var(--accent-subtle)', color: 'var(--danger)',
            border: '1px solid var(--danger)', borderRadius: 'var(--radius-m)',
            padding: 'var(--sp-3) var(--sp-4)', marginBottom: 'var(--sp-6)', fontSize: 'var(--text-sm)',
          }}>
            Couldn't read your saved settings ({error}). The standard ones are shown; reload to try again.
          </div>
        )}

        <section style={{ marginBottom: 'var(--sp-8)' }}>
          <h2 style={heading}>Joints</h2>
          <div style={stack}>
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
          </div>
        </section>

        <section>
          <h2 style={heading}>Doors</h2>
          <div style={stack}>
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
            <Row page={page} label="Glass held by" said={glass} used="New glass sections start this way.">
              {(row) => (
                <SegmentedControl
                  label={row.label}
                  value={doors.glass_held}
                  disabled={row.busy}
                  options={GLASS_HELD}
                  onChange={(v) => {
                    if (v !== doors.glass_held) void row.put({ doors: { glass_held: v } })
                  }}
                />
              )}
            </Row>
            <Row page={page} label="Glass thickness" said={inchText(doors.glass_t)} used="New panes start this thick.">
              {(row) => <InchField row={row} value={doors.glass_t} patch={(v) => ({ doors: { glass_t: v } })} />}
            </Row>
            <Row page={page} label="Glass clearance" said={inchText(doors.glass_clear)} used="Room left around a pane on each side.">
              {(row) => <InchField row={row} value={doors.glass_clear} floor="from" patch={(v) => ({ doors: { glass_clear: v } })} />}
            </Row>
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
          </div>
        </section>
      </div>
    </div>
  )
}
