import type { HingeSpec, SlideSpec } from '@tenon/core'
import { libraryFetch } from './libraryApi.js'
import type { LibraryItem } from './libraryApi.js'

// The Hardware page's two requests (server routes/library.ts, build 2a Task 15). A refusal throws a
// LibraryError in the server's own words, as every library request does.

// The fields of a hardware entry to change. A slide or a hinge is sent as only the figures that
// change: the server lays them over the stored ones, figure by figure (lib/library.ts
// updateHardwareEntry). There is no key here: the key is the app's, and the server refuses it.
export interface HardwarePatch {
  name?: string
  unit_cost?: number | null
  supplier?: string | null
  slide?: Partial<SlideSpec>
  hinge?: Partial<HingeSpec>
}

// PUT /api/library/:id/hardware: the entry with `patch` laid over it, as saved.
export const updateHardwareEntry = (id: string, patch: HardwarePatch): Promise<LibraryItem> =>
  libraryFetch<LibraryItem>(`/api/library/${id}/hardware`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ hardware_type: patch }),
  })

// POST /api/library/:id/copy: a new entry of his own, a copy of `id` called `name`.
export const copyHardwareEntry = (id: string, name: string): Promise<LibraryItem> =>
  libraryFetch<LibraryItem>(`/api/library/${id}/copy`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name }),
  })
