// Part names (build 1, door layouts, Task 6; door design §5.2). What a part of a door is called
// follows from where it is in the layout: "Left stile", "Lock rail", "Mullion, top section",
// "Panel, upper section". The layout edits make parts with these names and append nameOps to each
// batch, so the names follow the layout as it changes. A part Brian renamed is in its block's
// `renamed` and keeps his name.

import type { Model } from '../../model.js'
import type { Op } from '../../ops.js'
import { validateOps } from '../../validators.js'
import { applyOps } from '../../apply.js'
import type { Block, FrameBlock } from './schema.js'
import { sectionPlaces } from './frame.js'

// A door taller than this is a passage door, whose middle rails are a lock rail and intermediate
// rails; a lock rail's centre is this far from the bottom.
const PASSAGE_HEIGHT = 60
const LOCK_RAIL: [number, number] = [30, 42]
const EPS = 1e-9

// Each board the block names, by id, with its name. A board in `renamed` keeps its own; the rest:
//   - stiles: "Left stile" and "Right stile"; with butt hinges on one of them, it is the "Hinge
//     stile" and the other the "Lock stile";
//   - rails: "Top rail" and "Bottom rail";
//   - rail dividers: on a door taller than 60″, "Lock rail" when centred 30″–42″ from the bottom,
//     else "Intermediate rail"; on a shorter door, "Middle rail". Several of one name are numbered
//     from the top: "Middle rail 1";
//   - mullions: "Mullion", numbered from the left when a split has several, with the section words
//     of their split when the door has more than one mullion split: "Mullion, top section";
//   - fills: "Panel", "Glass" and "Glass stop", with their section's words when the door has more
//     than one of that kind: "Panel, upper section".
// A slab block's board is the "Door".
export function partNames(model: Model, block: Block): Record<string, string> {
  const renamed = new Set(block.renamed)
  const names = block.type === 'slab' ? { [block.parts.slab]: 'Door' } : frameNames(model, block, renamed)
  for (const id of Object.keys(names)) {
    const own = renamed.has(id) ? model.boards.find((b) => b.id === id)?.name : undefined
    if (own !== undefined) names[id] = own
  }
  return names
}

// The names a frame's parts take from where they are. A renamed divider is left out of the
// numbering: the others are numbered as if it weren't there.
function frameNames(model: Model, block: FrameBlock, renamed: Set<string>): Record<string, string> {
  const names: Record<string, string> = {}
  const boards = new Map(model.boards.map((b) => [b.id, b]))
  const { stile_l, stile_r, rail_top, rail_bottom } = block.parts

  const hinged = [stile_l, stile_r].filter((id) => (model.hardware ?? []).some((h) => h.on === id && h.type.kind === 'butt_hinge'))
  const stileName = (id: string, side: string): string =>
    hinged.length === 1 ? (hinged[0] === id ? 'Hinge stile' : 'Lock stile') : `${side} stile`
  names[stile_l] = stileName(stile_l, 'Left')
  names[stile_r] = stileName(stile_r, 'Right')
  names[rail_top] = 'Top rail'
  names[rail_bottom] = 'Bottom rail'

  const places = sectionPlaces(block)
  const mullionGroups = places.filter((p) => p.section.split?.dir === 'mullions').length
  const count = (kind: 'panel' | 'glass' | 'stops') =>
    places.filter(({ section: { fill } }) => (kind === 'stops' ? fill?.kind === 'glass' && fill.stops.length > 0 : fill?.kind === kind)).length
  const fills = { panel: count('panel'), glass: count('glass'), stops: count('stops') }
  const withWords = (text: string, words: string[], several: boolean): string =>
    several && words.length > 0 ? `${text}, ${words.join(', ')}` : text

  // Where a board stands: its centre, from the evaluated model.
  const centre = (id: string, axis: 0 | 1): number => boards.get(id)?.transform.pos[axis] ?? 0
  const passage = (model.piece?.size[1] ?? 0) > PASSAGE_HEIGHT
  const rails: string[] = []

  for (const { section, words } of places) {
    const split = section.split
    if (split?.dir === 'rails') {
      for (const id of split.dividers) {
        const y = centre(id, 1)
        const lock = y >= LOCK_RAIL[0] - EPS && y <= LOCK_RAIL[1] + EPS
        names[id] = passage ? (lock ? 'Lock rail' : 'Intermediate rail') : 'Middle rail'
        if (!renamed.has(id)) rails.push(id)
      }
    }
    if (split?.dir === 'mullions') {
      // Left to right: a split's dividers are listed from the low coordinate.
      const own = split.dividers.filter((id) => !renamed.has(id))
      for (const id of split.dividers) {
        const k = own.indexOf(id)
        names[id] = withWords(own.length > 1 && k >= 0 ? `Mullion ${k + 1}` : 'Mullion', words, mullionGroups > 1)
      }
    }
    const fill = section.fill
    if (fill?.kind === 'panel') names[fill.board] = withWords('Panel', words, fills.panel > 1)
    if (fill?.kind === 'glass') {
      names[fill.board] = withWords('Glass', words, fills.glass > 1)
      for (const stop of fill.stops) names[stop] = withWords('Glass stop', words, fills.stops > 1)
    }
  }

  // Rails that share a name are numbered from the top (left to right at one height).
  const shared = new Map<string, number>()
  for (const id of rails) shared.set(names[id], (shared.get(names[id]) ?? 0) + 1)
  const counted = new Map<string, number>()
  const fromTop = [...rails].sort((p, q) => centre(q, 1) - centre(p, 1) || centre(p, 0) - centre(q, 0))
  for (const id of fromTop) {
    const text = names[id]
    if (shared.get(text)! < 2) continue
    counted.set(text, (counted.get(text) ?? 0) + 1)
    names[id] = `${text} ${counted.get(text)}`
  }
  return names
}

// The renames `pending` brings: once it applies, each board of a block whose name partNames gives
// differs from the one it has, and that isn't renamed (Brian's name stays) or locked (a locked part
// refuses an edit, so renaming it would refuse the whole batch). Appended to a layout edit's batch.
// [] when `pending` would be refused: the batch is turned down whole, and its names with it.
export function nameOps(model: Model, pending: Op[]): Op[] {
  const checked = validateOps(pending, model)
  if (!checked.ok) return []
  const after = applyOps(model, checked.ops).model
  const boards = new Map(after.boards.map((b) => [b.id, b]))
  const out: Op[] = []
  for (const block of after.blocks ?? []) {
    const renamed = new Set(block.renamed)
    for (const [id, name] of Object.entries(partNames(after, block))) {
      const b = boards.get(id)
      if (!b || renamed.has(id) || b.locked || b.name === name) continue
      out.push({ op: 'update_board', id, patch: { name } })
    }
  }
  return out
}
