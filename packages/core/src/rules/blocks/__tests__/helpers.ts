// Shared helpers for the layout edits' tests (build 1, Tasks 6-9). Not a test file itself (vitest
// only runs *.test.ts). Tests take stable ids from seqIds (rules/blocks/frame.ts), so a test can
// name what an edit made.

import { expect } from 'vitest'
import {
  OpSchema,
  applyOps,
  findSection,
  frameBlock,
  invertOps,
  makeEmptyModel,
  sectionBounds,
  validateOps,
} from '../../../index.js'
import type { CutlistOpts, CutlistSpecies, Fill, FrameBlock, IdMaker, Model, Op, Section } from '../../../index.js'

const OAK: CutlistSpecies = { kind: 'solid', cost_bf: 6.5, common_name: 'White Oak', shrink_tan_pct: 10.5, shrink_rad_pct: 5.6 }
const CHERRY: CutlistSpecies = { kind: 'solid', cost_bf: 8, common_name: 'Black Cherry', shrink_tan_pct: 7.1, shrink_rad_pct: 3.7 }
export const OPTS: CutlistOpts = {
  species: { spc_white_oak: OAK, spc_black_cherry: CHERRY },
  wasteFactorSolid: 0.2,
  wasteFactorSheet: 0.1,
  mcSwing: 4,
}

// The board a door's panel or glass fill is (a fill of a cabinet's opening holds a block, not a board).
export function fillBoard(fill: Fill | null): string {
  if (fill?.kind !== 'panel' && fill?.kind !== 'glass') throw new Error(`not a panel or glass fill: ${fill?.kind ?? 'none'}`)
  return fill.board
}

// A batch as the server takes it: validated against the model, then applied as validated. Throws,
// with the refusals, when it is refused.
export function change(m: Model, ops: unknown[]): Model {
  const checked = validateOps(ops, m)
  if (!checked.ok) throw new Error(`refused: ${checked.errors.join(' | ')}`)
  return applyOps(m, checked.ops).model
}

// A model as build 1 stored it (doc_version 3), and as GET /api/models/:id hands it to the screen,
// unparsed: without the fields build 2a added with a parse-time default. A block's `use`, `parent`
// and `shares`; a mirror's `about`; a hardware placement's `placed_by`, and its type's `what`,
// `mount`, `slide`, `hinge`, `holes` and `key`.
export function storedByBuild1(m: Model): Model {
  const raw = JSON.parse(JSON.stringify(m)) as Record<string, any>
  for (const b of raw.blocks ?? []) {
    delete b.use
    delete b.parent
    delete b.shares
  }
  for (const b of raw.boards) if (b.place?.kind === 'mirror') delete b.place.about
  for (const h of raw.hardware ?? []) {
    delete h.placed_by
    for (const k of ['what', 'mount', 'slide', 'hinge', 'holes', 'key']) delete h.type[k]
  }
  return raw as Model
}

// What `ops` build on an empty model.
export const build = (ops: unknown[], id = 'mdl_test'): Model => change(makeEmptyModel(id, 'Test'), ops)

// A model less what every applied batch changes (the revision and the time), and less the order of
// the lists an undo adds back to (add_board puts a board last, set_number a number: numbers by name,
// then by block, as two blocks may each have one of a name).
const byId = <T extends { id: string }>(xs: T[]): T[] => [...xs].sort((p, q) => p.id.localeCompare(q.id))
export const settled = (m: Model): Model => ({
  ...m,
  rev: 0,
  boards: byId(m.boards),
  joints: byId(m.joints),
  openings: byId(m.openings),
  hardware: byId(m.hardware),
  blocks: byId(m.blocks),
  piece: m.piece && {
    ...m.piece,
    numbers: [...m.piece.numbers].sort((p, q) => p.name.localeCompare(q.name) || (p.block ?? '').localeCompare(q.block ?? '')),
  },
  meta: { ...m.meta, updated_at: '' },
})

// Applies `ops`, then the inverse invertOps gives, and expects exactly the model it started from
// (rev aside). Both batches go through validateOps, as the screen sends them. Gives the model the
// ops made.
export function roundTrip(m: Model, ops: unknown[]): Model {
  const checked = validateOps(ops, m)
  if (!checked.ok) throw new Error(`refused: ${checked.errors.join(' | ')}`)
  const after = applyOps(m, checked.ops).model
  const inverse: Op[] = invertOps(checked.ops, m)
  expect(inverse.length).toBeGreaterThan(0)
  expect(settled(change(after, inverse))).toEqual(settled(m))
  return after
}

// ── A split by hand ──────────────────────────────────────────────────────────

const face = (of: string, at: 'min' | 'max') => ({ of, at })
const THROUGH = { rule: 'span', from: face('piece', 'min'), to: face('piece', 'max') }

// A copy of the block with the section `id` replaced.
function withSection(s: Section, id: string, next: Section): Section {
  if (s.id === id) return next
  if (!s.split) return s
  return { ...s, split: { ...s.split, sections: s.split.sections.map((c) => withSection(c, id, next)) } }
}

export type HandSplit = {
  width?: string // the number the dividers' width follows (stile_w)
  name?: string // the dividers' name, before nameOps
  // A set position (one divider): the number holding its centre, from the block's low edge.
  set?: { at: string; value: number }
}

// A split written by hand, as the layout edits will write it (Task 7's splitSection is not here
// yet): the filled section's panel and opening come out; `count` dividers go in, each spanning the
// section's two bounds along its length and placed as part k of `count` between the other two (or
// `at` its set position from the block's edge), grooved on both long edges; then one opening and
// one panel for each new section, and the block with the section split. No joints. The ops come
// parsed, defaults filled.
export function handSplit(m: Model, sectionId: string, dir: 'rails' | 'mullions', count: number, ids: IdMaker, opts: HandSplit = {}): Op[] {
  const block = frameBlock(m)
  const found = block && findSection(block, sectionId)
  if (!block || !found || found.section.fill?.kind !== 'panel') throw new Error(`no filled section ${sectionId}`)
  const fill = found.section.fill
  const panel = m.boards.find((b) => b.id === fill.board)!
  const stile = m.boards.find((b) => b.id === block.parts.stile_l)!
  const bounds = sectionBounds(block, sectionId)
  const rails = dir === 'rails'
  // Along a divider's length, and across it (where it is one of `count`).
  const [alongLo, alongHi] = rails ? [bounds.left, bounds.right] : [bounds.bottom, bounds.top]
  const [acrossLo, acrossHi] = rails ? [bounds.bottom, bounds.top] : [bounds.left, bounds.right]
  const width = opts.width ?? 'stile_w'

  const dividers = Array.from({ length: count }, () => ids('brd_'))
  const ops: unknown[] = [
    { op: 'remove_board', id: panel.id },
    { op: 'remove_opening', id: fill.opening },
  ]
  if (opts.set) ops.push({ op: 'set_number', name: opts.set.at, value: opts.set.value, label: 'Divider centre', group: 'Frame' })

  dividers.forEach((id, k) => {
    const along = { rule: 'span', from: face(alongLo, 'max'), to: face(alongHi, 'min') }
    const across = opts.set
      ? { rule: 'at', mine: 'mid', to: face(block.id, 'min'), offset: opts.set.value }
      : { rule: 'divide', index: k, count, from: face(acrossLo, 'max'), to: face(acrossHi, 'min'), spacing: { kind: 'even' } }
    ops.push({
      op: 'add_board',
      board: {
        id,
        name: opts.name ?? (rails ? 'Middle rail' : 'Mullion'),
        species: stile.species,
        dims: { l: 10, w: 2, t: stile.dims.t },
        transform: { pos: [0, 0, 0], rot: rails ? [0, 0, 0] : [0, 0, 90] },
        edge_grooves: (['top', 'bottom'] as const).map((edge) => ({ id: ids('egv_'), edge, depth: 0.25, width: 0.25 })),
        place: { kind: 'axes', x: rails ? along : across, y: rails ? across : along, z: THROUGH },
        links: {
          'dims.w': width,
          ...(opts.set ? { [`place.${rails ? 'y' : 'x'}.offset`]: opts.set.at } : {}),
          'edge_grooves.0.depth': 'groove_d',
          'edge_grooves.0.width': 'groove_w',
          'edge_grooves.1.depth': 'groove_d',
          'edge_grooves.1.width': 'groove_w',
        },
      },
    })
  })

  const sections: Section[] = []
  for (let k = 0; k <= count; k++) {
    const lo = k === 0 ? acrossLo : dividers[k - 1]
    const hi = k === count ? acrossHi : dividers[k]
    const [left, right, bottom, top] = rails ? [bounds.left, bounds.right, lo, hi] : [lo, hi, bounds.bottom, bounds.top]
    const opening = ids('opn_')
    const board = ids('brd_')
    ops.push(
      {
        op: 'add_opening',
        opening: { id: opening, name: 'Panel', kind: 'rect', plane: 'xy', lo: [face(left, 'max'), face(bottom, 'max')], hi: [face(right, 'min'), face(top, 'min')] },
      },
      { op: 'add_board', board: { ...panel, id: board, place: { kind: 'fills', opening, fit: 'groove' } } },
    )
    sections.push({ id: ids('sec_'), split: null, fill: { kind: 'panel', board, opening } })
  }

  const spacing = opts.set ? { kind: 'set' as const, at: opts.set.at } : { kind: 'even' as const }
  const split: Section = { id: sectionId, fill: null, split: { dir, dividers, spacing, width, tenon: null, sections } }
  const next: FrameBlock = { ...block, root: withSection(block.root, sectionId, split) }
  ops.push({ op: 'set_block', block: next })
  return ops.map((op) => OpSchema.parse(op)) // as validateOps hands them over
}
