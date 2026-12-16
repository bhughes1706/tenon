// The six new starter doors (build 1, door layouts, Task 11; door design §5.7): each made the way
// Brian makes one, a plain frame door and then the layout edits (rules/blocks), so each carries
// the block record the edits write. The three older starters are in their own files; the index
// (starters/index.ts) puts all nine in order. Every door here is one of two families:
//   - a cherry cabinet door, 3/4″ thick, with the Shaker cabinet door's numbers and stub tenons;
//   - an oak passage door, 32 to 36″ × 80″ × 1 3/4″, with the pocket door's panel and groove, and
//     tenons from How I build: both tenon numbers follow its rules (the pocket door alone pins its
//     tenon thickness, for its golden), so editing How I build changes these starters.
// Sizes the design leaves to the builder are chosen here.

import { findSection, makeFrameDoorOps } from '../blocks/frame.js'
import { sameInSiblings, setDividerPosition } from '../blocks/arrange.js'
import { setSectionFill } from '../blocks/fill.js'
import { splitSection } from '../blocks/split.js'
import { shakerSpec } from './shakerCabinetDoor.js'
import type { Build } from './index.js'

// An oak passage door of the given name, width and rail widths (stile, top, bottom and the middle
// rails'); the panel is 1/2″ thick in a 1/2″ square groove, as the pocket door's is. The spec gives
// no tenon number, so each follows its How I build rule.
const passage = (b: Build, name: string, width: number, rails: { stile: number; top: number; bottom: number; middle: number }): void =>
  b.apply(
    makeFrameDoorOps(
      {
        name,
        size: [width, 80, 1.75],
        species: 'spc_white_oak',
        numbers: {
          stile_w: rails.stile,
          top_rail_w: rails.top,
          bottom_rail_w: rails.bottom,
          mid_rail_w: rails.middle,
          panel_t: 0.5,
          groove_d: 0.5,
          groove_w: 0.5,
        },
        joint: 'mt',
      },
      b.shop,
      b.ids,
    ),
  )

// A cabinet door of the Shaker numbers, as one panel.
const cabinet = (b: Build, name: string, size: [number, number, number]): void =>
  b.apply(makeFrameDoorOps(shakerSpec(name, size), b.shop, b.ids))

// Section `id` split by `count` rails or mullions.
const split = (b: Build, id: string, dir: 'rails' | 'mullions', count: number): void =>
  b.apply(splitSection(b.model, b.frame.id, id, dir, count, b.shop, b.ids))

// The ids of the sections a split section holds, low first.
const sectionsOf = (b: Build, id: string): string[] => findSection(b.frame, id)?.section.split?.sections.map((s) => s.id) ?? []

// Layout A: two panels side by side, a cabinet door 24 × 30.
export function twoSide(b: Build): void {
  cabinet(b, 'Two panels side by side', [24, 30, 0.75])
  split(b, b.frame.root.id, 'mullions', 1)
}

// A passage door in two by two panels: one middle rail, then a mullion below it and, with
// "the same in the other panel", above it.
export function fourPanel(b: Build): void {
  passage(b, 'Four-panel door', 32, { stile: 4.5, top: 4.5, bottom: 9, middle: 4.5 })
  split(b, b.frame.root.id, 'rails', 1)
  const [lower] = sectionsOf(b, b.frame.root.id)
  split(b, lower, 'mullions', 1)
  b.apply(sameInSiblings(b.model, b.frame.id, lower, b.shop, b.ids))
}

// A passage door in five stacked panels: four middle rails, 4″ wide.
export function fivePanel(b: Build): void {
  passage(b, 'Five-panel door', 32, { stile: 4.5, top: 4.5, bottom: 9, middle: 4 })
  split(b, b.frame.root.id, 'rails', 4)
}

// A passage door in six panels, two across and three up. The lock rail, 8″ wide, is set with its
// centre 36″ from the bottom; the frieze rail is its own split in the section above it, 4 1/2″
// wide, set with its centre at 60″. Then a mullion in every row: the lower row's on its own, the
// two above it made once and matched.
export function sixPanel(b: Build): void {
  passage(b, 'Six-panel door', 36, { stile: 4.5, top: 4.5, bottom: 9, middle: 8 })
  split(b, b.frame.root.id, 'rails', 1)
  b.apply(setDividerPosition(b.model, b.frame.id, b.frame.root.split!.dividers[0], 36, b.shop, b.ids))

  const [lower, upper] = sectionsOf(b, b.frame.root.id)
  split(b, upper, 'rails', 1)
  // The frieze rail's width is its own number, not the lock rail's.
  const friezeWidth = b.frame.root.split!.sections[1].split!.width
  b.apply([{ op: 'set_number', name: friezeWidth, value: 4.5 }])
  b.apply(setDividerPosition(b.model, b.frame.id, b.frame.root.split!.sections[1].split!.dividers[0], 60, b.shop, b.ids))

  split(b, lower, 'mullions', 1)
  const [middle] = sectionsOf(b, upper)
  split(b, middle, 'mullions', 1)
  b.apply(sameInSiblings(b.model, b.frame.id, middle, b.shop, b.ids))
}

// Layout C: a cabinet door 24 × 30, two panels side by side over one wide panel.
export function twoOverOne(b: Build): void {
  cabinet(b, 'Two over one', [24, 30, 0.75])
  split(b, b.frame.root.id, 'rails', 1)
  const [, top] = sectionsOf(b, b.frame.root.id)
  split(b, top, 'mullions', 1)
}

// A cabinet door 15 × 36: a rail with its centre 10″ up, a panel below it and glass above, the
// pane routed in after glue-up.
export function glassOverPanel(b: Build): void {
  cabinet(b, 'Glass over panel', [15, 36, 0.75])
  split(b, b.frame.root.id, 'rails', 1)
  b.apply(setDividerPosition(b.model, b.frame.id, b.frame.root.split!.dividers[0], 10, b.shop, b.ids))
  const [, top] = sectionsOf(b, b.frame.root.id)
  b.apply(setSectionFill(b.model, b.frame.id, top, { kind: 'glass', held: 'rout_after' }, b.shop, b.ids))
}
