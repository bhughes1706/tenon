import { useEffect, useState } from 'react'

export interface Species {
  id: string
  common_name: string
  botanical: string | null
  kind: 'solid' | 'sheet'
  cost_bf: number
  thicknesses: string[]
  shrink_tan_pct: number | null
  shrink_rad_pct: number | null // the /api/species rows already carry the column
}

let cache: Species[] | null = null
let inflight: Promise<Species[]> | null = null
let generation = 0 // bumped by resetSpecies, so a read still on its way from before it is not kept

// Forgets the list, for a test whose server lists other species.
export function resetSpecies(): void {
  generation++
  cache = null
  inflight = null
}

export function getSpecies(): Promise<Species[]> {
  if (cache) return Promise.resolve(cache)
  if (!inflight) {
    const mine = generation
    inflight = fetch('/api/species')
      .then((res) => {
        if (!res.ok) throw new Error(`species: ${res.status}`)
        return res.json() as Promise<Species[]>
      })
      .then((rows) => {
        if (mine === generation) cache = rows
        return rows
      })
      .finally(() => {
        if (mine === generation) inflight = null
      })
  }
  return inflight
}

// Small shared hook — the species list is static for a session, so one cached
// fetch backs the Add Board dialog and the Inspector species picker.
export function useSpecies(): Species[] {
  const [species, setSpecies] = useState<Species[]>(cache ?? [])
  useEffect(() => {
    let cancelled = false
    getSpecies()
      .then((rows) => {
        if (!cancelled) setSpecies(rows)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])
  return species
}
