// The close-up's "What you see" facts (digest §3.8) for one rail's joint: what the tenon is, what
// is left of the stile (or whatever the rail goes into) around it, and how the panel beside the
// rail sits in its grooves. The part the rail goes into is said by what it is in the door ("stile",
// "mullion"), never taken to be a stile and never by a name Brian typed. Every number is the engine's: jointLayout for the joint,
// fitPanel for the panel, the boards the engine placed for the rest. This module only chooses the
// order and the words. Pure: no React.

import { fitPanel, generateCutlist } from '@tenon/core'
import type { CutlistSpecies, Model } from '@tenon/core'
import { closeUpRail, panelBeside, partNoun } from './door.js'
import type { Door } from './door.js'
import { inT } from './inches.js'
import { bandWidth, grooveOf, haunchDepth, isLooseRow, MIN_BEARING, railEnd } from './joinery.js'
import type { RailEnd } from './joinery.js'

export interface Fact {
  k: string
  v: string
  bad?: boolean // a problem to show in the warning colour
}

const SHORT = 1e-9 // float dust under the 1/4″ minimum

export function jointFacts(
  model: Model,
  door: Door,
  key: string,
  species: Record<string, CutlistSpecies>,
  swing: number,
): Fact[] {
  const rail = closeUpRail(door, key)
  const leftEnd = rail && model.joints.find((j) => j.id === rail.joints[0]?.left)
  const entered = leftEnd ? door.partById[leftEnd.a] : undefined // the part its left end goes into
  if (!rail || !entered) return []
  const { which } = rail
  const into = partNoun(entered) // "stile", or "mullion" for a rail between mullions, whatever either is called
  const end = railEnd(model, door, rail)
  const groove = grooveOf(entered.board)
  const T = door.size[2]

  const facts: Fact[] = []
  const add = (k: string, v: string, bad = false): void => {
    facts.push(bad ? { k, v, bad } : { k, v })
  }

  // The wood of the stile left beyond the mortise, from the stile's own end to the nearest tenon.
  const endOfStile = (lead: string): void => {
    if (!end || which === 'divider') return
    const bands = end.lay.tenonBands
    const far = which === 'top' ? entered.box.max[1] - bands[bands.length - 1][1] : bands[0][0] - entered.box.min[1]
    add(`End of the ${into}`, `${inT(far)} of ${into} beyond the mortise${lead}`)
  }

  if (end && (rail.kind === 'mt' || rail.kind === 'twin')) {
    const { lay } = end
    const sw = entered.box.max[0] - entered.box.min[0] // its width across the door, as the engine sees it
    const depth = haunchDepth(end)
    const long = depth === null ? '' : `, ${inT(depth)} long` // the model may not say how long: then it is left out
    add(
      rail.kind === 'twin' ? 'Each tenon' : 'Tenon',
      `${inT(bandWidth(lay.tenonBands[0]))} wide, ${inT(lay.depth)} long, ${inT(lay.tenonThk)} thick`,
    )
    add(
      `Into the ${into}`,
      lay.through
        ? `All the way through the ${inT(sw)} ${into}; the end shows on its outer edge`
        : `${inT(lay.depth)} of the ${inT(sw)} width, leaving ${inT(sw - lay.depth)} behind it`,
    )
    if (lay.haunchBand) {
      const own = rail.haunchLen !== null ? '(yours)' : '(a quarter of the rail)'
      add('Haunch', `${inT(bandWidth(lay.haunchBand))} wide${long}: it fills the groove to the end of the ${into} ${own}`)
    }
    // The middle third of double tenons is a groove-deep stub only where there is a haunch (the engine's rule).
    if (lay.haunchBand && lay.gapBand) add('Between the tenons', `A stub ${inT(bandWidth(lay.gapBand))} wide${long && `${long},`} fills the groove`)
    endOfStile(lay.haunchBand && depth !== null ? `, cut only ${inT(depth)} deep for the haunch` : '')
  } else if (end && rail.kind === 'stub') {
    add('Stub tenon', `${inT(end.lay.depth)} long and ${inT(end.lay.tenonThk)} thick: it fills the groove`)
  } else if (end && rail.kind === 'loose') {
    const length = looseLength(model, rail.ids[0], species, swing)
    if (length !== null) {
      add(
        'Loose tenon',
        `${inT(bandWidth(end.lay.tenonBands[0]))} wide, ${inT(length)} long, ${inT(end.lay.tenonThk)} thick, in ${inT(end.lay.depth)} mortises in the ${into} and the rail; 1/16″ short so it can’t bottom out`,
      )
    }
    endOfStile('; the groove shows at the end unless you stop it or plug it')
  } else if (rail.kind === 'butt') {
    add('Butt joint', `No tenon: it needs screws or dowels to hold${which === 'divider' ? '' : `, and the groove shows at the end of the ${into}`}`, true)
  }

  if (end && (rail.kind === 'mt' || rail.kind === 'twin' || rail.kind === 'loose')) tenonCheeks(end, T, groove?.width ?? null, into, add)

  if (groove) add('Walls beside the groove', `${inT((T - groove.width) / 2)} each side`)
  panelFacts(door, rail.ids[0], groove?.width ?? null, species, swing, into, add)
  return facts
}

// The wood either side of the tenon, and the two things that go wrong with it: too thin for the
// stock, and a haunch that doesn't match the groove it fills.
function tenonCheeks(end: RailEnd, T: number, grooveWidth: number | null, into: string, add: (k: string, v: string, bad?: boolean) => void): void {
  const tt = end.lay.tenonThk
  add('Cheeks beside the tenon', `${inT((T - tt) / 2)} each side`)
  if (tt < T / 4 - 1e-9) {
    add('Tenon thickness', `Thin for ${inT(T)} stock: about a third (${inT(Math.round((T / 3) * 16) / 16)}) is usual`, true)
  }
  if (end.lay.haunchBand && grooveWidth !== null && Math.abs(tt - grooveWidth) > 1e-9) {
    add('Haunch and groove', `The haunch is ${inT(tt)} thick in a ${inT(grooveWidth)} groove, so its slot shows at the end of the ${into}`, true)
  }
}

// How the panel beside the rail sits: its play in the groove, and what it keeps in each groove at
// its driest.
function panelFacts(
  door: Door,
  railId: string,
  grooveWidth: number | null,
  species: Record<string, CutlistSpecies>,
  swing: number,
  into: string,
  add: (k: string, v: string, bad?: boolean) => void,
): void {
  const panel = panelBeside(door, railId)?.board
  if (!panel?.panel_fit || grooveWidth === null) return
  const fit = fitPanel(panel, species[panel.species], swing)
  const play = (grooveWidth - panel.dims.t) / 2
  add(
    'Panel in the groove',
    fit.rabbet
      ? `Rabbeted on the front to a ${inT(fit.rabbet.tongue)} tongue, ${inT(fit.rabbet.width)} wide`
      : play > 1e-6
        ? `${inT(play)} of play each side`
        : 'A snug fit, no play',
  )
  const short = fit.bearing < MIN_BEARING - SHORT
  const full = `The full ${inT(fit.grooveDepth)}`
  if (fit.crossGrainVertical) {
    // Grain across the door: the panel moves up and down, so the rail grooves hold it.
    add('Panel into the rail grooves', `${inT(fit.bearing)} at its driest, pinned at mid-height${short ? '; it needs at least 1/4″' : ''}`, short)
    add(
      'If it isn’t pinned',
      `It can drop and leave ${fit.bearingUnpinned > 0 ? inT(fit.bearingUnpinned) : 'nothing'} in the top groove`,
      fit.bearingUnpinned < MIN_BEARING - SHORT,
    )
    add(`Panel into the ${into} grooves`, full)
  } else {
    add(`Panel into the ${into} grooves`, `${inT(fit.bearing)} at its driest${short ? '; it needs at least 1/4″' : ''}`, short)
    add('Panel into the rail grooves', full)
  }
}

// A loose tenon's length: the engine's own, from the cut list row for that rail's loose tenons.
// Null when the engine counts none (a disabled joint).
function looseLength(model: Model, railId: string, species: Record<string, CutlistSpecies>, swing: number): number | null {
  const cut = generateCutlist(model, { species, wasteFactorSolid: 0, wasteFactorSheet: 0, mcSwing: swing })
  const row = cut.rows.find((r) => isLooseRow(r) && r.boardIds.includes(railId))
  return row ? row.finished.l : null
}
