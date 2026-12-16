import { describe, it, expect } from 'vitest'
import { ModelSchema, oldStarters, upgradeDoc } from '../../../index.js'

// The three starters the first seeding put on the Doors shelf (build 1, Task 12, ruling R33). The
// server uses them to tell a starter Brian never touched from a door he saved under the same name.

describe('oldStarters', () => {
  it('gives the three old starters, as the library stored them', () => {
    const olds = oldStarters()
    expect(olds.map((s) => s.name)).toEqual(['Three-panel door', 'Shaker cabinet door', 'Slab door'])
    for (const { name, doc } of olds) {
      expect(ModelSchema.safeParse(doc).success).toBe(true)
      expect(doc.name).toBe(name)
      expect(doc).toMatchObject({ doc_version: 2, rev: 0, blocks: [] })
      expect(doc.boards.some((b) => b.generated)).toBe(false) // a shelf keeps no copies
      expect(doc.joints.some((j) => j.generated)).toBe(false)
      expect(doc.piece?.from).toBeNull()
    }
    // The pocket door's middle rail is one board the rules repeat, so its copies are not there yet.
    expect(olds[0].doc.boards.map((b) => b.id)).toContain('brd_rail_mid')
    expect(olds[0].doc.boards.map((b) => b.id)).not.toContain('brd_rail_mid__1')
  })

  it('each converts, as the stored row does at start', () => {
    expect(oldStarters().map((s) => upgradeDoc(s.doc).converted)).toEqual(['frame', 'frame', 'slab'])
    // The pocket door's former copies are ordinary boards after it: its sizes are what is compared.
    const pocket = upgradeDoc(oldStarters()[0].doc).doc
    expect(pocket.boards.map((b) => b.id)).toContain('brd_rail_mid__1')
    expect(pocket.boards.find((b) => b.id === 'brd_stile_l')?.dims).toEqual({ l: 80, w: 5, t: 1.75 })
  })
})
