import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import pino from 'pino'
import path from 'path'
import fs from 'fs'
import type { Request, Response } from 'express'
import { getDb } from '../db.js'
import { emitSse } from '../sse.js'
import { processPhoto } from '../lib/processPhoto.js'
import {
  applyOpsCommit, createModel, getCutlist, listModels, loadModel, validateModel,
} from '../lib/modelService.js'
import { renderModelView, RENDER_VIEWS } from '../lib/renderView.js'
import {
  LIBRARY_SHELVES, LibraryError, getLibraryItem, listLibrary, saveToLibrary, unknownItemMessage,
} from '../lib/library.js'
import {
  makeJobId, makeClientId, makeNoteId, makeTimeLogId, makePhotoId, HardwareTypeSchema, OpSchema, withNames,
} from '@tenon/core'
import type { Op } from '@tenon/core'
import { err, text, type ContentBlock } from './reply.js'
import { registerLayoutTools } from './layoutTools.js'
import { registerCabinetTools } from './cabinetTools.js'

// §16.6: append mutating tool calls to mcp-audit.log (pino NDJSON).
// sync:true — this is an audit trail, so it must survive a crash. The default
// async destination buffers and would drop the most recent lines on the exact
// failure you'd want them for; the write volume here is far too low to care about
// the throughput cost of synchronous writes.
export function makeAuditLog(dataDir: string): pino.Logger {
  return pino({ level: 'info' }, pino.destination({ dest: path.join(dataDir, 'mcp-audit.log'), sync: true }))
}

// A raw batch as apply_model_ops commits it. On a model with blocks (a door, a cabinet) the batch is
// run through core's withNames first, as the screen runs every batch it sends (useCommit): the hinges,
// glue-up and drawer supports it calls for, and the renames and relabels, come in the same batch, so it
// is still one rev and one undo step, and the cabinet ends as the same batch from the screen leaves it.
// A batch that doesn't parse goes on as it was sent, so validateOps' teaching per-op errors come back,
// and so does one sent at a stale rev, which applyOpsCommit refuses anyway. The layout and cabinet
// tools don't come this way: their edit functions already end with withNames.
export function connectorBatch(modelId: string, expectedRev: number, ops: unknown[]): unknown[] {
  const model = loadModel(modelId)
  if (!model?.blocks?.length || model.rev !== expectedRev) return ops
  const parsed: Op[] = []
  for (const raw of ops) {
    const one = OpSchema.safeParse(raw)
    if (!one.success) return ops
    parsed.push(one.data)
  }
  return withNames(model, parsed)
}

function buildMcpServer(auditLog: pino.Logger, dataDir: string): McpServer {
  const server = new McpServer({ name: 'tenon', version: '0.0.1' })

  // ── list_jobs ─────────────────────────────────────────────────────────────
  server.registerTool('list_jobs', {
    description: 'List jobs with summary counts. Optionally filter by status.',
    inputSchema: {
      status: z.enum(['lead', 'bid', 'accepted', 'in_progress', 'delivered', 'paid', 'archived']).optional(),
    },
  }, async ({ status }) => {
    const db = getDb()
    const params: string[] = []
    let sql = `
      SELECT j.id, j.title, j.status, j.due_date, j.payment_status,
             c.name AS client_name,
             (SELECT COUNT(*) FROM notes    WHERE job_id = j.id) AS note_count,
             (SELECT COUNT(*) FROM photos   WHERE job_id = j.id) AS photo_count,
             (SELECT COUNT(*) FROM models   WHERE job_id = j.id) AS model_count
      FROM jobs j LEFT JOIN clients c ON j.client_id = c.id`
    if (status) { sql += ' WHERE j.status = ?'; params.push(status) }
    sql += ' ORDER BY j.created_at DESC'
    const jobs = db.prepare(sql).all(...params)
    return { content: [text(jobs)] }
  })

  // ── get_job ───────────────────────────────────────────────────────────────
  server.registerTool('get_job', {
    description: 'Get a job by ID — includes notes, time summary by category, photo index, and model ids.',
    inputSchema: { job_id: z.string() },
  }, async ({ job_id }) => {
    const db = getDb()
    const job = db.prepare(
      'SELECT j.*, c.name AS client_name FROM jobs j LEFT JOIN clients c ON j.client_id = c.id WHERE j.id = ?'
    ).get(job_id)
    if (!job) return err('job not found')
    const notes = db.prepare('SELECT * FROM notes WHERE job_id = ? ORDER BY created_at DESC').all(job_id)
    const timeByCategory = db.prepare(
      'SELECT category, SUM(minutes) AS total_minutes FROM time_logs WHERE job_id = ? GROUP BY category'
    ).all(job_id)
    const photos = db.prepare(
      "SELECT id, caption, taken_at, uploaded_at FROM photos WHERE job_id = ? ORDER BY COALESCE(taken_at, uploaded_at) DESC"
    ).all(job_id)
    const models = db.prepare('SELECT id, name, rev FROM models WHERE job_id = ?').all(job_id)
    return { content: [text({ ...job as object, notes, time_by_category: timeByCategory, photos, models })] }
  })

  // ── create_job ────────────────────────────────────────────────────────────
  server.registerTool('create_job', {
    description: 'Create a job. If client_name is given, matches an existing client (case-insensitive) or creates one.',
    inputSchema: {
      title: z.string(),
      client_name: z.string().optional(),
      status: z.enum(['lead', 'bid', 'accepted', 'in_progress', 'delivered', 'paid', 'archived']).optional(),
      due_date: z.string().optional(),
      notes: z.string().optional(),
    },
  }, async ({ title, client_name, status = 'lead', due_date, notes }) => {
    auditLog.info({ tool: 'create_job', title, client_name }, 'mcp mutating call')
    const db = getDb()
    let clientId: string | null = null
    const id = makeJobId()
    const now = new Date().toISOString()
    db.transaction(() => {
      if (client_name) {
        const existing = db.prepare('SELECT id FROM clients WHERE LOWER(name) = LOWER(?)').get(client_name) as { id: string } | undefined
        if (existing) {
          clientId = existing.id
        } else {
          clientId = makeClientId()
          db.prepare('INSERT INTO clients (id, name, created_at) VALUES (?, ?, ?)').run(clientId, client_name, now)
        }
      }
      db.prepare(
        'INSERT INTO jobs (id, client_id, title, status, due_date, notes, payment_status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).run(id, clientId, title, status, due_date ?? null, notes ?? null, 'unpaid', now, now)
    })()
    emitSse('job_changed', { id, event: 'created' })
    return { content: [text(db.prepare('SELECT * FROM jobs WHERE id = ?').get(id))] }
  })

  // ── update_job ────────────────────────────────────────────────────────────
  server.registerTool('update_job', {
    description:
      'Patch job fields. All fields are optional; omitted fields keep their current value. ' +
      'Nullable fields such as due_date cannot be cleared through this tool — sending an empty ' +
      'string stores the literal empty string, not NULL.',
    inputSchema: {
      job_id: z.string(),
      title: z.string().optional(),
      status: z.enum(['lead', 'bid', 'accepted', 'in_progress', 'delivered', 'paid', 'archived']).optional(),
      due_date: z.string().optional(),
      notes: z.string().optional(),
      deposit_pct: z.number().min(0).max(100).optional(),
      deposit_paid_at: z.string().optional(),
      payment_status: z.enum(['unpaid', 'deposit_received', 'paid_in_full']).optional(),
    },
  }, async ({ job_id, title, status, due_date, notes, deposit_pct, deposit_paid_at, payment_status }) => {
    auditLog.info({ tool: 'update_job', job_id }, 'mcp mutating call')
    const db = getDb()
    if (!db.prepare('SELECT id FROM jobs WHERE id = ?').get(job_id)) return err('job not found')
    // COALESCE patch: omitted/null fields keep their current value. There is no
    // way to explicitly clear a nullable field (e.g. due_date) via this tool.
    const now = new Date().toISOString()
    db.prepare(`UPDATE jobs SET
      title          = COALESCE(?, title),
      status         = COALESCE(?, status),
      due_date       = COALESCE(?, due_date),
      notes          = COALESCE(?, notes),
      deposit_pct    = COALESCE(?, deposit_pct),
      deposit_paid_at = COALESCE(?, deposit_paid_at),
      payment_status = COALESCE(?, payment_status),
      updated_at     = ?
      WHERE id = ?`).run(
      title ?? null, status ?? null, due_date ?? null, notes ?? null,
      deposit_pct ?? null, deposit_paid_at ?? null, payment_status ?? null,
      now, job_id,
    )
    emitSse('job_changed', { id: job_id, event: 'updated' })
    return { content: [text(db.prepare('SELECT * FROM jobs WHERE id = ?').get(job_id))] }
  })

  // ── log_note ──────────────────────────────────────────────────────────────
  server.registerTool('log_note', {
    description: 'Append a note to a job.',
    inputSchema: {
      job_id: z.string(),
      body: z.string(),
    },
  }, async ({ job_id, body }) => {
    auditLog.info({ tool: 'log_note', job_id }, 'mcp mutating call')
    const db = getDb()
    if (!db.prepare('SELECT id FROM jobs WHERE id = ?').get(job_id)) return err('job not found')
    const id = makeNoteId()
    db.prepare('INSERT INTO notes (id, job_id, body, created_at) VALUES (?, ?, ?, ?)').run(id, job_id, body, new Date().toISOString())
    emitSse('job_changed', { id: job_id, event: 'note_added' })
    return { content: [text(db.prepare('SELECT * FROM notes WHERE id = ?').get(id))] }
  })

  // ── log_time ──────────────────────────────────────────────────────────────
  server.registerTool('log_time', {
    description: 'Log time on a job. category: design|milling|joinery|assembly|finishing|install|other.',
    inputSchema: {
      job_id: z.string(),
      minutes: z.number().int().positive(),
      category: z.enum(['design', 'milling', 'joinery', 'assembly', 'finishing', 'install', 'other']).optional(),
      note: z.string().optional(),
    },
  }, async ({ job_id, minutes, category, note }) => {
    auditLog.info({ tool: 'log_time', job_id, minutes }, 'mcp mutating call')
    const db = getDb()
    if (!db.prepare('SELECT id FROM jobs WHERE id = ?').get(job_id)) return err('job not found')
    const id = makeTimeLogId()
    db.prepare('INSERT INTO time_logs (id, job_id, minutes, category, note, logged_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, job_id, minutes, category ?? null, note ?? null, new Date().toISOString())
    emitSse('job_changed', { id: job_id, event: 'time_logged' })
    return { content: [text(db.prepare('SELECT * FROM time_logs WHERE id = ?').get(id))] }
  })

  // ── get_photos ────────────────────────────────────────────────────────────
  server.registerTool('get_photos', {
    description: 'Get photos for a job. Returns thumbnail images as base64 image blocks plus metadata. Use since/limit for pagination.',
    inputSchema: {
      job_id: z.string(),
      since: z.string().optional(),
      limit: z.number().int().positive().max(20).default(6),
    },
  }, async ({ job_id, since, limit }) => {
    const db = getDb()
    if (!db.prepare('SELECT id FROM jobs WHERE id = ?').get(job_id)) return err('job not found')

    // `since` is a pagination cursor, so it MUST filter on the same expression the
    // rows are ordered by — otherwise a client paginating on the last row's
    // timestamp skips or duplicates photos taken and uploaded at different times.
    const params: unknown[] = [job_id]
    let sql = 'SELECT * FROM photos WHERE job_id = ?'
    if (since) { sql += ' AND COALESCE(taken_at, uploaded_at) > ?'; params.push(since) }
    sql += ' ORDER BY COALESCE(taken_at, uploaded_at) DESC LIMIT ?'
    params.push(limit)

    type PhotoRow = { id: string; path: string; thumb_path: string | null; caption: string | null; taken_at: string | null; uploaded_at: string }
    const photos = db.prepare(sql).all(...params) as PhotoRow[]

    if (photos.length === 0) return { content: [text({ message: 'no photos', job_id })] }

    const content: ContentBlock[] = []
    for (const photo of photos) {
      let imageBlock: ContentBlock | null = null
      let thumbMissing = false
      if (photo.thumb_path) {
        const abs = path.isAbsolute(photo.thumb_path) ? photo.thumb_path : path.join(dataDir, photo.thumb_path)
        if (fs.existsSync(abs)) {
          imageBlock = { type: 'image', data: fs.readFileSync(abs).toString('base64'), mimeType: 'image/webp' }
        } else {
          // The row exists but the thumb file is gone — flag it so Claude doesn't
          // narrate a photo set as if it saw an image that wasn't returned.
          thumbMissing = true
        }
      }
      content.push(text({
        id: photo.id, caption: photo.caption, taken_at: photo.taken_at, uploaded_at: photo.uploaded_at,
        ...(thumbMissing ? { thumb_missing: true } : {}),
      }))
      if (imageBlock) content.push(imageBlock)
    }
    return { content }
  })

  // ── upload_photo ──────────────────────────────────────────────────────────
  server.registerTool('upload_photo', {
    description: 'Upload a photo for a job. image must be base64-encoded JPEG or PNG. Generates a 512px WebP thumbnail and extracts EXIF date.',
    inputSchema: {
      job_id: z.string(),
      image: z.string().min(1),
      caption: z.string().optional(),
    },
  }, async ({ job_id, image, caption }) => {
    auditLog.info({ tool: 'upload_photo', job_id }, 'mcp mutating call')
    const db = getDb()
    if (!db.prepare('SELECT id FROM jobs WHERE id = ?').get(job_id)) return err('job not found')

    // Buffer.from(_, 'base64') never throws — it silently drops non-base64 chars —
    // so the only cheap check here is "did anything decode". Real format validation
    // (is it actually a JPEG/PNG) happens in processPhoto via sharp below.
    const buf = Buffer.from(image, 'base64')
    if (buf.length === 0) return err('invalid base64 image data: decoded to an empty buffer')

    const photoId = makePhotoId()
    let result
    try {
      result = await processPhoto(buf, dataDir, job_id, photoId)
    } catch (e) {
      return err(`image processing failed: ${e instanceof Error ? e.message : String(e)}`)
    }

    const now = new Date().toISOString()
    try {
      db.prepare('INSERT INTO photos (id, job_id, path, thumb_path, caption, taken_at, uploaded_at, exif) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(photoId, job_id, result.photoPath, result.thumbPath, caption ?? null, result.takenAt, now, result.exifJson)
    } catch (e) {
      for (const p of [result.photoPath, result.thumbPath]) {
        try { fs.unlinkSync(path.join(dataDir, p)) } catch { /* already gone */ }
      }
      return err(`database insert failed: ${e instanceof Error ? e.message : String(e)}`)
    }
    emitSse('photo_added', { job_id, photo_id: photoId })
    return { content: [text(db.prepare('SELECT * FROM photos WHERE id = ?').get(photoId))] }
  })

  // ── Model tools (§11.2 / §11.4 — the parametric edit loop) ─────────────────
  // All of these are thin adapters over lib/modelService.ts — the SAME pipeline
  // the REST routes use, so the §4.2 response shape can't drift between surfaces.

  // ── list_models ───────────────────────────────────────────────────────────
  server.registerTool('list_models', {
    description: 'List parametric models with board/joint counts. Optionally filter by job_id.',
    inputSchema: { job_id: z.string().optional() },
  }, async ({ job_id }) => {
    return { content: [text(listModels(job_id))] }
  })

  // ── get_model ─────────────────────────────────────────────────────────────
  server.registerTool('get_model', {
    description: 'Get a model document (§3): boards (dims/species/transform/edge_grooves), joints (type/a/b/params/enabled), groups, rev. Use the returned rev as expected_rev for apply_model_ops.',
    inputSchema: { model_id: z.string() },
  }, async ({ model_id }) => {
    const model = loadModel(model_id)
    if (!model) return err('model not found — use list_models for valid ids')
    return { content: [text(model)] }
  })

  // ── create_model ──────────────────────────────────────────────────────────
  server.registerTool('create_model', {
    description:
      'Create a parametric model, optionally attached to a job. Returns the model row incl. id and rev 0. ' +
      'Empty by default; with from_library_id it is the job\'s own copy of a library item (a door from the ' +
      'Doors shelf — list_library shows the ids): the item\'s boards, joints, openings and hardware keep ' +
      'their ids, piece.from says where it came from, and later edits to the library item never reach it. ' +
      'A hardware item is refused (it goes on a part with add_hardware). When the job already holds models, ' +
      'the new one is a new piece beside them; none of them is touched.',
    inputSchema: {
      name: z.string().min(1),
      job_id: z.string().optional(),
      from_library_id: z.string().optional(),
    },
  }, async ({ name, job_id, from_library_id }) => {
    auditLog.info({ tool: 'create_model', name, job_id, from_library_id }, 'mcp mutating call')
    if (job_id && !getDb().prepare('SELECT id FROM jobs WHERE id = ?').get(job_id)) {
      return err('job not found — use list_jobs for valid ids')
    }
    try {
      return { content: [text(createModel(name, job_id ?? null, from_library_id ?? null).row)] }
    } catch (e) {
      if (e instanceof LibraryError) return err(e.message)
      throw e
    }
  })

  // ── Library tools (designer part A, Task 11) ──────────────────────────────
  // Thin adapters over lib/library.ts — the SAME service the REST routes use.

  // ── list_library ──────────────────────────────────────────────────────────
  server.registerTool('list_library', {
    description:
      'List the library\'s items: pieces (shelves doors, cases, drawers, parts) and hardware types (shelf ' +
      'hardware), oldest first. Optionally one shelf. Each item has id (lib_...), shelf, name and dates; a ' +
      'hardware item also carries its type as hardware_type. Use get_library_item for a piece\'s document and ' +
      'create_model with from_library_id to make a model from one.',
    inputSchema: { shelf: z.enum(LIBRARY_SHELVES).optional() },
  }, async ({ shelf }) => {
    return { content: [text(listLibrary(shelf))] }
  })

  // ── get_library_item ──────────────────────────────────────────────────────
  server.registerTool('get_library_item', {
    description:
      'Get a library item by id, with its doc: a piece\'s model document (generated copies left out; the ' +
      'rules make them again) or a hardware item\'s hardware type.',
    inputSchema: { id: z.string() },
  }, async ({ id }) => {
    const item = getLibraryItem(id)
    if (!item) return err(unknownItemMessage(id))
    return { content: [text(item)] }
  })

  // ── save_to_library ───────────────────────────────────────────────────────
  server.registerTool('save_to_library', {
    description:
      'Put something on a library shelf. Give exactly one of model_id (a piece from a job, for the doors, ' +
      'cases, drawers or parts shelf) and hardware_type (for the hardware shelf). The piece is stored as its own ' +
      'copy — the model stays as it is — without the rules\' generated copies, at rev 0, and is refused while ' +
      'the rules are refusing it. A cabinet goes on the cases shelf. block_id (with model_id, shelf "doors") saves ' +
      'just that door of the piece, taken out as a door on its own: a door in a cabinet, whose block ids ' +
      'get_cabinet gives, so the next cabinet can be given its style. replace_id overwrites that item (same id) ' +
      'instead of adding one; models already made from it are not touched. Returns the item.',
    inputSchema: {
      shelf: z.enum(LIBRARY_SHELVES),
      name: z.string().min(1),
      model_id: z.string().optional(),
      block_id: z.string().describe('A door\'s block id (blk_…) in the piece: save just that door').optional(),
      hardware_type: HardwareTypeSchema.optional(),
      replace_id: z.string().optional(),
    },
  }, async ({ shelf, name, model_id, block_id, hardware_type, replace_id }) => {
    auditLog.info({ tool: 'save_to_library', shelf, name, model_id, block_id, replace_id }, 'mcp mutating call')
    try {
      return {
        content: [text(saveToLibrary({
          shelf, name, modelId: model_id, hardwareType: hardware_type, replaceId: replace_id, blockId: block_id,
        }))],
      }
    } catch (e) {
      if (e instanceof LibraryError) return err(e.message)
      throw e
    }
  })

  // ── apply_model_ops ───────────────────────────────────────────────────────
  server.registerTool('apply_model_ops', {
    description:
      'Apply a validated op batch to a model (add_board, update_board, transform_board, duplicate_board, ' +
      'remove_board, add_joint, update_joint, remove_joint, group, ungroup, set_model_meta, and the rule ops ' +
      'below). expected_rev must equal ' +
      'the current rev (optimistic concurrency — refetch via get_model on conflict). The batch is ' +
      'transactional: any invalid op rejects the whole batch with teaching errors (§4.2). The response ' +
      'is the §4.2 OpResult: {ok, rev, applied, warnings, errors, rule_errors} — ok:false explains exactly what was ' +
      'wrong; warnings are persistent lint (unresolved collisions, failed joint preconditions).\n' +
      'A board\'s kind (add_board, update_board) is board, sheet, panel or glass: glass is a pane that is bought cut ' +
      'to size, so the cut list gives it its own group, with no wood, board feet or cost.\n' +
      'Rule ops (parts that remember where they go; every batch is evaluated before it is accepted, and a ' +
      'refusal from the rules comes back in rule_errors as {code, msg, boards, joints} beside its error string; ' +
      'refusals the model already had before the batch never refuse it, and are still listed in rule_errors):\n' +
      '- set_piece_size {size: [w, h, d], from?: {library_id, name} | null}: the piece\'s outside box; creates the piece when there is none. from says which library item the piece was started from; left out, it is left as it is.\n' +
      '- set_number {name, value?, rule?, follows?, label?, group?, block?, source?}: creates or sets a named number ' +
      '(label required when new, and a new number needs a value or a rule). value sets it; on a number that follows a ' +
      'rule it makes the number its own (follows turns false, the rule is kept). rule {expr, round} makes the number ' +
      'follow a rule, worked out again whenever what it reads moves: expr is a plain number, {n: "name"} (another ' +
      'named number), {size: 0|1|2} (the width, height or thickness of the box of the block that owns the ' +
      'number; the piece\'s for its own) or {op: "add"|"sub"|"mul"|"div"|"min"|"max", a, b} with an expr on each ' +
      'side; round is "none", "down16" or "near16" (to 1/16″); rule null drops it. ' +
      'follows true works the value out from the rule again; false keeps the value as it is. A number belongs to a ' +
      'block, and a name is unique within a block: block {blk_…} names the number that block owns (null: the ' +
      'piece\'s own), made for it when it has none; left out, the one number with that name (refused, naming the ' +
      'blocks, when several have one). source ("how_i_build", "piece" or "block") says where its starting value ' +
      'came from; null clears it. A door split\'s width is a number like this: get_door_layout names it.\n' +
      '- remove_number {name, block?}: the number as set_number names it; refused while a part or joint still follows it.\n' +
      '- set_placement {id: brd_…, place | null}: where a board goes (axes, mirror or fills); null sets it free, keeping its sizes. ' +
      'In axes, each of x, y and z has one rule: at {rule: "at", mine: "min"|"max"|"mid", to: anchor, offset?}; ' +
      'span {rule: "span", from: anchor, to: anchor, extend?: [a, b]}, where the board runs from one anchor to the ' +
      'other and extend is how far it then runs past from and past to (negative: short of; default [0, 0]); repeat ' +
      '{rule: "repeat", count, from, to}, count copies with equal gaps; and divide {rule: "divide", index, count, ' +
      'from, to, spacing}, where this board is divider number index (from 0, nearest from) of count dividers, each ' +
      'its own board, spaced between from and to as spacing says: {kind: "even"}, {kind: "graduated", step | ratio, ' +
      'from: "min"|"max"} (each opening a step larger than the one before, or ratio times it) or {kind: "openings", ' +
      'sizes: […], from: "min"|"max"} (the first openings as sized, the last takes what is left). An anchor is {of: ' +
      '"piece" | brd_… | blk_…, at: "min"|"max"|"mid"}.\n' +
      '- set_block {block}: adds a door\'s layout record, or replaces the one with that id (a frame: stiles, a top ' +
      'and bottom rail and a tree of sections, each split or filled; or a slab). It only names boards, openings and ' +
      'numbers that exist, and the batch is refused, in words, if the record and the boards disagree; prefer the ' +
      'layout tools (get_door_layout, split_section, set_split_count, remove_split, set_divider_position, ' +
      'space_evenly, same_split_in_other_panels, set_split_spacing, set_section_fill, rename_part), which make the ' +
      'boards, joints, openings, numbers and record together, in one step.\n' +
      '- remove_block {id: blk_…}: takes the record away (prefer the layout tools); its boards stay as plain boards.\n' +
      '- set_links {target: brd_… | jnt_…, links: {path: name | null}}: fields that follow named numbers; null removes a link.\n' +
      '- add_opening {opening} (id optional, opn_…): a rect or a repeat\'s gaps for panels to fill.\n' +
      '- remove_opening {id}: refused while a panel still fills it.\n' +
      '- add_hardware {placement} (id optional, hwp_…): a pull, hinge or hanger on a face of a board ' +
      '(face: left|right|bottom|top|back|front, board-local). u and v are distances from the door\'s edges — ' +
      '{from: "min"|"max", dist} on the face\'s two world axes (x then y on a front or back face: across, then up; ' +
      'x then z on a top or bottom; y then z on a side) — measured from the piece\'s outside box. Refused on a ' +
      'floating panel and on a copy the rules made; a pull over a tenon is a warning (HARDWARE_OVER_TENON), and so ' +
      'is one whose footprint is not on its board\'s face (HARDWARE_OFF_PART: after a resize, or measured from the wrong edge).\n' +
      '- update_hardware {id: hwp_…, patch}: any field but id; a field named is replaced whole.\n' +
      '- remove_hardware {id: hwp_…}.\n' +
      'In update_joint params, null clears a param back to its default. Copies the rules make (generated) ' +
      'can\'t be edited: change their source.',
    inputSchema: {
      model_id: z.string(),
      expected_rev: z.number().int().nonnegative(),
      // Parsing the ops IS validation step 1 (core validateOps) — accept raw JSON here
      // so its teaching per-op errors reach the caller instead of a generic shape error.
      ops: z.array(z.record(z.unknown())).min(1),
    },
  }, async ({ model_id, expected_rev, ops }) => {
    const outcome = applyOpsCommit(model_id, expected_rev, connectorBatch(model_id, expected_rev, ops))
    if (!outcome) return err('model not found — use list_models for valid ids')
    // Audit AFTER the commit so the trail records what actually happened, not just
    // an attempt: the op-type summary answers "what did Claude change", and ok/rev
    // distinguish a committed batch from a rejected one (rev conflict or validation).
    auditLog.info({
      tool: 'apply_model_ops', model_id, expected_rev,
      ops: ops.map((o) => (o as { op?: unknown }).op ?? '?'),
      ok: outcome.result.ok, rev: outcome.result.rev,
    }, 'mcp mutating call')
    // ok:false is a VALID, teaching response Claude should read and self-correct
    // from (§11.4) — not an MCP-level error.
    return { content: [text(outcome.result)] }
  })

  // ── Door layout tools (build 1, Task 13) ────────────────────────────────────
  // The layout edits and How I build, in their own module: mcp/layoutTools.ts.
  registerLayoutTools(server, auditLog)

  // ── Cabinet tools (build 2a, Task 16) ───────────────────────────────────────
  // Reading and editing a cabinet, and the Hardware shelf's entries: mcp/cabinetTools.ts.
  registerCabinetTools(server, auditLog)

  // ── get_cutlist ───────────────────────────────────────────────────────────
  server.registerTool('get_cutlist', {
    description: 'Cut list for a model (§7): per-board rows (finished/rough dims, board feet, machining notes), per-species materials with waste factor + cost, and the total material cost.',
    inputSchema: { model_id: z.string() },
  }, async ({ model_id }) => {
    const result = getCutlist(model_id)
    if (!result) return err('model not found — use list_models for valid ids')
    return { content: [text(result)] }
  })

  // ── validate_model ────────────────────────────────────────────────────────
  server.registerTool('validate_model', {
    description: 'Run the lint pass over a model without editing it — returns the persistent analytic warnings (UNRESOLVED_COLLISION pairs, JOINT_PRECONDITION_FAILED joints).',
    inputSchema: { model_id: z.string() },
  }, async ({ model_id }) => {
    const result = validateModel(model_id)
    if (!result) return err('model not found — use list_models for valid ids')
    return { content: [text(result)] }
  })

  // ── render_view ───────────────────────────────────────────────────────────
  server.registerTool('render_view', {
    description:
      'Render a model to a PNG image (§11.3) — the same R3F scene the designer shows, with carved ' +
      'joinery. view: iso|front|top|right. highlight: optional board ids to outline. ~1–2s per render.',
    inputSchema: {
      model_id: z.string(),
      view: z.enum(RENDER_VIEWS).default('iso'),
      highlight: z.array(z.string()).optional(),
      width: z.number().int().min(200).max(1600).default(900),
    },
  }, async ({ model_id, view, highlight, width }) => {
    // loadModel throws on a corrupt/unmigrated doc — catch it into the same err()
    // shape render failures use, so this tool never leaks two formats for one class
    // of failure.
    try {
      if (!loadModel(model_id)) return err('model not found — use list_models for valid ids')
    } catch (e) {
      return err(`model load failed: ${e instanceof Error ? e.message : String(e)}`)
    }
    let png: Buffer
    try {
      png = await renderModelView({ modelId: model_id, view, highlight, width })
    } catch (e) {
      return err(`render failed: ${e instanceof Error ? e.message : String(e)}`)
    }
    return {
      content: [
        text({ model_id, view, width }),
        { type: 'image', data: png.toString('base64'), mimeType: 'image/png' },
      ],
    }
  })

  return server
}

// Create one server instance + transport per request (stateless §16.6).
export async function handleMcpRequest(
  req: Request,
  res: Response,
  auditLog: pino.Logger,
  dataDir: string,
): Promise<void> {
  const server = buildMcpServer(auditLog, dataDir)
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
  res.on('close', () => { server.close().catch(() => {}) })
  await server.connect(transport)
  // req/res extend IncomingMessage/ServerResponse — the transport accepts them directly
  await transport.handleRequest(req as never, res as never, req.body)
}
