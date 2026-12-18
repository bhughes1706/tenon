import type { HardwareType } from '@tenon/core'

// The library's shelves (server routes/library.ts): pieces saved to start new ones from, and the
// hardware types the tray offers.
export type LibraryShelf = 'doors' | 'cases' | 'drawers' | 'parts' | 'hardware'

// GET /api/library/:id — a piece (its model document) or one hardware type, in `doc`.
export interface LibraryItem {
  id: string
  shelf: string
  name: string
  doc: unknown
  thumbnail: string | null
  created_at: string | null
  updated_at: string | null
  // The key of the built-in starter this item is, or null for one he saved (or saved over): a piece
  // started from a starter is built fresh from How I build (server lib/library.ts freshStarter).
  starter_key?: string | null
}

// What a shelf listing carries: no piece docs (getLibraryItem has them), but a hardware item's
// type, which is all the tray needs.
export interface LibrarySummary {
  id: string
  shelf: string
  name: string
  thumbnail: string | null
  created_at: string | null
  updated_at: string | null
  starter_key?: string | null
  hardware_type?: HardwareType
}

// The routes answer a refusal with a teaching `error` string (400 bad input, 404 unknown id):
// that string is what the thrown Error says, so the screen can show it as is. It carries the status,
// so a reader can tell an entry that isn't there (404) from a library that didn't answer.
export class LibraryError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'LibraryError'
    this.status = status
  }
}

export async function libraryFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init)
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null
    throw new LibraryError(typeof body?.error === 'string' ? body.error : `${init?.method ?? 'GET'} ${url}: ${res.status}`, res.status)
  }
  return res.json() as Promise<T>
}

export const listLibrary = (shelf?: LibraryShelf) =>
  libraryFetch<LibrarySummary[]>(`/api/library${shelf ? `?shelf=${shelf}` : ''}`)

export const getLibraryItem = (id: string) =>
  libraryFetch<LibraryItem>(`/api/library/${id}`)

// A piece from a job onto a shelf: a new item (201), or in place of `replace_id`, which keeps its id (200).
// `block_id`: one door of a cabinet (its block), saved as a door of its own (server Task 16).
export const saveToLibrary = (body: { shelf: string; name: string; model_id: string; replace_id?: string; block_id?: string }) =>
  libraryFetch<LibraryItem>('/api/library', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
