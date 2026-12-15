// What the engine says about the piece on screen, for every part of the designer screen: the
// evaluated model, the rule result (errors and explain), the door read from it, the cut list and
// the screen's cut rows. Worked out once per model object (and per species list and settings) and
// shared, so every component and useCommit read the same numbers.

import { useMemo } from 'react'
import { evaluateRules, generateCutlist } from '@tenon/core'
import type { CutlistOpts, CutlistResult, CutlistSpecies, Model, RuleResult } from '@tenon/core'
import type { Settings } from '../../lib/api.js'
import { useAppCtx } from '../../lib/AppContext.js'
import { buildCutlistOpts } from '../../lib/cutlist.js'
import { useModelStore } from '../../lib/modelStore.js'
import { useSpecies } from '../../lib/speciesApi.js'
import type { Species } from '../../lib/speciesApi.js'
import { cutView } from '../model/cutView.js'
import type { CutView } from '../model/cutView.js'
import { readDoor } from '../model/door.js'
import type { Door } from '../model/door.js'

export interface DesignerData {
  model: Model | null // evaluated: what why, affected, dims and cutView take
  result: RuleResult | null
  door: Door | null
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

const cache = new WeakMap<Model, { opts: CutlistOpts; data: DesignerData }>()

// The engine's answers for `model` with these options, worked out once and kept with the model.
export function designerData(model: Model | null, opts: CutlistOpts): DesignerData {
  const swing = opts.mcSwing ?? 4
  if (!model) return { model: null, result: null, door: null, cut: null, cutRows: null, species: opts.species, swing }
  const kept = cache.get(model)
  if (kept && kept.opts === opts) return kept.data
  const result = evaluateRules(model)
  const door = readDoor(result.model)
  const cut = generateCutlist(result.model, opts)
  const data: DesignerData = {
    model: result.model,
    result,
    door,
    cut,
    cutRows: cutView(result.model, door, cut, opts.species, swing),
    species: opts.species,
    swing,
  }
  cache.set(model, { opts, data })
  return data
}

// A wood as the species table names it ("White Oak"), else the id the board carries.
export const woodOf = (data: DesignerData, id: string): string => data.species[id]?.common_name ?? id

export function useDesignerData(): DesignerData {
  const model = useModelStore((s) => s.model)
  const opts = useCutlistOpts()
  return useMemo(() => designerData(model, opts), [model, opts])
}
