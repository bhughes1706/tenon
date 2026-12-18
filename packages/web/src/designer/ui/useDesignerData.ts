// What the engine says about the piece on screen, for every part of the designer screen: the
// evaluated model, the rule result (errors and explain), the cabinet and the door read from it, the
// cut list and the screen's cut rows. Worked out once per model object (and per species list and
// settings) and shared, so every component and useCommit read the same numbers.
//
// The door is the one on screen: a door on its own whatever is picked, as in build 1; in a cabinet,
// the door the pick is in (a part of it, or the door's block picked), read once per door for the
// model, and none when the pick is in no door (the face frame, the case, an opening, hardware, nothing).
// The cut list and its rows are the whole piece's, whatever is picked.

import { useMemo } from 'react'
import { evaluateRules, generateCutlist } from '@tenon/core'
import type { CutlistOpts, CutlistResult, CutlistSpecies, Model, RuleResult } from '@tenon/core'
import type { Settings } from '../../lib/api.js'
import { useAppCtx } from '../../lib/AppContext.js'
import { buildCutlistOpts } from '../../lib/cutlist.js'
import { useModelStore } from '../../lib/modelStore.js'
import { useSpecies } from '../../lib/speciesApi.js'
import type { Species } from '../../lib/speciesApi.js'
import { doorBlockOfPick, readCabinet } from '../model/cabinet.js'
import type { Cabinet } from '../model/cabinet.js'
import { cutView } from '../model/cutView.js'
import type { CutView } from '../model/cutView.js'
import { keepBoxes, readDoor } from '../model/door.js'
import type { Door } from '../model/door.js'
import { useScreenStore } from '../screenStore.js'
import type { Pick } from '../screenStore.js'

export interface DesignerData {
  model: Model | null // evaluated: what why, affected, dims and cutView take
  result: RuleResult | null
  cabinet: Cabinet | null // the piece as a cabinet; null for a piece with no case (a door on its own)
  door: Door | null // the door on screen: a door on its own, or the picked one of a cabinet's (see above)
  cut: CutlistResult | null
  cutRows: CutView | null
  species: Record<string, CutlistSpecies>
  swing: number // moisture points a panel swings a year; the cut list was built with it
}

// The cut list's options from the species table and the settings: what the engine needs to know
// about the woods, the waste and the panels' seasonal swing. One object for the same table and
// settings, wherever it is asked for, so the screen and useCommit share designerData's cache.
let lastOpts: { species: Species[]; settings: Settings | null; opts: CutlistOpts } | null = null

function cutlistOpts(species: Species[], settings: Settings | null): CutlistOpts {
  if (lastOpts?.species !== species || lastOpts.settings !== settings) {
    const swing = settings?.seasonal_mc_swing ?? 4
    lastOpts = { species, settings, opts: { ...buildCutlistOpts(species, settings), mcSwing: swing } }
  }
  return lastOpts.opts
}

export function useCutlistOpts(): CutlistOpts {
  const species = useSpecies()
  const settings = useAppCtx().settings
  return useMemo(() => cutlistOpts(species, settings), [species, settings])
}

// Each model's answers for its options: the whole piece's (`data`), and in a cabinet the same with
// each picked door read (`doors`, by its block).
const cache = new WeakMap<Model, { opts: CutlistOpts; data: DesignerData; doors: Map<string, DesignerData> }>()

// The engine's answers for `model` with these options, worked out once and kept with the model; the
// door the one `pick` is in (see above). The same object for the same model, options and door.
export function designerData(model: Model | null, opts: CutlistOpts, pick: Pick = null): DesignerData {
  const swing = opts.mcSwing ?? 4
  if (!model) return { model: null, result: null, cabinet: null, door: null, cut: null, cutRows: null, species: opts.species, swing }
  let kept = cache.get(model)
  if (!kept || kept.opts !== opts) {
    const result = evaluateRules(model)
    keepBoxes(result.model, result.boxes) // readCabinet and readDoor read the boxes this evaluation made
    const cabinet = readCabinet(result.model)
    const door = cabinet ? null : readDoor(result.model)
    const cut = generateCutlist(result.model, opts)
    const data: DesignerData = {
      model: result.model,
      result,
      cabinet,
      door,
      cut,
      cutRows: cutView(result.model, door, cut, opts.species, swing),
      species: opts.species,
      swing,
    }
    kept = { opts, data, doors: new Map() }
    cache.set(model, kept)
  }
  const { data, doors } = kept
  const block = data.cabinet && data.model ? doorBlockOfPick(data.model, data.cabinet, pick) : null
  if (block === null || !data.model) return data
  let picked = doors.get(block)
  if (!picked) {
    picked = { ...data, door: readDoor(data.model, block) }
    doors.set(block, picked)
  }
  return picked
}

// The door the whole piece is: the door on screen, unless the piece is a cabinet, whose doors are read
// one at a time as they are picked. What shows the piece as a whole reads this: the drawing, the cut
// panel's story stick, the hardware tray and the saved style's name.
export const pieceDoor = (data: DesignerData): Door | null => (data.cabinet ? null : data.door)

// A wood as the species table names it ("White Oak"), else the id the board carries.
export const woodOf = (data: DesignerData, id: string): string => data.species[id]?.common_name ?? id

export function useDesignerData(): DesignerData {
  const model = useModelStore((s) => s.model)
  const pick = useScreenStore((s) => s.pick)
  const opts = useCutlistOpts()
  return useMemo(() => designerData(model, opts, pick), [model, opts, pick])
}
