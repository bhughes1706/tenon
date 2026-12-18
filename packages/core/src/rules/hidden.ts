// The hidden length a joint adds at one end of a span (spec §5.2). Boards are modelled at full
// size and overlap their mates by the engagement, so a rail that spans between two stiles is
// the clear distance plus what each end's joint hides inside the stile:
//   - a span across the board's width or thickness: 0 (a joint goes in along its length);
//   - no joint, a butt joint, a loose tenon, or the span board being the mortised one: 0;
//   - a stub tenon: the depth of the anchor's groove facing the span board;
//   - a through tenon: the anchor's whole extent along the span;
//   - a blind tenon: its depth, which must stay inside the anchor;
//   - a housing: its depth, else a third of the anchor's thickness;
//   - a rabbet: the span board let into the rabbeted one runs the rabbet's depth (else half the
//     rabbeted board's thickness); the rabbeted one spanning to its mate runs the rabbet's width
//     (else the mate's thickness);
//   - a dovetail: the tail board runs the pin board's extent along the span, less the lap on a
//     half-blind one (else a quarter of the pin board's thickness), which must leave the tails some
//     length; the pin board runs the tail board's extent;
//   - a box joint: the mate's extent along the span, either way.

import type { Model } from '../model.js'
import type { Board } from '../board.js'
import type { Joint } from '../joint.js'
import { alignedExtent, localAxisAlong } from '../geometry/aabb.js'
import { grooveFacing } from '../geometry/jointLayout.js'
import { fmtInches } from '../cutlist/format.js'
import type { NamedNumber } from './schema.js'
import { linkedNumber } from './links.js'
import { scopeOfBoard, scopeOfJoint } from './scope.js'
import type { RuleError } from './evaluate.js'

const TENON_TOL = 1 / 64 // in — a blind tenon this close to the far face is a through tenon

type Axis = 0 | 1 | 2

// What the evaluator needs for its explain: the joint at that end (null when there is none)
// and the named number the hidden length follows, if any.
export type Engagement = { value: number; joint: string | null; number: NamedNumber | null }

export function spanEndEngagement(model: Model, spanBoard: Board, anchorBoard: Board): number | RuleError {
  const e = engagementAt(model, spanBoard, anchorBoard, spanAxis(spanBoard, anchorBoard))
  return 'code' in e ? e : e.value
}

// The hidden length at the end of `span` that meets `anchor`, along world axis `axis`. A tenon
// or a housing goes into its mate end first, along the span board's length, so only a span
// along its length hides anything: one across its width or thickness ("flush with the stile")
// is the clear distance, and the joint is not this axis's business.
export function engagementAt(model: Model, span: Board, anchor: Board, axis: Axis): Engagement | RuleError {
  if (localAxisAlong(span, axis) !== 0) return { value: 0, joint: null, number: null }
  const joints = model.joints.filter(
    (j) => j.enabled !== false && ((j.a === span.id && j.b === anchor.id) || (j.a === anchor.id && j.b === span.id)),
  )
  if (joints.length === 0) return { value: 0, joint: null, number: null }
  if (joints.length > 1) {
    return {
      code: 'RULE_SPAN_JOINT_UNSUPPORTED',
      joints: joints.map((j) => j.id),
      boards: [span.id, anchor.id],
      msg:
        `${span.name} and ${anchor.name} have ${joints.length} joints between them ` +
        `(${joints.map((j) => typeName(j)).join(', ')}), so the length hidden at that end is unclear. ` +
        `Remove all but one of them.`,
    }
  }
  const j = joints[0]
  const none: Engagement = { value: 0, joint: j.id, number: null }
  const where = { joints: [j.id], boards: [span.id, anchor.id] }

  if (j.type === 'butt') return none

  if (j.type === 'mortise_tenon') {
    if (j.a === span.id) return none // the anchor's tenon enters the span board
    const p = j.params
    const extent = alignedExtent(anchor, axis)
    const through = extent.max - extent.min
    if (p.loose) {
      if (typeof p.depth === 'number' && p.depth >= through - TENON_TOL) {
        return {
          code: 'RULE_TENON_TOO_LONG',
          ...where,
          msg:
            `A ${fmtInches(p.depth)} loose tenon would come out the far side of the ${fmtInches(through)} ` +
            `${anchor.name} at the ${span.name}. Make the loose tenon shorter than ${fmtInches(through)}.`,
        }
      }
      return none // the rail stops at the stile
    }
    if (p.stub) {
      const g = grooveFacing(anchor, span)
      if (!g) {
        return {
          code: 'RULE_STUB_NO_GROOVE',
          ...where,
          msg:
            `The stub tenon on the ${span.name} fits a groove in the ${anchor.name}, but ${anchor.name} ` +
            `has no groove facing ${span.name}. Add a groove on that edge of ${anchor.name}, or use a full tenon.`,
        }
      }
      const i = anchor.edge_grooves.indexOf(g)
      return { value: g.depth, joint: j.id, number: linkedNumber(model, anchor.links, `edge_grooves.${i}.depth`, scopeOfBoard(model, anchor.id)) ?? null }
    }
    if (p.through === true) {
      const dim = (['l', 'w', 't'] as const)[localAxisAlong(anchor, axis)]
      return { value: through, joint: j.id, number: linkedNumber(model, anchor.links, `dims.${dim}`, scopeOfBoard(model, anchor.id)) ?? null }
    }
    if (typeof p.depth !== 'number') {
      return {
        code: 'RULE_TENON_DEPTH_MISSING',
        ...where,
        msg:
          `Set a tenon length on the joint between ${span.name} and ${anchor.name}, ` +
          `or make it a stub or a through tenon.`,
      }
    }
    if (p.depth >= through - TENON_TOL) {
      return {
        code: 'RULE_TENON_TOO_LONG',
        ...where,
        msg:
          `A ${fmtInches(p.depth)} tenon on the ${span.name} would come out the far side of the ` +
          `${fmtInches(through)} ${anchor.name}. Make the tenon shorter than ${fmtInches(through)}, ` +
          `or make it a through tenon.`,
      }
    }
    return { value: p.depth, joint: j.id, number: linkedNumber(model, j.links, 'params.depth', scopeOfJoint(model, j)) ?? null }
  }

  if (j.type === 'housing') {
    if (j.a === span.id) return none
    if (typeof j.params.depth === 'number') {
      return { value: j.params.depth, joint: j.id, number: linkedNumber(model, j.links, 'params.depth', scopeOfJoint(model, j)) ?? null }
    }
    return { value: anchor.dims.t / 3, joint: j.id, number: null }
  }

  if (j.type === 'rabbet') {
    const scope = scopeOfJoint(model, j)
    if (j.b === span.id) {
      // the span board sits in the anchor's rabbet, as deep as the rabbet is
      if (typeof j.params.depth === 'number') {
        return { value: j.params.depth, joint: j.id, number: linkedNumber(model, j.links, 'params.depth', scope) ?? null }
      }
      return { value: anchor.dims.t / 2, joint: j.id, number: null }
    }
    // the span board is the rabbeted one: the anchor sits in a rabbet as wide as it is thick
    if (typeof j.params.width === 'number') {
      return { value: j.params.width, joint: j.id, number: linkedNumber(model, j.links, 'params.width', scope) ?? null }
    }
    return { value: anchor.dims.t, joint: j.id, number: null }
  }

  if (j.type === 'dovetail') {
    const extent = alignedExtent(anchor, axis)
    const through = extent.max - extent.min
    // a pin board (`a`) spanning to the tail boards, or a through tail board: the whole extent
    if (j.a === span.id || j.params.variant !== 'half_blind') return { value: through, joint: j.id, number: null }
    // half-blind: the tails stop a lap short of the pin board's far face; a lap as thick as the pin
    // board leaves them nothing
    const lap = typeof j.params.lap === 'number' ? j.params.lap : anchor.dims.t / 4
    if (through - lap <= 1e-9) {
      return {
        code: 'RULE_LAP_TOO_DEEP',
        ...where,
        msg:
          `The half-blind dovetails of ${span.name} into ${anchor.name} have no tails: a ${fmtInches(lap)} lap in the ` +
          `${fmtInches(through)} ${anchor.name} leaves nothing for them. Make the lap less than ${fmtInches(through)}.`,
      }
    }
    return {
      value: through - lap,
      joint: j.id,
      number: linkedNumber(model, j.links, 'params.lap', scopeOfJoint(model, j)) ?? null,
    }
  }

  if (j.type === 'box_joint') {
    const extent = alignedExtent(anchor, axis)
    return { value: extent.max - extent.min, joint: j.id, number: null }
  }

  return {
    code: 'RULE_SPAN_JOINT_UNSUPPORTED',
    ...where,
    msg:
      `The ${typeName(j)} joint between ${span.name} and ${anchor.name} doesn't set a hidden length. ` +
      `Use a mortise and tenon, a housing, a rabbet, a dovetail, a box joint or a butt joint there, or set ${span.name}'s length yourself.`,
  }
}

const typeName = (j: Joint): string => j.type.replace(/_/g, ' ')

// The world axis the span board runs along to reach `anchor`: the axis of its `span` rule
// that names the anchor, else the axis its length lies along. A `divide` is not a span (it places
// a board with its own size), so it hides nothing and is never looked at here.
function spanAxis(span: Board, anchor: Board): Axis {
  const p = span.place
  if (p?.kind === 'axes') {
    const axes = [p.x, p.y, p.z]
    for (let i = 0; i < 3; i++) {
      const r = axes[i]
      if (r.rule === 'span' && (r.from.of === anchor.id || r.to.of === anchor.id)) return i as Axis
    }
  }
  for (let i = 0; i < 3; i++) if (localAxisAlong(span, i as Axis) === 0) return i as Axis
  return 0
}
