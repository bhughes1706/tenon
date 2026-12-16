import type { Op, Model, Board, Joint, SetNumberOp } from '@tenon/core'
import { applyOps } from '@tenon/core'

// The viewport applies ops optimistically so edits feel instant; the server stays
// authoritative — every dispatch posts the same ops and the store reconciles on
// the returned rev (§3.3, §4). Both sides run the same applier, core's `applyOps`
// (packages/core/src/apply.ts), so optimistic state cannot drift from the server's.
//
// The UI supplies explicit ids on every add (via core's id generators) so an
// optimistic id never disagrees with the server's, which also makes undo/redo
// deterministic — no temp-id reconciliation.

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T

// Applies one op to `m` in place (core's applyOps works on a copy, so copy the
// result back). Used by invertOps, which steps a working copy op by op.
function applyOne(m: Model, op: Op): void {
  Object.assign(m, applyOps(m, [op]).model)
}

// What a model comes to when ops are applied to it one after another, the rules evaluated after
// each. invertOne uses it to see what an inverse would leave behind.
function replay(model: Model, ops: Op[]): Model {
  return ops.reduce((m, op) => applyOps(m, [op]).model, model)
}

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

// Numbers the rules computed (positions, sizes) agree to far less than any size on the screen.
const close = (a: readonly number[], b: readonly number[]): boolean =>
  a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) <= 1e-9)
const sameDims = (a: Board['dims'], b: Board['dims']): boolean => close([a.l, a.w, a.t], [b.l, b.w, b.t])
const sameTransform = (a: Board['transform'], b: Board['transform']): boolean =>
  close(a.pos, b.pos) && close(a.rot, b.rot)

const valueAt = (obj: unknown, path: string): unknown =>
  path.split('.').reduce<unknown>((v, k) => (v !== null && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), obj)

// Apply a validated op batch optimistically, returning a new model with rev bumped.
export function applyOpsLocal(model: Model, ops: Op[]): Model {
  return applyOps(model, ops).model
}

type SetPlacementOp = Extract<Op, { op: 'set_placement' }>
type SetLinksOp = Extract<Op, { op: 'set_links' }>

// set_placement: the previous placement goes back, and with it what the op overwrote that the
// placement does not bring back by itself, found by replaying the inverse:
//   - the links on the placement (place.*), which setting a board free drops;
//   - the sizes: an axis that keeps the board's own size (an `at` rule) keeps whatever size a span
//     wrote into it, and a board that was free gets the size and position its placement gave it;
//   - the position and turn, when the board is free again (a placed board is put back by its rules).
// Those are put back with `update_board` after `set_placement`, which is why a free board's
// literal sizes come back via `set_placement null` + `update_board`.
function invertPlacement(op: SetPlacementOp, before: Model): Op[] {
  const { id } = op
  const board = before.boards.find((b) => b.id === id)
  if (!board || board.generated) return []
  const restore: Op[] = [{ op: 'set_placement', id, place: clone(board.place) }]
  if (op.place === null && board.place) {
    const onPlacement = Object.fromEntries(Object.entries(board.links ?? {}).filter(([path]) => path.startsWith('place.')))
    if (Object.keys(onPlacement).length > 0) restore.push({ op: 'set_links', target: id, links: onPlacement })
  }
  const now = replay(before, [op, ...restore]).boards.find((b) => b.id === id)
  if (now) {
    const patch: Extract<Op, { op: 'update_board' }>['patch'] = {}
    if (!sameDims(now.dims, board.dims)) patch.dims = clone(board.dims)
    if (!board.place && !sameTransform(now.transform, board.transform)) patch.transform = clone(board.transform)
    if (Object.keys(patch).length > 0) restore.push({ op: 'update_board', id, patch })
  }
  return restore
}

// set_links: each path goes back to the number it followed (null where it followed none). A link
// also writes its number into the field, and unlinking leaves it there, so a field that followed
// nothing before gets the value it held back too — by update_board / set_placement on a board,
// update_joint on a joint.
function invertLinks(op: SetLinksOp, before: Model): Op[] {
  const isBoard = op.target.startsWith('brd_')
  const target = isBoard ? before.boards.find((b) => b.id === op.target) : before.joints.find((j) => j.id === op.target)
  if (!target || target.generated) return []
  const links = target.links ?? {}
  const previous: Record<string, string | null> = {}
  for (const path of Object.keys(op.links)) previous[path] = links[path] ?? null
  const restore: Op[] = [{ op: 'set_links', target: op.target, links: previous }]

  const written = Object.entries(op.links).filter(([path, name]) => name !== null && previous[path] === null).map(([path]) => path)
  if (written.length === 0) return restore
  const after = replay(before, [op, ...restore])
  if (isBoard) {
    const want = target as Board
    const now = after.boards.find((b) => b.id === want.id)
    if (!now) return restore
    const patch: Record<string, unknown> = {}
    let place = false
    for (const path of written) {
      if (sameJson(valueAt(now, path), valueAt(want, path))) continue
      const key = path.split('.')[0]
      if (key === 'place') place = true
      else patch[key] = clone((want as Record<string, unknown>)[key])
    }
    if (place && want.place) restore.push({ op: 'set_placement', id: want.id, place: clone(want.place) })
    if (Object.keys(patch).length > 0) {
      restore.push({ op: 'update_board', id: want.id, patch: patch as Extract<Op, { op: 'update_board' }>['patch'] })
    }
  } else {
    const want = target as Joint
    const now = after.joints.find((j) => j.id === want.id)
    if (!now) return restore
    const was = want.params as Record<string, unknown>
    const is = now.params as Record<string, unknown>
    const params: Record<string, unknown> = {}
    for (const path of written) {
      const key = path.slice('params.'.length)
      if (!sameJson(was[key], is[key])) params[key] = was[key] === undefined ? null : was[key]
    }
    if (Object.keys(params).length > 0) restore.push({ op: 'update_joint', id: want.id, patch: { params } })
  }
  return restore
}

// Inverse ops for one op, evaluated against the state immediately before it.
// Returns [] for ops we cannot deterministically reverse (e.g. duplicate_board,
// whose id the UI does not control — chunk 7 never emits it from the viewport).
function invertOne(op: Op, before: Model): Op[] {
  switch (op.op) {
    case 'add_board': {
      const id = op.board.id
      return id ? [{ op: 'remove_board', id }] : []
    }
    case 'update_board': {
      const board = before.boards.find((b) => b.id === op.id)
      if (!board) return []
      type BoardPatch = Extract<Op, { op: 'update_board' }>['patch']
      const patch = {} as BoardPatch
      for (const key of Object.keys(op.patch)) {
        ;(patch as Record<string, unknown>)[key] = (board as Record<string, unknown>)[key]
      }
      return [{ op: 'update_board', id: op.id, patch }]
    }
    case 'transform_board': {
      const board = before.boards.find((b) => b.id === op.id)
      if (!board) return []
      return [{ op: 'transform_board', id: op.id, pos: board.transform.pos, rot: board.transform.rot }]
    }
    case 'remove_board': {
      const board = before.boards.find((b) => b.id === op.id)
      if (!board || board.generated) return []
      // The copies the rules made (of a repeated board, or of a joint to one) are left out: the
      // rules rebuild them, and add_board / add_joint refuse a generated one.
      const joints = before.joints.filter((j) => !j.generated && (j.a === op.id || j.b === op.id))
      return [
        { op: 'add_board', board },
        ...joints.map((j) => ({ op: 'add_joint', joint: j }) as Op),
      ]
    }
    case 'add_joint': {
      const id = op.joint.id
      return id ? [{ op: 'remove_joint', id }] : []
    }
    case 'update_joint': {
      const joint = before.joints.find((j) => j.id === op.id) as
        | (Joint & { params: Record<string, unknown> })
        | undefined
      if (!joint) return []
      const patch: { enabled?: boolean; params?: Record<string, unknown> } = { enabled: joint.enabled }
      if (op.patch.params) {
        const params: Record<string, unknown> = {}
        for (const key of Object.keys(op.patch.params)) {
          if (op.patch.params[key] === undefined) continue // the op leaves it alone
          // A param with no value before is cleared with null: undefined would be dropped by
          // JSON on the way to the server, and the step would not be undone.
          params[key] = joint.params[key] === undefined ? null : joint.params[key]
        }
        patch.params = params
      }
      return [{ op: 'update_joint', id: op.id, patch }]
    }
    case 'remove_joint': {
      const joint = before.joints.find((j) => j.id === op.id)
      return joint ? [{ op: 'add_joint', joint }] : []
    }
    case 'group': {
      return op.id ? [{ op: 'ungroup', group_id: op.id }] : []
    }
    case 'ungroup': {
      const group = before.groups.find((g) => g.id === op.group_id)
      return group
        ? [{ op: 'group', member_ids: group.members, name: group.name, id: group.id }]
        : []
    }
    case 'set_model_meta': {
      const patch: { name?: string; notes?: string } = {}
      if (op.patch.name !== undefined) patch.name = before.name
      if (op.patch.notes !== undefined) patch.notes = before.meta.notes
      return [{ op: 'set_model_meta', patch }]
    }
    case 'duplicate_board':
      return []
    case 'set_piece_size':
      // Setting the first size creates the piece, and a piece can't be taken away again.
      if (!before.piece) return []
      // Where the piece came from goes back only when the op said where.
      return [
        {
          op: 'set_piece_size',
          size: [...before.piece.size],
          ...(op.from !== undefined ? { from: before.piece.from === null ? null : { ...before.piece.from } } : {}),
        },
      ]
    case 'set_number': {
      if (!before.piece) return []
      const prev = before.piece.numbers.find((n) => n.name === op.name)
      if (!prev) return [{ op: 'remove_number', name: op.name }]
      const inverse: SetNumberOp = { op: 'set_number', name: prev.name, value: prev.value }
      if (op.label !== undefined && op.label !== prev.label) inverse.label = prev.label
      // set_number can give a group but not take one away: a number that had none keeps the one
      // it was given.
      if (op.group !== undefined && prev.group !== undefined && op.group !== prev.group) inverse.group = prev.group
      return [inverse]
    }
    case 'remove_number': {
      const prev = before.piece?.numbers.find((n) => n.name === op.name)
      if (!prev) return []
      return [
        { op: 'set_number', name: prev.name, value: prev.value, label: prev.label, ...(prev.group !== undefined ? { group: prev.group } : {}) },
      ]
    }
    case 'set_placement':
      return invertPlacement(op, before)
    case 'set_links':
      return invertLinks(op, before)
    case 'add_opening':
      return op.opening.id ? [{ op: 'remove_opening', id: op.opening.id }] : []
    case 'remove_opening': {
      const opening = before.openings.find((o) => o.id === op.id)
      return opening ? [{ op: 'add_opening', opening: clone(opening) }] : []
    }
    case 'add_hardware':
      // Without an id the server chooses one, which the screen can't name (as for add_board).
      return op.placement.id ? [{ op: 'remove_hardware', id: op.placement.id }] : []
    case 'update_hardware': {
      const item = before.hardware.find((h) => h.id === op.id)
      if (!item) return []
      // The fields the op patched, as they were: a field the patch names is replaced whole.
      const patch: Record<string, unknown> = {}
      for (const key of Object.keys(op.patch)) {
        if ((op.patch as Record<string, unknown>)[key] === undefined) continue // the op leaves it alone
        patch[key] = clone((item as Record<string, unknown>)[key])
      }
      return [{ op: 'update_hardware', id: op.id, patch: patch as Extract<Op, { op: 'update_hardware' }>['patch'] }]
    }
    case 'remove_hardware': {
      const item = before.hardware.find((h) => h.id === op.id)
      return item ? [{ op: 'add_hardware', placement: clone(item) }] : []
    }
  }
}

// Inverse of a whole op batch: each op is inverted against the state that
// preceded it, then the inverse chunks are applied in reverse order. Returns []
// if any op is non-invertible — the caller then declines to push an undo entry.
export function invertOps(ops: Op[], before: Model): Op[] {
  const cur = clone(before)
  const chunks: Op[][] = []
  for (const op of ops) {
    const inv = invertOne(op, cur)
    if (inv.length === 0) return []
    chunks.push(inv)
    applyOne(cur, op)
  }
  return chunks.reverse().flat()
}

// The ops the designer's Duplicate sends for the selected boards: add_board with explicit ids
// (`makeId`), not the duplicate_board op, so the copy can be undone. Each copy lands `offset`
// from its source, named "<name> copy", unlocked. A copy of a placed board is free: it keeps the
// sizes and place its source has now (the model is evaluated) but not its placement, the links
// on it or its copy mark, or by the same rules it would land right back on its source (core's
// duplicate_board does the same). A copy the rules made (a repeat's, a fill's) is not
// duplicated: its size and place are its source's to give. When that leaves nothing, `message`
// says why, for the screen's toast.
export function duplicateOps(
  model: Model,
  selection: string[],
  makeId: () => string,
  offset: [number, number, number] = [2, 0, 2],
): { ops: Op[]; newIds: string[]; message: string | null } {
  const ops: Op[] = []
  const newIds: string[] = []
  const skipped: Board[] = []
  for (const id of selection) {
    const src = model.boards.find((b) => b.id === id)
    if (!src) continue
    if (src.generated) {
      skipped.push(src)
      continue
    }
    const newId = makeId()
    newIds.push(newId)
    const [x, y, z] = src.transform.pos
    const board: Board = {
      ...clone(src),
      id: newId,
      name: `${src.name} copy`,
      locked: false,
      transform: { pos: [x + offset[0], y + offset[1], z + offset[2]], rot: [...src.transform.rot] },
      ...(src.place ? { place: null, links: {} } : {}),
      generated: null,
    }
    ops.push({ op: 'add_board', board })
  }
  return { ops, newIds, message: ops.length === 0 && skipped.length > 0 ? copiesMessage(model, skipped) : null }
}

// "Middle rail 2 is copy 1 of Middle rail, made by the rules; duplicate Middle rail instead."
function copiesMessage(model: Model, copies: Board[]): string {
  const name = (id: string) => model.boards.find((b) => b.id === id)?.name ?? id
  const sources = [...new Set(copies.map((c) => name(c.generated!.from)))]
  const each = copies.map((c) => `${c.name} is copy ${c.generated!.index} of ${name(c.generated!.from)}`)
  return `${each.join('; ')}, made by the rules; duplicate ${sources.join(' or ')} instead.`
}
