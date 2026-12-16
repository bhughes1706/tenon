import { describe, it, expect } from 'vitest'
import { removeSplit, seqIds, SHOP_DEFAULTS } from '@tenon/core'
import type { Model } from '@tenon/core'
import { describeChanges } from '../model/changes.js'
import { cutView } from '../model/cutView.js'
import type { CutRowView } from '../model/cutView.js'
import { readDoor } from '../model/door.js'
import type { Door, JointKind } from '../model/door.js'
import { jointKindOps, midRailsOps, numberOps, speciesOps } from '../model/doorOps.js'
import { cutOf, change, SPECIES, SWING, starter } from './fixtures.js'

// "What changed in the cut list" (digest §2.13): the sentences between two cut lists.

const must = <T>(v: T | null | undefined): T => {
  if (v == null) throw new Error('expected a value')
  return v
}
const doorOf = (m: Model): Door => must(readDoor(m))
const rowsOf = (m: Model): CutRowView[] => cutView(m, readDoor(m), cutOf(m), SPECIES, SWING).rows
const withNumber = (m: Model, key: string, value: number): Model => change(m, numberOps(m, key, value))
const withKind = (m: Model, group: string, kind: JointKind): Model => change(m, jointKindOps(m, doorOf(m), group, kind))
const withMids = (m: Model, count: number): Model => change(m, midRailsOps(m, count, SHOP_DEFAULTS, seqIds('t')))
const changes = (before: Model, after: Model): string[] => describeChanges(rowsOf(before), rowsOf(after))

const row = (key: string, name: string, qty: number, l: number, w: number, t: number): CutRowView => ({
  key, name, partId: key, qty, l, w, t, notes: [], warn: null, boardIds: [],
})

describe('describeChanges: the door the screen changes', () => {
  const base = starter('Three-panel door')

  it('says nothing when nothing changed', () => {
    expect(changes(base, base)).toEqual([])
  })

  it('a narrower door: every rail and the panels get shorter', () => {
    expect(changes(base, withNumber(base, 'size.0', 36))).toEqual([
      'Top rail: 32″ long (was 38″)',
      'Bottom rail: 32″ long (was 38″)',
      // A row is named with its parts' names (core's partNames), each once.
      'Lock rail, Intermediate rail: 32″ long (was 38″)',
      'Panel, bottom section, Panel, middle section, Panel, top section: 26 7/8″ long (was 32 7/8″)',
    ])
  })

  it('a stub tenon on the top rail makes only the top rail longer', () => {
    expect(changes(base, withKind(base, 'top', 'stub'))).toEqual(['Top rail: 33″ long (was 38″)'])
  })

  it('a tenon 1/16″ longer: 38 becomes 38 1/8', () => {
    const longer = withNumber(base, 'tenon_len', 3.0625)
    expect(changes(base, longer)[0]).toBe('Top rail: 38 1/8″ long (was 38″)')
  })

  it('a third middle rail: more rails, narrower panels', () => {
    // The new panel is made as a new split makes one (its glue-up the shop's), so it is a row of its own.
    expect(changes(base, withMids(base, 3))).toEqual([
      'Intermediate rail 3, Intermediate rail 2, Intermediate rail 1: 3 now (was 2)',
      'Panel, row 4 from the top, Panel, row 3 from the top, Panel, row 1 from the top: 13 5/16″ wide (was 19 1/32″)',
      'Panel, row 2 from the top: added',
    ])
  })

  it('the last middle rail removed: the panel changes, the rail is gone', () => {
    const one = withMids(base, 1)
    const none = change(one, removeSplit(one, 'blk_three_panel_1', 'sec_three_panel_1'))
    // The one panel left is made as a new one is, its grain up the door.
    expect(changes(one, none)).toEqual([
      'Panel: 1 now (was 2), 65 7/8″ long (was 32 7/8″), 32 1/2″ wide (was 30 9/16″)',
      'Intermediate rail: gone',
    ])
  })

  it('cherry instead of oak: the panels move less', () => {
    const cherry = change(base, speciesOps(base, 'spc_black_cherry'))
    expect(changes(base, cherry)).toEqual(['Panel, bottom section, Panel, middle section, Panel, top section: 19 5/32″ wide (was 19 1/32″)'])
  })

  it('a loose tenon adds a row', () => {
    expect(changes(base, withKind(base, 'top', 'loose'))).toEqual([
      'Top rail: 32″ long (was 38″)',
      'Loose tenons for the top rail: added',
    ])
  })

  it('and taking it away says the row is gone', () => {
    const loose = withKind(base, 'top', 'loose')
    expect(changes(loose, base)).toEqual(['Top rail: 38″ long (was 32″)', 'Loose tenons for the top rail: gone'])
  })
})

describe('describeChanges: the wording', () => {
  const was = [row('a', 'Top rail', 1, 38, 5, 1.75), row('b', 'Panels', 3, 32.875, 19 + 1 / 32, 0.5), row('c', 'Stiles', 2, 80, 5, 1.75)]

  it('writes the count, then the length, width and thickness, each with what it was', () => {
    const now = [row('a', 'Top rail', 2, 33, 4.5, 1), was[1], was[2]]
    expect(describeChanges(was, now)).toEqual(['Top rail: 2 now (was 1), 33″ long (was 38″), 4 1/2″ wide (was 5″), 1″ thick (was 1 3/4″)'])
  })

  it('lists changed and new rows in the new list’s order, then the old rows that went', () => {
    const now = [row('d', 'Rail', 1, 10, 2, 1), row('a', 'Top rail', 1, 39, 5, 1.75), row('b', 'Panels', 3, 32.875, 19 + 1 / 32, 0.5)]
    expect(describeChanges(was, now)).toEqual(['Rail: added', 'Top rail: 39″ long (was 38″)', 'Stiles: gone'])
  })

  it('names a row as the new list does', () => {
    const now = [was[0], row('b', 'Panel', 1, 32.875, 40, 0.5), was[2]]
    expect(describeChanges(was, now)).toEqual(['Panel: 1 now (was 3), 40″ wide (was 19 1/32″)'])
  })

  it('compares to 1/64″, so a difference under half of that is no change', () => {
    const near = [row('a', 'Top rail', 1, 38 + 1 / 200, 5 - 1 / 200, 1.75), was[1], was[2]]
    expect(describeChanges(was, near)).toEqual([])
    const apart = [row('a', 'Top rail', 1, 38 + 1 / 64, 5, 1.75), was[1], was[2]]
    expect(describeChanges(was, apart)).toEqual(['Top rail: 38 1/32″ long (was 38″)'])
  })

  it('from nothing every row is added, and to nothing every row is gone', () => {
    expect(describeChanges([], was.slice(0, 2))).toEqual(['Top rail: added', 'Panels: added'])
    expect(describeChanges(was.slice(0, 2), [])).toEqual(['Top rail: gone', 'Panels: gone'])
  })
})
