import type { Op } from './ops.js'
import type { Model, Group } from './model.js'
import type { Board } from './board.js'
import type { Joint } from './joint.js'
import { JOINT_PARAM_SCHEMAS } from './joint.js'
import { makeBoardId, makeJointId, makeGroupId } from './ids.js'
import { applyRuleOp, evaluatedGeometry } from './rules/ops.js'
import { evaluateRules, type RuleError } from './rules/evaluate.js'

export type ApplyResult = {
  model: Model
  // The ids the batch's create ops gave their new items (boards, joints, groups, openings,
  // hardware), in op order: assigned ones, and the ones the caller supplied. A set_block always
  // carries its own id and is not listed.
  applied: string[]
  // The evaluation's refusals. After a batch validateOps accepted these are only the ones the
  // model already had before it (validateOps refuses a batch that adds one, but never for one
  // it inherited), so a caller that validated first need not refuse on them.
  rule_errors: RuleError[]
}

// Applies a validated (parsed, defaults-filled) op batch to a model document,
// returning the evaluated copy and the ids of what it created.
// Called only after validateOps returns ok:true — no referential checks here.
// Shared by the server (authoritative commit), the web client (optimistic
// apply and undo) and validation (apply a batch, then evaluate it).
//
// Ends with evaluateRules (rules/evaluate.ts), so the result's boards are the evaluated ones:
// rule-driven sizes and positions, and the copies repeats and fills make. A model with no
// rules (a v1 document) comes out with its boards and joints exactly as they went in.
export function applyOps(model: Model, ops: Op[]): ApplyResult {
  const m: Model = JSON.parse(JSON.stringify(model))
  const applied: string[] = []
  for (const op of ops) applyOpInPlace(m, op, applied)

  const { model: evaluated, errors } = evaluateRules(m) // a fresh copy
  evaluated.rev = m.rev + 1
  evaluated.meta = { ...evaluated.meta, updated_at: new Date().toISOString() }
  return { model: evaluated, applied, rule_errors: errors }
}

// Applies one op to `m` in place, without evaluating, listing the id of anything it creates in
// `applied` (assigned or supplied).
// applyOps runs it for each op of a batch; validateOps steps its simulated model with it.
export function applyOpInPlace(m: Model, op: Op, applied: string[]): void {
  switch (op.op) {
    case 'add_board': {
      const id = op.board.id ?? makeBoardId()
      m.boards.push({ ...op.board, id } as Board)
      applied.push(id)
      break
    }

    case 'update_board': {
      const idx = m.boards.findIndex(b => b.id === op.id)
      if (idx !== -1) {
        // patch may include nested objects (dims, transform, glue_up, edge_grooves);
        // the full sub-object is replaced when present (§4.1)
        m.boards[idx] = { ...m.boards[idx], ...op.patch } as Board
      }
      break
    }

    case 'transform_board': {
      const idx = m.boards.findIndex(b => b.id === op.id)
      if (idx !== -1) {
        const board = m.boards[idx]
        m.boards[idx] = {
          ...board,
          transform: {
            pos: op.pos ?? board.transform.pos,
            rot: op.rot ?? board.transform.rot,
          },
        }
      }
      break
    }

    case 'duplicate_board': {
      const src = m.boards.find(b => b.id === op.id)
      if (!src) break
      const id = makeBoardId()
      // A placed board's sizes and position as the batch stands (rules/ops.ts).
      const { dims, transform } = evaluatedGeometry(m, src)
      const srcPos = transform.pos
      const pos: [number, number, number] = [
        srcPos[0] + op.offset[0],
        srcPos[1] + op.offset[1],
        srcPos[2] + op.offset[2],
      ]
      // Mirror reflects position along the given axis instead of adding the offset.
      // The geometry evaluator (chunk 9) handles true mirror geometry.
      if (op.mirror) {
        const axis = ['x', 'y', 'z'].indexOf(op.mirror) as 0 | 1 | 2
        pos[axis] = srcPos[axis] - op.offset[axis]
      }
      const dup: Board = {
        ...JSON.parse(JSON.stringify(src)),
        id,
        dims,
        transform: { pos, rot: transform.rot },
        // A copy of a placed board is free, with the source's sizes: by the same rules it
        // would land right on its source.
        ...(src.place ? { place: null, links: {} } : {}),
      }
      m.boards.push(dup)
      applied.push(id)
      break
    }

    case 'remove_board': {
      m.boards = m.boards.filter(b => b.id !== op.id)
      // Cascade per §4.1 — joints referencing the board go with it
      m.joints = m.joints.filter(j => j.a !== op.id && j.b !== op.id)
      break
    }

    case 'add_joint': {
      const id = op.joint.id ?? makeJointId()
      m.joints.push({ ...op.joint, id } as Joint)
      applied.push(id)
      break
    }

    case 'update_joint': {
      const idx = m.joints.findIndex(j => j.id === op.id)
      if (idx !== -1) {
        const joint = m.joints[idx]
        const updated: Joint = {
          ...joint,
          ...(op.patch.enabled !== undefined ? { enabled: op.patch.enabled } : {}),
          ...(op.patch.params !== undefined ? { params: patchParams(joint, op.patch.params) } : {}),
        } as Joint
        m.joints[idx] = updated
      }
      break
    }

    case 'remove_joint': {
      m.joints = m.joints.filter(j => j.id !== op.id)
      break
    }

    case 'group': {
      const id = op.id ?? makeGroupId()
      const group: Group = { id, name: op.name ?? '', members: op.member_ids }
      m.groups.push(group)
      applied.push(id)
      break
    }

    case 'ungroup': {
      m.groups = m.groups.filter(g => g.id !== op.group_id)
      break
    }

    case 'set_model_meta': {
      if (op.patch.name !== undefined) m.name = op.patch.name
      if (op.patch.notes !== undefined) m.meta = { ...m.meta, notes: op.patch.notes }
      break
    }

    default:
      applyRuleOp(m, op, applied)
  }
}

// An update_joint params patch merged over the joint's params: a value sets that param, `null`
// clears it (an optional param goes back to its default; one with a default gets it back), and
// an absent or undefined one is left alone.
function patchParams(joint: Joint, patch: Record<string, unknown>): Record<string, unknown> {
  const params: Record<string, unknown> = { ...(joint.params as Record<string, unknown>) }
  let cleared = false
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    if (value === null) {
      delete params[key]
      cleared = true
    } else {
      params[key] = value
    }
  }
  if (!cleared) return params
  const refilled = JOINT_PARAM_SCHEMAS[joint.type].safeParse(params)
  return refilled.success ? (refilled.data as Record<string, unknown>) : params
}
