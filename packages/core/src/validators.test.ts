import { describe, it, expect } from 'vitest'
import { BoardSchema } from './board.js'
import {
  JointSchema,
  JOINT_TYPES,
  MortiseTenonParamsSchema,
  DovetailParamsSchema,
} from './joint.js'
import { OpSchema } from './ops.js'
import { NamedNumberSchema } from './rules/schema.js'
import { validateOps } from './validators.js'
import { recomputeWarnings } from './geometry/collision.js'
import { SettingsSchema, SETTINGS_DEFAULTS } from './settings.js'
import { HardwareSchema } from './hardware.js'
import { ModelSchema } from './model.js'
import type { Model } from './model.js'
import { applyOps } from './apply.js'
import { makeBoardId, makeGroupId, makeJointId, makeOpeningId } from './ids.js'
import { evaluateRules } from './rules/evaluate.js'
import { generateCutlist } from './cutlist/cutlist.js'
import { B, P, door, frame, get, setNumber } from './rules/__tests__/fixtures.js'

// ── Fixtures ─────────────────────────────────────────────────────────────────

const BOARD_A = {
  id: 'brd_AAAAAAAAAA',
  name: 'stile',
  dims: { l: 30, w: 2.5, t: 0.75 },
  species: 'spc_red_oak',
  transform: { pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0] as [number, number, number] },
}

// Positioned to genuinely overlap BOARD_A (x∈[11,15] ∩ [-15,15]) so the chunk-9
// step-3 preconditions see real engagement — a housing/M&T between A and B is valid.
const BOARD_B = {
  id: 'brd_BBBBBBBBBB',
  name: 'rail',
  dims: { l: 18, w: 2.5, t: 0.75 },
  species: 'spc_red_oak',
  transform: { pos: [20, 0, 0] as [number, number, number], rot: [0, 0, 0] as [number, number, number] },
}

const EMPTY_MODEL: Model = {
  id: 'mdl_AAAAAAAAAA',
  rev: 0,
  doc_version: 1,
  name: 'test',
  units: 'in',
  boards: [],
  joints: [],
  groups: [],
  piece: null,
  openings: [],
  hardware: [],
  blocks: [],
  meta: { notes: '', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
}

const MODEL_WITH_BOARDS: Model = {
  ...EMPTY_MODEL,
  boards: [BoardSchema.parse(BOARD_A), BoardSchema.parse(BOARD_B)],
}

const MODEL_WITH_JOINT: Model = {
  ...MODEL_WITH_BOARDS,
  joints: [
    JointSchema.parse({
      id: 'jnt_AAAAAAAAAA',
      type: 'housing',
      a: 'brd_AAAAAAAAAA',
      b: 'brd_BBBBBBBBBB',
      params: {},
    }),
  ],
}

// ── BoardSchema ───────────────────────────────────────────────────────────────

describe('BoardSchema', () => {
  it('parses a minimal valid board', () => {
    const board = BoardSchema.parse(BOARD_A)
    expect(board.id).toBe('brd_AAAAAAAAAA')
    expect(board.kind).toBe('board') // default
    expect(board.grain).toBe('x') // default
    expect(board.qty).toBe(1) // default
    expect(board.locked).toBe(false) // default
    expect(board.glue_up).toBeNull() // default
    expect(board.edge_grooves).toEqual([]) // default
  })

  it('accepts panel with glue_up', () => {
    const board = BoardSchema.parse({
      ...BOARD_A,
      kind: 'panel',
      glue_up: { strips: 3 },
    })
    expect(board.kind).toBe('panel')
    expect(board.glue_up?.max_strip_width).toBe(5.5) // default
    expect(board.glue_up?.strips).toBe(3)
  })

  it('accepts edge_grooves and fills defaults', () => {
    const board = BoardSchema.parse({
      ...BOARD_A,
      edge_grooves: [{ id: 'egv_AAAAAAAAAA', edge: 'bottom', depth: 0.375 }],
    })
    expect(board.edge_grooves).toHaveLength(1)
    expect(board.edge_grooves[0].width).toBe(0.25) // default: 1/4" slot cutter
    expect(board.edge_grooves[0].offset).toBe(0) // default
    expect(board.edge_grooves[0].stopped).toBe(false) // default
  })

  it('accepts panel_fit and defaults it to null', () => {
    const board = BoardSchema.parse(BOARD_A)
    expect(board.panel_fit).toBeNull()

    // cut_at defaults to 'dry' (the blank leaves out the whole movement); groove_width is optional
    const floating = BoardSchema.parse({ ...BOARD_A, kind: 'panel', panel_fit: { groove_depth: 0.375 } })
    expect(floating.panel_fit).toEqual({ groove_depth: 0.375, cut_at: 'dry' })
  })

  it('accepts panel_fit cut_at and groove_width, and rejects an unknown cut_at', () => {
    const fit = (panel_fit: unknown) => BoardSchema.safeParse({ ...BOARD_A, kind: 'panel', panel_fit })
    const ok = fit({ groove_depth: 0.375, cut_at: 'mid', groove_width: 0.25 })
    expect(ok.success && ok.data.panel_fit).toEqual({ groove_depth: 0.375, cut_at: 'mid', groove_width: 0.25 })
    expect(fit({ groove_depth: 0.375, cut_at: 'soggy' }).success).toBe(false)
    expect(fit({ groove_depth: 0.375, groove_width: 0 }).success).toBe(false)
  })

  it('defaults sawn to flat and accepts quarter, rejects anything else', () => {
    expect(BoardSchema.parse(BOARD_A).sawn).toBe('flat')
    expect(BoardSchema.parse({ ...BOARD_A, sawn: 'quarter' }).sawn).toBe('quarter')
    expect(BoardSchema.safeParse({ ...BOARD_A, sawn: 'rift' }).success).toBe(false)
  })

  it('rejects panel_fit with a non-positive groove_depth', () => {
    expect(BoardSchema.safeParse({ ...BOARD_A, panel_fit: { groove_depth: 0 } }).success).toBe(false)
  })

  it('rejects missing dims', () => {
    expect(BoardSchema.safeParse({ ...BOARD_A, dims: undefined }).success).toBe(false)
  })

  it('rejects non-positive dims', () => {
    expect(BoardSchema.safeParse({ ...BOARD_A, dims: { l: -1, w: 2, t: 0.75 } }).success).toBe(false)
  })

  it('rejects invalid kind', () => {
    expect(BoardSchema.safeParse({ ...BOARD_A, kind: 'timber' }).success).toBe(false)
  })

  it('rejects a board id without the brd_ prefix', () => {
    expect(BoardSchema.safeParse({ ...BOARD_A, id: 'box_AAAAAAAAAA' }).success).toBe(false)
  })

  it('rejects a species id without the spc_ prefix', () => {
    expect(BoardSchema.safeParse({ ...BOARD_A, species: 'red_oak' }).success).toBe(false)
  })

  it('rejects unknown keys (strict)', () => {
    expect(BoardSchema.safeParse({ ...BOARD_A, thickness: 1 }).success).toBe(false)
  })
})

// ── JointSchema ───────────────────────────────────────────────────────────────

describe('JointSchema', () => {
  it('parses a mortise_tenon joint with defaults', () => {
    const joint = JointSchema.parse({
      id: 'jnt_AAAAAAAAAA',
      type: 'mortise_tenon',
      a: 'brd_stile',
      b: 'brd_rail',
      params: {},
    })
    expect(joint.type).toBe('mortise_tenon')
    expect(joint.enabled).toBe(true) // default
    if (joint.type === 'mortise_tenon') {
      expect(joint.params.thickness_fraction).toBeCloseTo(1 / 3) // default
      expect(joint.params.width_shoulders).toEqual([0.375, 0.375]) // default
      expect(joint.params.haunch).toBe('none') // default
      expect(joint.params.wedged).toBe(false) // default
      expect(joint.params.twin).toBe(false) // default
    }
  })

  it('parses a housing joint', () => {
    const joint = JointSchema.parse({
      id: 'jnt_BBBBBBBBBB',
      type: 'housing',
      a: 'brd_side',
      b: 'brd_shelf',
      params: { stopped: true },
    })
    expect(joint.type).toBe('housing')
    if (joint.type === 'housing') {
      expect(joint.params.stopped).toBe(true)
      expect(joint.params.stop_offset).toBe(0.75) // default 3/4"
      expect(joint.params.fit_allowance).toBe(0) // default
    }
  })

  it('parses each joint type', () => {
    for (const type of JOINT_TYPES) {
      const result = JointSchema.safeParse({
        id: 'jnt_AAAAAAAAAA',
        type,
        a: 'brd_A',
        b: 'brd_B',
        params: {},
      })
      expect(result.success, `joint type '${type}' should parse`).toBe(true)
    }
  })

  it('rejects unknown joint type', () => {
    const result = JointSchema.safeParse({
      id: 'jnt_AAAAAAAAAA',
      type: 'dovetail_sliding',
      a: 'brd_A',
      b: 'brd_B',
      params: {},
    })
    expect(result.success).toBe(false)
  })

  it('rejects unknown param keys (strict)', () => {
    const result = JointSchema.safeParse({
      id: 'jnt_AAAAAAAAAA',
      type: 'mortise_tenon',
      a: 'brd_A',
      b: 'brd_B',
      params: { wedge: true }, // typo for 'wedged' — must not be silently dropped
    })
    expect(result.success).toBe(false)
  })

  it('rejects thickness_fraction outside (0, 1)', () => {
    expect(MortiseTenonParamsSchema.safeParse({ thickness_fraction: 1.5 }).success).toBe(false)
    expect(MortiseTenonParamsSchema.safeParse({ thickness_fraction: 0 }).success).toBe(false)
  })

  it('validates dovetail slope format', () => {
    expect(DovetailParamsSchema.safeParse({ slope: '1:6' }).success).toBe(true)
    expect(DovetailParamsSchema.safeParse({ slope: 'steep' }).success).toBe(false)
  })
})

// ── OpSchema ──────────────────────────────────────────────────────────────────

describe('OpSchema', () => {
  it('parses add_board', () => {
    const op = OpSchema.parse({
      op: 'add_board',
      board: {
        name: 'leg',
        dims: { l: 30, w: 1.75, t: 1.75 },
        species: 'spc_red_oak',
        transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
      },
    })
    expect(op.op).toBe('add_board')
  })

  it('add_board: id is optional', () => {
    const result = OpSchema.safeParse({
      op: 'add_board',
      board: {
        name: 'test',
        dims: { l: 10, w: 2, t: 1 },
        species: 'spc_oak',
        transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
      },
    })
    expect(result.success).toBe(true)
  })

  it('parses transform_board', () => {
    const op = OpSchema.parse({ op: 'transform_board', id: 'brd_X', pos: [1, 2, 3] })
    expect(op.op).toBe('transform_board')
  })

  it('parses add_joint', () => {
    const op = OpSchema.parse({
      op: 'add_joint',
      joint: { type: 'half_lap', a: 'brd_A', b: 'brd_B', params: {} },
    })
    expect(op.op).toBe('add_joint')
  })

  it('parses group/ungroup', () => {
    const g = OpSchema.parse({ op: 'group', member_ids: ['brd_A', 'brd_B'] })
    const u = OpSchema.parse({ op: 'ungroup', group_id: 'grp_X' })
    expect(g.op).toBe('group')
    expect(u.op).toBe('ungroup')
  })

  it('rejects unknown op', () => {
    expect(OpSchema.safeParse({ op: 'explode_board', id: 'brd_X' }).success).toBe(false)
  })

  it('rejects unknown keys on an op (strict)', () => {
    expect(OpSchema.safeParse({ op: 'remove_board', id: 'brd_X', force: true }).success).toBe(false)
  })

  it('rejects joint board refs without the brd_ prefix', () => {
    const result = OpSchema.safeParse({
      op: 'add_joint',
      joint: { type: 'butt', a: 'jnt_AAAAAAAAAA', b: 'brd_B', params: {} },
    })
    expect(result.success).toBe(false)
  })
})

// ── validateOps — basics ──────────────────────────────────────────────────────

describe('validateOps', () => {
  it('passes a valid add_board op', () => {
    const ops = [
      {
        op: 'add_board',
        board: {
          name: 'leg',
          dims: { l: 30, w: 1.75, t: 1.75 },
          species: 'spc_red_oak',
          transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
        },
      },
    ]
    const result = validateOps(ops, EMPTY_MODEL)
    expect(result.ok).toBe(true)
    expect(result.errors).toHaveLength(0)
  })

  it('returns parsed ops with defaults filled', () => {
    const ops = [
      {
        op: 'add_board',
        board: {
          name: 'leg',
          dims: { l: 30, w: 1.75, t: 1.75 },
          species: 'spc_red_oak',
          transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
        },
      },
    ]
    const result = validateOps(ops, EMPTY_MODEL)
    expect(result.ops).toHaveLength(1)
    const op = result.ops[0]
    if (op.op === 'add_board') {
      expect(op.board.kind).toBe('board')
      expect(op.board.qty).toBe(1)
    }
  })

  it('rejects malformed op (schema validation)', () => {
    const result = validateOps([{ op: 'update_board', id: 123 }], EMPTY_MODEL)
    expect(result.ok).toBe(false)
    expect(result.errors.length).toBeGreaterThan(0)
  })

  it('collects schema errors from every malformed op, with indices', () => {
    const result = validateOps(
      [{ op: 'remove_board' }, { op: 'ungroup' }],
      EMPTY_MODEL,
    )
    expect(result.ok).toBe(false)
    expect(result.errors.some(e => e.startsWith('ops[0]'))).toBe(true)
    expect(result.errors.some(e => e.startsWith('ops[1]'))).toBe(true)
  })

  it('rejects update_board when board does not exist', () => {
    const ops = [{ op: 'update_board', id: 'brd_XXXXXXXXXX', patch: { name: 'new' } }]
    const result = validateOps(ops, EMPTY_MODEL)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/does not exist/)
  })

  it('rejects add_joint when a === b', () => {
    const ops = [
      {
        op: 'add_joint',
        joint: { type: 'half_lap', a: 'brd_AAAAAAAAAA', b: 'brd_AAAAAAAAAA', params: {} },
      },
    ]
    const result = validateOps(ops, MODEL_WITH_BOARDS)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/different boards/)
  })

  it('rejects add_joint when board id does not exist', () => {
    const ops = [
      {
        op: 'add_joint',
        joint: { type: 'butt', a: 'brd_AAAAAAAAAA', b: 'brd_ZZZZZZZZZZ', params: {} },
      },
    ]
    const result = validateOps(ops, MODEL_WITH_BOARDS)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/does not exist/)
  })

  it('passes valid add_joint between existing boards', () => {
    const ops = [
      {
        op: 'add_joint',
        joint: { type: 'mortise_tenon', a: 'brd_AAAAAAAAAA', b: 'brd_BBBBBBBBBB', params: {} },
      },
    ]
    const result = validateOps(ops, MODEL_WITH_BOARDS)
    expect(result.ok).toBe(true)
  })

  it('rejects transform_board with neither pos nor rot', () => {
    const ops = [{ op: 'transform_board', id: 'brd_AAAAAAAAAA' }]
    const result = validateOps(ops, MODEL_WITH_BOARDS)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/pos or rot/)
  })

  it('rejects group with non-existent member', () => {
    const ops = [{ op: 'group', member_ids: ['brd_AAAAAAAAAA', 'brd_ZZZZZZZZZZ'] }]
    const result = validateOps(ops, MODEL_WITH_BOARDS)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/does not exist/)
  })

  it('rejects ungroup with non-existent group', () => {
    const result = validateOps([{ op: 'ungroup', group_id: 'grp_ZZZZZZZZZZ' }], EMPTY_MODEL)
    expect(result.ok).toBe(false)
  })

  it('reports the failing op index and op name', () => {
    const ops = [
      { op: 'set_model_meta', patch: { name: 'renamed' } },
      { op: 'remove_board', id: 'brd_ZZZZZZZZZZ' },
    ]
    const result = validateOps(ops, EMPTY_MODEL)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/^ops\[1\] \(remove_board\)/)
  })
})

// ── validateOps — batch sequencing ────────────────────────────────────────────

describe('validateOps — batch sequencing', () => {
  it('allows a batch that adds a board and joints it in the same call', () => {
    const ops = [
      {
        op: 'add_board',
        board: {
          id: 'brd_CCCCCCCCCC',
          name: 'shelf',
          dims: { l: 24, w: 10, t: 0.75 },
          species: 'spc_red_oak',
          transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
        },
      },
      {
        op: 'add_joint',
        joint: { type: 'housing', a: 'brd_AAAAAAAAAA', b: 'brd_CCCCCCCCCC', params: {} },
      },
    ]
    const result = validateOps(ops, MODEL_WITH_BOARDS)
    expect(result.ok).toBe(true)
  })

  it('rejects add_board with an id that already exists', () => {
    const ops = [
      {
        op: 'add_board',
        board: {
          id: 'brd_AAAAAAAAAA',
          name: 'dup',
          dims: { l: 1, w: 1, t: 1 },
          species: 'spc_red_oak',
          transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
        },
      },
    ]
    const result = validateOps(ops, MODEL_WITH_BOARDS)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/already exists/)
  })

  it('rejects ops referencing a board removed earlier in the batch', () => {
    const ops = [
      { op: 'remove_board', id: 'brd_AAAAAAAAAA' },
      { op: 'transform_board', id: 'brd_AAAAAAAAAA', pos: [1, 0, 0] },
    ]
    const result = validateOps(ops, MODEL_WITH_BOARDS)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/^ops\[1\]/)
    expect(result.errors[0]).toMatch(/does not exist/)
  })

  it('cascades joint removal when a referenced board is removed', () => {
    const ops = [
      { op: 'remove_board', id: 'brd_AAAAAAAAAA' },
      { op: 'update_joint', id: 'jnt_AAAAAAAAAA', patch: { enabled: false } },
    ]
    const result = validateOps(ops, MODEL_WITH_JOINT)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/joint 'jnt_AAAAAAAAAA' does not exist/)
  })
})

// ── validateOps — per-type joint param patches ───────────────────────────────

describe('validateOps — update_joint param checking', () => {
  it('accepts a valid param patch for the joint type', () => {
    const ops = [
      { op: 'update_joint', id: 'jnt_AAAAAAAAAA', patch: { params: { stopped: true } } },
    ]
    const result = validateOps(ops, MODEL_WITH_JOINT)
    expect(result.ok).toBe(true)
  })

  it('rejects a param patch with invalid values', () => {
    const ops = [
      { op: 'update_joint', id: 'jnt_AAAAAAAAAA', patch: { params: { depth: -1 } } },
    ]
    const result = validateOps(ops, MODEL_WITH_JOINT)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/depth/)
    expect(result.errors[0]).toMatch(/housing/) // names the joint type — errors must teach
  })

  it('rejects unknown param keys', () => {
    const ops = [
      { op: 'update_joint', id: 'jnt_AAAAAAAAAA', patch: { params: { bananas: 1 } } },
    ]
    const result = validateOps(ops, MODEL_WITH_JOINT)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/[Uu]nrecognized key/)
  })
})

// ── validateOps — errors must teach (§11.4, chunk 13) ─────────────────────────
// Rejection messages are what the Claude edit loop reads to self-correct — they must
// name the bad value AND the concrete recovery, not just state that something is wrong.

describe('validateOps — errors must teach (§11.4)', () => {
  it('names the bad op and lists every valid op for an unknown op', () => {
    const result = validateOps([{ op: 'explode_board', id: 'brd_X' }], EMPTY_MODEL)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/unknown op 'explode_board'/)
    // Lists the real ops so the retry converges instead of guessing.
    expect(result.errors[0]).toMatch(/add_board/)
    expect(result.errors[0]).toMatch(/set_model_meta/)
  })

  it('a reference to a missing board lists the ids that DO exist', () => {
    const result = validateOps(
      [{ op: 'update_board', id: 'brd_ZZZZZZZZZZ', patch: { name: 'x' } }],
      MODEL_WITH_BOARDS,
    )
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/does not exist/)
    expect(result.errors[0]).toMatch(/brd_AAAAAAAAAA/) // an id that actually exists
    // Teaches the same-batch add_board gotcha (explicit ids aren't optional there).
    expect(result.errors[0]).toMatch(/explicit board\.id/)
  })

  it('a reference in an empty model teaches that none exist yet', () => {
    const result = validateOps([{ op: 'remove_board', id: 'brd_ZZZZZZZZZZ' }], EMPTY_MODEL)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/no boards? exist/i)
  })

  it('a locked-board rejection explains how to unlock', () => {
    const model: Model = {
      ...EMPTY_MODEL,
      boards: [BoardSchema.parse({ ...BOARD_A, locked: true })],
    }
    const result = validateOps(
      [{ op: 'transform_board', id: 'brd_AAAAAAAAAA', pos: [1, 0, 0] }],
      model,
    )
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/is locked/)
    expect(result.errors[0]).toMatch(/locked": false/)
  })

  it('a duplicate id rejection suggests omitting the id', () => {
    const ops = [
      {
        op: 'add_board',
        board: {
          id: 'brd_AAAAAAAAAA',
          name: 'dup',
          dims: { l: 1, w: 1, t: 1 },
          species: 'spc_red_oak',
          transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
        },
      },
    ]
    const result = validateOps(ops, MODEL_WITH_BOARDS)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/already exists/)
    expect(result.errors[0]).toMatch(/omit/)
  })
})

// ── validateOps — step 3: joint geometric preconditions (chunk 9) ─────────────

describe('validateOps — joint preconditions (§4.2 step 3)', () => {
  it('rejects an add_joint whose boards do not touch, with a teaching reason', () => {
    const farBoards: Model = {
      ...EMPTY_MODEL,
      boards: [
        BoardSchema.parse(BOARD_A),
        BoardSchema.parse({ ...BOARD_B, transform: { pos: [60, 0, 0], rot: [0, 0, 0] } }),
      ],
    }
    const ops = [
      { op: 'add_joint', joint: { type: 'mortise_tenon', a: 'brd_AAAAAAAAAA', b: 'brd_BBBBBBBBBB', params: {} } },
    ]
    const result = validateOps(ops, farBoards)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/^ops\[0\] \(add_joint\)/)
    expect(result.errors[0]).toMatch(/do not touch/)
    expect(result.errors[0]).toMatch(/rail/) // names a board — errors must teach
  })

  it('accepts an add_joint between genuinely overlapping boards', () => {
    const ops = [
      { op: 'add_joint', joint: { type: 'mortise_tenon', a: 'brd_AAAAAAAAAA', b: 'brd_BBBBBBBBBB', params: {} } },
    ]
    const result = validateOps(ops, MODEL_WITH_BOARDS)
    expect(result.ok).toBe(true)
    expect(result.warnings).toHaveLength(0)
  })

  it('a move that invalidates an existing joint passes validation; the persistent lint comes from recomputeWarnings (§2.4 #3)', () => {
    const ops = [{ op: 'transform_board', id: 'brd_BBBBBBBBBB', pos: [80, 0, 0] }]
    const result = validateOps(ops, MODEL_WITH_JOINT)
    expect(result.ok).toBe(true) // the move itself is legal
    // No transient warning here — the invalidated joint is model state, re-derived on
    // every model set by recomputeWarnings so the lint survives later unrelated edits.
    expect(result.warnings).toHaveLength(0)
    const moved: Model = {
      ...MODEL_WITH_JOINT,
      boards: MODEL_WITH_JOINT.boards.map((b) =>
        b.id === 'brd_BBBBBBBBBB' ? { ...b, transform: { ...b.transform, pos: [80, 0, 0] as [number, number, number] } } : b,
      ),
    }
    const warnings = recomputeWarnings(moved)
    expect(warnings.map((w) => w.code)).toContain('JOINT_PRECONDITION_FAILED')
    expect(warnings.find((w) => w.code === 'JOINT_PRECONDITION_FAILED')!.joints).toEqual(['jnt_AAAAAAAAAA'])
  })
})

// ── validateOps — locked board enforcement ────────────────────────────────────

describe('validateOps — locked board enforcement', () => {
  const MODEL_WITH_LOCKED_A: Model = {
    ...EMPTY_MODEL,
    boards: [BoardSchema.parse({ ...BOARD_A, locked: true }), BoardSchema.parse(BOARD_B)],
  }

  it('rejects update_board on a locked board', () => {
    const ops = [{ op: 'update_board', id: 'brd_AAAAAAAAAA', patch: { name: 'renamed' } }]
    const result = validateOps(ops, MODEL_WITH_LOCKED_A)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/is locked/)
  })

  it('allows an update_board patch of exactly {locked: false} to unlock', () => {
    const ops = [{ op: 'update_board', id: 'brd_AAAAAAAAAA', patch: { locked: false } }]
    const result = validateOps(ops, MODEL_WITH_LOCKED_A)
    expect(result.ok).toBe(true)
  })

  it('allows a subsequent edit in the same batch once unlocked', () => {
    const ops = [
      { op: 'update_board', id: 'brd_AAAAAAAAAA', patch: { locked: false } },
      { op: 'update_board', id: 'brd_AAAAAAAAAA', patch: { name: 'renamed' } },
    ]
    const result = validateOps(ops, MODEL_WITH_LOCKED_A)
    expect(result.ok).toBe(true)
  })

  it('rejects transform_board on a locked board', () => {
    const ops = [{ op: 'transform_board', id: 'brd_AAAAAAAAAA', pos: [1, 0, 0] }]
    const result = validateOps(ops, MODEL_WITH_LOCKED_A)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/is locked/)
  })

  it('rejects remove_board on a locked board', () => {
    const ops = [{ op: 'remove_board', id: 'brd_AAAAAAAAAA' }]
    const result = validateOps(ops, MODEL_WITH_LOCKED_A)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/is locked/)
  })

  it('locking a board mid-batch blocks a later op on it in the same batch', () => {
    const ops = [
      { op: 'update_board', id: 'brd_BBBBBBBBBB', patch: { locked: true } },
      { op: 'remove_board', id: 'brd_BBBBBBBBBB' },
    ]
    const result = validateOps(ops, MODEL_WITH_BOARDS)
    expect(result.ok).toBe(false)
    expect(result.errors[0]).toMatch(/^ops\[1\] \(remove_board\)/)
    expect(result.errors[0]).toMatch(/is locked/)
  })

  it('an unrelated locked board does not block ops on other boards', () => {
    const ops = [{ op: 'transform_board', id: 'brd_BBBBBBBBBB', pos: [21, 0, 0] }]
    const result = validateOps(ops, MODEL_WITH_LOCKED_A)
    expect(result.ok).toBe(true)
  })
})

// ── Settings / Hardware ───────────────────────────────────────────────────────

describe('SettingsSchema', () => {
  it('parses the seed defaults', () => {
    expect(SettingsSchema.parse(SETTINGS_DEFAULTS)).toEqual(SETTINGS_DEFAULTS)
  })

  it('rejects density values outside comfortable|shop', () => {
    expect(SettingsSchema.safeParse({ ...SETTINGS_DEFAULTS, density: 'compact' }).success).toBe(false)
  })

  it('seasonal_mc_swing defaults to 4 and must be positive', () => {
    expect(SETTINGS_DEFAULTS.seasonal_mc_swing).toBe(4)
    expect(SettingsSchema.safeParse({ ...SETTINGS_DEFAULTS, seasonal_mc_swing: 0 }).success).toBe(false)
  })
})

describe('HardwareSchema', () => {
  it('round-trips DB nulls and fills defaults', () => {
    const hw = HardwareSchema.parse({
      id: 'hdw_AAAAAAAAAA',
      job_id: null,
      model_id: null,
      item: '3/8 brass knobs',
      supplier: null,
      notes: null,
    })
    expect(hw.qty).toBe(1)
    expect(hw.unit).toBe('ea')
    expect(hw.unit_cost).toBeNull()
  })
})

// ── Edge profiles (chunk 17, §3.5) ─────────────────────────────────────────────

describe('EdgeProfileSchema', () => {
  const base = { id: 'epf_AAAAAAAAAA', edge: 'top', face: 'front' }

  it('fills bit_id default null and round-trips a roundover', () => {
    const p = BoardSchema.parse({
      ...BOARD_A,
      edge_profiles: [{ ...base, profile: 'roundover', radius: 0.25 }],
    }).edge_profiles[0]
    expect(p).toMatchObject({ profile: 'roundover', radius: 0.25, bit_id: null })
  })

  it('rejects a stray radius on a rabbet (discriminated union, §11.4)', () => {
    const bad = BoardSchema.safeParse({
      ...BOARD_A,
      edge_profiles: [{ ...base, profile: 'rabbet', width: 0.375, depth: 0.1875, radius: 0.25 }],
    })
    expect(bad.success).toBe(false)
  })
})

describe('validateOps — edge profiles', () => {
  const boardWith = (edge_profiles: unknown[], extra: Record<string, unknown> = {}) => ({
    op: 'add_board',
    board: {
      id: 'brd_PPPPPPPPPP',
      name: 'panel',
      dims: { l: 12, w: 6, t: 0.75 },
      species: 'spc_red_oak',
      transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
      edge_profiles,
      ...extra,
    },
  })

  it('accepts a valid profile and defaults bit_id to null', () => {
    const r = validateOps([boardWith([{ id: 'epf_AAAAAAAAAA', edge: 'top', face: 'front', profile: 'roundover', radius: 0.25 }])], EMPTY_MODEL)
    expect(r.ok).toBe(true)
    const op = r.ops[0]
    if (op.op === 'add_board') expect(op.board.edge_profiles[0].bit_id).toBeNull()
  })

  it('rejects a depth overrun with teaching text', () => {
    const r = validateOps([boardWith([{ id: 'epf_AAAAAAAAAA', edge: 'top', face: 'front', profile: 'rabbet', width: 0.375, depth: 0.75 }])], EMPTY_MODEL)
    expect(r.ok).toBe(false)
    expect(r.errors.join('\n')).toMatch(/would cut through/)
  })

  it('rejects a reach overrun with teaching text', () => {
    // reach 3.5 ≥ w/2 = 3 on a top edge
    const r = validateOps([boardWith([{ id: 'epf_AAAAAAAAAA', edge: 'top', face: 'front', profile: 'roundover', radius: 3.5 }])], EMPTY_MODEL)
    expect(r.ok).toBe(false)
    expect(r.errors.join('\n')).toMatch(/meet itself across/)
  })

  it('rejects a duplicate arris', () => {
    const r = validateOps([boardWith([
      { id: 'epf_AAAAAAAAAA', edge: 'top', face: 'front', profile: 'roundover', radius: 0.25 },
      { id: 'epf_BBBBBBBBBB', edge: 'top', face: 'front', profile: 'chamfer', width: 0.25 },
    ])], EMPTY_MODEL)
    expect(r.ok).toBe(false)
    expect(r.errors.join('\n')).toMatch(/already has a profile on its top front arris/)
  })

  it('rejects any profile on a floating panel (panel_fit set)', () => {
    const r = validateOps([boardWith(
      [{ id: 'epf_AAAAAAAAAA', edge: 'top', face: 'front', profile: 'roundover', radius: 0.25 }],
      { kind: 'panel', panel_fit: { groove_depth: 0.375 } },
    )], EMPTY_MODEL)
    expect(r.ok).toBe(false)
    expect(r.errors.join('\n')).toMatch(/floating panel/)
  })

  it('accepts a compound molding path that starts on the face and ends on the wall', () => {
    const r = validateOps([boardWith([{
      id: 'epf_AAAAAAAAAA', edge: 'top', face: 'front', profile: 'compound',
      label: 'classical', start: [0.4, 0],
      segments: [{ kind: 'arc', to: [0, 0.4], center: [0, 0], dir: 'ccw' }],
    }])], EMPTY_MODEL)
    expect(r.ok).toBe(true)
  })

  it('rejects a compound path that does not start on the face', () => {
    const r = validateOps([boardWith([{
      id: 'epf_AAAAAAAAAA', edge: 'top', face: 'front', profile: 'compound',
      start: [0.4, 0.1], // not on the v = 0 face
      segments: [{ kind: 'line', to: [0, 0.4] }],
    }])], EMPTY_MODEL)
    expect(r.ok).toBe(false)
    expect(r.errors.join('\n')).toMatch(/must start on the face/)
  })
})

// ── validateOps — the rules layer (designer part A, Task 7) ───────────────────

describe('validateOps — rules', () => {
  // The door fixture (rules/__tests__/fixtures.ts) as it is stored: evaluated, no refusals.
  // Two middle rails, so the evaluator made "Middle rail 2" (brd_rail_mid__1) and three panels.
  const evaluated = (m: Model): Model => {
    const r = evaluateRules(m)
    expect(r.errors).toEqual([])
    return r.model
  }
  const DOOR = evaluated(door())
  const refusal = (ops: unknown[], m: Model = DOOR): string => {
    const r = validateOps(ops, m)
    expect(r.ok).toBe(false)
    expect(r.ops).toEqual([])
    return r.errors.join('\n')
  }
  const accepts = (ops: unknown[], m: Model = DOOR) => {
    const r = validateOps(ops, m)
    expect(r.errors).toEqual([])
    expect(r.ok).toBe(true)
    expect(r.rule_errors).toEqual([])
    return r
  }

  it('ops on generated copies are refused', () => {
    expect(get(DOOR, 'brd_rail_mid__1').generated).toEqual({ from: 'brd_rail_mid', index: 1 })
    const onCopy = [
      { op: 'update_board', id: 'brd_rail_mid__1', patch: { name: 'Mine now' } },
      { op: 'update_board', id: 'brd_rail_mid__1', patch: { generated: null } },
      { op: 'transform_board', id: 'brd_rail_mid__1', pos: [0, 0, 0] },
      { op: 'duplicate_board', id: 'brd_rail_mid__1', offset: [1, 0, 0] },
      { op: 'remove_board', id: 'brd_rail_mid__1' },
      { op: 'set_placement', id: 'brd_rail_mid__1', place: null },
      { op: 'set_links', target: 'brd_rail_mid__1', links: { 'dims.w': null } },
      { op: 'group', member_ids: ['brd_rail_mid', 'brd_rail_mid__1'] },
      { op: 'add_joint', joint: { type: 'butt', a: 'brd_stile_l', b: 'brd_rail_mid__1', params: {} } },
    ]
    for (const op of onCopy) expect(refusal([op])).toMatch(/Middle rail 2 is copy 1 of Middle rail; change Middle rail instead/)

    const onJointCopy = [
      { op: 'update_joint', id: 'jnt_mid_l__1', patch: { params: { depth: 2 } } },
      { op: 'remove_joint', id: 'jnt_mid_l__1' },
      { op: 'set_links', target: 'jnt_mid_l__1', links: { 'params.thickness': null } },
    ]
    for (const op of onJointCopy) {
      expect(refusal([op])).toMatch(
        /joint between Middle rail 2 and Left stile .*is copy 1 of the joint between Middle rail and Left stile .*change the joint between Middle rail and Left stile .*instead/,
      )
    }
  })

  it('a server id with __ is not a copy', () => {
    const m: Model = { ...EMPTY_MODEL, boards: [BoardSchema.parse({ ...BOARD_A, id: 'brd__x1__y2' })] }
    accepts([{ op: 'update_board', id: 'brd__x1__y2', patch: { name: 'renamed' } }], m)
  })

  // A converted door keeps its former copies' ids as ordinary parts (rules/blocks/convert.ts), and
  // undo sends them back: '__' in an id given on creation is refused only where it follows the id
  // of something the rules make copies of, so a copy could come to have that id too (R26).
  it("an id with '__' is refused only where a copy the rules make could have it", () => {
    // Nothing makes copies under these ids: ordinary.
    accepts([{ op: 'add_board', board: { ...BOARD_B, id: 'brd__x1__y2' } }], EMPTY_MODEL)
    accepts([{ op: 'add_joint', joint: { id: 'jnt_a__b', type: 'housing', a: 'brd_AAAAAAAAAA', b: 'brd_BBBBBBBBBB', params: {} } }], MODEL_WITH_BOARDS)
    accepts([{ op: 'add_opening', opening: { id: 'opn_a__b', name: 'Gaps', kind: 'repeat_gaps', of: 'brd_rail_mid' } }])
    // The top rail doesn't repeat, so it makes no copies.
    accepts([{ op: 'add_board', board: { ...BOARD_B, id: 'brd_rail_top__1' } }])

    // The middle rail repeats: its copies are brd_rail_mid__1 and on, the panel filling its gaps
    // makes brd_panel__1 and on, and each joint on it makes <joint>__1 and on.
    expect(refusal([{ op: 'add_board', board: { ...BOARD_B, id: 'brd_rail_mid__5' } }])).toMatch(
      /^ops\[0\] \(add_board\): board id 'brd_rail_mid__5' has '__' \(two underscores together\) in it, after brd_rail_mid: Middle rail \(brd_rail_mid\) repeats, and the rules name its copies brd_rail_mid__1, brd_rail_mid__2 and so on, so the ids could clash\. Give an id without '__', or leave the id out to have one made for you\.$/,
    )
    expect(refusal([{ op: 'add_board', board: { ...BOARD_B, id: 'brd_panel__x' } }])).toMatch(
      /board id 'brd_panel__x' has '__' .* after brd_panel: Panel \(brd_panel\) fills the gaps of Middle rail, which repeats, and the rules name its copies brd_panel__1/,
    )
    expect(
      refusal([{ op: 'add_joint', joint: { id: 'jnt_mid_l__9', type: 'mortise_tenon', a: 'brd_stile_l', b: 'brd_rail_top', params: { depth: 3 } } }]),
    ).toMatch(
      /joint id 'jnt_mid_l__9' has '__' .* after jnt_mid_l: the joint between Middle rail and Left stile \(jnt_mid_l\) is on Middle rail, which repeats, and the rules name its copies jnt_mid_l__1/,
    )
    // Checked on the model the batch ends with: a board added, then removed again, is no clash.
    accepts([
      { op: 'add_board', board: { ...BOARD_B, id: 'brd_rail_mid__5' } },
      { op: 'remove_board', id: 'brd_rail_mid__5' },
    ])
  })

  it('a part can not start repeating while another part has the id of one of its copies', () => {
    // Posts 2″ wide, two of which fit between the stiles: without this refusal the rules would make
    // a copy brd_post__1 beside the part that already has that id.
    const post = (id: string) => ({ ...BOARD_B, id, name: id === 'brd_post' ? 'Post' : 'Spare post', dims: { l: 2, w: 2.5, t: 0.75 } })
    const m = applyOps(DOOR, [
      { op: 'add_board', board: post('brd_post') },
      { op: 'add_board', board: post('brd_post__1') },
    ].map((o) => OpSchema.parse(o))).model
    const repeat = {
      kind: 'axes',
      x: { rule: 'repeat', count: 2, from: B('brd_stile_l', 'max'), to: B('brd_stile_r', 'min') },
      y: { rule: 'span', from: P('min'), to: P('max') },
      z: { rule: 'at', mine: 'min', to: P('min') },
    }
    expect(refusal([{ op: 'set_placement', id: 'brd_post', place: repeat }], m)).toBe(
      'Post (brd_post) repeats, and the rules would name its copies brd_post__1, brd_post__2 and so on, but Spare post ' +
        'already has the id brd_post__1, so the ids would clash. Give Post a placement without a repeat, or remove Spare post first.',
    )
  })

  it("ids core makes never hold '__', so the screen's own ids are never refused", () => {
    // The web gives add_board and add_joint ids from these; nanoid's alphabet has '_', so
    // about 1 in 55 would hold '__' if nothing stopped it.
    for (let i = 0; i < 2000; i++) {
      for (const id of [makeBoardId(), makeJointId(), makeOpeningId(), makeGroupId()]) expect(id).not.toContain('__')
    }
  })

  it('moving a ruled board is refused', () => {
    const msg = refusal([{ op: 'transform_board', id: 'brd_rail_top', pos: [0, 0, 0] }])
    expect(msg).toMatch(/Top rail is placed by its rules \(x: spans from Left stile's right edge to Right stile's left edge/)
    expect(msg).toMatch(/set it free first with set_placement/)

    const top = get(DOOR, 'brd_rail_top')
    const moved: [number, number, number] = [top.transform.pos[0], top.transform.pos[1] + 1, top.transform.pos[2]]
    expect(
      refusal([{ op: 'update_board', id: 'brd_rail_top', patch: { transform: { pos: moved, rot: top.transform.rot } } }]),
    ).toMatch(/set it free first/)
    // Its own transform sent back unchanged is no move.
    accepts([{ op: 'update_board', id: 'brd_rail_top', patch: { transform: top.transform } }])
    // Set free earlier in the same batch, it can move.
    accepts([
      { op: 'set_placement', id: 'brd_rail_top', place: null },
      { op: 'transform_board', id: 'brd_rail_top', pos: moved },
    ])
  })

  it('a fills panel can turn a quarter', () => {
    const panel = get(DOOR, 'brd_panel')
    const turn = (rot: number[]) => [
      { op: 'update_board', id: 'brd_panel', patch: { transform: { pos: panel.transform.pos, rot } } },
    ]
    const r = accepts(turn([0, 0, 90]))
    accepts(turn([0, 0, -90]))
    // It re-fills its opening, turned: its length and width trade places.
    const after = get(applyOps(DOOR, r.ops).model, 'brd_panel')
    expect(after.dims.l).toBe(panel.dims.w)
    expect(after.dims.w).toBe(panel.dims.l)

    for (const rot of [[90, 0, 0], [0, 90, 0], [180, 0, 0], [0, 0, 45]]) {
      expect(refusal(turn(rot))).toMatch(/Panel .*may only turn a quarter about its opening's face/)
    }
    // Its position follows its opening.
    const shifted = [panel.transform.pos[0] + 1, panel.transform.pos[1], panel.transform.pos[2]]
    expect(
      refusal([{ op: 'update_board', id: 'brd_panel', patch: { transform: { pos: shifted, rot: [0, 0, 90] } } }]),
    ).toMatch(/Panel is placed by its rules/)
  })

  it('driven dim edit is refused', () => {
    const top = get(DOOR, 'brd_rail_top')
    const msg = refusal([{ op: 'update_board', id: 'brd_rail_top', patch: { dims: { ...top.dims, l: 30 } } }])
    expect(msg).toMatch(/Top rail's length follows its x span from Left stile's right edge to Right stile's left edge/)
    expect(msg).toMatch(/set_placement/)
    // The driven size sent back unchanged is fine.
    accepts([{ op: 'update_board', id: 'brd_rail_top', patch: { dims: { ...top.dims } } }])

    const panel = get(DOOR, 'brd_panel')
    expect(refusal([{ op: 'update_board', id: 'brd_panel', patch: { dims: { ...panel.dims, w: 10 } } }])).toMatch(
      /Panel's width follows the opening “Panels” it fills/,
    )
  })

  it('linked fields are refused', () => {
    const stile = get(DOOR, 'brd_stile_l')
    expect(refusal([{ op: 'update_board', id: 'brd_stile_l', patch: { dims: { ...stile.dims, w: 6 } } }])).toMatch(
      /Left stile's dims\.w follows Stile width \(stile_w\); change it with set_number/,
    )

    // A joint param linked to a number.
    const d = door()
    d.piece!.numbers.push(NamedNumberSchema.parse({ name: 'tenon_len', label: 'Tenon length', value: 3 }))
    d.joints = d.joints.map((j) => (j.id === 'jnt_top_l' ? { ...j, links: { ...j.links, 'params.depth': 'tenon_len' } } : j))
    const withLen = evaluated(d)
    expect(refusal([{ op: 'update_joint', id: 'jnt_top_l', patch: { params: { depth: 2 } } }], withLen)).toMatch(
      /The joint between Top rail and Left stile follows Tenon length \(tenon_len\) for its depth; change it with set_number/,
    )
    expect(refusal([{ op: 'update_joint', id: 'jnt_top_l', patch: { params: { depth: null } } }], withLen)).toMatch(/tenon_len/)
    // Its unlinked params can still change.
    accepts([{ op: 'update_joint', id: 'jnt_top_l', patch: { params: { haunch: 'square' } } }], withLen)

    // A mirror's grooves follow its source.
    expect(refusal([{ op: 'update_board', id: 'brd_stile_r', patch: { edge_grooves: [] } }])).toMatch(
      /Right stile mirrors Left stile, so its edge_grooves follow Left stile\. Change Left stile instead/,
    )
    // Fields a mirror doesn't copy are its own.
    accepts([{ op: 'update_board', id: 'brd_stile_r', patch: { name: 'Hinge stile' } }])
  })

  it('removing a referenced board lists dependents', () => {
    const msg = refusal([{ op: 'remove_board', id: 'brd_stile_l' }])
    expect(msg).toMatch(/Left stile is still in use, so it can't be removed/)
    expect(msg).toMatch(/Top rail, Bottom rail and Middle rail are placed against it/)
    expect(msg).toMatch(/Right stile mirrors it/)
    expect(msg).toMatch(/Panel fills an opening it bounds/)
    // Copies are made by the rules: never listed.
    expect(msg).not.toMatch(/Middle rail 2|Panel 2|Panel 3/)

    // A repeat's gaps are an opening of their own.
    const mid = refusal([{ op: 'remove_board', id: 'brd_rail_mid' }])
    expect(mid).toMatch(/Panel fills an opening it bounds/)
    expect(mid).toMatch(/the opening “Panels” is bounded by it/)

    // Once nothing reads it, it can go: the screen's "Remove the middle rail" batch.
    accepts([
      {
        op: 'add_opening',
        opening: {
          id: 'opn_big',
          name: 'Panel',
          kind: 'rect',
          plane: 'xy',
          lo: [B('brd_stile_l', 'max'), B('brd_rail_bot', 'max')],
          hi: [B('brd_stile_r', 'min'), B('brd_rail_top', 'min')],
        },
      },
      { op: 'set_placement', id: 'brd_panel', place: { kind: 'fills', opening: 'opn_big', fit: 'groove' } },
      { op: 'remove_opening', id: 'opn_gaps' },
      { op: 'remove_board', id: 'brd_rail_mid' },
    ])
    // An opening still filled can't go.
    expect(refusal([{ op: 'remove_opening', id: 'opn_gaps' }])).toMatch(/the opening “Panels” is still filled by Panel/)
  })

  it('removing a linked number lists users', () => {
    const msg = refusal([{ op: 'remove_number', name: 'tenon_t' }])
    expect(msg).toMatch(/Tenon thickness \(tenon_t\) is still used by/)
    for (const rail of ['Top rail', 'Bottom rail', 'Middle rail']) {
      expect(msg).toContain(`the joint between ${rail} and Left stile (params.thickness)`)
      expect(msg).toContain(`the joint between ${rail} and Right stile (params.thickness)`)
    }
    expect(msg).not.toMatch(/Middle rail 2/)

    const mid = refusal([{ op: 'remove_number', name: 'mid_rail_w' }])
    expect(mid).toMatch(/Middle rail width \(mid_rail_w\) is still used by Middle rail \(dims\.w\)\./)

    // Unlinked first, in the same batch, it can go.
    accepts([
      { op: 'set_links', target: 'brd_rail_mid', links: { 'dims.w': null } },
      { op: 'remove_number', name: 'mid_rail_w' },
    ])
    expect(refusal([{ op: 'remove_number', name: 'nope' }])).toMatch(/the piece has no number named nope/)
  })

  it('set_number, set_links and placements check what they name', () => {
    expect(refusal([{ op: 'set_number', name: 'rail_w', value: 4 }])).toMatch(/rail_w is a new number, so it needs a label/)
    accepts([{ op: 'set_number', name: 'rail_w', value: 4, label: 'Rail width' }])
    const noPiece = { ...EMPTY_MODEL }
    expect(refusal([{ op: 'set_number', name: 'rail_w', value: 4, label: 'Rail width' }], noPiece)).toMatch(/set_piece_size/)
    accepts([
      { op: 'set_piece_size', size: [20, 30, 0.75] },
      { op: 'set_number', name: 'rail_w', value: 4, label: 'Rail width' },
    ], noPiece)

    expect(refusal([{ op: 'set_links', target: 'brd_stile_l', links: { 'transform.pos.0': 'stile_w' } }])).toMatch(
      /Left stile's transform\.pos\.0 can't follow a number/,
    )
    expect(refusal([{ op: 'set_links', target: 'jnt_top_l', links: { 'params.haunch': 'stile_w' } }])).toMatch(
      /params\.haunch can't follow a number/,
    )
    expect(refusal([{ op: 'set_links', target: 'brd_stile_l', links: { 'dims.t': 'frame_t' } }])).toMatch(
      /the piece has no number named frame_t/,
    )
    expect(refusal([{ op: 'set_placement', id: 'brd_nope', place: null }])).toMatch(/board 'brd_nope' does not exist/)
    expect(
      refusal([{ op: 'set_placement', id: 'brd_panel', place: { kind: 'mirror', of: 'brd_rail_mid__1', axis: 'x' } }]),
    ).toMatch(/Middle rail 2 is copy 1 of Middle rail/)
  })

  it('a batch whose evaluation fails is refused whole', () => {
    const before = JSON.parse(JSON.stringify(DOOR))
    const r = validateOps(
      [
        { op: 'set_number', name: 'stile_w', value: 22 },
        { op: 'set_model_meta', patch: { name: 'Wide stiles' } },
      ],
      DOOR,
    )
    expect(r.ok).toBe(false)
    expect(r.ops).toEqual([])
    expect(r.rule_errors[0].code).toBe('RULE_SPAN_TOO_SHORT')
    expect(r.errors).toEqual(r.rule_errors.map((e) => `${e.code}: ${e.msg}`))
    expect(DOOR).toEqual(before)
  })

  it('a null for a param the joint type does not have is refused', () => {
    // A typo'd param must fail loudly (joint.ts), cleared or set.
    const msg = refusal([{ op: 'update_joint', id: 'jnt_top_l', patch: { params: { haunch_lenn: null } } }])
    expect(msg).toMatch(/unknown param 'haunch_lenn' on the joint between Top rail and Left stile/)
    expect(msg).toMatch(/a mortise tenon joint's params are .*haunch_len/)
    // A param it has can be cleared.
    accepts([{ op: 'update_joint', id: 'jnt_top_l', patch: { params: { haunch_len: null } } }])
  })

  it('a model its rules already refuse takes batches that add no new refusal', () => {
    // Stile width 22 written straight into the stored document, not through validation: both
    // rails have no room between the stiles.
    const stored = evaluateRules(setNumber(evaluated(door()), 'stile_w', 22))
    const before = stored.errors
    expect(before.map((e) => e.code)).toEqual(['RULE_SPAN_TOO_SHORT', 'RULE_SPAN_TOO_SHORT'])
    const m = stored.model

    // A rename is accepted; the refusals already there are still listed for the screen.
    // (Renaming a stile changes their words, not which parts they are about.)
    const renamed = validateOps([{ op: 'update_board', id: 'brd_stile_l', patch: { name: 'Hinge stile' } }], m)
    expect(renamed.ok).toBe(true)
    expect(renamed.errors).toEqual([])
    expect(renamed.rule_errors.map((e) => e.code)).toEqual(['RULE_SPAN_TOO_SHORT', 'RULE_SPAN_TOO_SHORT'])
    expect(renamed.rule_errors[0].msg).toMatch(/Hinge stile's right edge/)

    // The fix is accepted, and nothing is left.
    const fixed = validateOps([{ op: 'set_number', name: 'stile_w', value: 5 }], m)
    expect(fixed.ok).toBe(true)
    expect(fixed.rule_errors).toEqual([])

    // A batch that adds a refusal of its own is still refused whole, and says only that one;
    // rule_errors lists it first, then the ones already there.
    const block = {
      id: 'brd_block',
      name: 'Block',
      dims: { l: 2, w: 2, t: 1 },
      species: 'spc_red_oak',
      transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
      place: {
        kind: 'axes',
        x: { rule: 'span', from: P('max'), to: P('min') },
        y: { rule: 'at', mine: 'min', to: P('min') },
        z: { rule: 'at', mine: 'min', to: P('min') },
      },
    }
    const r = validateOps([{ op: 'add_board', board: block }], m)
    expect(r.ok).toBe(false)
    expect(r.ops).toEqual([])
    expect(r.errors).toHaveLength(1)
    expect(r.errors[0]).toMatch(/^RULE_SPAN_TOO_SHORT: Block has no room/)
    expect(r.rule_errors.map((e) => e.boards)).toEqual([['brd_block'], ...before.map((e) => e.boards)])
  })

  it('a rail and its joint can be added in one batch', () => {
    const f = evaluated(frame())
    const m: Model = { ...f, boards: f.boards.filter((b) => b.id !== 'brd_rail_top'), joints: [] }
    const rail = {
      id: 'brd_rail_new',
      name: 'New rail',
      dims: { l: 10, w: 5, t: 1.75 },
      species: 'spc_red_oak',
      transform: { pos: [100, 100, 0], rot: [0, 0, 0] }, // nowhere near the stiles until it is placed
      place: {
        kind: 'axes',
        x: { rule: 'span', from: B('brd_stile_l', 'max'), to: B('brd_stile_r', 'min') },
        y: { rule: 'at', mine: 'max', to: P('max') },
        z: { rule: 'at', mine: 'min', to: P('min') },
      },
    }
    const joint = { op: 'add_joint', joint: { type: 'mortise_tenon', a: 'brd_stile_l', b: 'brd_rail_new', params: { depth: 3 } } }
    accepts([{ op: 'add_board', board: rail }, joint], m)
    // The same rail left free, where it was put, doesn't reach the stile.
    expect(refusal([{ op: 'add_board', board: { ...rail, place: null } }, joint], m)).toMatch(/do not touch/)
  })

  it('v1 documents are unaffected', () => {
    // A document from before the rules layer: no doc_version, piece, openings, hardware,
    // place, links or generated; ModelSchema fills them in as it loads.
    const v1 = ModelSchema.parse({
      id: 'mdl_v1',
      rev: 3,
      name: 'Old bench',
      boards: [
        BOARD_A,
        BOARD_B,
        {
          id: 'brd_PANEL00000',
          name: 'panel',
          kind: 'panel',
          dims: { l: 12, w: 9, t: 0.5 },
          species: 'spc_red_oak',
          transform: { pos: [0, 10, 0], rot: [0, 0, 90] },
          panel_fit: { groove_depth: 0.375 },
          edge_grooves: [{ id: 'egv_AAAAAAAAAA', edge: 'top', depth: 0.25 }],
        },
      ],
      joints: [{ id: 'jnt_AAAAAAAAAA', type: 'housing', a: 'brd_AAAAAAAAAA', b: 'brd_BBBBBBBBBB', params: {} }],
      groups: [],
      meta: { notes: '', created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' },
    })
    expect(v1.doc_version).toBe(1)
    expect(v1.boards.every((b) => b.place === null)).toBe(true)

    const ev = evaluateRules(v1)
    expect(ev.errors).toEqual([])
    expect(JSON.stringify(ev.model.boards)).toBe(JSON.stringify(v1.boards))
    expect(JSON.stringify(ev.model.joints)).toBe(JSON.stringify(v1.joints))

    const r = accepts([{ op: 'update_board', id: 'brd_AAAAAAAAAA', patch: { name: 'left leg' } }], v1)
    const after = applyOps(v1, r.ops).model
    expect(JSON.stringify(after.boards)).toBe(JSON.stringify([{ ...v1.boards[0], name: 'left leg' }, ...v1.boards.slice(1)]))
    expect(JSON.stringify(after.joints)).toBe(JSON.stringify(v1.joints))
    expect({ ...after, rev: v1.rev, meta: v1.meta, boards: v1.boards }).toEqual(v1)

    // The cut list reads the same.
    const opts = { species: { spc_red_oak: { kind: 'solid' as const, cost_bf: 6, common_name: 'Red oak', shrink_tan_pct: 8.6 } }, wasteFactorSolid: 0.2, wasteFactorSheet: 0.1 }
    const noted = applyOps(v1, accepts([{ op: 'set_model_meta', patch: { notes: 'for the porch' } }], v1).ops).model
    expect(generateCutlist(noted, opts)).toEqual(generateCutlist(v1, opts))
  })
})
