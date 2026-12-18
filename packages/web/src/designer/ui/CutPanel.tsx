// "What you'll cut" (digest §1.5, §5), under the card in the side column: the cut list as a table,
// the board feet, the stile's story stick, the hardware on the door and the seasonal swing the
// panels were sized for. The rows are model/cutView's, from the engine's cut list; this only draws
// them and takes clicks. A row's name picks its part as a click on the drawing does (the close-up,
// the why popover, the note editor and any input close); hovering a row lights its boards on the
// drawing (the stage reads hoverRow). A row that just changed flashes: useCommit sets and clears
// `flash`, and a person who asked for less motion gets no flash at all. Glass is bought, not milled:
// its rows are their own "Glass" group under the wood, in the same table, with no board feet.

import type { HardwarePlacement, Model } from '@tenon/core'
import { Link } from 'react-router-dom'
import type { CutRowView } from '../model/cutView.js'
import { hardwareFacing } from '../model/hardwarePlace.js'
import { frac } from '../model/inches.js'
import { useScreenStore } from '../screenStore.js'
import { Inches } from './Inches.js'
import { StoryStick } from './StoryStick.js'
import { pickHardware, pickPart, reducedMotion } from './transitions.js'
import { pieceDoor, useDesignerData } from './useDesignerData.js'

const COLUMNS = [
  ['Part', '43%', false],
  ['No.', '9%', true],
  ['Length', '17%', true],
  ['Width', '17%', true],
  ['Thick', '14%', true],
] as const
const HARDWARE_COLUMNS = [
  ['Item', '52%', false],
  ['No.', '10%', true],
  ['On', '38%', false],
] as const
const NO_HARDWARE = 'Nothing on the door yet. Drag hardware from the bottom of the screen onto a face.'
const SETTINGS = 'Settings'
const GLASS_GROUP = 'Glass'


function Heads({ columns }: { columns: readonly (readonly [string, string, boolean])[] }) {
  return (
    <thead>
      <tr>
        {columns.map(([name, width, right]) => (
          <th key={name} scope="col" style={{ width, ...(right ? { textAlign: 'right' } : {}) }}>
            {name}
          </th>
        ))}
      </tr>
    </thead>
  )
}

// A size as the table writes it: stacked fraction, no ″. Read out as the number it is.
function Size({ v }: { v: number }) {
  return (
    <td className="n" aria-label={frac(v).s}>
      <span className="num">
        <Inches v={v} />
      </span>
    </td>
  )
}

// ── The cut list ────────────────────────────────────────────────────────────

function CutRow({ row, picked }: { row: CutRowView; picked: boolean }) {
  const hot = useScreenStore((s) => s.hoverRow === row.key)
  const flash = useScreenStore((s) => (s.flash?.keys.includes(row.key) ? s.flash.n : null))
  const classes = [picked ? 'picked' : hot ? 'hot' : '', flash !== null && !reducedMotion() ? (flash % 2 ? 'flashA' : 'flashB') : '']
  return (
    <tr
      className={classes.filter(Boolean).join(' ')}
      onMouseEnter={() => useScreenStore.getState().set({ hoverRow: row.key })}
      onMouseLeave={() => {
        if (useScreenStore.getState().hoverRow === row.key) useScreenStore.getState().set({ hoverRow: null })
      }}
    >
      <th scope="row">
        <button className="rowpick" onClick={() => pickPart(row.partId)}>
          {row.name}
        </button>
        {row.notes.map((note, i) => (
          <span key={i} className="rnote">
            {note}
          </span>
        ))}
        {row.warn && <span className="rwarn">{row.warn}</span>}
      </th>
      <td style={{ textAlign: 'right' }}>{row.qty}</td>
      <Size v={row.l} />
      <Size v={row.w} />
      <Size v={row.t} />
    </tr>
  )
}

// ── The hardware ────────────────────────────────────────────────────────────

interface HardwareRow {
  key: string
  name: string
  qty: number
  on: string[] // "Left stile, front"
  ids: string[] // the placements, first placed first
}

// Front or back, for a piece of hardware that faces the door's thickness: the engine's box says
// which way it looks. Any other face (an edge) is not worded.
function faceWord(model: Model, p: HardwarePlacement): string | null {
  const f = hardwareFacing(model, p) // null: the board it sat on is gone
  return f?.axis !== 2 ? null : f.sign > 0 ? 'front' : 'back'
}

// One row for each kind of item the drawing places, in the order they were first placed: how many,
// and the parts they are on. The job's hardware list groups them the same way.
function hardwareRows(model: Model): HardwareRow[] {
  const rows = new Map<string, HardwareRow>()
  for (const p of model.hardware ?? []) {
    const key = `${p.type.kind}\u0000${p.type.name}`
    const row = rows.get(key) ?? { key, name: p.type.name, qty: 0, on: [], ids: [] }
    rows.set(key, row)
    const part = model.boards.find((b) => b.id === p.on)?.name ?? p.on
    const face = faceWord(model, p)
    const where = face ? `${part}, ${face}` : part
    row.qty++
    row.ids.push(p.id)
    if (!row.on.includes(where)) row.on.push(where)
  }
  return [...rows.values()]
}

function Hardware({ rows, pickedId }: { rows: HardwareRow[]; pickedId: string | null }) {
  if (rows.length === 0) return <p className="empty">{NO_HARDWARE}</p>
  return (
    <div className="tablebox hwt">
      <table className="t">
        <Heads columns={HARDWARE_COLUMNS} />
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className={pickedId !== null && row.ids.includes(pickedId) ? 'picked' : ''}>
              <th scope="row">
                <button className="rowpick" onClick={() => pickHardware(row.ids[0])}>
                  {row.name}
                </button>
                <span className="rnote">From the drawing</span>
              </th>
              <td style={{ textAlign: 'right', fontWeight: 600 }}>{row.qty}</td>
              <td>{row.on.join('; ')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ── The panel ───────────────────────────────────────────────────────────────

// "…Change it in Settings." with Settings a link to the settings page.
function Swing({ line }: { line: string }) {
  const at = line.lastIndexOf(SETTINGS)
  if (at < 0) return <>{line}</>
  return (
    <>
      {line.slice(0, at)}
      <Link to="/settings">{SETTINGS}</Link>
      {line.slice(at + SETTINGS.length)}
    </>
  )
}

// Read-only (a phone, which has no tray): no hardware, no Hardware heading, as the empty line says
// to drag it from the tray.
export function CutPanel({ readOnly }: { readOnly: boolean }) {
  const data = useDesignerData()
  const { model, cutRows } = data
  const door = pieceDoor(data) // the cut list is the whole piece's: a cabinet's, whatever door is picked
  const pick = useScreenStore((s) => s.pick)
  if (!model || !cutRows) return null

  const hardware = hardwareRows(model)
  const showHardware = (door !== null && !readOnly) || hardware.length > 0 // the empty line is about a door
  if (cutRows.rows.length === 0 && !showHardware) return null // an empty piece has nothing to cut

  // The first row that holds the picked part: a rail's own row, not its loose tenons'.
  const pickedRow = pick && 'part' in pick ? cutRows.rows.find((r) => r.boardIds.includes(pick.part))?.key : undefined
  const wood = cutRows.rows.filter((r) => r.group === 'wood')
  const glass = cutRows.rows.filter((r) => r.group === 'glass')
  const pickedHardware = pick && 'hw' in pick ? pick.hw : null

  return (
    <section className="cut" aria-label="What you'll cut">
      <h2>What you'll cut</h2>
      {cutRows.sub && <p className="sub">{cutRows.sub}</p>}
      <div className="tablebox">
        <table className="t">
          <Heads columns={COLUMNS} />
          <tbody>
            {wood.map((row) => (
              <CutRow key={row.key} row={row} picked={row.key === pickedRow} />
            ))}
          </tbody>
          {glass.length > 0 && (
            <tbody className="glassrows">
              <tr className="glasshead">
                <th scope="rowgroup" colSpan={COLUMNS.length}>
                  {GLASS_GROUP}
                </th>
              </tr>
              {glass.map((row) => (
                <CutRow key={row.key} row={row} picked={row.key === pickedRow} />
              ))}
            </tbody>
          )}
        </table>
      </div>
      {cutRows.bfLine && <p className="bf">{cutRows.bfLine}</p>}

      {door && <StoryStick model={model} door={door} />}

      {showHardware && (
        <>
          <h3 className="ch">Hardware</h3>
          <Hardware rows={hardware} pickedId={pickedHardware} />
        </>
      )}
      <p className="fine">
        <Swing line={cutRows.swingLine} />
      </p>
    </section>
  )
}
