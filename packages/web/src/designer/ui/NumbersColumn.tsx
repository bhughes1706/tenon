// "Your numbers" (digest §1.2): the numbers every other size on the piece follows, in groups,
// each a violet chip that types in place when clicked (§2.1). The piece's three sizes come first,
// then its named numbers under the group each carries (Frame, Panels, Joints, then any other).
// On a frame door the column follows the door: the middle rails are a stepper (or "None" and "Add
// one"), the middle rail's width shows only while it has one, the tenon numbers only while a rail
// has a tenon, and notes say what through, stub and butt joints add. Hovering a row makes its
// number the hot one; the row a refusal is about is marked.
//
// useNumberActions is how anything on the screen types or steps a number: the column, the why
// popover's violet tokens, the drawing's labels and the close-up's steppers. Every change goes
// through useCommit.

import { useMemo } from 'react'
import type { Model, Op } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { boardDimOf, boardDimOps } from '../drawing/dims.js'
import { isCount } from '../model/affected.js'
import { railOf } from '../model/door.js'
import type { Door, JointKind, RailWhich } from '../model/door.js'
import { addMiddleRailOps, doorThrough, haunchOps, haunchRefusal, numberOps, stepMiddleRailsOps } from '../model/doorOps.js'
import { inT } from '../model/inches.js'
import { railEnd } from '../model/joinery.js'
import { useScreenStore } from '../screenStore.js'
import type { ScreenState } from '../screenStore.js'
import { Inches } from './Inches.js'
import { InlineInch } from './InlineInch.js'
import { dismissRefusals, openJoint } from './transitions.js'
import { useCommit, useDoorEdit } from './useCommit.js'
import type { DoorEditOpts } from './useCommit.js'
import { designerData, useCutlistOpts, useDesignerData } from './useDesignerData.js'

export const REMOVED_MID_TOAST = 'Removed the middle rail: the door has one panel now. Undo brings it back.'

const SIZE_KEYS = ['size.0', 'size.1', 'size.2']
const SIZE_LABELS = ['Width', 'Height', 'Thickness']
const GROUP_ORDER = ['Size', 'Frame', 'Panels', 'Joints']
const GROUP_TITLES: Record<string, string> = { Joints: 'Joints, the same on every rail' }
const THROUGH = (stile: number) => `Through tenons: they run the full ${inT(stile)} stile width.`
const STUB_NOTE = 'Stub tenons are as long as the groove is deep, and as thick as it is wide.'
const BUTT_NOTE = 'Butt joints add no hidden length.'
const STEP = 1 / 16 // in — a close-up stepper's step (digest §2.2)
const HAUNCH = /^haunch:(top|bottom)$/ // a rail's haunch width, typed or stepped in the close-up

// The sizes a joint close-up shows: typing one from the column opens it, and they have magnifiers.
const JOINT_SIZES: ReadonlySet<string> = new Set(['panel_t', 'groove_d', 'groove_w', 'tenon_len', 'tenon_t'])

// The sizes that must be more than 0 (digest §2.15 rule 1): the piece's three and the door's named
// sizes, not the middle rails' count. The engine refuses 0 or less in words written for ops
// ("ops[0]: size.0: …"), so the screen checks these first, in the digest's words.
const POSITIVE: ReadonlySet<string> = new Set([
  'size.0', 'size.1', 'size.2',
  'stile_w', 'top_rail_w', 'bottom_rail_w', 'mid_rail_w', 'panel_t', 'groove_d', 'groove_w', 'tenon_len', 'tenon_t',
])

// A number's label as the column shows it; a board's own size (typed on the drawing) as its label
// there reads ("Plank length").
function labelOf(model: Model, key: string): string {
  const size = SIZE_KEYS.indexOf(key)
  if (size !== -1) return SIZE_LABELS[size]
  return model.piece?.numbers.find((n) => n.name === key)?.label ?? boardDimOf(model, key)?.title ?? key
}
const TENON_KINDS: readonly JointKind[] = ['mt', 'twin', 'loose']

// A batch that takes a board away here is the middle rail's removal; it says so once it is saved.
export const removalToast = (ops: Op[]): string | undefined =>
  ops.some((o) => o.op === 'remove_board') ? REMOVED_MID_TOAST : undefined

// How the middle rails' − and + commit, here and on the middle rail's card: the refusal is about
// the Middle rails number, and taking the last one away says so once it is saved.
export const MID_RAILS_EDIT: DoorEditOpts = { key: 'mid_rails', toast: removalToast }

// ── The rows ────────────────────────────────────────────────────────────────

type Row =
  | { kind: 'note'; text: string }
  | { kind: 'number'; key: string; label: string; value: number; count: boolean }
  | { kind: 'mids'; key: 'mid_rails'; label: string; count: number | null } // null: the door has none

interface Group {
  name: string
  rows: Row[]
}

// The stile width a through tenon runs: the number, or the left stile across the door.
export function stileWidth(door: Door): number {
  const box = door.stileL ? door.partById[door.stileL]?.box : undefined
  return door.nums.stile_w ?? (box ? box.max[0] - box.min[0] : NaN)
}

function columnGroups(model: Model, door: Door | null): Group[] {
  const piece = model.piece
  if (!piece) return []
  const groups = new Map<string, Row[]>()
  const add = (group: string, row: Row) => groups.set(group, [...(groups.get(group) ?? []), row])

  piece.size.forEach((value, i) => add('Size', { kind: 'number', key: SIZE_KEYS[i], label: SIZE_LABELS[i], value, count: false }))

  const frame = door?.kind === 'frame' ? door : null
  const uses = (kinds: readonly JointKind[]) => frame?.rails.some((r) => kinds.includes(r.kind)) ?? false
  const mid = frame && railOf(frame, 'mid')
  const tenons = uses(TENON_KINDS)
  const stubs = uses(['stub'])
  const mids = (label: string): Row => ({
    kind: 'mids',
    key: 'mid_rails',
    label,
    count: frame && mid ? (frame.nums.mid_rails ?? mid.ids.length) : null,
  })

  for (const n of piece.numbers) {
    const group = n.group ?? ''
    if (frame) {
      if (n.name === 'mid_rails') {
        add(group, mids(n.label))
        continue
      }
      if (n.name === 'mid_rail_w' && !mid) continue
      if ((n.name === 'tenon_len' || n.name === 'tenon_t') && !tenons) continue
      if (n.name === 'tenon_len' && doorThrough(frame) && !uses(['loose'])) {
        add(group, { kind: 'note', text: THROUGH(stileWidth(frame)) })
        continue
      }
    }
    add(group, { kind: 'number', key: n.name, label: n.label, value: n.value, count: isCount(model, n.name) })
  }

  if (frame) {
    if (!piece.numbers.some((n) => n.name === 'mid_rails')) add('Frame', mids('Middle rails'))
    if (stubs) add('Joints', { kind: 'note', text: STUB_NOTE })
    if (!tenons && !stubs) add('Joints', { kind: 'note', text: BUTT_NOTE })
  }

  const known = GROUP_ORDER.filter((g) => groups.has(g))
  const others = [...groups.keys()].filter((g) => !GROUP_ORDER.includes(g))
  return [...known, ...others].map((g) => ({ name: g, rows: groups.get(g)! }))
}

// The keys of the numbers the column shows a row for, on this piece: the rows a refusal can mark.
export function rowKeys(model: Model | null, door: Door | null): Set<string> {
  const keys = new Set<string>()
  for (const g of model ? columnGroups(model, door) : []) for (const r of g.rows) if (r.kind !== 'note') keys.add(r.key)
  return keys
}

// ── Typing a number ─────────────────────────────────────────────────────────

export interface NumberActions {
  // Types the number `key` (digest §2.1): from the column, or a why token ('col'), or a label on
  // the drawing ('draw', `lid` naming the label). A joint size typed from the column while no
  // close-up is open opens the close-up too, for whichFor(key).
  start(key: string, src: 'col' | 'draw', lid?: string): void
  // The magnifier: the joint close-up for whichFor(key), no typing.
  look(key: string): void
  // A typed value, committed as one validated batch; a refusal is shown against `key`. A size
  // that must be more than 0 typed as 0 or less is refused here, in the digest's words. `key` is a
  // number, one of the piece's sizes, a board's own size (boardDimKey, typed on the drawing) or
  // 'haunch:{top|bottom}': a haunch width the screen checks first (haunchRefusal), then sets on
  // both of that rail's joints.
  commit(key: string, v: number): void
  // A close-up stepper (digest §2.2): the number, or the haunch's width as the engine lays it
  // out, 1/16″ smaller or bigger on the 1/16″ grid, from the piece as it is now, then commit.
  step(key: string, dir: -1 | 1): void
  // A typed value that doesn't read: a refusal in the screen's words, against `key`.
  refuse(key: string | null, msg: string): void
  cancel(): void
}

// The rail a joint size is looked at on (the mockup's whichFor): the picked rail; for the tenon
// sizes, the first rail with a tenon; else the top rail.
function whichFor(door: Door, pick: ScreenState['pick'], key: string): RailWhich {
  const part = pick && 'part' in pick ? door.partById[pick.part] : undefined
  if (part?.role === 'rail') return part.which as RailWhich
  if (key === 'tenon_len' || key === 'tenon_t') {
    const rail = door.rails.find((r) => TENON_KINDS.includes(r.kind))
    if (rail) return rail.which
  }
  return 'top'
}

export function useNumberActions(): NumberActions {
  const commit = useCommit()
  const opts = useCutlistOpts()
  return useMemo(() => {
    const screen = () => useScreenStore.getState()
    const latest = () => designerData(useModelStore.getState().model, opts)
    const inCloseUp = (door: Door | null): boolean => {
      const joint = screen().joint
      return !!joint && !!door && !!railOf(door, joint.which)
    }
    // The rail whose joint a joint size opens up close, on a frame door that has it (digest §3.1).
    const closeUpFor = (door: Door | null, key: string): RailWhich | null => {
      if (door?.kind !== 'frame') return null
      const which = whichFor(door, screen().pick, key)
      return railOf(door, which) ? which : null
    }
    const refuse = (key: string | null, msg: string) =>
      screen().set({ editing: null, localRefusal: { msg, key }, refusalKey: null })

    const commitValue = (key: string, v: number): void => {
      const { model, door } = latest()
      if (!model) return
      const haunch = HAUNCH.exec(key)
      if (haunch && door) {
        const which = haunch[1] as 'top' | 'bottom'
        const no = haunchRefusal(model, door, which, v)
        if (no) refuse(key, no)
        else {
          screen().set({ editing: null })
          void commit(haunchOps(door, which, v), { key })
        }
        return
      }
      if ((POSITIVE.has(key) || boardDimOf(model, key)) && v <= 0) {
        refuse(key, `${labelOf(model, key)} has to be more than 0.`)
        return
      }
      screen().set({ editing: null })
      void commit(boardDimOps(model, key, v) ?? numberOps(model, key, v), { key })
    }

    // What a stepper steps from: the number, or the haunch the engine lays out.
    const current = (key: string): number | undefined => {
      const { model, door } = latest()
      const haunch = HAUNCH.exec(key)
      if (!haunch) return door?.nums[key]
      const rail = door && railOf(door, haunch[1] as RailWhich)
      const band = model && door && rail ? railEnd(model, door, rail)?.lay.haunchBand : null
      return band ? band[1] - band[0] : undefined
    }

    return {
      // Starting to type closes the why popover and any refusal on screen.
      start(key, src, lid) {
        const { door } = latest()
        const which = src === 'col' && JOINT_SIZES.has(key) && !inCloseUp(door) ? closeUpFor(door, key) : null
        if (which) openJoint(which)
        dismissRefusals()
        screen().set({ why: null, editing: lid ? { key, src, lid } : { key, src } })
      },
      look(key) {
        const which = closeUpFor(latest().door, key)
        if (which) openJoint(which)
      },
      commit: commitValue,
      step(key, dir) {
        const v = current(key)
        if (v !== undefined) commitValue(key, Math.round((v + dir * STEP) * 16) / 16)
      },
      refuse,
      cancel() {
        screen().set({ editing: null })
      },
    }
  }, [commit, opts])
}

// ── The column ──────────────────────────────────────────────────────────────

function Magnifier() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="2" />
      <path d="M12.6 12.6 17 17" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  )
}

export function NumbersColumn() {
  const { model, door } = useDesignerData()
  const editing = useScreenStore((s) => s.editing)
  const hoverNum = useScreenStore((s) => s.hoverNum)
  const joint = useScreenStore((s) => s.joint)
  const local = useScreenStore((s) => s.localRefusal)
  const refusalKey = useScreenStore((s) => s.refusalKey)
  const refused = useModelStore((s) => s.refusal !== null)
  const act = useNumberActions()
  const edit = useDoorEdit()

  const groups = useMemo(() => (model ? columnGroups(model, door) : []), [model, door])
  const badKey = local ? local.key : refused ? refusalKey : null
  const typing = editing && 'key' in editing && editing.src === 'col' ? editing.key : null
  const looks = door?.kind === 'frame' && !(joint && railOf(door, joint.which))

  const screen = () => useScreenStore.getState()
  const hover = (key: string) => {
    if (screen().hoverNum !== key) screen().set({ hoverNum: key })
  }
  const unhover = (key: string) => {
    if (screen().hoverNum === key) screen().set({ hoverNum: null })
  }

  // The middle rails' − and + and "Add one", on the door as it is now (the card's "How many" too).
  const midsEdit = (build: (model: Model, door: Door) => Op[]) => edit(build, MID_RAILS_EDIT)

  const field = (row: Exclude<Row, { kind: 'note' }>) => {
    const { key, label } = row
    const labId = `lab-${key}`
    const value = row.kind === 'number' ? row.value : row.count
    const count = row.kind === 'mids' || row.count
    const aria = (says: string | number) => `${label}, ${says}. Click to change.`
    const edit = () => act.start(key, 'col')
    let shown: JSX.Element
    if (typing === key && value !== null) {
      shown = (
        <InlineInch
          value={value}
          labelledBy={labId}
          count={count}
          onCommit={(v) => act.commit(key, v)}
          onCancel={act.cancel}
          onParseError={(msg) => act.refuse(key, msg)}
        />
      )
    } else if (row.kind === 'number') {
      shown = (
        <button className="chip yours" aria-label={aria(count ? row.value : inT(row.value))} onClick={edit}>
          {count ? row.value : <Inches v={row.value} mark />}
        </button>
      )
    } else if (row.count !== null) {
      shown = (
        <div className="step">
          <button className="sb" aria-label="One fewer middle rail" onClick={() => midsEdit((m, d) => stepMiddleRailsOps(m, d, -1))}>
            −
          </button>
          <button className="chip yours" aria-label={aria(row.count)} onClick={edit}>
            {row.count}
          </button>
          <button className="sb" aria-label="One more middle rail" onClick={() => midsEdit((m, d) => stepMiddleRailsOps(m, d, 1))}>
            +
          </button>
        </div>
      )
    } else {
      shown = (
        <>
          <span className="none">None</span>
          <button className="lnk" onClick={() => midsEdit(addMiddleRailOps)}>
            Add one
          </button>
        </>
      )
    }
    const look = `See the ${label.toLowerCase()} on a joint up close`
    return (
      <div
        key={key}
        className={badKey === key ? 'nrow bad' : hoverNum === key ? 'nrow hot' : 'nrow'}
        onMouseEnter={() => hover(key)}
        onMouseLeave={() => unhover(key)}
      >
        <span className="nlab" id={labId}>
          {label}
        </span>
        <div className="nright">
          {shown}
          {looks && typing !== key && JOINT_SIZES.has(key) && (
            <button className="look" aria-label={look} title={look} onClick={() => act.look(key)}>
              <Magnifier />
            </button>
          )}
        </div>
      </div>
    )
  }

  return (
    <aside className="nums" aria-label="Your numbers">
      <h2>Your numbers</h2>
      {model?.piece && <p className="lede">Every other size on the door follows from these.</p>}
      {groups.map((g) => (
        <section className="grp" key={g.name}>
          {g.name && <h3>{GROUP_TITLES[g.name] ?? g.name}</h3>}
          {g.rows.map((row) =>
            row.kind === 'note' ? (
              <div key={row.text} className="nrow">
                <p className="nnote">{row.text}</p>
              </div>
            ) : (
              field(row)
            ),
          )}
        </section>
      ))}
    </aside>
  )
}
