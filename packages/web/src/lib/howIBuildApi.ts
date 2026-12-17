import type { ShopDefaults } from '@tenon/core'

// "How I build": the shop's defaults, which every new part starts from. GET /api/how-i-build gives
// the whole set; PUT takes a full or partial one, merges it into what is stored (a section's own
// settings one by one) and gives the saved whole back. A refusal is a 400 with the reason in plain
// words, which is what a failed call here throws.

// The settings to change, by section.
export interface ShopPatch {
  joints?: Partial<ShopDefaults['joints']>
  doors?: Partial<ShopDefaults['doors']>
  cases?: Partial<ShopDefaults['cases']>
  drawers?: Partial<ShopDefaults['drawers']>
}

async function answer(res: Response): Promise<ShopDefaults> {
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null
    throw new Error(typeof body?.error === 'string' && body.error ? body.error : `the server answered ${res.status}`)
  }
  return (await res.json()) as ShopDefaults
}

export async function getHowIBuild(): Promise<ShopDefaults> {
  return answer(await fetch('/api/how-i-build'))
}

export async function putHowIBuild(patch: ShopPatch): Promise<ShopDefaults> {
  return answer(
    await fetch('/api/how-i-build', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  )
}
