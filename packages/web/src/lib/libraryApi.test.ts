import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { getLibraryItem, listLibrary, saveToLibrary } from './libraryApi.js'
import { createModel } from './jobsApi.js'

const fetchMock = vi.fn()
const reply = (status: number, body: unknown) => ({ ok: status >= 200 && status < 300, status, json: async () => body })

const item = {
  id: 'lib_door1', shelf: 'doors', name: 'Pocket door, 42 × 80', doc: { name: 'Pocket door' }, thumbnail: null,
  created_at: '2026-12-15T00:00:00.000Z', updated_at: '2026-12-15T00:00:00.000Z',
}

// The method, path and JSON body of the nth fetch.
function call(n = 0): { url: string; method: string; body: unknown; contentType: string | undefined } {
  const [url, init] = fetchMock.mock.calls[n] as [string, RequestInit | undefined]
  return {
    url,
    method: init?.method ?? 'GET',
    body: init?.body === undefined ? undefined : JSON.parse(init.body as string),
    contentType: (init?.headers as Record<string, string> | undefined)?.['Content-Type'],
  }
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('libraryApi', () => {
  it('listLibrary GETs every shelf, or one', async () => {
    const { doc: _doc, ...summary } = item
    fetchMock.mockResolvedValue(reply(200, [summary]))
    expect(await listLibrary()).toEqual([summary])
    expect(call(0)).toMatchObject({ url: '/api/library', method: 'GET', body: undefined })

    await listLibrary('doors')
    expect(call(1)).toMatchObject({ url: '/api/library?shelf=doors', method: 'GET' })
  })

  it('getLibraryItem GETs the item by id', async () => {
    fetchMock.mockResolvedValue(reply(200, item))
    expect(await getLibraryItem('lib_door1')).toEqual(item)
    expect(call()).toMatchObject({ url: '/api/library/lib_door1', method: 'GET' })
  })

  it('saveToLibrary POSTs the piece to a shelf, as new or in place of an item', async () => {
    fetchMock.mockResolvedValueOnce(reply(201, item)).mockResolvedValueOnce(reply(200, item))
    expect(await saveToLibrary({ shelf: 'doors', name: 'Pocket door, 42 × 80', model_id: 'mdl_1' })).toEqual(item)
    expect(call(0)).toEqual({
      url: '/api/library', method: 'POST', contentType: 'application/json',
      body: { shelf: 'doors', name: 'Pocket door, 42 × 80', model_id: 'mdl_1' },
    })

    await saveToLibrary({ shelf: 'doors', name: 'Pocket door, 42 × 80', model_id: 'mdl_1', replace_id: 'lib_door1' })
    expect(call(1).body).toEqual({ shelf: 'doors', name: 'Pocket door, 42 × 80', model_id: 'mdl_1', replace_id: 'lib_door1' })
  })

  it('throws with the server’s error text on a non-2xx answer', async () => {
    fetchMock.mockResolvedValueOnce(reply(404, { error: 'No library item lib_nope. list_library shows the items.' }))
    await expect(getLibraryItem('lib_nope')).rejects.toThrow('No library item lib_nope. list_library shows the items.')

    fetchMock.mockResolvedValueOnce(reply(400, { error: 'shelf must be one of doors, cases, drawers, parts, hardware.' }))
    await expect(saveToLibrary({ shelf: 'tables', name: 'x', model_id: 'mdl_1' })).rejects.toThrow(
      'shelf must be one of doors, cases, drawers, parts, hardware.',
    )

    fetchMock.mockResolvedValueOnce(reply(500, 'not json'))
    await expect(listLibrary('doors')).rejects.toThrow('GET /api/library?shelf=doors: 500')
  })
})

describe('createModel', () => {
  it('POSTs a new piece, from a library item when given one', async () => {
    const row = { id: 'mdl_new', job_id: 'job_1', name: 'Slab door', rev: 1, thumbnail: null, created_at: '', updated_at: '' }
    fetchMock.mockResolvedValue(reply(201, row))
    expect(await createModel({ name: 'Slab door', job_id: 'job_1', from_library_id: 'lib_slab' })).toEqual(row)
    expect(call()).toEqual({
      url: '/api/models', method: 'POST', contentType: 'application/json',
      body: { name: 'Slab door', job_id: 'job_1', from_library_id: 'lib_slab' },
    })
  })

  it('a refusal says what the server said: its words, not the request or the status', async () => {
    const words = '"Base cabinet, drawer over door" can\'t be built with How I build as it is: Top rail engages Left stile by only 0.438″.'
    fetchMock.mockResolvedValueOnce(reply(400, { error: words }))
    const refused = await createModel({ name: 'B18', job_id: 'job_1', from_library_id: 'lib_b18' }).catch((e: unknown) => e)
    expect(refused).toBeInstanceOf(Error)
    expect((refused as Error).message).toBe(words)
    expect((refused as Error).message).not.toMatch(/POST|\/api\/models|400/)
  })

  it('with no words from the server, it says which request failed', async () => {
    fetchMock.mockResolvedValueOnce(reply(500, 'not json'))
    await expect(createModel({ name: 'B18' })).rejects.toThrow('POST /api/models: 500')
    fetchMock.mockResolvedValueOnce({ ok: false, status: 502, json: async () => Promise.reject(new SyntaxError('Unexpected token')) })
    await expect(createModel({ name: 'B18' })).rejects.toThrow('POST /api/models: 502')
    fetchMock.mockResolvedValueOnce(reply(400, { error: '  ' }))
    await expect(createModel({ name: 'B18' })).rejects.toThrow('POST /api/models: 400')
  })
})
