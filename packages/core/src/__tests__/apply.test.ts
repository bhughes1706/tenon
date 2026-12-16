import { describe, it, expect } from 'vitest'
import { applyOps } from '../apply.js'
import { JointSchema } from '../joint.js'
import type { Model } from '../model.js'
import type { Op } from '../ops.js'

type NewBoard = Extract<Op, { op: 'add_board' }>['board']

// Ops reach applyOps already parsed (defaults filled), as validateOps hands them over.
const BOARD: NewBoard = {
  name: 'stile',
  kind: 'board',
  dims: { l: 30, w: 2.5, t: 0.75 },
  species: 'spc_red_oak',
  grain: 'x',
  sawn: 'flat',
  transform: { pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0] as [number, number, number] },
  qty: 1,
  tags: [],
  locked: false,
  glue_up: null,
  edge_grooves: [],
  edge_profiles: [],
  panel_fit: null,
  place: null,
  links: {},
  generated: null,
  shape_note: null,
}

const START: Model = {
  id: 'mdl_AAAAAAAAAA',
  rev: 4,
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
  meta: { notes: '', created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z' },
}

const addBoard = (id?: string): Op => ({ op: 'add_board', board: { ...BOARD, ...(id ? { id } : {}) } })

describe('applyOps', () => {
  it('assigns ids and bumps rev', () => {
    const { model, applied } = applyOps(START, [addBoard()])
    expect(applied).toHaveLength(1)
    expect(applied[0]).toMatch(/^brd_/)
    expect(model.boards.map(b => b.id)).toEqual(applied)
    expect(model.rev).toBe(START.rev + 1)
    expect(model.meta.updated_at).not.toBe(START.meta.updated_at)
  })

  it('does not mutate its input', () => {
    const before = JSON.parse(JSON.stringify(START))
    const { model } = applyOps(START, [addBoard('brd_keep'), { op: 'set_model_meta', patch: { name: 'renamed' } }])
    expect(START).toEqual(before)
    expect(model).not.toBe(START)
    expect(model.name).toBe('renamed')
  })

  it('keeps an id the caller supplied and lists nothing for ops that make none', () => {
    const { model, applied } = applyOps(START, [
      addBoard('brd_given'),
      { op: 'update_board', id: 'brd_given', patch: { name: 'rail' } },
    ])
    expect(model.boards[0]).toMatchObject({ id: 'brd_given', name: 'rail' })
    expect(applied).toEqual(['brd_given'])
  })

  it('removing a board cascades to its joints', () => {
    const withJoint = applyOps(START, [
      addBoard('brd_a'),
      addBoard('brd_b'),
      { op: 'add_joint', joint: JointSchema.parse({ id: 'jnt_ab', type: 'butt', a: 'brd_a', b: 'brd_b', params: {} }) },
    ]).model
    expect(withJoint.joints).toHaveLength(1)
    const after = applyOps(withJoint, [{ op: 'remove_board', id: 'brd_a' }]).model
    expect(after.boards.map(b => b.id)).toEqual(['brd_b'])
    expect(after.joints).toEqual([])
  })

  it('update_joint merges params and keeps the others', () => {
    const base = applyOps(START, [
      addBoard('brd_a'),
      addBoard('brd_b'),
      { op: 'add_joint', joint: JointSchema.parse({ id: 'jnt_ab', type: 'mortise_tenon', a: 'brd_a', b: 'brd_b', params: { depth: 1, twin: false } }) },
    ]).model
    const after = applyOps(base, [
      { op: 'update_joint', id: 'jnt_ab', patch: { params: { depth: 2 } } },
    ]).model
    expect(after.joints[0]).toMatchObject({ enabled: true, params: { depth: 2, twin: false } })
  })

  it('duplicate_board offsets or mirrors the copy and lists its new id', () => {
    const base = applyOps(START, [
      { op: 'add_board', board: { ...BOARD, id: 'brd_a', transform: { pos: [10, 0, 0], rot: [0, 0, 0] } } },
    ]).model
    const moved = applyOps(base, [{ op: 'duplicate_board', id: 'brd_a', offset: [5, 0, 0] }])
    expect(moved.applied).toHaveLength(1)
    expect(moved.model.boards[1].id).toBe(moved.applied[0])
    expect(moved.model.boards[1].transform.pos).toEqual([15, 0, 0])
    const mirrored = applyOps(base, [{ op: 'duplicate_board', id: 'brd_a', offset: [5, 0, 0], mirror: 'x' }])
    expect(mirrored.model.boards[1].transform.pos).toEqual([5, 0, 0])
  })
})
