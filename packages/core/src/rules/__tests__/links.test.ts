import { describe, it, expect } from 'vitest'
import { BoardSchema, JointSchema, NamedNumberSchema, makeEmptyModel, applyLinks, isLinkPath } from '../../index.js'
import type { Model } from '../../index.js'

const stile = (over: Record<string, unknown> = {}) =>
  BoardSchema.parse({
    id: 'brd_stile_l',
    name: 'Left stile',
    dims: { l: 80, w: 3, t: 1.75 },
    species: 'spc_red_oak',
    transform: { pos: [0, 0, 0], rot: [0, 0, 90] },
    ...over,
  })

const rail = (over: Record<string, unknown> = {}) =>
  BoardSchema.parse({
    id: 'brd_rail_top',
    name: 'Top rail',
    dims: { l: 38, w: 5, t: 1.75 },
    species: 'spc_red_oak',
    transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
    ...over,
  })

function model(numbers: { name: string; label: string; value: number }[]): Model {
  const m = makeEmptyModel('mdl_links', 'Links')
  m.piece = { size: [42, 80, 1.75], numbers: numbers.map((n) => NamedNumberSchema.parse(n)), from: null }
  return m
}

describe('applyLinks', () => {
  it('dims.w follows stile_w', () => {
    const m = model([{ name: 'stile_w', label: 'Stile width', value: 5 }])
    m.boards.push(stile({ links: { 'dims.w': 'stile_w' } }))
    const before = JSON.stringify(m)
    const r = applyLinks(m)
    expect(r.errors).toEqual([])
    expect(r.model.boards[0].dims.w).toBe(5)
    expect(JSON.stringify(m)).toBe(before) // the input is never mutated
  })

  it('an unknown number is refused', () => {
    const m = model([{ name: 'stile_w', label: 'Stile width', value: 5 }])
    m.boards.push(stile({ links: { 'dims.w': 'stile_width' } }))
    const r = applyLinks(m)
    expect(r.errors).toHaveLength(1)
    expect(r.errors[0].code).toBe('RULE_UNKNOWN_NUMBER')
    expect(r.errors[0].boards).toEqual(['brd_stile_l'])
    expect(r.errors[0].msg).toContain('Left stile')
    expect(r.errors[0].msg).toContain('stile_width')
    expect(r.model.boards[0].dims.w).toBe(3) // left as it was
  })

  it('a joint param follows a number', () => {
    const m = model([{ name: 'tenon_len', label: 'Tenon length', value: 3 }])
    m.boards.push(stile(), rail())
    m.joints.push(
      JointSchema.parse({
        id: 'jnt_top_l',
        type: 'mortise_tenon',
        a: 'brd_stile_l',
        b: 'brd_rail_top',
        params: { depth: 1 },
        links: { 'params.depth': 'tenon_len' },
      }),
    )
    const r = applyLinks(m)
    expect(r.errors).toEqual([])
    const j = r.model.joints[0]
    expect(j.type === 'mortise_tenon' && j.params.depth).toBe(3)
  })

  it('a value the field cannot take is refused', () => {
    const m = model([{ name: 'stile_w', label: 'Stile width', value: 0 }])
    m.boards.push(stile({ links: { 'dims.w': 'stile_w' } }))
    const r = applyLinks(m)
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_BAD_LINK'])
    expect(r.errors[0].msg).toContain('Left stile')
    expect(r.model.boards[0].dims.w).toBe(3) // never a non-positive dim
  })

  it('a count must be a whole number of at least 1', () => {
    for (const value of [0, -1, 1.5]) {
      const m = model([{ name: 'mid_rails', label: 'Middle rails', value }])
      m.boards.push(
        rail({
          id: 'brd_rail_mid',
          name: 'Middle rail',
          place: {
            kind: 'axes',
            x: { rule: 'at', mine: 'min', to: { of: 'piece', at: 'min' } },
            y: { rule: 'repeat', count: 2, from: { of: 'piece', at: 'min' }, to: { of: 'piece', at: 'max' } },
            z: { rule: 'at', mine: 'min', to: { of: 'piece', at: 'min' } },
          },
          links: { 'place.y.count': 'mid_rails' },
        }),
      )
      const r = applyLinks(m)
      expect(r.errors.map((e) => e.code)).toEqual(['RULE_BAD_COUNT'])
      expect(r.errors[0].msg).toContain('Middle rail')
      const place = r.model.boards[0].place
      expect(place?.kind === 'axes' && place.y.rule === 'repeat' && place.y.count).toBe(2) // unchanged
    }
  })

  it('a link to a field the board does not have is refused', () => {
    const m = model([{ name: 'groove_d', label: 'Groove depth', value: 0.5 }])
    m.boards.push(stile({ links: { 'edge_grooves.0.depth': 'groove_d' } })) // no grooves
    const r = applyLinks(m)
    expect(r.errors.map((e) => e.code)).toEqual(['RULE_BAD_LINK'])
    expect(r.errors[0].msg).toContain('Left stile')
  })
})

describe('isLinkPath', () => {
  it('isLinkPath accepts listed paths and refuses others', () => {
    for (const p of [
      'dims.l', 'dims.w', 'dims.t',
      'edge_grooves.0.depth', 'edge_grooves.12.width', 'edge_grooves.1.offset',
      'panel_fit.groove_depth', 'panel_fit.groove_width',
      'place.x.offset', 'place.y.count', 'place.z.offset', 'place.across.offset',
    ]) {
      expect(isLinkPath('board', p), p).toBe(true)
    }
    for (const p of [
      'transform.pos.0', 'dims', 'dims.x', 'edge_grooves.a.depth', 'edge_grooves.01.depth',
      'edge_grooves.0.stopped', 'panel_fit.cut_at', 'place.across.count', 'place.w.offset',
      'name', 'params.depth',
    ]) {
      expect(isLinkPath('board', p), p).toBe(false)
    }
    expect(isLinkPath('joint', 'params.depth')).toBe(true)
    expect(isLinkPath('joint', 'params.haunch_len')).toBe(true)
    expect(isLinkPath('joint', 'params.stub')).toBe(false) // not a number
    expect(isLinkPath('joint', 'params.width_shoulders')).toBe(false)
    expect(isLinkPath('joint', 'dims.l')).toBe(false)
    // with the joint's type, only that type's numeric params
    expect(isLinkPath('joint', 'params.depth', 'mortise_tenon')).toBe(true)
    expect(isLinkPath('joint', 'params.depth', 'butt')).toBe(false)
    expect(isLinkPath('joint', 'params.dia', 'butt')).toBe(true)
  })
})
