// §7.6 — machining notes. For each board, the aggregated joinery operations it requires
// ("tenon 3/8 × 3 × 1-1/4", "dado 3/4 × 1/4", "drill 3/8 dowel ×4", "groove 1/4 × 3/8, bottom").
//
// No Manifold: this module stays on the WASM-free base entry so the server's cut-list route
// (§6 invariant: server bundle has 0 manifold refs) can produce notes too. Mortise and tenon
// notes read the joint's real layout from geometry/jointLayout.ts — the same pure box
// geometry the carve uses — so they are carve-exact. The other joints' formulas are DERIVED
// FROM JOINT PARAMS + BOARD DIMS only and mirror the JointFn defaults in src/eval/joints/*;
// a few values the carve derives from the world overlap (fastener count) are approximated
// from board dims here — shop-accurate, not carve-exact. If a JointFn default changes,
// update the matching branch below.

import type { Model } from '../model.js'
import type { Board, EdgeProfile } from '../board.js'
import type { Joint } from '../joint.js'
import { fmtFraction } from './format.js'
import { jointLayout, grooveFacing } from '../geometry/jointLayout.js'
import { profileExtents } from '../geometry/edgeProfiles.js'
// The box/dovetail spacing solvers are PURE (numbers in / layout out, no WASM, no Board) —
// so notes.ts can reuse them and stay on the WASM-free base entry instead of duplicating
// the count/width math. They're already reached from that entry via geometry/preconditions.
// (Other joints' dims here are still hand-duplicated defaults, per the header note above.)
import { boxSpacing, dovetailSpacing } from '../eval/joints/spacing.js'
import { grooveSeat, openingDetails } from '../rules/openings.js'
import { boxesOf } from '../rules/blockBoxes.js'
import { findNumber, scopeOfOpening } from '../rules/scope.js'
import { sectionPlaces } from '../rules/blocks/frame.js'

// role on a Joint: a = receives (mortised/dadoed/rabbeted), b = inserts (tenoned/housed).
type Push = (boardId: string, note: string) => void

// A tenoned board's loose-tenon mortises by size, gathered across its joints (its shoulder-to-shoulder
// lengths are shoulderSpans').
interface TenonEnds {
  loose: Map<string, number>
}
type EndsOf = (boardId: string) => TenonEnds

// How long a tenoned board (a rail, a mullion) is between its shoulders, on each face: the board's
// length less the tenon depth at each end, and, with long-and-short shoulders (rabbet-first glass), more
// by how far each shoulder steps further in on the face named by the joint's `step_face` (default the
// back). Square shoulders give the same length on both faces. One entry for every board a mortise-and-
// tenon joint tenons into a part; a loose tenon takes no depth and no step. These are the numbers of
// the "N between shoulders" note, and what a screen that says it in its own units reads.
export interface ShoulderSpan {
  front: number
  back: number
}

export function shoulderSpans(model: Model): Map<string, ShoulderSpan> {
  const byId = new Map(model.boards.map((b) => [b.id, b]))
  const sums = new Map<string, { depth: number; front: number; back: number }>()
  for (const joint of model.joints) {
    if (joint.enabled === false || joint.type !== 'mortise_tenon') continue
    const a = byId.get(joint.a)
    const b = byId.get(joint.b)
    if (!a || !b) continue
    const lay = jointLayout(a, b, joint.params)
    if (!lay) continue
    let e = sums.get(b.id)
    if (!e) sums.set(b.id, (e = { depth: 0, front: 0, back: 0 }))
    if (lay.loose) continue
    e.depth += lay.depth
    e[joint.params.step_face === 'front' ? 'front' : 'back'] += lay.step
  }
  const out = new Map<string, ShoulderSpan>()
  for (const [id, e] of sums) {
    const between = byId.get(id)!.dims.l - e.depth
    out.set(id, { front: between + e.front, back: between + e.back })
  }
  return out
}

// The words for a board's span between shoulders, its numbers said by `f` (the cut list says them in
// fractions of an inch; a screen has its own): "N between shoulders", or, when the faces differ,
// "F between shoulders, B on the back", the front's first. Faces within SAME_SPAN of each other are
// the same length: a span worked out two ways can differ in its last binary digit.
const SAME_SPAN = 1e-9
export function shoulderNote(span: ShoulderSpan, f: (n: number) => string): string {
  return Math.abs(span.front - span.back) < SAME_SPAN
    ? `${f(span.front)} between shoulders`
    : `${f(span.front)} between shoulders, ${f(span.back)} on the back`
}

export function machiningNotes(model: Model, precision = 16): Map<string, string[]> {
  const byId = new Map(model.boards.map((b) => [b.id, b]))
  const raw = new Map<string, string[]>()
  const push: Push = (boardId, note) => {
    const arr = raw.get(boardId)
    if (arr) arr.push(note)
    else raw.set(boardId, [note])
  }
  const f = (n: number) => fmtFraction(n, precision)

  // Board-level edge grooves (§3.4) — not a joint, but real machining.
  for (const board of model.boards) {
    for (const g of board.edge_grooves) {
      push(board.id, `groove ${f(g.width)} × ${f(g.depth)}, ${g.edge}`)
    }
    // Board-level edge profiles (§3.5, router mode). Arris-independent so the same bit
    // run on two arrises collapses to "note ×2"; the geometry is stored on the board,
    // not looked up from the bit store.
    for (const p of board.edge_profiles ?? []) {
      push(board.id, edgeProfileNote(p, f))
    }
  }

  const ends = new Map<string, TenonEnds>()
  const endsOf: EndsOf = (boardId) => {
    let e = ends.get(boardId)
    if (!e) ends.set(boardId, (e = { loose: new Map() }))
    return e
  }
  for (const joint of model.joints) {
    if (joint.enabled === false) continue
    const a = byId.get(joint.a)
    const b = byId.get(joint.b)
    if (!a || !b) continue
    jointNote(joint, a, b, push, f, endsOf)
  }
  const spans = shoulderSpans(model)
  for (const [id, e] of ends) {
    for (const [size, n] of e.loose) push(id, `mortise ${n > 1 ? 'each end' : 'one end'} ${size}`)
    const span = spans.get(id)
    if (span) push(id, shoulderNote(span, f))
  }

  glassNotes(model, push, f)

  // A shape Tenon can't draw yet (an arch, a curve) is a reminder for the shop, last on the row.
  for (const board of model.boards) {
    const shape = board.shape_note?.trim()
    if (shape) push(board.id, `Shaped later: ${shape}`)
  }

  // Collapse duplicate notes on a board into "note ×N" (e.g. a rail tenoned on both ends).
  const out = new Map<string, string[]>()
  for (const [id, arr] of raw) out.set(id, dedupeCounts(arr))
  return out
}

function jointNote(joint: Joint, a: Board, b: Board, push: Push, f: (n: number) => string, endsOf: EndsOf): void {
  switch (joint.type) {
    case 'butt': {
      const p = joint.params
      if (p.fastener == null || p.fastener === 'none') return
      const count = p.count ?? 2 // §5.1 auto: 1 per 3" of joint width, min 2 — overlap-free fallback
      const note =
        p.fastener === 'dowel'
          ? `drill ${f(p.dia)} dowel ×${count}`
          : `${FASTENER_LABEL[p.fastener]} ×${count}`
      push(a.id, note) // both members are drilled/fastened
      push(b.id, note)
      return
    }
    case 'rabbet': {
      const depth = joint.params.depth ?? a.dims.t / 2
      const width = joint.params.width ?? b.dims.t
      push(a.id, `rabbet ${f(width)} × ${f(depth)}`)
      return
    }
    case 'housing': {
      const depth = joint.params.depth ?? a.dims.t / 3
      const width = b.dims.t // dado as wide as the shelf's thickness
      push(a.id, `${joint.params.stopped ? 'stopped dado' : 'dado'} ${f(width)} × ${f(depth)}`)
      return
    }
    case 'half_lap': {
      push(a.id, 'half-lap')
      push(b.id, 'half-lap')
      return
    }
    case 'bridle': {
      push(a.id, 'bridle slot')
      push(b.id, 'bridle tenon')
      return
    }
    case 'mortise_tenon': {
      const p = joint.params
      const lay = jointLayout(a, b, p)
      if (!lay) return
      const thk = f(lay.tenonThk)
      const width = (band: [number, number]) => f(band[1] - band[0])
      const ends = endsOf(b.id)
      if (lay.loose) {
        // Both boards are mortised; the loose tenon is its own cut-list row (cutlist.ts).
        const w = width(lay.tenonBands[0])
        push(a.id, `mortise ${thk} × ${w}, ${f(lay.depth)} deep`)
        const size = `${f(lay.depth)} deep for a loose tenon ${w} wide, ${thk} thick`
        ends.loose.set(size, (ends.loose.get(size) ?? 0) + 1)
        return
      }
      for (const band of lay.tenonBands) {
        push(a.id, `mortise ${thk} × ${width(band)}, ${lay.through ? 'through' : `${f(lay.depth)} deep`}`)
        push(b.id, `${lay.stub ? 'stub tenon' : 'tenon'} ${thk} × ${width(band)} × ${f(lay.depth)}`)
      }
      if (lay.haunchBand) {
        // §3.4 live derivation: the haunch is as deep as a's groove on the edge b enters.
        const depth = p.haunch_depth ?? grooveFacing(a, b)?.depth ?? a.dims.t / 3
        push(b.id, `${p.haunch} haunch ${width(lay.haunchBand)} × ${f(depth)}`)
        // Double tenons with a haunch keep their middle third as a stub just as deep.
        if (lay.gapBand) push(b.id, `stub ${width(lay.gapBand)} × ${f(depth)} between the tenons`)
      }
      const copies = lay.tenonBands.length
      if (p.wedged && lay.through) {
        const kerfs = p.wedge_kerfs ?? 2
        push(a.id, `flare mortise exit 1/8 per side for wedges`)
        push(b.id, `saw ${kerfs * copies} wedge kerfs, stop 1/2 from shoulder`)
      }
      if (p.drawbore) {
        const dia = p.pin_dia ?? 3 / 8
        const off = p.drawbore_offset ?? 1 / 16
        for (let i = 0; i < copies; i++) {
          push(a.id, `drill ${f(dia)} drawbore`)
          push(b.id, `drill ${f(dia)} drawbore, offset ${f(off)} toward shoulder`)
        }
      }
      return
    }
    case 'box_joint': {
      // W / t_thin approximated from board dims (shop-accurate, not carve-exact — the carve
      // uses the actual overlap R); the finger count + pin width come from the §2 solver.
      const W = Math.min(a.dims.w, b.dims.w)
      const tThin = Math.min(a.dims.t, b.dims.t)
      const pinWidth = typeof joint.params.pin_width === 'number' ? joint.params.pin_width : undefined
      const lay = boxSpacing(W, tThin, { pinWidth })
      const note = `box joint ${lay.n} fingers × ${f(lay.p)}`
      push(a.id, note)
      push(b.id, note)
      return
    }
    case 'dovetail': {
      const p = joint.params
      const slope = typeof p.slope === 'string' ? p.slope : '1:8'
      const variant = p.variant === 'half_blind' ? 'half_blind' : 'through'
      const W = Math.min(a.dims.w, b.dims.w)
      // Dims-only depth: through runs the full t_a; half-blind stops at the lap wall.
      const lapEff = variant === 'half_blind' ? (typeof p.lap === 'number' ? p.lap : a.dims.t / 4) : 0
      const ell = Math.max(0, a.dims.t - lapEff)
      const pins = p.pins === 'auto' || typeof p.pins === 'number' ? p.pins : 'auto'
      const halfPinWidth = typeof p.half_pin_width === 'number' ? p.half_pin_width : undefined
      const lay = dovetailSpacing({ W, tB: b.dims.t, ell, slope, pins, halfPinWidth })
      const lapNote = variant === 'half_blind' ? `, half-blind lap ${f(lapEff)}` : ''
      push(a.id, `dovetail sockets: ${lay.tails} tails ${slope}${lapNote}`)
      push(b.id, `dovetail tails: ${lay.tails} @ ${f(lay.meanTail)}`)
      return
    }
    case 'miter':
      push(a.id, 'miter')
      push(b.id, 'miter')
      return
  }
}

// A door's glass (door design §5.5): the rabbet round a glass opening, on each part bounding it,
// in the words of the way it is cut; the stops' mitres; and a pane narrower than the groove it
// sits in, bedded in silicone. The rabbet's sizes are its numbers' values.
const SILICONE_PLAY = 1 / 16

// The rabbet round a glass opening, as it is cut in one of the parts around it: the way (`after`:
// routed after glue-up; `first`: before it), how deep into the part's edge, and how wide through its
// thickness, the values of the numbers the opening's rabbet reads.
export interface GlassRabbet {
  way: 'after' | 'first'
  depth: number
  width: number
}

// The glass rabbets on each board, one per opening the board bounds, in the model's order. The
// rabbet's numbers are read in the scope of the block whose fill names the opening (rules/scope.ts).
export function glassRabbets(model: Model): Map<string, GlassRabbet[]> {
  const out = new Map<string, GlassRabbet[]>()
  const boxOf = boxesOf(model)
  for (const opening of model.openings ?? []) {
    if (opening.kind !== 'rect' || !opening.rabbet) continue
    const scope = scopeOfOpening(model, opening.id)
    const value = (name: string): number => findNumber(model, scope, name)?.value ?? NaN
    const depth = value(opening.rabbet.depth)
    const width = value(opening.rabbet.width)
    if (!Number.isFinite(depth) || !Number.isFinite(width)) continue
    const rabbet: GlassRabbet = { way: opening.rabbet.way, depth, width }
    for (const detail of openingDetails(model, opening, boxOf).openings) {
      for (const { board } of detail.around) out.set(board.id, [...(out.get(board.id) ?? []), rabbet])
    }
  }
  return out
}

// The words for a glass rabbet, its numbers said by `f` (see shoulderNote).
export function glassRabbetNote(r: GlassRabbet, f: (n: number) => string): string {
  return r.way === 'after'
    ? `Rabbet ${f(r.depth)} × ${f(r.width)} on the back, routed after glue-up inside the glass opening; square the corners by hand.`
    : `Rabbet ${f(r.depth)} × ${f(r.width)} on the back before glue-up; long-and-short shoulders.`
}

function glassNotes(model: Model, push: Push, f: (n: number) => string): void {
  const byId = new Map(model.boards.map((b) => [b.id, b]))
  const boxOf = boxesOf(model)
  for (const [id, rabbets] of glassRabbets(model)) for (const r of rabbets) push(id, glassRabbetNote(r, f))
  for (const block of model.blocks ?? []) {
    if (block.type !== 'frame') continue
    for (const { section } of sectionPlaces(block)) {
      const fill = section.fill
      if (fill?.kind !== 'glass') continue
      for (const id of fill.stops) push(id, 'Mitre the corners to fit.')
      if (fill.held !== 'in_groove') continue
      const pane = byId.get(fill.board)
      const opening = (model.openings ?? []).find((o) => o.id === fill.opening)
      const detail = opening && openingDetails(model, opening, boxOf).openings[0]
      const seat = detail && grooveSeat(detail)
      if (pane && seat && seat.groove.width > pane.dims.t + SILICONE_PLAY + 1e-9) {
        push(pane.id, 'The groove is wider than the glass: bed it in glazing silicone.')
      }
    }
  }
}

// §3.5 router-bit machining note — one line per profile, arris-independent (see caller).
function edgeProfileNote(p: EdgeProfile, f: (n: number) => string): string {
  switch (p.profile) {
    case 'roundover':
      return `roundover ${f(p.radius)}R`
    case 'cove':
      return `cove ${f(p.radius)}R`
    case 'ogee':
      return `ogee ${f(p.radius)}R`
    case 'chamfer':
      return `chamfer ${f(p.width)} (45°)`
    case 'rabbet':
      return `rabbet ${f(p.width)} × ${f(p.depth)}`
    case 'compound': {
      // No closed-form dims — prefer the bit's human label; fall back to the swept extents.
      if (p.label) return p.label
      const { reach, depth } = profileExtents(p)
      return `molding ${f(reach)} × ${f(depth)}`
    }
  }
}

const FASTENER_LABEL: Record<'screw' | 'domino' | 'pocket_screw', string> = {
  screw: 'screw',
  domino: 'Domino',
  pocket_screw: 'pocket screw',
}

function dedupeCounts(notes: string[]): string[] {
  const counts = new Map<string, number>()
  for (const n of notes) counts.set(n, (counts.get(n) ?? 0) + 1)
  return [...counts.entries()].map(([n, c]) => (c > 1 ? `${n} ×${c}` : n))
}
