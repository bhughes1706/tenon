import { describe, it, expect } from 'vitest'
import type { Board, Joint, Model } from '../../index.js'
import { machiningNotes, shoulderNote } from '../notes.js'

const board = (over: Partial<Board> & { id: string }): Board =>
  ({
    name: over.id,
    kind: 'board',
    dims: { l: 24, w: 3, t: 0.75 },
    species: 'spc_red_oak',
    grain: 'x',
    transform: { pos: [0, 0, 0], rot: [0, 0, 0] },
    qty: 1,
    tags: [],
    locked: false,
    glue_up: null,
    edge_grooves: [],
    ...over,
  }) as Board

const joint = (type: string, a: string, b: string, params: Record<string, unknown> = {}): Joint =>
  ({ id: `jnt_${type}`, type, a, b, enabled: true, params }) as unknown as Joint

const model = (boards: Board[], joints: Joint[] = []): Model => ({ boards, joints } as unknown as Model)

// M&T notes read the joint's real layout (geometry/jointLayout.ts), so the boards must sit
// where the joint is. The 30 × 2 × 1-1/2 stile lies along x at the origin; this rail
// (20 × 3 × 3/4) runs along z through the stile's 1-1/2 thickness, its width along the
// stile's length and its thickness across the stile's width. `engage` = how far it enters.
const throughRail = (id: string, engage = 1.5): Partial<Board> & { id: string } => ({
  id,
  dims: { l: 20, w: 3, t: 0.75 },
  transform: { pos: [0, 0, 10.75 - engage], rot: [90, 0, 90] }, // rail z from 3/4 − engage
})

describe('machiningNotes', () => {
  it('mortise & tenon: through tenon notes on both members', () => {
    const stile = board({ id: 'brd_a', dims: { l: 30, w: 2, t: 1.5 } })
    const rail = board(throughRail('brd_b'))
    const m = model([stile, rail], [joint('mortise_tenon', 'brd_a', 'brd_b')])
    const notes = machiningNotes(m)
    // thk = 1/3 × 0.75 = 0.25 (snap 1/16); width = 3 − 3/8 − 3/8 = 2.25; through → len = t_a = 1.5
    expect(notes.get('brd_a')).toEqual(['mortise 1/4 × 2-1/4, through'])
    expect(notes.get('brd_b')).toEqual(['tenon 1/4 × 2-1/4 × 1-1/2', '18-1/2 between shoulders'])
  })

  it('blind M&T uses the depth param for the tenon length', () => {
    const stile = board({ id: 'brd_a', dims: { l: 30, w: 2, t: 1.5 } })
    const rail = board(throughRail('brd_b', 1)) // enters 1 of the stile's 1-1/2
    const m = model([stile, rail], [joint('mortise_tenon', 'brd_a', 'brd_b', { depth: 1 })])
    expect(machiningNotes(m).get('brd_b')).toEqual(['tenon 1/4 × 2-1/4 × 1', '19 between shoulders'])
    expect(machiningNotes(m).get('brd_a')).toEqual(['mortise 1/4 × 2-1/4, 1 deep'])
  })

  it('chunk 12 M&T: haunch (groove-derived depth), wedge, and drawbore notes', () => {
    const stile = board({
      id: 'brd_a',
      dims: { l: 30, w: 2, t: 1.5 },
      edge_grooves: [{ id: 'egv_1', edge: 'top', depth: 0.375, width: 0.25, offset: 0, stopped: false, stop_near: null, stop_far: null }],
    })
    // The rail stands on the stile's grooved top edge (length along y) at its +x end and
    // runs through the stile's 2″ width: y from −1 to 19.
    const rail = board({
      id: 'brd_b',
      dims: { l: 20, w: 3, t: 0.75 },
      transform: { pos: [13.5, 9, 0], rot: [0, 0, 90] },
    })
    const m = model(
      [stile, rail],
      [joint('mortise_tenon', 'brd_a', 'brd_b', { haunch: 'square', haunch_len: 0.75, wedged: true, drawbore: true })],
    )
    const notes = machiningNotes(m)
    // usable width = (3 − 3/8) − 3/4 haunch = 1.875; haunch depth = the stile's groove (3/8).
    // Through the stile's edge, the tenon is as long as the stile is wide (2).
    expect(notes.get('brd_a')).toEqual([
      'groove 1/4 × 3/8, top',
      'mortise 1/4 × 1-7/8, through',
      'flare mortise exit 1/8 per side for wedges',
      'drill 3/8 drawbore',
    ])
    expect(notes.get('brd_b')).toEqual([
      'tenon 1/4 × 1-7/8 × 2',
      'square haunch 3/4 × 3/8',
      'saw 2 wedge kerfs, stop 1/2 from shoulder',
      'drill 3/8 drawbore, offset 1/16 toward shoulder',
      '18 between shoulders',
    ])
  })

  it('chunk 12 M&T: twin splits the usable width into thirds and doubles the notes', () => {
    const stile = board({ id: 'brd_a', dims: { l: 30, w: 2, t: 1.5 } })
    const rail = board(throughRail('brd_b'))
    const m = model([stile, rail], [joint('mortise_tenon', 'brd_a', 'brd_b', { twin: true })])
    const notes = machiningNotes(m)
    expect(notes.get('brd_a')).toEqual(['mortise 1/4 × 3/4, through ×2'])
    expect(notes.get('brd_b')).toEqual(['tenon 1/4 × 3/4 × 1-1/2 ×2', '18-1/2 between shoulders'])
  })

  it('rabbet and dado note the receiving board (a) with width × depth', () => {
    const side = board({ id: 'brd_a', dims: { l: 30, w: 10, t: 0.75 } })
    const back = board({ id: 'brd_b', dims: { l: 30, w: 10, t: 0.5 } })
    const rab = machiningNotes(model([side, back], [joint('rabbet', 'brd_a', 'brd_b')]))
    expect(rab.get('brd_a')).toEqual(['rabbet 1/2 × 3/8']) // width = t_b = 1/2, depth = t_a/2 = 3/8
    const dado = machiningNotes(model([side, back], [joint('housing', 'brd_a', 'brd_b')]))
    expect(dado.get('brd_a')).toEqual(['dado 1/2 × 1/4']) // width = t_b = 1/2, depth = t_a/3 = 1/4
  })

  it('chunk 16 box joint: notes the finger count × pin width on both members', () => {
    // W = min(4, 6) = 4; t_thin = min(0.5, 0.5) = 0.5 → p = 1/2, n = 7 (§2 fixture).
    const front = board({ id: 'brd_a', dims: { l: 18, w: 4, t: 0.5 } })
    const side = board({ id: 'brd_b', dims: { l: 12, w: 6, t: 0.5 } })
    const notes = machiningNotes(model([front, side], [joint('box_joint', 'brd_a', 'brd_b')]))
    expect(notes.get('brd_a')).toEqual(['box joint 7 fingers × 1/2'])
    expect(notes.get('brd_b')).toEqual(['box joint 7 fingers × 1/2'])
  })

  it('chunk 16 through dovetail: sockets on a, tails on b (count + mean tail width)', () => {
    // W = 12, t_b = 3/4, through → ℓ = t_a = 3/4, 1:8 → N = 5, T̄ = 1-1/2 (§4 case side).
    const pinBoard = board({ id: 'brd_a', dims: { l: 18, w: 12, t: 0.75 } })
    const tailBoard = board({ id: 'brd_b', dims: { l: 18, w: 12, t: 0.75 } })
    const notes = machiningNotes(model([pinBoard, tailBoard], [joint('dovetail', 'brd_a', 'brd_b')]))
    expect(notes.get('brd_a')).toEqual(['dovetail sockets: 5 tails 1:8'])
    expect(notes.get('brd_b')).toEqual(['dovetail tails: 5 @ 1-1/2'])
  })

  it('chunk 16 half-blind dovetail: the socket note carries the lap', () => {
    // t_a = 3/4 → default lap = t_a/4 = 3/16.
    const front = board({ id: 'brd_a', dims: { l: 18, w: 3, t: 0.75 } })
    const side = board({ id: 'brd_b', dims: { l: 18, w: 3, t: 0.5 } })
    const notes = machiningNotes(model([front, side], [joint('dovetail', 'brd_a', 'brd_b', { variant: 'half_blind' })]))
    expect(notes.get('brd_a')?.[0]).toMatch(/^dovetail sockets: \d+ tails 1:8, half-blind lap 3\/16$/)
  })

  it('edge grooves are board-level notes', () => {
    const stile = board({
      id: 'brd_a',
      edge_grooves: [{ id: 'egv_1', edge: 'bottom', depth: 0.375, width: 0.25, offset: 0, stopped: false, stop_near: null, stop_far: null }],
    })
    expect(machiningNotes(model([stile])).get('brd_a')).toEqual(['groove 1/4 × 3/8, bottom'])
  })

  it('dowelled butt joint drills both members; duplicates collapse to ×N', () => {
    const a = board({ id: 'brd_a' })
    const b = board({ id: 'brd_b' })
    const notes = machiningNotes(model([a, b], [joint('butt', 'brd_a', 'brd_b', { fastener: 'dowel', dia: 0.375, count: 4 })]))
    expect(notes.get('brd_a')).toEqual(['drill 3/8 dowel ×4'])
    expect(notes.get('brd_b')).toEqual(['drill 3/8 dowel ×4'])
  })

  it('a plain butt joint adds no machining note', () => {
    const a = board({ id: 'brd_a' })
    const b = board({ id: 'brd_b' })
    expect(machiningNotes(model([a, b], [joint('butt', 'brd_a', 'brd_b')])).size).toBe(0)
  })

  it('a rail tenoned on both ends collapses to a single "×2" note', () => {
    const stile1 = board({ id: 'brd_s1', dims: { l: 30, w: 2, t: 1.5 } })
    // the rail (z from −3/4 to 19-1/4) runs through both stiles' thickness
    const stile2 = board({ id: 'brd_s2', dims: { l: 30, w: 2, t: 1.5 }, transform: { pos: [0, 0, 18.5], rot: [0, 0, 0] } })
    const rail = board(throughRail('brd_r'))
    const m = model(
      [stile1, stile2, rail],
      [joint('mortise_tenon', 'brd_s1', 'brd_r'), joint('mortise_tenon', 'brd_s2', 'brd_r')],
    )
    expect(machiningNotes(m).get('brd_r')).toEqual(['tenon 1/4 × 2-1/4 × 1-1/2 ×2', '17 between shoulders'])
  })

  it('edge profiles (§3.5): one note per profile type', () => {
    const mk = (profile: Record<string, unknown>) =>
      machiningNotes(model([board({ id: 'brd_a', edge_profiles: [{ id: 'epf_1', edge: 'top', face: 'front', bit_id: null, ...profile }] } as never)])).get('brd_a')
    expect(mk({ profile: 'roundover', radius: 0.25 })).toEqual(['roundover 1/4R'])
    expect(mk({ profile: 'cove', radius: 0.5 })).toEqual(['cove 1/2R'])
    expect(mk({ profile: 'ogee', radius: 0.25 })).toEqual(['ogee 1/4R'])
    expect(mk({ profile: 'chamfer', width: 0.375 })).toEqual(['chamfer 3/8 (45°)'])
    expect(mk({ profile: 'rabbet', width: 0.375, depth: 0.1875 })).toEqual(['rabbet 3/8 × 3/16'])
    // compound uses the bit's label when present
    expect(mk({ profile: 'compound', label: 'Classical', start: [0.4, 0], segments: [{ kind: 'line', to: [0, 0.4] }] }))
      .toEqual(['Classical'])
  })

  it('the same bit run on two arrises collapses to "×2"', () => {
    const b = board({
      id: 'brd_a',
      edge_profiles: [
        { id: 'epf_1', edge: 'top', face: 'front', bit_id: null, profile: 'roundover', radius: 0.25 },
        { id: 'epf_2', edge: 'bottom', face: 'front', bit_id: null, profile: 'roundover', radius: 0.25 },
      ],
    } as never)
    expect(machiningNotes(model([b])).get('brd_a')).toEqual(['roundover 1/4R ×2'])
  })

  it('rails say their length between shoulders', () => {
    // Two 5″ stiles standing on y (inside edges at x = 5 and x = 37) and a 38″ rail from
    // x = 2 to 40: 3″ tenons at both ends → 38 − 3 − 3 = 32 between shoulders.
    const left = board({ id: 'brd_l', dims: { l: 30, w: 5, t: 1.75 }, transform: { pos: [2.5, 15, 0], rot: [0, 0, 90] } })
    const right = board({ id: 'brd_r', dims: { l: 30, w: 5, t: 1.75 }, transform: { pos: [39.5, 15, 0], rot: [0, 0, 90] } })
    const rail = board({ id: 'brd_rail', dims: { l: 38, w: 5, t: 1.75 }, transform: { pos: [21, 27.5, 0], rot: [0, 0, 0] } })
    const m = model(
      [left, right, rail],
      [joint('mortise_tenon', 'brd_l', 'brd_rail'), joint('mortise_tenon', 'brd_r', 'brd_rail')],
    )
    expect(machiningNotes(m).get('brd_rail')).toContain('32 between shoulders')
  })

  // Long-and-short shoulders (rabbet-first glass): the shoulder on the stepped face sits `step`
  // further into each stile, so the rail is that much longer between shoulders on that face.
  describe('a rail with long-and-short shoulders', () => {
    const stepped = (params: Record<string, unknown>): Model => {
      const left = board({ id: 'brd_l', dims: { l: 30, w: 5, t: 1.75 }, transform: { pos: [2.5, 15, 0], rot: [0, 0, 90] } })
      const right = board({ id: 'brd_r', dims: { l: 30, w: 5, t: 1.75 }, transform: { pos: [39.5, 15, 0], rot: [0, 0, 90] } })
      const rail = board({ id: 'brd_rail', dims: { l: 38, w: 5, t: 1.75 }, transform: { pos: [21, 27.5, 0], rot: [0, 0, 0] } })
      return model(
        [left, right, rail],
        [joint('mortise_tenon', 'brd_l', 'brd_rail', params), { ...joint('mortise_tenon', 'brd_r', 'brd_rail', params), id: 'jnt_right' } as Joint],
      )
    }
    const shoulders = (m: Model) => machiningNotes(m).get('brd_rail')!.filter((n) => n.includes('shoulders'))

    it('gives the length on the back too: 3″ tenons, a 1/2″ step at each end → 32 and 33', () => {
      expect(shoulders(stepped({ step: 0.5 }))).toEqual(['32 between shoulders, 33 on the back'])
    })

    it('a step on the front face makes the front the long one', () => {
      expect(shoulders(stepped({ step: 0.5, step_face: 'front' }))).toEqual(['33 between shoulders, 32 on the back'])
    })

    it('a step at one end only adds that end’s step', () => {
      const m = stepped({ step: 0.5 })
      const joints = m.joints.map((j) => (j.id === 'jnt_right' ? ({ ...j, params: { ...j.params, step: 0 } } as Joint) : j))
      expect(shoulders({ ...m, joints })).toEqual(['32 between shoulders, 32-1/2 on the back'])
    })

    it('square shoulders, and a step of 0, say only the one length', () => {
      expect(shoulders(stepped({}))).toEqual(['32 between shoulders'])
      expect(shoulders(stepped({ step: 0 }))).toEqual(['32 between shoulders'])
    })
  })

  it('double tenons with a haunch note the groove-deep stub between them', () => {
    // The pocket door's 10″ bottom rail (grooved on its top edge) 3″ into the left stile.
    const groove = (edge: 'top' | 'bottom') =>
      ({ id: `egv_${edge}`, edge, depth: 0.5, width: 0.5, offset: 0, stopped: false, stop_near: null, stop_far: null })
    const stile = board({
      id: 'brd_l', dims: { l: 30, w: 5, t: 1.75 },
      transform: { pos: [2.5, 15, 0], rot: [0, 0, 90] }, edge_grooves: [groove('bottom')],
    })
    const rail = board({
      id: 'brd_bot', dims: { l: 32, w: 10, t: 1.75 },
      transform: { pos: [18, 5, 0], rot: [0, 0, 0] }, edge_grooves: [groove('top')],
    })
    const m = model([stile, rail], [joint('mortise_tenon', 'brd_l', 'brd_bot', { haunch: 'square', twin: true, thickness: 0.5, depth: 3 })])
    const notes = machiningNotes(m)
    expect(notes.get('brd_l')).toEqual(['groove 1/2 × 1/2, bottom', 'mortise 1/2 × 2-3/8, 3 deep ×2'])
    expect(notes.get('brd_bot')).toEqual([
      'groove 1/2 × 1/2, top',
      'tenon 1/2 × 2-3/8 × 3 ×2',
      'square haunch 2-3/8 × 1/2',
      'stub 2-3/8 × 1/2 between the tenons',
      '29 between shoulders',
    ])
  })

  it('a rotated assembly notes the same sizes as an unrotated one', () => {
    // A 30 × 2 × 1-1/2 stile and a 20 × 3 × 3/4 rail standing on its top edge, entering it
    // by 1 (blind), turned `deg` about world Z as one piece.
    const notesAt = (deg: number) => {
      const th = (deg * Math.PI) / 180
      const stile = board({ id: 'brd_a', dims: { l: 30, w: 2, t: 1.5 }, transform: { pos: [0, 0, 0], rot: [0, 0, deg] } })
      const rail = board({
        id: 'brd_b',
        dims: { l: 20, w: 3, t: 0.75 },
        transform: { pos: [-10 * Math.sin(th), 10 * Math.cos(th), 0], rot: [0, 0, 90 + deg] },
      })
      const n = machiningNotes(model([stile, rail], [joint('mortise_tenon', 'brd_a', 'brd_b', { depth: 1 })]))
      return { a: n.get('brd_a'), b: n.get('brd_b') }
    }
    const flat = notesAt(0)
    expect(flat.a).toEqual(['mortise 1/4 × 2-1/4, 1 deep'])
    expect(flat.b).toEqual(['tenon 1/4 × 2-1/4 × 1', '19 between shoulders'])
    expect(notesAt(30)).toEqual(flat)
  })

  it('ignores disabled joints and missing board refs', () => {
    const a = board({ id: 'brd_a', dims: { l: 30, w: 2, t: 1.5 } })
    const b = board({ id: 'brd_b', dims: { l: 20, w: 3, t: 0.75 } })
    const disabled = { ...joint('mortise_tenon', 'brd_a', 'brd_b'), enabled: false } as Joint
    expect(machiningNotes(model([a, b], [disabled])).size).toBe(0)
    expect(machiningNotes(model([a, b], [joint('rabbet', 'brd_a', 'brd_MISSING')])).size).toBe(0)
  })
})

// R66 minor 6: front and back are compared to a hair, not exactly: a span worked out two ways can
// differ in its last binary digit, and that is one length, not a front and a back.
describe('shoulderNote', () => {
  const f = (n: number) => String(n)
  it('one length when front and back differ only in float noise', () => {
    expect(shoulderNote({ front: 32, back: 32 + 1e-12 }, f)).toBe('32 between shoulders')
    expect(shoulderNote({ front: 0.1 + 0.2, back: 0.3 }, f)).toBe('0.30000000000000004 between shoulders')
  })
  it('two lengths when they really differ', () => {
    expect(shoulderNote({ front: 10.5, back: 10.75 }, f)).toBe('10.5 between shoulders, 10.75 on the back')
  })
})
