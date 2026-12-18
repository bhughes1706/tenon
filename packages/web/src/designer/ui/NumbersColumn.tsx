// "Your numbers" (digest §1.2): the numbers every other size on the piece follows, in groups,
// each a violet chip that types in place when clicked (§2.1). The piece's three sizes come first,
// then its named numbers under the group each carries (Frame, Panels, Joints, then any other).
// On a frame door the column follows the door: the middle rails (the rails its root section is
// split by, counted from the block record) are a stepper (or "None" and "Add one"), the middle
// rail's width shows only while a split uses it, the tenon numbers only while a rail
// has a tenon, and notes say what through, stub and butt joints add. The numbers a split owns (its
// dividers' width and tenon length, a set position) are on its divider's card, not here. Hovering a
// row makes its number the hot one; the row a refusal is about is marked.
//
// useNumberActions is how anything on the screen types or steps a number: the column, the why
// popover's violet tokens, the drawing's labels and the close-up's steppers. Every change goes
// through useCommit.
//
// On a cabinet (build 2a, Task 18) the column is by block: "Size", the cabinet's overall size, then the
// numbers of the block the pick is in (useDesignerData's scope: the case with nothing picked) under its
// words; a pair's second door shows its partner's. A door or the face frame lists them as build 1
// does a door (door.ts doorNumbers, the split-owned, tenon and middle rail rows as there); the case
// and a drawer box, all their own. A number typed is the one that block reads, and its set_number
// names its owner (doorOps numberOps), so a name several blocks have changes in that block only.
// Rows are keyed by the number's key (core's numberKey: its block and its name).

import { Fragment, useCallback, useMemo } from 'react'
import { findNumber, isFaceFrame, numberKey, numbersNamed, numbersOwnedBy, SPLIT_OWNED } from '@tenon/core'
import type { Model, NamedNumber, Op } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import { boardDimOf, boardDimOps } from '../drawing/dims.js'
import { isCount } from '../model/affected.js'
import { closeUpRail, doorNumbers, groupOf, railOf, splitOf } from '../model/door.js'
import type { Door, JointKind } from '../model/door.js'
import { OPENINGS_NOTE, ROW_NOTE, rowHeld } from '../model/dividers.js'
import type { RowHeld } from '../model/dividers.js'
import { doorMullionCount, doorMullionsOps, doorThrough, evenRailsOps, haunchOps, haunchRefusal, midRailCount, midRailsCanStart, midRailsOps, numberOps } from '../model/doorOps.js'
import { inT } from '../model/inches.js'
import { railEnd } from '../model/joinery.js'
import { useScreenStore } from '../screenStore.js'
import type { ScreenState } from '../screenStore.js'
import { Inches } from './Inches.js'
import { COUNT_PARSE_ERROR, InlineInch } from './InlineInch.js'
import { dismissRefusals, openJoint } from './transitions.js'
import { useBlockEdit, useBlockEditReady } from './useBlockEdit.js'
import { useCommit } from './useCommit.js'
import type { DoorEditOpts } from './useCommit.js'
import { designerData, useCutlistOpts, useDesignerData } from './useDesignerData.js'
import type { NumberScope } from './useDesignerData.js'

export const REMOVED_MID_TOAST = 'Removed the middle rail: the door has one panel now. Undo brings it back.'
export const REMOVED_FF_MID_TOAST = 'Removed the middle rail: the face frame has one opening now. Undo brings it back.'

const SIZE_KEYS = ['size.0', 'size.1', 'size.2']
const SIZE_LABELS = ['Width', 'Height', 'Thickness']
const CABINET_SIZE_LABELS = ['Width', 'Height', 'Depth'] // a cabinet's third size runs front to back
const GROUP_ORDER = ['Size', 'Frame', 'Panels', 'Joints']
const GROUP_TITLES: Record<string, string> = { Joints: 'Joints, the same on every rail' }
const THROUGH = (stile: number) => `Through tenons: they run the full ${inT(stile)} stile width.`
const STUB_NOTE = 'Stub tenons are as long as the groove is deep, and as thick as it is wide.'
const BUTT_NOTE = 'Butt joints add no hidden length.'
// The Mullions row when the door's panels have different mullions (doorMullionCount null).
const MULLIONS_DIFFER = 'Varies'
const MULLIONS_NOTE = 'Not the same in every panel. Change them on a mullion’s card.'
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

// A split's own width and divider tenon length (made with the split): more than 0 too. Its set
// position is a place, not a size.
const isSplitSize = (key: string): boolean => SPLIT_OWNED.test(key) && !key.startsWith('pos_')

// The block a number is read in: in a cabinet the pick's (its scope), else the door's; null for the
// piece's own (a piece of plain boards).
const readIn = (door: Door | null, scope: NumberScope | null): string | null => scope?.block ?? door?.block.id ?? null

// A number's label as the column shows it: the one the block it is read in reads (core's findNumber),
// or with no door the piece's; a name several blocks have, read with no door, by its first (they share
// a label). A board's own size (typed on the drawing) as its label there reads ("Plank length").
function labelOf(model: Model, door: Door | null, key: string, scope: NumberScope | null = null): string {
  const size = SIZE_KEYS.indexOf(key)
  if (size !== -1) return (scope ? CABINET_SIZE_LABELS : SIZE_LABELS)[size]
  const n = findNumber(model, readIn(door, scope), key) ?? numbersNamed(model, key)[0]
  return n?.label ?? boardDimOf(model, key)?.title ?? key
}
export const TENON_KINDS: readonly JointKind[] = ['mt', 'twin', 'loose']

// A batch that takes boards away and leaves the door's root section unsplit is the middle rails'
// removal (core's removeSplit); it says so once it is saved: a door has one panel, a cabinet's face
// frame one opening.
export function removalToast(ops: Op[]): string | undefined {
  const blocks = ops.flatMap((o) => (o.op === 'set_block' ? [o.block] : []))
  const last = blocks[blocks.length - 1]
  const unsplit = last?.type === 'frame' && last.root.split === null
  if (!unsplit || !ops.some((o) => o.op === 'remove_board')) return undefined
  return isFaceFrame(last) ? REMOVED_FF_MID_TOAST : REMOVED_MID_TOAST
}

// How the middle rails' − and + commit, here and on the middle rail's card: the refusal is about
// the Middle rails row, and taking the last one away says so once it is saved.
export const MID_RAILS_EDIT: DoorEditOpts = { key: 'mid_rails', toast: removalToast }

// The middle rails' − and + (and "Add one"), on the door as it is now: one fewer than one takes
// the split away, one more than none splits the door. `blockId`: the door's block (door.block.id).
export function useStepMiddleRails(blockId?: string): (dir: -1 | 1) => boolean {
  const edit = useBlockEdit()
  return useCallback(
    (dir) => edit((m, shop, ids) => midRailsOps(m, (midRailCount(m, blockId) ?? 0) + dir, shop, ids, blockId), MID_RAILS_EDIT),
    [edit, blockId],
  )
}

// The door's mullions across every panel (doorMullionsOps): the − and + (and "Add one"), on the door
// as it is now. `blockId`: the door's block (door.block.id).
export const MULLIONS_EDIT: DoorEditOpts = { key: 'mullions' }
export function useStepMullions(blockId?: string): (dir: -1 | 1) => boolean {
  const edit = useBlockEdit()
  return useCallback(
    (dir) => edit((m, shop, ids) => doorMullionsOps(m, (doorMullionCount(m, blockId) ?? 0) + dir, shop, ids, blockId), MULLIONS_EDIT),
    [edit, blockId],
  )
}

// ── The rows ────────────────────────────────────────────────────────────────

type Row =
  | { kind: 'note'; text: string }
  | { kind: 'number'; key: string; id: string; label: string; value: number; count: boolean } // id: the number's key (numberKey)
  | { kind: 'mids'; key: 'mid_rails'; id: string; label: string; count: number | null; add: boolean; held: RowHeld | null } // count null: the door has none; add: "Add one" can; held: why − and + can't change the count
  | { kind: 'mullions'; key: 'mullions'; id: string; label: string; count: number | null } // the mullions in every panel; null: they differ panel to panel

interface Group {
  name: string
  rows: Row[]
}

// The stile width a through tenon runs: the number, or the left stile across the door.
export function stileWidth(door: Door): number {
  const box = door.stileL ? door.partById[door.stileL]?.box : undefined
  return door.nums.stile_w ?? (box ? box.max[0] - box.min[0] : NaN)
}

function columnGroups(model: Model, door: Door | null, scope: NumberScope | null): Group[] {
  const piece = model.piece
  if (!piece) return []
  const groups = new Map<string, Row[]>()
  const add = (group: string, row: Row) => groups.set(group, [...(groups.get(group) ?? []), row])
  // In a cabinet every number and note goes under the block's words; else under its own group.
  const under = (group: string): string => scope?.words ?? group

  const sizeLabels = scope ? CABINET_SIZE_LABELS : SIZE_LABELS
  piece.size.forEach((value, i) => add('Size', { kind: 'number', key: SIZE_KEYS[i], id: SIZE_KEYS[i], label: sizeLabels[i], value, count: false }))

  const frame = door?.kind === 'frame' ? door : null
  const uses = (kinds: readonly JointKind[]) => frame?.groups.some((r) => kinds.includes(r.kind)) ?? false
  const tenons = uses(TENON_KINDS)
  const stubs = uses(['stub'])
  const root = frame?.block.type === 'frame' ? frame.block.root : null
  // Whether a split's dividers are as wide as the middle rail width.
  const midWidth = frame?.groups.some((g) => splitOf(frame, g.key)?.width === 'mid_rail_w') ?? false
  let midsAdded = false
  const addMids = (group: string): void => {
    if (midsAdded) return
    midsAdded = true
    const split = root?.split?.dir === 'rails' ? root.split : null
    const id = `${frame?.block.id ?? ''}:mid_rails`
    add(under(group), { kind: 'mids', key: 'mid_rails', id, label: 'Middle rails', count: midRailCount(model, frame?.block.id), add: midRailsCanStart(model, frame?.block.id), held: root && split ? rowHeld(root) : null })
    // A door's mullions across every panel, under its middle rails: a face frame's are its openings'.
    if (frame && !isFaceFrame(frame.block)) {
      add(under(group), { kind: 'mullions', key: 'mullions', id: `${frame.block.id}:mullions`, label: 'Mullions', count: doorMullionCount(model, frame.block.id) })
    }
  }

  // A door's own numbers; in a cabinet, the case's or a drawer box's own; with no door, the ones its
  // name alone finds (see above).
  const listed: NamedNumber[] = door
    ? doorNumbers(model, door)
    : scope
      ? numbersOwnedBy(model, scope.owner)
      : piece.numbers.filter((n) => findNumber(model, null, n.name) === n)
  for (const n of listed) {
    const group = n.group ?? ''
    // A split's own numbers (its dividers' width and tenon, a set position) live on its divider's card,
    // in every block: a door's middle rails, a face frame's rails and mullions, a case's shelves.
    if (SPLIT_OWNED.test(n.name)) continue
    if (frame) {
      // The glass numbers (glass_t, glass_clear, glass_rabbet_w, glass_seat, stop_t) are door-wide, not a split's:
      // they stay here, and exist only while a section holds glass (core drops them when no fill reads them).
      if (n.name === 'mid_rail_w') {
        addMids(group) // the middle rails come just before their width
        if (!midWidth) continue
      }
      if ((n.name === 'tenon_len' || n.name === 'tenon_t') && !tenons) continue
      if (n.name === 'tenon_len' && doorThrough(frame) && !uses(['loose'])) {
        add(under(group), { kind: 'note', text: THROUGH(stileWidth(frame)) })
        continue
      }
    }
    add(under(group), { kind: 'number', key: n.name, id: numberKey(n), label: n.label, value: n.value, count: isCount(model, n.name) })
  }

  if (frame) {
    addMids('Frame')
    // A face frame's joints are its own (pocket screws, dowels or tenons: its card), not a door rail's.
    if (!isFaceFrame(frame.block)) {
      if (stubs) add(under('Joints'), { kind: 'note', text: STUB_NOTE })
      if (!tenons && !stubs) add(under('Joints'), { kind: 'note', text: BUTT_NOTE })
    }
  }

  const known = GROUP_ORDER.filter((g) => groups.has(g))
  const others = [...groups.keys()].filter((g) => !GROUP_ORDER.includes(g))
  return [...known, ...others].map((g) => ({ name: g, rows: groups.get(g)! }))
}

// The keys of the numbers the column shows a row for, on this piece: the rows a refusal can mark.
export function rowKeys(model: Model | null, door: Door | null, scope: NumberScope | null = null): Set<string> {
  const keys = new Set<string>()
  for (const g of model ? columnGroups(model, door, scope) : []) for (const r of g.rows) if (r.kind !== 'note') keys.add(r.key)
  return keys
}

// ── Typing a number ─────────────────────────────────────────────────────────

export interface NumberActions {
  // Types the number `key` (digest §2.1): from the column, or a why token ('col'), or a label on
  // the drawing ('draw', `lid` naming the label), or a chip on the picked part's card ('card'). A joint size typed from the column while no
  // close-up is open opens the close-up too, for whichFor(key).
  start(key: string, src: 'col' | 'draw' | 'card', lid?: string): void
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

// The joint group a joint size is looked at on (the mockup's whichFor): the picked rail's; for the
// tenon sizes, the first group of rails with a tenon; else the top rail's.
function whichFor(door: Door, pick: ScreenState['pick'], key: string): string {
  const part = pick && 'part' in pick ? door.partById[pick.part] : undefined
  const picked = part?.role === 'rail' ? groupOf(door, part.id) : null
  if (picked) return picked.key
  if (key === 'tenon_len' || key === 'tenon_t') {
    const rail = door.groups.find((r) => r.dir === 'rails' && TENON_KINDS.includes(r.kind))
    if (rail) return rail.key
  }
  return 'top'
}

export function useNumberActions(): NumberActions {
  const commit = useCommit()
  const blockEdit = useBlockEdit()
  const opts = useCutlistOpts()
  return useMemo(() => {
    const screen = () => useScreenStore.getState()
    const latest = () => designerData(useModelStore.getState().model, opts, screen().pick)
    const inCloseUp = (door: Door | null): boolean => {
      const joint = screen().joint
      return !!joint && !!door && !!closeUpRail(door, joint.key)
    }
    // The group whose joint a joint size opens up close, on a frame door that has it (digest §3.1).
    const closeUpFor = (door: Door | null, key: string): string | null => {
      if (door?.kind !== 'frame') return null
      const group = whichFor(door, screen().pick, key)
      return closeUpRail(door, group) ? group : null
    }
    const refuse = (key: string | null, msg: string) =>
      screen().set({ editing: null, localRefusal: { msg, key }, refusalKey: null })

    const commitValue = (key: string, v: number): void => {
      const { model, door, scope } = latest()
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
      if (key === 'mullions') {
        // A count across every panel, made by the layout edits: a whole number, 0 taking them away.
        if (!Number.isInteger(v) || v < 0) refuse(key, COUNT_PARSE_ERROR)
        else {
          screen().set({ editing: null })
          const blockId = door?.block.id
          blockEdit((m, shop, ids) => doorMullionsOps(m, v, shop, ids, blockId), MULLIONS_EDIT)
        }
        return
      }
      if (key === 'mid_rails') {
        // A count, made by a layout edit: a whole number, 0 taking the middle rails away.
        if (!Number.isInteger(v) || v < 0) refuse(key, COUNT_PARSE_ERROR)
        else {
          screen().set({ editing: null })
          const blockId = door?.block.id
          blockEdit((m, shop, ids) => midRailsOps(m, v, shop, ids, blockId), MID_RAILS_EDIT)
        }
        return
      }
      if ((POSITIVE.has(key) || isSplitSize(key) || boardDimOf(model, key)) && v <= 0) {
        refuse(key, `${labelOf(model, door, key, scope)} has to be more than 0.`)
        return
      }
      screen().set({ editing: null })
      void commit(boardDimOps(model, key, v) ?? numberOps(model, key, v, scope?.block), { key })
    }

    // What a stepper steps from: the number, or the haunch the engine lays out.
    const current = (key: string): number | undefined => {
      const { model, door, scope } = latest()
      const haunch = HAUNCH.exec(key)
      if (!haunch) return door?.nums[key] ?? (model ? findNumber(model, readIn(door, scope), key)?.value : undefined)
      const rail = door && railOf(door, haunch[1])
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
  }, [commit, blockEdit, opts])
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
  const { model, door, scope } = useDesignerData()
  const editing = useScreenStore((s) => s.editing)
  const hoverNum = useScreenStore((s) => s.hoverNum)
  const joint = useScreenStore((s) => s.joint)
  const local = useScreenStore((s) => s.localRefusal)
  const refusalKey = useScreenStore((s) => s.refusalKey)
  const refused = useModelStore((s) => s.refusal !== null)
  const act = useNumberActions()
  const stepMids = useStepMiddleRails(door?.block.id)
  const stepMullions = useStepMullions(door?.block.id)
  const blockEdit = useBlockEdit()
  const wait = !useBlockEditReady() // the layout edits wait for How I build

  const groups = useMemo(() => (model ? columnGroups(model, door, scope) : []), [model, door, scope])
  const badKey = local ? local.key : refused ? refusalKey : null
  const typing = editing && 'key' in editing && editing.src === 'col' ? editing.key : null
  const looks = door?.kind === 'frame' && !(joint && closeUpRail(door, joint.key))

  const screen = () => useScreenStore.getState()
  const hover = (key: string) => {
    if (screen().hoverNum !== key) screen().set({ hoverNum: key })
  }
  const unhover = (key: string) => {
    if (screen().hoverNum === key) screen().set({ hoverNum: null })
  }

  const field = (row: Exclude<Row, { kind: 'note' }>) => {
    const { key, label } = row
    const labId = `lab-${key}` // one block's numbers at a time: a name is one row
    const value = row.kind === 'number' ? row.value : row.count
    const count = row.kind !== 'number' || row.count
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
    } else if (row.kind === 'mullions') {
      // Every panel's mullions: − and + while they are the same in every panel, "Add one" while there
      // are none, and, when they differ, what the panels are (the note under the row says where).
      const one = row.count === 0 ? null : row.count
      shown =
        row.count === null ? (
          <span className="none">{MULLIONS_DIFFER}</span>
        ) : one === null ? (
          <>
            <span className="none">None</span>
            <button className="lnk" disabled={wait} onClick={() => stepMullions(1)}>
              Add one
            </button>
          </>
        ) : (
          <div className="step">
            <button className="sb" aria-label="One fewer mullion" disabled={wait} onClick={() => stepMullions(-1)}>
              −
            </button>
            <button className="chip yours" aria-label={aria(one)} disabled={wait} onClick={edit}>
              {one}
            </button>
            <button className="sb" aria-label="One more mullion" disabled={wait} onClick={() => stepMullions(1)}>
              +
            </button>
          </div>
        )
    } else if (row.count !== null && row.held) {
      // The count of the whole row is shown, with no − and +, and no typing: it steps only when the row is
      // one plain even split (rowHeld), so it says how to get the count back, or why it has none.
      shown = (
        <>
          <span className="chip const">{row.count}</span>
          {row.held === 'set' && (
            <button className="lnk" disabled={wait} onClick={() => blockEdit((m) => evenRailsOps(m, door?.block.id), { key: 'mid_rails' })}>
              Space evenly again
            </button>
          )}
        </>
      )
    } else if (row.count !== null) {
      shown = (
        <div className="step">
          <button className="sb" aria-label="One fewer middle rail" disabled={wait} onClick={() => stepMids(-1)}>
            −
          </button>
          <button className="chip yours" aria-label={aria(row.count)} disabled={wait} onClick={edit}>
            {row.count}
          </button>
          <button className="sb" aria-label="One more middle rail" disabled={wait} onClick={() => stepMids(1)}>
            +
          </button>
        </div>
      )
    } else {
      shown = (
        <>
          <span className="none">None</span>
          {row.add && (
            <button className="lnk" disabled={wait} onClick={() => stepMids(1)}>
              Add one
            </button>
          )}
        </>
      )
    }
    const look = `See the ${label.toLowerCase()} on a joint up close`
    return (
      <div
        key={row.id}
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
      {model?.piece && <p className="lede">Every other size on the {scope ? 'cabinet' : 'door'} follows from these.</p>}
      {groups.map((g) => (
        <section className="grp" key={g.name}>
          {g.name && <h3>{GROUP_TITLES[g.name] ?? g.name}</h3>}
          {g.rows.map((row) =>
            row.kind === 'note' ? (
              <div key={row.text} className="nrow">
                <p className="nnote">{row.text}</p>
              </div>
            ) : (
              <Fragment key={row.id}>
                {field(row)}
                {row.kind === 'mullions' && row.count === null && (
                  <div className="nrow">
                    <p className="nnote">{MULLIONS_NOTE}</p>
                  </div>
                )}
                {row.kind === 'mids' && row.count !== null && (row.held === 'openings' || row.held === 'row') && (
                  <div className="nrow">
                    <p className="nnote">{row.held === 'openings' ? OPENINGS_NOTE : ROW_NOTE}</p>
                  </div>
                )}
              </Fragment>
            ),
          )}
        </section>
      ))}
    </aside>
  )
}
