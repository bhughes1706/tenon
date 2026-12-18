// What a picked panel's card holds (digest §4.4): how the stock is sawn and when it is cut, which
// way the grain runs, how many strips it is glued from, and the arithmetic of the blank each
// panel is cut to. Every number is fitPanel's: the opening to 1/32″ (the one it works from), the
// groove depth, the movement, and the blank at the end of each sum. The screen writes the sums
// and the words; it works out none of them. The card is the picked panel's; a choice goes to every
// panel of the door. The slab door has strips too, so `Strips` is the slab card's as well. A panel
// can hold glass instead ("Holds", GlassCard's).

import { findNumber, fitPanel, splitSection } from '@tenon/core'
import type { Board, FittedPanel } from '@tenon/core'
import { CUT_AT } from '../model/cutAt.js'
import { CUT_SAYS, shallowText } from '../model/cutView.js'
import type { DoorPart } from '../model/door.js'
import { panelGrain, panelOps, stepStripsOps } from '../model/doorOps.js'
import { inT, r32 } from '../model/inches.js'
import { MIN_BEARING } from '../model/joinery.js'
import type { NumTok, Tok, Unit, Why } from '../model/why.js'
import { Holds } from './GlassCard.js'
import { useNumberActions } from './NumbersColumn.js'
import { NumToken, Tokens } from './Tokens.js'
import { useBlockEdit, useBlockEditReady } from './useBlockEdit.js'
import { useDoorEdit } from './useCommit.js'
import type { DesignerData } from './useDesignerData.js'

type Cut = 'dry' | 'mid' | 'humid'
const FIBRE_SATURATION = 30 // moisture points: the engine's own divisor (core cutlist/panel.ts)
const END_CLEARANCE = 1 / 8 // 1/16″ at each end along the grain, the engine's too
const SHORT = 1e-9 // float dust under the 1/4″ minimum

const num = (v: number, label: string, kind: NumTok['kind'], unit: Unit = 'in', key?: string): NumTok => ({
  t: 'num', v, label, kind, unit, ...(key ? { key } : {}),
})
const follows = (v: number, label: string): NumTok => num(v, label, 'follows')
const konst = (v: number, label = '', unit: Unit = 'n'): NumTok => num(v, label, 'const', unit)
const op = (s: '+' | '−' | '×' | '÷'): Tok => ({ t: 'op', s })

interface Equation {
  name: string
  result: string // the caption under the blank at the end
  why: Why // the sum; its `result` is the engine's answer
}

// The three sums behind a fitted panel. `across` is the dimension the panel moves in (its grain
// runs the other way); `vertical`: that is the opening's height, so the grain runs across the door.
function equations(panel: Board, fit: FittedPanel, data: DesignerData, grooveKey: string | null): Equation[] {
  const cross = fit.crossGrainAxis!
  const along = cross === 'w' ? 'l' : 'w'
  const crossR = r32(panel.dims[cross]) // the opening the engine works from, to the nearest 1/32″
  const alongR = r32(panel.dims[along])
  const cut: Cut = panel.panel_fit?.cut_at ?? 'dry'
  const groove = grooveKey ? num(fit.grooveDepth, 'groove depth', 'yours', 'in', grooveKey) : follows(fit.grooveDepth, 'groove depth')
  const sp = data.species[panel.species]
  const pct = (panel.sawn === 'quarter' ? (sp?.shrink_rad_pct ?? sp?.shrink_tan_pct) : sp?.shrink_tan_pct) ?? 0
  const acrossWord = fit.crossGrainVertical ? 'opening height' : 'opening width'
  const alongWord = fit.crossGrainVertical ? 'opening width' : 'opening height'

  const acrossTokens: Tok[] = [follows(crossR, acrossWord), op('+'), konst(2), op('×'), groove]
  if (cut !== 'humid') acrossTokens.push(op('−'), follows(fit.movement, 'movement'))
  if (cut === 'mid') acrossTokens.push(op('÷'), konst(2, 'cut in between'))
  const sum = (title: string, result: number, tokens: Tok[]): Why => ({ title, result, unit: 'in', tokens })
  return [
    { name: 'Across the grain', result: 'blank', why: sum('Across the grain', fit[cross], acrossTokens) },
    {
      name: 'Along the grain',
      result: 'blank',
      why: sum('Along the grain', fit[along], [
        follows(alongR, alongWord), op('+'), konst(2), op('×'), groove, op('−'), konst(END_CLEARANCE, '1/16″ at each end', 'in'),
      ]),
    },
    {
      name: 'Movement',
      result: 'rounded up to 1/16″',
      why: sum('Movement', fit.movement, [
        follows(crossR, 'across the grain'), op('×'), konst(pct, 'shrinkage', 'pct'),
        op('÷'), konst(FIBRE_SATURATION), op('×'), konst(data.swing, 'swing', 'pct'),
      ]),
    },
  ]
}

// How the panel holds at its driest, and what an unpinned one that moves up and down leaves.
function bearingLine(fit: FittedPanel): { ok: boolean; text: string } {
  const ok = fit.bearing >= MIN_BEARING - SHORT
  const hold = ok ? `At its driest it still sits ${inT(fit.bearing)} into each groove.` : shallowText(fit.bearing)
  const unpinned = fit.crossGrainVertical
    ? ` Pin it at mid-height through each stile: unpinned, it could drop and leave ${inT(Math.max(0, fit.bearingUnpinned))} in the top groove.`
    : ''
  return { ok, text: hold + unpinned }
}

function Segs<T extends string>({ label, value, options, onPick }: {
  label: string
  value: T | null
  options: readonly (readonly [string, T])[]
  onPick(v: T): void
}) {
  return (
    <div className="segs" role="group" aria-label={label}>
      {options.map(([name, v]) => (
        <button key={v} aria-pressed={value === v} onClick={() => onPick(v)}>
          {name}
        </button>
      ))}
    </div>
  )
}

// "Glued from − 4 strips +": one to twelve, from the board's own; at either end the button does
// nothing.
export function Strips({ board }: { board: Board }) {
  const edit = useDoorEdit()
  const step = (dir: -1 | 1) => edit((m, d) => stepStripsOps(m, d, dir, board.id))
  return (
    <>
      <h3 className="ch">Glued from</h3>
      <div className="stepper">
        <button className="sb" aria-label="One fewer strip" onClick={() => step(-1)}>
          −
        </button>
        <span className="cnt">{board.glue_up?.strips ?? 1}</span>
        <span>strips</span>
        <button className="sb" aria-label="One more strip" onClick={() => step(1)}>
          +
        </button>
      </div>
    </>
  )
}

const noDrill = (): void => undefined // a white number here is inert (inertFollows)

// "Divide this panel": a rail or a mullion across the picked panel's section, which becomes two
// panels (core's splitSection with one divider; the divider's card has the count and the rest).
function Divide({ part, blockId }: { part: DoorPart; blockId: string }) {
  const edit = useBlockEdit()
  const wait = !useBlockEditReady() // the layout edits wait for How I build
  const section = part.section
  if (!section) return null
  const divide = (dir: 'rails' | 'mullions') => edit((m, shop, ids) => splitSection(m, blockId, section, dir, 1, shop, ids))
  return (
    <>
      <h3 className="ch">Divide this panel</h3>
      <div className="rowbtns">
        <button className="btn" disabled={wait} onClick={() => divide('rails')}>
          Add a rail
        </button>
        <button className="btn" disabled={wait} onClick={() => divide('mullions')}>
          Add a mullion
        </button>
      </div>
    </>
  )
}

export function PanelCard({ data, part }: { data: DesignerData; part: DoorPart }) {
  const edit = useDoorEdit()
  const act = useNumberActions()
  const panel = part.board

  const fit = fitPanel(panel, data.species[panel.species], data.swing)
  const fitted = panel.panel_fit !== null && fit.crossGrainAxis !== null
  const cut: Cut = panel.panel_fit?.cut_at ?? 'dry'
  const grooveName = panel.links?.['panel_fit.groove_depth']
  // the groove depth the panel follows, when its door's block reads that number
  const grooveKey = grooveName && data.model && findNumber(data.model, data.door?.block.id ?? null, grooveName) ? grooveName : null
  const bearing = fitted ? bearingLine(fit) : null
  const choose = (patch: Parameters<typeof panelOps>[2]) => edit((m, d) => panelOps(m, d, patch))

  return (
    <>
      {data.door && <Divide part={part} blockId={data.door.block.id} />}
      {data.door && part.section && <Holds blockId={data.door.block.id} section={part.section} holds="panel" />}
      <h3 className="ch">Stock</h3>
      <Segs
        label="How the panel stock is sawn"
        value={panel.sawn}
        options={[['Flat-sawn', 'flat'], ['Quartersawn', 'quarter']]}
        onPick={(sawn) => choose({ sawn })}
      />
      {fitted && (
        <>
          <h3 className="ch">Cut when the stock is</h3>
          <Segs
            label="How damp the stock is when you cut the panels"
            value={cut}
            options={CUT_AT}
            onPick={(cut_at) => choose({ cut_at })}
          />
        </>
      )}
      <h3 className="ch">Grain runs</h3>
      <Segs
        label="Which way the panel grain runs"
        value={panelGrain(panel)}
        options={[['Across the door', 'across'], ['Up and down', 'updown']]}
        onPick={(grain) => choose({ grain })}
      />
      <Strips board={panel} />
      {fitted && bearing && (
        <>
          <h3 className="ch">Blank for each panel</h3>
          {equations(panel, fit, data, grooveKey).map((e) => (
            <div className="eqrow" key={e.name}>
              <p className="eqname">{e.name}</p>
              <div className="eq">
                <Tokens why={e.why} onYours={(key) => act.start(key, 'col')} onDrill={noDrill} inertFollows />
                <span className="op">=</span>
                <NumToken tok={num(e.why.result, e.result, 'result')} />
              </div>
            </div>
          ))}
          <p className="place">Sized for stock {CUT_SAYS[cut]}. At its widest it just fills both grooves.</p>
          <p className={bearing.ok ? 'ok' : 'warn'}>{bearing.text}</p>
        </>
      )}
    </>
  )
}
