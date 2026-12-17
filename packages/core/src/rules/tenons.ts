// Two blind tenons that would meet inside one part (door layouts design §5.4). A mullion in a
// middle rail goes in from each edge, and a rail only so wide holds two tenons only so long: the
// mortises would run into each other, and the wood between them is gone. The evaluator refuses
// it, in shop words, so a layout edit can't make it and a hand edit is told.
//
// Only tenons that go in along the same axis are checked: from opposite faces of the part, or side
// by side from the same face, the two cases §5.4 names (R63). Tenons at right angles, a table leg's
// two aprons, cross inside the part as a matter of course; the shop mitres their tips, and that is
// for a later build to check (the build before this one had no check at all).
//
// Each mortise's box comes from jointLayout (geometry/jointLayout.ts), so this reads the same
// pockets the carve cuts. Two from different joints in one part conflict when their boxes
// overlap, or stand less than WALL apart: tenons that only touch meet, in the shop, and no one
// leaves a hair of wood between two mortises. The two mortises of one twin tenon are one joint's
// and never count against each other. Through tenons are exempt (a through mortise is the whole
// way across the part, and two of them are a different fault); stub and loose tenons count, a
// loose tenon's two pockets each in its own part.

import type { Model } from '../model.js'
import type { Board } from '../board.js'
import type { Joint } from '../joint.js'
import { isAxisAligned, worldOBB, type AABB } from '../geometry/aabb.js'
import { jointLayout } from '../geometry/jointLayout.js'
import { fmtInches } from '../cutlist/format.js'
import type { RuleError } from './evaluate.js'

const WALL = 1 / 16 // in — the least wood between two mortises; closer than this they meet
const STEP = 1 / 16 // in — the length the message rounds down to
const EPS = 1e-9

type MortiseTenon = Extract<Joint, { type: 'mortise_tenon' }>
type Tenon = { joint: MortiseTenon; b: Board; pockets: AABB[]; depth: number; axis: number }

// The world axis a tenon goes in along: its board's length, since a tenon is cut on the board's end.
function inAlong(b: Board): number {
  const length = worldOBB(b).axes[0].map(Math.abs)
  return length.indexOf(Math.max(...length))
}

// Boxes closer than WALL on every axis: overlapping, touching, or a hair apart.
const close = (p: AABB, q: AABB): boolean =>
  [0, 1, 2].every((i) => Math.max(q.min[i] - p.max[i], p.min[i] - q.max[i]) < WALL - EPS)

const meet = (p: AABB[], q: AABB[]): boolean => p.some((x) => q.some((y) => close(x, y)))

// The pockets one tenon would leave if it were `depth` long. Only a blind one has them to meet.
const pocketsAt = (a: Board, t: Tenon, depth: number): AABB[] =>
  jointLayout(a, t.b, { ...t.joint.params, depth })?.mortises ?? []

// The largest length, in whole 1/16″, that two tenons can both be and leave room, or 0 when no
// length does (two from one edge, side by side, never stop overlapping by getting shorter).
// Meeting is monotonic in length, so it is found by halving.
function longestThatFits(a: Board, p: Tenon, q: Tenon): number {
  const meetAt = (steps: number): boolean => meet(pocketsAt(a, p, steps * STEP), pocketsAt(a, q, steps * STEP))
  const most = Math.floor(Math.max(p.depth, q.depth) / STEP + EPS)
  if (most < 1 || meetAt(1)) return 0
  if (!meetAt(most)) return most * STEP
  let fits = 1
  let meets = most
  while (meets - fits > 1) {
    const mid = Math.floor((fits + meets) / 2)
    if (meetAt(mid)) meets = mid
    else fits = mid
  }
  return fits * STEP
}

function meetError(a: Board, p: Tenon, q: Tenon): RuleError {
  const max = longestThatFits(a, p, q)
  const who = `The tenons from ${p.b.name} and ${q.b.name} would meet inside ${a.name}`
  return {
    code: 'RULE_TENONS_MEET',
    boards: [a.id, p.b.id, q.b.id],
    joints: [p.joint.id, q.joint.id],
    msg:
      max > 0
        ? `${who}: make ${a.name} wider or the tenons shorter (each ${fmtInches(max)} or less).`
        : `${who}: shortening them won't keep them apart, so move ${p.b.name} or ${q.b.name}.`,
  }
}

// One error for each pair of joints whose tenons go in along one axis and would meet inside the part
// they go into. A part turned off square is left alone: its pockets are only a bound there
// (jointLayout.ts), and a refusal Brian can't get round is worse than one missed.
export function tenonsMeet(model: Model): RuleError[] {
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  const into = new Map<string, MortiseTenon[]>()
  for (const j of model.joints) {
    if (j.type !== 'mortise_tenon' || j.enabled === false) continue
    into.set(j.a, [...(into.get(j.a) ?? []), j])
  }

  const errors: RuleError[] = []
  for (const [id, joints] of into) {
    const a = boards.get(id)
    if (!a || joints.length < 2 || !isAxisAligned(a)) continue
    const tenons: Tenon[] = []
    for (const joint of joints) {
      const b = boards.get(joint.b)
      const lay = b && jointLayout(a, b, joint.params)
      if (b && lay && !lay.through) tenons.push({ joint, b, pockets: lay.mortises, depth: lay.depth, axis: inAlong(b) })
    }
    for (let i = 0; i < tenons.length; i++) {
      for (let k = i + 1; k < tenons.length; k++) {
        if (tenons[i].axis !== tenons[k].axis) continue // at right angles: not checked (R63)
        if (meet(tenons[i].pockets, tenons[k].pockets)) errors.push(meetError(a, tenons[i], tenons[k]))
      }
    }
  }
  return errors
}
