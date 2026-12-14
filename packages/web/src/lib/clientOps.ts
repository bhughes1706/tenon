import type { Op, Model, Joint } from '@tenon/core'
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

// Apply a validated op batch optimistically, returning a new model with rev bumped.
export function applyOpsLocal(model: Model, ops: Op[]): Model {
  return applyOps(model, ops).model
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
      if (!board) return []
      const joints = before.joints.filter((j) => j.a === op.id || j.b === op.id)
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
        for (const key of Object.keys(op.patch.params)) params[key] = joint.params[key]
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
    // The rule ops' inverses come with designer Task 8; until then a batch holding one
    // isn't undoable (invertOps returns [] and no undo entry is pushed).
    case 'set_piece_size':
    case 'set_number':
    case 'remove_number':
    case 'set_placement':
    case 'set_links':
    case 'add_opening':
    case 'remove_opening':
      return []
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
