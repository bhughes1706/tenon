// "What you'll cut" (digest §1.5, §5), under the card in the side column: the cut list as a table,
// the board feet, the stile's story stick, the hardware and the seasonal swing the panels were sized
// for. The rows are model/cutView's, from the engine's cut list; this only draws them and takes
// clicks. A row's name picks its part as a click on the drawing does (the close-up, the why popover,
// the note editor and any input close); hovering a row lights its boards on the drawing (the stage
// reads hoverRow). A row that just changed flashes: useCommit sets and clears `flash`, and a person
// who asked for less motion gets no flash at all. Glass is bought, not milled: its rows are their
// own "Glass" group under the wood, in the same table, with no board feet.
//
// A cabinet's cut list is by block (cabinets design §5.8): a heading and a table body for each of
// cutView's groups ("Case", "Door, lower", "Door ×2"), then the Glass, then what the engine says of
// each block. A door on its own is one group with no heading, as it always was. The hardware is the
// engine's (core's CutlistResult.hardware): how many of each, what one costs and what they cost, and
// the total. Where each is on the drawing, and the piece a click picks, are the pieces of the same
// name: a hardware row's key is the engine's row id, not an entry's key.

import type { CutlistResult, HardwarePlacement, Model } from '@tenon/core'
import { Link } from 'react-router-dom'
import { money } from '../../lib/cutlist.js'
import type { CutGroupView, CutRowView } from '../model/cutView.js'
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
type Column = readonly [string, string, boolean]
const NO_HARDWARE = 'Nothing on the door yet. Drag hardware from the bottom of the screen onto a face.'
const SETTINGS = 'Settings'
const GLASS_GROUP = 'Glass'


function Heads({ columns }: { columns: readonly Column[] }) {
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

// One group's table body: its heading (a cabinet's; a door on its own has none), then its rows.
function GroupBody({ group, heading, pickedRow }: { group: CutGroupView; heading: boolean; pickedRow: string | undefined }) {
  return (
    <tbody>
      {heading && (
        <tr className="grouphead">
          <th scope="rowgroup" colSpan={COLUMNS.length}>
            {group.title}
          </th>
        </tr>
      )}
      {group.rows.map((row) => (
        <CutRow key={row.key} row={row} picked={row.key === pickedRow} />
      ))}
    </tbody>
  )
}

// What the engine says of each block (shelf-pin holes, hinge cups, the face frame's fixing), named
// by its group when the list is by block.
function GroupNotes({ groups, heading }: { groups: CutGroupView[]; heading: boolean }) {
  const noted = groups.filter((g) => g.notes.length > 0)
  if (noted.length === 0) return null
  return (
    <ul className="gnotes" aria-label="Notes">
      {noted.flatMap((g) =>
        g.notes.map((note, i) => (
          <li key={`${g.key}:${i}`}>
            {heading ? (
              <>
                <strong>{g.title}:</strong> {note}
              </>
            ) : (
              note
            )}
          </li>
        )),
      )}
    </ul>
  )
}

// ── The hardware ────────────────────────────────────────────────────────────

// One of the engine's hardware rows, with where its pieces are on the drawing.
interface HardwareRow {
  key: string // the engine's row id: never an entry's key
  name: string
  qty: number
  each: number | null // what one costs; null when nobody gave it a cost
  cost: number | null
  supplier: string | null
  notes: string[] // the engine's: the holes it takes
  on: string[] // "Left stile, front"
  ids: string[] // its pieces on the drawing, first placed first (a slide has none: its drawer counts it)
  fromTray: boolean // one of them was placed from the tray, not by an opening's fill
}

// Front or back, for a piece of hardware that faces the door's thickness: the engine's box says
// which way it looks. Any other face (an edge) is not worded.
function faceWord(model: Model, p: HardwarePlacement): string | null {
  const f = hardwareFacing(model, p) // null: the board it sat on is gone
  return f?.axis !== 2 ? null : f.sign > 0 ? 'front' : 'back'
}

// The engine's hardware rows, in its order: each with its count and cost, and the pieces of it on the
// drawing, found by its name. A drawer's slide is in no placement, so it is on nothing.
function hardwareOf(model: Model, cut: CutlistResult): HardwareRow[] {
  return cut.hardware.map((h) => {
    const pieces = (model.hardware ?? []).filter((p) => p.type.name === h.name)
    const on: string[] = []
    for (const p of pieces) {
      const part = model.boards.find((b) => b.id === p.on)?.name ?? p.on
      const face = faceWord(model, p)
      const where = face ? `${part}, ${face}` : part
      if (!on.includes(where)) on.push(where)
    }
    return {
      key: h.key,
      name: h.name,
      qty: h.count,
      each: h.unitCost,
      cost: h.cost,
      supplier: h.supplier,
      notes: h.notes,
      on,
      ids: pieces.map((p) => p.id),
      fromTray: pieces.some((p) => (p.placed_by ?? null) === null), // read with its default: a stored placement has none
    }
  })
}

// The columns: what one costs and what they cost once any has a cost, and where they are once any is
// on the drawing.
function hardwareColumns(rows: HardwareRow[]): Column[] {
  const priced = rows.some((r) => r.each !== null)
  const placed = rows.some((r) => r.ids.length > 0)
  if (!priced) return [['Item', '52%', false], ['No.', '10%', true], ...(placed ? [['On', '38%', false] as const] : [])]
  return placed
    ? [['Item', '38%', false], ['No.', '8%', true], ['Each', '14%', true], ['Cost', '14%', true], ['On', '26%', false]]
    : [['Item', '52%', false], ['No.', '10%', true], ['Each', '19%', true], ['Cost', '19%', true]]
}

const MONEY_CELL = { textAlign: 'right', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' } as const

function Hardware({ rows, pickedId }: { rows: HardwareRow[]; pickedId: string | null }) {
  if (rows.length === 0) return <p className="empty">{NO_HARDWARE}</p>
  const columns = hardwareColumns(rows)
  const priced = columns.some(([name]) => name === 'Cost')
  const placed = columns.some(([name]) => name === 'On')
  return (
    <div className="tablebox hwt">
      <table className="t">
        <Heads columns={columns} />
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className={pickedId !== null && row.ids.includes(pickedId) ? 'picked' : ''}>
              <th scope="row">
                {row.ids.length > 0 ? (
                  <button className="rowpick" onClick={() => pickHardware(row.ids[0])}>
                    {row.name}
                  </button>
                ) : (
                  <span className="rowname">{row.name}</span>
                )}
                {row.fromTray && <span className="rnote">From the drawing</span>}
                {row.supplier && <span className="rnote">Supplier: {row.supplier}</span>}
                {row.notes.map((note, i) => (
                  <span key={i} className="rnote">
                    {note}
                  </span>
                ))}
              </th>
              <td style={{ textAlign: 'right', fontWeight: 600 }}>{row.qty}</td>
              {priced && (
                <>
                  <td style={MONEY_CELL}>{row.each === null ? '' : money(row.each)}</td>
                  <td style={MONEY_CELL}>{row.cost === null ? '' : money(row.cost)}</td>
                </>
              )}
              {placed && <td>{row.on.join('; ')}</td>}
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
  const { model, cut, cutRows } = data
  const door = pieceDoor(data) // the cut list is the whole piece's: a cabinet's, whatever door is picked
  const pick = useScreenStore((s) => s.pick)
  if (!model || !cut || !cutRows) return null

  const hardware = hardwareOf(model, cut)
  const showHardware = (door !== null && !readOnly) || hardware.length > 0 // the empty line is about a door
  if (cutRows.rows.length === 0 && !showHardware) return null // an empty piece has nothing to cut

  // The first row that holds the picked part: a rail's own row, not its loose tenons'.
  const pickedRow = pick && 'part' in pick ? cutRows.rows.find((r) => r.boardIds.includes(pick.part))?.key : undefined
  const byBlock = cutRows.groups.length > 1 // a cabinet: each block's rows under its heading
  const glass = cutRows.rows.filter((r) => r.group === 'glass')
  const pickedHardware = pick && 'hw' in pick ? pick.hw : null
  const priced = hardware.some((r) => r.each !== null)

  return (
    <section className="cut" aria-label="What you'll cut">
      <h2>What you'll cut</h2>
      {cutRows.sub && <p className="sub">{cutRows.sub}</p>}
      <div className="tablebox">
        <table className="t">
          <Heads columns={COLUMNS} />
          {cutRows.groups.map((g) => (
            <GroupBody key={g.key} group={g} heading={byBlock} pickedRow={pickedRow} />
          ))}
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
      <GroupNotes groups={cutRows.groups} heading={byBlock} />
      {cutRows.bfLine && <p className="bf">{cutRows.bfLine}</p>}

      {door && <StoryStick model={model} door={door} />}

      {showHardware && (
        <>
          <h3 className="ch">Hardware</h3>
          <Hardware rows={hardware} pickedId={pickedHardware} />
          {priced && <p className="bf hwcost">{`Hardware ${money(cut.hardwareCost)}`}</p>}
        </>
      )}
      <p className="fine">
        <Swing line={cutRows.swingLine} />
      </p>
    </section>
  )
}
