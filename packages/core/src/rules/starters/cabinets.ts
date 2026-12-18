// The five starter cabinets (build 2a, Task 14): the Cases shelf. Each is made fresh from How I build by
// running the cabinet's own edits on an empty model, one after another, as the Doors shelf makes its
// doors (starters/build.ts runs them): makeCabinetOps for the case and the face frame, then the face
// frame's splits and spacing, the fills of its openings, and a case's shelves. Each edit's ops go
// through withNames before they are applied, so the stored document holds what an edit on the screen
// leaves: hinges, slide spacers and supports, the glue-up of a front's panel, and every name.
//
// The doors, the drawer slide and the hinge are `sources`' (the built-in ones, or the library entries
// How I build names), and the cabinet's wood is the source door's lead board's (D3): nothing here
// names a species. The ids come from seqIds(key), so they are the same every build.
//
// A leaf of the starters: it imports nothing from starters/index.ts, which imports it.

import type { Model } from '../../model.js'
import type { Op } from '../../ops.js'
import type { Spacing } from '../schema.js'
import { makeCabinetOps, type CabinetSpec } from '../blocks/case.js'
import { setSplitSpacing } from '../blocks/arrange.js'
import { setShelves } from '../blocks/kits.js'
import { withNames } from '../blocks/names.js'
import { setOpeningFill, type OpeningChoice } from '../blocks/openingFill.js'
import type { Block, CaseBlock, FrameBlock, Section } from '../blocks/schema.js'
import { splitSection } from '../blocks/split.js'
import { blockById, isFaceFrame, sectionPlaces } from '../blocks/tree.js'
import type { Build, StarterSpec } from './build.js'
import type { Sources } from './sources.js'

// What a cabinet is, besides its size: a base cabinet (stretchers on top, a base, a nailer) or a wall
// cabinet (a solid top, no base, a nailer). How I build says the rest.
type Kind = Pick<CabinetSpec, 'top' | 'base' | 'nailer'>
const BASE: Kind = { top: 'stretchers', base: true, nailer: true }
const WALL: Kind = { top: 'solid', base: false, nailer: true }

// The top opening of a base cabinet, over its doors (a drawer, or a sink's fixed front): one rail, the
// opening above it 5″ tall, measured from the top (D4: B18's drawer 15 × 5).
const TOP_OPENING: Spacing = { kind: 'openings', sizes: [5], from: 'max' }
// A drawer bank's rails: the opening 1″ bigger at each step down from the top (D4: DB18's 4 1/4, 5 1/4,
// 6 1/4 and 7 1/4).
const GRADUATED: Spacing = { kind: 'graduated', step: 1, from: 'max' }

// The wood of the source door's lead board: its first board that isn't glass, as a front's own wood
// is taken from it (openingFill.ts).
function leadWood(door: Model): string {
  const lead = door.boards.find((b) => b.kind !== 'glass')
  if (!lead) throw new Error(`The door "${door.name}" has no board to take the cabinet's wood from. Fix core/src/rules/starters/cabinets.ts.`)
  return lead.species
}

// A cabinet being made, with the edits a starter makes to it. Each applies its batch with the names,
// hinges and supports it calls for.
type Cabinet = {
  // The face frame's section `id` split `count` times into rails or mullions, spaced as `spacing` says (even
  // when left out): the ids of its sections, low first.
  split(id: string, dir: 'rails' | 'mullions', count: number, spacing?: Spacing): string[]
  fill(id: string, choice: OpeningChoice): void
  shelves(count: number): void
  // The face frame's root section: the one opening, until it is split.
  readonly opening: string
}

function startCabinet(b: Build, sources: Sources, kind: Kind, size: CabinetSpec['size']): Cabinet {
  const edit = (ops: Op[]): void => b.apply(withNames(b.model, ops, b.ids))
  edit(makeCabinetOps({ name: 'Case', size, wood: leadWood(sources.door), ...kind }, b.shop, b.ids))

  // The case and the face frame, as they stand now, and the section of the face frame with that id.
  const made = b.model.blocks ?? []
  const idOf = (what: string, found: Block | undefined): string => {
    if (!found) throw new Error(`The cabinet has no ${what}. Fix core/src/rules/starters/cabinets.ts.`)
    return found.id
  }
  const caseId = idOf('case', made.find((x) => x.type === 'case'))
  const faceId = idOf('face frame', made.find((x) => x.type === 'frame' && isFaceFrame(x)))
  const caseBlock = (): CaseBlock => blockById(b.model, caseId) as CaseBlock
  const faceFrame = (): FrameBlock => blockById(b.model, faceId) as FrameBlock
  const section = (id: string): Section => {
    const found = sectionPlaces(faceFrame()).find((p) => p.section.id === id)
    if (!found) throw new Error(`The starter has no section ${id}. Fix core/src/rules/starters/cabinets.ts.`)
    return found.section
  }

  return {
    opening: faceFrame().root.id,
    split(id, dir, count, spacing) {
      edit(splitSection(b.model, faceId, id, dir, count, b.shop, b.ids))
      if (spacing) edit(setSplitSpacing(b.model, faceId, id, spacing))
      return section(id).split!.sections.map((s) => s.id)
    },
    fill: (id, choice) => edit(setOpeningFill(b.model, faceId, id, choice, sources, b.shop, b.ids)),
    shelves: (count) => edit(setShelves(b.model, caseId, caseBlock().root.id, count, b.shop, b.ids)),
  }
}

// The five, in the order of the shelf. `sources` is what How I build uses for a door, a hinge and a slide.
export function cabinetStarters(sources: Sources): StarterSpec[] {
  const starter = (key: string, name: string, size: CabinetSpec['size'], kind: Kind, build: (c: Cabinet) => void): StarterSpec => ({
    key,
    id: `mdl_${key}`,
    name,
    file: 'cabinets.ts',
    build: (b) => build(startCabinet(b, sources, kind, size)),
  })
  return [
    // A drawer over a door hinged on the left.
    starter('base_drawer_door', 'Base cabinet, drawer over door', [18, 34.5, 24], BASE, (c) => {
      const [lower, upper] = c.split(c.opening, 'rails', 1, TOP_OPENING)
      c.fill(lower, { kind: 'door', hinged: 'left' })
      c.fill(upper, { kind: 'drawer' })
    }),
    // Two drawers side by side over a pair of doors.
    starter('base_drawers_pair', 'Base cabinet, two drawers over a pair', [36, 34.5, 24], BASE, (c) => {
      const [lower, upper] = c.split(c.opening, 'rails', 1, TOP_OPENING)
      const [left, right] = c.split(upper, 'mullions', 1)
      c.fill(lower, { kind: 'pair' })
      c.fill(left, { kind: 'drawer' })
      c.fill(right, { kind: 'drawer' })
    }),
    // Four drawers, the smallest at the top.
    starter('drawer_bank', 'Drawer bank, four drawers', [18, 34.5, 24], BASE, (c) => {
      for (const row of c.split(c.opening, 'rails', 3, GRADUATED)) c.fill(row, { kind: 'drawer' })
    }),
    // A fixed front where the sink is, over a pair of doors.
    starter('sink_base', 'Sink base, fixed front over a pair', [36, 34.5, 24], BASE, (c) => {
      const [lower, upper] = c.split(c.opening, 'rails', 1, TOP_OPENING)
      c.fill(lower, { kind: 'pair' })
      c.fill(upper, { kind: 'fixed' })
    }),
    // A pair of doors on a wall cabinet, two adjustable shelves inside.
    starter('wall_pair', 'Wall cabinet, a pair and two shelves', [30, 30, 12], WALL, (c) => {
      c.fill(c.opening, { kind: 'pair' })
      c.shelves(2)
    }),
  ]
}
