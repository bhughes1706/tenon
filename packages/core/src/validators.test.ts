import { describe, it, expect } from 'vitest'
import { BoardSchema } from './board.js'
import {
  JointSchema,
  JOINT_TYPES,
  MortiseTenonParamsSchema,
  DovetailParamsSchema,
} from './joint.js'
import { OpSchema } from './ops.js'
import { validateOps } from './validators.js'
import { recomputeWarnings } from './geometry/collision.js'
import { SettingsSchema, SETTINGS_DEFAULTS } from './settings.js'
import { HardwareSchema } from './hardware.js'
import type { Model } from './model.js'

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
