import { Router } from 'express'
import type { Response } from 'express'
import {
  LibraryError, copyHardwareEntry, deleteLibraryItem, getLibraryItem, listLibrary, renameLibraryItem, saveToLibrary,
  unknownItemMessage, updateHardwareEntry,
} from '../lib/library.js'

// Thin REST adapters over lib/library.ts — the same service backs the MCP library tools. Bad
// input answers 400 and an unknown id 404, each with a teaching `error` string (§11.4).
const router: Router = Router()

// Runs a handler body, turning the service's LibraryError into its status and message; anything
// else is a real fault and goes on to the terminal error handler.
function guarded(res: Response, body: () => void): void {
  try {
    body()
  } catch (e) {
    if (e instanceof LibraryError) {
      res.status(e.status).json({ error: e.message })
      return
    }
    throw e
  }
}

// A body field that must be a string when it is there (null counts as not there).
function optionalString(body: Record<string, unknown>, key: string): string | undefined {
  const v = body[key]
  if (v === undefined || v === null) return undefined
  if (typeof v !== 'string') throw new LibraryError(`${key} must be a string (an id), not ${typeof v}.`)
  return v
}

// GET /api/library?shelf=doors — the shelf's items without their piece docs (a hardware item
// carries its type as hardware_type, and each item its starter_key); no shelf lists them all.
router.get('/', (req, res) => {
  guarded(res, () => {
    const { shelf } = req.query as Record<string, string | undefined>
    res.json(listLibrary(shelf))
  })
})

router.get('/:id', (req, res) => {
  const item = getLibraryItem(req.params.id)
  if (!item) return res.status(404).json({ error: unknownItemMessage(req.params.id) })
  res.json(item)
})

// POST /api/library { shelf, name, model_id? | hardware_type?, replace_id?, block_id? } — exactly one
// of model_id (a piece from a job) and hardware_type. With replace_id the item of that id is
// overwritten (same id) and 200 is answered; otherwise a new item and 201. With block_id (and
// model_id, shelf doors) the one door of the piece is saved, as a door on its own.
router.post('/', (req, res) => {
  guarded(res, () => {
    const body = (req.body ?? {}) as Record<string, unknown>
    const replaceId = optionalString(body, 'replace_id')
    const item = saveToLibrary({
      shelf: body.shelf as string,
      name: body.name as string,
      modelId: optionalString(body, 'model_id'),
      hardwareType: body.hardware_type,
      replaceId,
      blockId: optionalString(body, 'block_id'),
    })
    res.status(replaceId ? 200 : 201).json(item)
  })
})

// PUT /api/library/:id/hardware { hardware_type: { ...fields to change } } — a hardware entry edited,
// merged one level (lib/library.ts updateHardwareEntry): what is sent replaces those fields, a slide or a
// hinge laid over the one stored figure by figure (null takes it away), and the whole is checked as a
// hardware type (400, in the schema's words, when it isn't). A patch naming the key is refused (400): it
// is the app's. Answers the item. Only the hardware shelf; no model is changed.
router.put('/:id/hardware', (req, res) => {
  guarded(res, () => {
    const body = (req.body ?? {}) as Record<string, unknown>
    const item = updateHardwareEntry(req.params.id, body.hardware_type)
    if (!item) return res.status(404).json({ error: unknownItemMessage(req.params.id) })
    res.json(item)
  })
})

// POST /api/library/:id/copy { name } — a hardware entry copied as a new one of his own (201): no key.
router.post('/:id/copy', (req, res) => {
  guarded(res, () => {
    const body = (req.body ?? {}) as Record<string, unknown>
    const item = copyHardwareEntry(req.params.id, body.name)
    if (!item) return res.status(404).json({ error: unknownItemMessage(req.params.id) })
    res.status(201).json(item)
  })
})

router.patch('/:id', (req, res) => {
  guarded(res, () => {
    const body = (req.body ?? {}) as Record<string, unknown>
    const item = renameLibraryItem(req.params.id, body.name as string)
    if (!item) return res.status(404).json({ error: unknownItemMessage(req.params.id) })
    res.json(item)
  })
})

// DELETE /api/library/:id — a model made from the item keeps its own copy and is not touched.
router.delete('/:id', (req, res) => {
  if (!deleteLibraryItem(req.params.id)) return res.status(404).json({ error: unknownItemMessage(req.params.id) })
  res.status(204).end()
})

export default router
