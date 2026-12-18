# Tenon — Agent Handoff Document

**Date:** 2026-12-18 (build 1, doors of any layout, is **LIVE** since 2026-12-17: b528a7d, release
`/home/bhughes/releases/20261217T122940`. Build 2a, cabinets, is on branch `cabinets` with its final
review's fixes; **not merged, pushed or deployed**, which needs Brian's OK. Before deploying it,
follow "Deploying build 2a" below, rehearsal first. §15 governs chunk numbering, not this file's
section order — see the completion log below for what "chunk N" maps to. The bid engine, chunk 18,
is still unbuilt — see spec §15/§17.)  
**Repo:** https://github.com/bhughes1706/tenon  
**Spec:** `docs/tenon-spec-v0.4.md` (always load this — it is the ground truth)

> **Housekeeping note (2026-07-07):** this file had grown to 700+ lines of per-chunk lab
> notes. Pruned the completed-chunk write-ups down to what a future agent actually needs
> (current architecture contracts + a one-paragraph-per-chunk log); full blow-by-blow
> detail for any chunk still lives in `docs/chunkN-design.md` and git history — use those
> for archaeology, keep this file for "what's true now."

---

## Completion log (one paragraph per chunk — see docs/chunkN-design.md for full detail)

- **✅ Build 1, doors of any layout (2026-12-16; on `main` and LIVE since 2026-12-17 as b528a7d).**
  A door is now a **block record** on the model (a Frame: stiles, top and bottom rail, and a tree of
  sections, each split by rails or mullions or filled with a panel or glass; or a Slab) over
  ordinary boards, so the evaluator, cut list, joints, hardware and undo work as before. Layout
  edits are pure functions in core that the screen and the MCP connector both call; new parts start
  from the shop's "How I build" defaults; the nine starter doors are built with the edits; and
  stored doors are converted to the block form at server start. Specs:
  `docs/superpowers/specs/2026-12-16-door-layouts-design.md` (§9 is ticked by the walk) and
  `2026-12-16-furniture-knowledge-design.md`; plan `docs/superpowers/plans/2026-12-16-build-1-doors.md`.
  What an agent needs is in "Blocks, layout edits, How I build and conversion" below; to put it on
  the server see "Deploying build 1". **Deployed 2026-12-17, release `20261217T122940`.**
- **✅ New designer, slice 1 (2026-12-15) — rules engine + drawing-first screen.** Part A
  put a one-way rules engine in core (`src/rules/`: `evaluateRules`, `validateOps`,
  `fitPanel`, `jointLayout`, `hardwareBox`, the starter doors and hardware) and a library
  with create-from-library on the server. Part B is the screen at `/designer/:modelId`
  (see "`@tenon/web` — the drawing-first designer" below); the three.js designer moved to
  `/designer/:modelId/classic`. Spec: `docs/superpowers/specs/2026-12-13-new-designer-design.md`.
  Plans: `docs/superpowers/plans/2026-12-13-designer-rules-engine.md` (+ `-build-notes.md`)
  and `2026-12-15-designer-screen.md`.
- **✅ Chunk 17 (2026-07-07) — router mode / edge profiles.** The first curved-cross-
  section cutter: `CutterProfile` (`eval/types.ts`) joins `CutterBox`/`CutterFrustum` — a
  2D profile polyline in ARRIS-FRAME (u,v) extruded along one of the 8 arrises. Pure curve
  math in `eval/profiles.ts` (`profileCurve`, `PROFILE_FACETS = 16`: roundover/cove 90°
  arc, ogee two r/2 arcs sharing a midpoint, chamfer/rabbet straight) per
  `docs/chunk17-design.md §2`, verbatim from the verified derivation. **Placement (the
  §3 winding gotcha) was implemented via an explicit affine `Manifold.transform(Mat4)`
  rather than Euler `rotate`:** extrude centred along local z, then map (X,Y,Z)→(uAxis,
  vAxis, sweep) with a proper-rotation matrix whose z-sign is `+1` for sweep axis 0 and
  `−1` for axis 1 (chosen so det=+1 — axis 1's natural assignment is a reflection).
  Winding is normalized by signed area before extrude so `Manifold.extrude`'s Positive
  fill keeps the polygon. `CutterProfile` carries `half: [halfU, halfV]` (board-derived,
  NOT in carveKey) so `cutterBounds` stays self-contained for the `PROFILE_JOINT_OVERLAP`
  check. Validation in `geometry/edgeProfiles.ts` (`profileExtents`, `checkEdgeProfiles`:
  depth/reach overrun, duplicate arris, panel_fit rejection) wired into `validators.ts`'s
  post-batch board-reconstruction pass. `EdgeProfileSchema` is a discriminated union on
  `profile` (stray field = hard error). Server: `migrations/002_bits.sql` (11 seeded bits,
  forward-only runner) + `routes/bits.ts` (list/get/**post/patch** — the store takes
  writes, unlike species). Web: `bitsApi.ts` (cached + `bitToEdgeProfile` mapping),
  `viewport/arrisPick.ts` (pure `pickArris`, tested), `lib/routerApply.ts` (toggle paint
  → one `update_board`), router mode in `modelStore`/`registry`/`viewportCommands` (`E`),
  `ui/RouterPanel.tsx` (bit picker + add-bit), Inspector routed-edges section, Viewport
  paint branch. **Carve verified end-to-end** (`profiles.carve.test.ts`): all 8 arrises ×
  ogee remove the exact analytic cross-section area from the correct corner only, chamfer
  matches w²/2, adjacent profiles union cleanly, overlap warning fires/silent, memo
  invalidates only the edited board. Cutlist notes are arris-independent (collapse to
  `×N`). Out of scope (§8): stopped routing, non-45° chamfer, miter blending, live preview
  dialog (the viewport carve IS the preview). **Env note:** `modelService.test.ts` can't
  run here — better-sqlite3's native binary is built for Node 22 (ABI 127) but the active
  node is v20 (ABI 115); it throws at `new Database` before any chunk-17 code. Unrelated
  to this chunk; migration SQL was validated with the `sqlite3` CLI instead.
- **✅ Chunk 16 (2026-07-07) — box joint + dovetail spacing solver + carve.** Pure
  spacing solvers (`eval/joints/spacing.ts` `boxSpacing`/`dovetailSpacing`), two new
  JointFns (`boxJoint.ts`, `dovetail.ts`), and corner-frame preconditions
  (`geometry/preconditions.ts`) per `docs/chunk16-design.md` §1–5. Box joint is
  `CutterBox`-only; every dovetail cut is a `CutterFrustum` (chunk 12's trapezoid
  primitive) — no new cutter shape needed. **Bug found + fixed during the property-test
  pass:** `solids.ts overcutFrustumToBoard` pushed a flush frustum station outward
  without adjusting that station's cross-section, which re-spreads the taper's linear
  interpolation over the longer span instead of extruding a flat cap — corrupting the
  cross-section exactly at the true board face and silently over-removing material on
  every tapered cutter (caught by the dovetail §6.1 complement test; the sloped-haunch
  M&T frustum had the same latent bug, just under the old tolerance). Fixed by
  extrapolating each moved station along the *original* taper line instead of holding
  its rect fixed. Also broadened `dovetailSpacing`'s degenerate check — it only caught
  a collapsing tail base (`tBase ≤ 0`); a steep slope over a shallow (N=1) layout can
  collapse a pin/half-pin tip first while the tail stays positive.
- **✅ Chunk 15 (2026-07-07) — glue-up strip math + panel auto-sizing.** Printable/CSV
  export (`web/src/lib/cutlist.ts` `cutlistToHtml`/`cutlistToCsv`/`printCutlist`) already
  shipped in chunk 10 — this chunk was the two pieces chunk 10 explicitly deferred.
  **Design call (no data-model link exists from a panel to the frame around it):** a new
  `Board.panel_fit: { groove_depth } | null` (board.ts) means "this panel's own
  `dims.l`/`dims.w` are the OPENING size, not the milled blank size" — a convention on the
  panel board itself, not a geometric search. `cutlist/panel.ts` `fitPanel()` derives the
  actual blank: opening + 2×groove_depth, minus a movement gap
  (`crossGrainDim × species.shrink_tan_pct% × 0.6`, §3.4) applied **only to the axis
  perpendicular to `grain`** — movement along the grain is negligible, that axis just gets
  the groove-depth extension. Unknown species/no `shrink_tan_pct` → movement gap is 0, not
  an error. `cutlist.ts` applies `fitPanel()` before rough allowances, then `glue_up`
  strip expansion on top (§3.1: qty × `glue_up.strips`, width `fittedW/strips` + a 1/8"
  per-strip glue-line allowance ahead of the usual +1/4" width allowance); a `panel` over
  `DEFAULT_MAX_STRIP_WIDTH` (5.5", exported from board.ts, shared with `GlueUpSchema`'s own
  default) with no `glue_up` set gets `WIDE_PANEL_NO_GLUEUP` instead. Both the fit math and
  the strip math emit their derivation as a cut-list note (not just a bare warning) —
  that's the literal §3.4 instruction ("the movement lint becomes sizing math rather than
  just a warning"). `CutlistSpecies` gained an optional `shrink_tan_pct`, threaded through
  from the species table on both the server (`modelService.loadCutlistOpts`) and the web
  client (`speciesApi.ts` → `buildCutlistOpts`). **Scoped out:** `PANEL_MOVEMENT` /
  `MOVEMENT_MISMATCH` (defined in `common.ts` since chunk 2) are still unused — §3.4 says
  the sizing math *supersedes* PANEL_MOVEMENT for a fitted panel, and MOVEMENT_MISMATCH
  needs multi-species-per-panel (face-glued lamination) modeling that doesn't exist yet.
- **✅ Chunk 14 (2026-07-07) — model thumbnails.** §15 row 14's second half (`render_view`
  itself shipped early, in chunk 11). `lib/thumbnail.ts`: `scheduleThumbnail(modelId)`
  debounces 1.5s per model, then renders an iso PNG via the existing `renderModelView`
  Puppeteer pipeline and writes it to `models.thumbnail` as a `data:` URL (schema §9 — no
  separate file, unlike photo thumbnails). Triggered from `modelService.applyOpsCommit`
  after a successful commit with `applied.length > 0 && boards.length > 0`, so both REST
  and MCP get it for free. Guarded on `process.env.VITEST` (Vitest sets this itself) so
  `modelService.test.ts`'s hundreds of `applyOpsCommit` calls never spawn real Chromium.
  `ui/kit.tsx ModelThumb` renders it (with a glyph placeholder pre-render) in both
  `ModelsPage` and `JobDetail`'s Models section; both pages now also subscribe to the
  `model_changed` SSE event so a thumbnail appears live without a reload.
- **✅ Chunk 13 (2026-07-06) — "errors must teach" pass.** §15 row 13's MCP tools
  (`apply_model_ops`/`get_model`/`validate_model`) already shipped in chunk 11; this
  chunk was the error-quality pass on op rejections (`validators.ts`, rev-conflict
  messages in `modelService.ts`) so the Claude edit loop self-corrects without a human.
- **✅ Chunk 12 (2026-07-06) — mortise & tenon full carve.** Added `CutterFrustum`
  (`eval/types.ts`, a linear sweep between two rects — the wedged mortise's flare and the
  sloped haunch aren't boxes) alongside `CutterBox`; both flow through `CutterSet`/
  `evaluate`. Drawbore is rendered as **markers, not a carve** (`eval/markers.ts`, its own
  `@tenon/core/markers` subpath — kept off both the base entry and `/eval` deliberately).
  This is the direct architectural precedent for chunk 16's box/dovetail carve.
- **✅ Chunk 11 (2026-07-02) — joint dialog, MCP model loop, `render_view`.** Moved the
  §4.2 ops pipeline into `lib/modelService.ts` so REST routes and MCP tools are both thin
  adapters over the same functions (cannot drift). Added the joint dialog + face-pick
  selection + `render_view` (Puppeteer screenshots of the server's own built SPA — needs
  `dist/web` next to the server, `vite dev` can't serve render mode).
- **✅ Off-axis geometry (2026-07-02) — any-angle boards.** Boards may sit at any world
  rotation. Collision uses exact OBB-OBB SAT off-axis; joints carve in the **pair frame**
  (board a's local frame, board b reframed into it via `pairSolids`/`reframeBox`) rather
  than world space, and a joint's alignment requirement is **relative** (the two boards
  must be square *to each other*, not to world axes) — a non-square pair is rejected with
  a teaching reason, never carved wrong.
- **✅ Chunk 10 (2026-06-17) — cut list engine.** `generateCutlist(model, opts)` is
  WASM-free on base `@tenon/core` (`src/cutlist/`), so the identical function runs
  client-side in the live panel and server-side in the REST route. `cutlist/notes.ts`
  duplicates joint default formulas from `eval/joints/*` (it can't import them and stay
  WASM-free) — if you change a joint default, update the matching branch there too.
- **✅ Chunk 9 (2026-06-xx) — geometry evaluator + joint pipeline.** The architectural
  heart of the app; see "Architecture contracts" below for what's still load-bearing.

---

## Architecture contracts that still govern new work

These are the rules a chunk-16+ agent needs before touching the evaluator, joints, or
the model pipeline. Everything here is still true today; see `docs/chunk9-design.md` /
`chunk12-design.md` for how it was derived.

- **`JointFn` contract** (`eval/types.ts`): pure box math, no WASM. Takes two `BoardSolid`s
  + params, returns a `CutterSet` (`{a: Cutter[], b: Cutter[], warnings}`) where
  `Cutter = CutterBox | CutterFrustum`. The Manifold carve itself is confined to
  `evaluate.ts` — never do WASM work inside a `JointFn`.
- **Carve in the pair frame, board-local.** Each board carves in its own local frame
  (box at origin); R3F applies `board.transform` for position/rotation. A joint's two
  boards carve in board a's frame via `pairSolids`, reframed to each target with
  `reframeBox`/`worldBoxToLocal`. Off-axis alignment is checked *relative* to the other
  board, not to world axes.
- **Overcut is centralized** in `solids.ts` (`overcutToBoard`/`overcutFrustumToBoard`) —
  it opens only the cutter faces flush with or beyond a board face. **`JointFn`s and
  `edgeGrooveCutters` must emit EXACT boxes/frustums** — do not re-add per-cutter overcut,
  it silently removes extra material (this broke the half-lap complement once already).
- **Provenance + memo:** Manifold `asOriginal()` → `originalID()` → `runOriginalID` tags
  every triangle back to a feature index (base=0, grooves/joints append) — this is what
  face-pick and the joint highlight consume. `createEvalCache()`/`carveKey` memoize
  per-board carves keyed on dims + cutter set; the joint dialog's live preview evicts just
  the two boards it's previewing so the main re-carve stays cheap.
- **`@tenon/core` base entry stays WASM-free** — `geometry/*` (collision, preconditions)
  is on it because the server imports it directly with no Manifold. Only `@tenon/core/eval`
  pulls `manifold-3d`; `@tenon/core/markers` (drawbore ghost pins) is a third subpath, also
  WASM-free. Never re-export `eval` or `markers` from the base `index.ts`. Verify after any
  server build: `grep -ci manifold packages/server/dist/index.js` → must be `0`.
- **REST and MCP share one pipeline.** `lib/modelService.ts` (`applyOpsCommit`,
  `createModel`, `getCutlist`, etc.) is called by both `routes/models.ts` and
  `mcp/server.ts` model tools — never duplicate model-mutation logic in a route handler.
- **`render_view` + thumbnails** (`lib/renderView.ts` + `lib/thumbnail.ts`): a lazy
  singleton Puppeteer browser, serialized render queue, screenshots the server's own
  built SPA in a stripped-down render mode. Needs `dist/web` next to the server —
  `vite dev` cannot serve it. Thumbnails debounce 1.5s per model and are skipped entirely
  under `VITEST` — don't remove that guard, it's what keeps `modelService.test.ts` from
  launching real Chromium.
- **Warnings are recomputed on every model set**, not incrementally — `JOINT_PRECONDITION_
  FAILED` and `UNRESOLVED_COLLISION` are persistent lint derived fresh by
  `recomputeWarnings()` on load/optimistic-apply/reconcile/undo/redo/SSE, both client and
  server. If you add a new code path that sets `model`, recompute warnings alongside it.
- **`eulerXYZToMat3` must match three.js `Euler('XYZ')`** — the viewport/gizmo/snapping/
  pair-frame carve all assume this convention; don't change it without updating all four.
- **Edge-groove edge convention** (`eval/solids.ts edgeGrooveCutters`, §3.4 — not spelled
  out in the spec, picked here): top/bottom = ±y(width) edges running along x(length);
  left/right = ±x(length) ends running along y(width), right=+x/left=−x; `depth` cuts
  inward from the edge, `width` is the z(thickness) extent, `offset` shifts along z.
  `notes.ts` (cut list) duplicates this convention — keep both in sync.

---

## Known open UX gaps (still true as of 2026-07-07, verified against current code)

- No photo upload/delete in the web UI — `JobDetail`'s Photos tab is display-only; the
  `/capture` route is still a stub. Upload currently only works via MCP.
- Board `qty`/`kind`/edge-grooves are not editable from the Inspector (cut list's sheet +
  qty paths are unreachable from the UI).
- Waste factors + default species are not in `SettingsPage` (species/waste_factor_* only
  reachable via direct API/DB edits).

---

## What This Project Is

Parametric woodworking design and job-management app for Canterbury Woodworking. Single user. Self-hosted on a mini PC. The owner uses it to track jobs/photos/time and (eventually) design wooden pieces parametrically with Claude editing the model via MCP.

Key properties:
- **Single user.** No multi-tenancy, no RBAC.
- **Self-hosted.** Tailscale for network access. Not a cloud product.
- **Spec is the authority.** Section numbers in comments (e.g. `§16.6`) refer to the spec file. Read the relevant section before touching anything it governs.

---

## Runtime Environment

| Location | Detail |
|---|---|
| Server | `bhughes@mini-canterbury` (Ubuntu, SSH via Tailscale) |
| Tenon port | **3001** (port 3000 is Grafana — do not use it) |
| Deployed from | Dev Mac via `./deploy/deploy.sh` (no args needed — defaults to `bhughes@mini-canterbury`) |
| Deploy layout | `~/current/server/index.js` + `~/current/web/` — symlinked from `~/releases/<timestamp>/` |
| Systemd | `tenon.service` — auto-restarts, enabled on boot |
| Env file | `/etc/tenon/env` — root-owned (needs sudo to read/write). Contains `PORT=3001`, `DATA_DIR=/home/bhughes/data`, `MCP_BEARER_TOKEN`, `NODE_ENV=production` |
| Data | `~/data/tenon.db` (SQLite WAL), `~/data/photos/` |

### Tailscale Funnel config (current)

```
https://mini-canterbury.tail66a67a.ts.net/        → port 3100 (fuel-tracker calorie app) [PUBLIC]
https://mini-canterbury.tail66a67a.ts.net/mcp     → port 3101 (calorie app MCP)           [PUBLIC]
https://mini-canterbury.tail66a67a.ts.net:8443/   → port 3001 (Tenon PWA)                [TAILNET ONLY]
https://mini-canterbury.tail66a67a.ts.net:8443/mcp → port 3001 (Tenon MCP)               [PUBLIC — bearer auth]
```

**Do not touch port 443 routing** — it belongs to the calorie app (fuel-tracker at `~/fuel-tracker/`).

---

## Monorepo Layout

```
packages/
  core/     — shared types, zod schemas, op validators, ID generators
  server/   — Express API + SQLite + photo pipeline + MCP server
  web/      — React 18 PWA (Vite, Tailwind v4, R3F in chunk 7)
deploy/
  deploy.sh        — build + scp + systemd restart script
  tenon.service    — systemd unit (User=bhughes, volta node path)
DEPLOYMENT.md      — first-time mini-PC setup reference
```

**Package manager:** pnpm via corepack. Always use `corepack pnpm` — bare `pnpm` is not in PATH on the dev Mac.

**Build commands (run from repo root or inside the package dir):**
```bash
corepack pnpm --filter @tenon/core typecheck
corepack pnpm --filter @tenon/server typecheck
corepack pnpm --filter @tenon/web typecheck
corepack pnpm --filter @tenon/core test      # 828 tests (+1 perf.bench skipped) as of build 1 (2026-12-16)
corepack pnpm --filter @tenon/server test    # 144 tests as of build 1 (needs Node 22 — see gotcha #2)
corepack pnpm --filter @tenon/web test       # 1126 tests (jsdom) as of build 1
./deploy/deploy.sh                           # full build + deploy from a Mac; from Windows see "Deploying build 1"
```

---

## What Is Built (Chunks 1–8 complete)

### `@tenon/core`

- `src/ids.ts` — prefixed nanoid generators: `makeJobId()`, `makeBrdId()`, etc.
- `src/board.ts`, `src/joint.ts`, `src/model.ts` — TypeScript types for `Board`, `Joint`, `ModelDoc`
- `src/ops.ts` — op union type (add_board, update_board, delete_board, add_joint, etc.)
- `src/validators.ts` — zod schemas + `validateOp()` — **46 tests** covering batch validation, strict schemas, typed param patches
- `src/settings.ts` — `Settings` type mirrored in `@tenon/server`
- `src/command.ts`, `src/common.ts`, `src/hardware.ts` — supporting types

Core has **no DOM, no Node-only APIs** — runs identically in browser worker and Node.

### `@tenon/server`

**Database** (`src/db.ts`):
- SQLite WAL mode, `foreign_keys = ON`
- Forward-only migration runner keyed on `PRAGMA user_version`
- VACUUM backup before first pending migration
- Migrations at `migrations/001_init.sql` (copied to `dist/migrations/` at build time)

**Schema** (from `001_init.sql`): `species` (seeded with 16 entries), `clients`, `jobs`, `models`, `model_snapshots`, `boards`, `joints`, `hardware`, `photos`, `notes`, `time_logs`, `settings` (single-row), `schema_version`

**Routes** (all under `/api/`):
- `clients`, `jobs`, `models`, `settings`, `species`, `time_logs`, `notes`, `events` (SSE), `photos`, `hardware`
- Photos: upload via `multer` → `sharp` thumbnails → EXIF extraction → SQLite metadata
- SSE at `/api/events` — clients subscribe; server pushes `model_changed`, `photo_added`, `photo_deleted`, `job_updated`

**MCP server** (`src/mcp/server.ts`):
- Transport: Streamable HTTP (`@modelcontextprotocol/sdk`)
- Tools registered (15 total): jobs/photos — `list_jobs`, `get_job`, `create_job`, `update_job`, `log_note`, `log_time`, `get_photos`, `upload_photo`; model loop (chunk 11, §11.2/§11.4) — `list_models`, `get_model`, `create_model`, `apply_model_ops`, `get_cutlist`, `validate_model`, `render_view`. Model tools are thin adapters over `lib/modelService.ts` — the same §4.2 pipeline the REST routes use.
- All writes appended to `~/data/mcp-audit.log` (pino NDJSON)
- Rate limited: 60 req/min global cap (Tailscale proxies to localhost so req.ip is always 127.0.0.1)
- Auth: `src/middleware/bearerAuth.ts` — reads `Authorization: Bearer <token>`, compares to `MCP_BEARER_TOKEN` env var with timing-safe compare

**Static file serving** (`src/index.ts` L84-90):
- Serves `../web/` (relative to `dist/server/index.js` → `dist/web/`) via `express.static`
- SPA fallback: `app.get('/{*path}')` returns `index.html` (Express 5 wildcard syntax — `'*'` is invalid in Express 5)
- Registered **after** `/api` and `/mcp` routes so those are never shadowed

**Build:** tsup CJS bundle → `dist/index.js` (66 KB). `@tenon/core` is bundled in (noExternal). Native deps (`better-sqlite3`, `sharp`, `express`) stay external, installed on target via npm.

### `@tenon/web`

**Stack:** React 18, TypeScript, Vite, Tailwind v4 (CSS-first, `@theme` block), Radix UI primitives, Lucide React icons, React Router v7, react-three-fiber (not yet wired — chunk 7).

**Design token system** (`src/styles/`):
- `tokens.css` — Layer 1 primitives (`:root` CSS vars: `--gray-*`, `--oak-*`, spacing, type scale, radii, motion) + Layer 2 semantic aliases (`[data-theme="light"]`, `[data-theme="dark"]` blocks) + Layer 3 component tokens
- `index.css` — Tailwind v4 `@theme` block (Layer 1 as Tailwind utilities) + `html:not([data-theme])` fallback for JS-blocked state (scoped to avoid cascade conflict with theme blocks — **critical: must NOT be `:root` or it wins over `[data-theme]` at equal specificity**)
- `--ease-out: cubic-bezier(0,0,0.2,1)` — decelerate curve (NOT `0.2,0,0,1` which is ease-in)
- Duration aliases: `--dur-fast`/`--dur-base` in tokens.css aliased to `--duration-fast`/`--duration-base` for Tailwind v4 bridge

**Theme system** (`src/lib/theme.ts`):
- `applyTheme(theme, density)` — sets `data-theme` and `data-density` on `<html>`, calls `syncViewportTheme()`
- `listenSystemTheme()` — attaches `matchMedia` listener for `system` mode; replaces previous listener on re-call
- `parseStoredTheme(raw)` / `parseStoredDensity(raw)` — validated parse (rejects garbage, returns safe default) — **must be used when reading localStorage**, never bare `as ThemeValue` casts
- `initTheme()` — called at bootstrap in `main.tsx` to avoid FOUC

**Settings hook** (`src/hooks/useSettings.ts`):
- Seeds from `localStorage` immediately (avoids flash), then fetches from `/api/settings`
- Cancellation flag on initial fetch (unmount race guard)
- Optimistic update + rollback on `patchSettings` failure
- `prev` snapshot captured before optimistic apply — known limitation: two concurrent un-awaited calls both capture same prev (acceptable for settings panel)

**Command registry** (`src/lib/registry.ts`):
- `CommandRegistry` class — `register()`, `execute()`, `filtered(ctx, query?)`
- Global singleton `registry` — registered at module load
- Built-in commands: nav (jobs/models/settings), new_job, toggle_theme, toggle_density
- Stub commands (chunk 7 overwrites with real implementations): select, add_board, measure, undo, redo, joint, toggle_outliner, toggle_lint, toggle_cutlist, view_iso, view_front, view_top
- `AppCtx` interface: `{ navigate, settings, updateSettings }` — chunk 7 extends with `selection`, `mode`, `scene`

**Router** (`src/router.tsx`):
- Routes: `/jobs` (JobsBoard), `/jobs/:id` (JobDetail), `/models` (ModelsPage), `/settings` (SettingsPage), `/designer/:modelId` (DesignerPage → the drawing-first `DesignerScreen`), `/designer/:modelId/classic` (DesignerPage → the three.js `DesignerShell`), `/capture` (stub)
- Desktop: `AppTopbar` + content area
- Mobile (`<768px`, `lib/useIsMobile.ts`): `PhoneTabBar` (Jobs/Models/Capture/Settings tabs)
- `⌘K` / `Ctrl+K` opens `CommandPalette` from any route

**Pages built:**
- `JobsBoard` — sidebar status filter, job list with status/due date, NewJobDialog (create via API), `?new=1` URL param wired to ⌘K "New Job" command
- `JobDetail` — tabs: Overview (status/payment dropdowns, deposit, due date, client, model
  list w/ thumbnails), Photos (grid view, display-only — no upload/delete from web yet),
  Hardware (add/delete items), Feed (notes + time logs with category)
- `ModelsPage` — list models w/ thumbnails, "New model" creates + navigates to the designer
- `SettingsPage` — Appearance (theme/density SegmentedControl), Designer, Business sections
- `DesignerPage` — renders `DesignerScreen` (the drawing-first designer, 2026-12-15); with `classic` it renders `DesignerShell` (the R3F viewport since chunk 7); with `?render=` it renders `RenderShell`

**`syncViewportTheme`** (`src/lib/syncViewportTheme.ts`):
- Reads `--vp-*` CSS tokens via `getComputedStyle`, applies to `ViewportScene` interface
- Scene is `undefined` until chunk 7 wires the R3F scene — function is a no-op until then

**PWA:** VitePWA, `autoUpdate`, service worker precaches all assets, `NetworkFirst` for `/api/*` with 10s timeout

**Tests:** 77 tests — `theme.test.ts` (19), `useSettings.test.ts` (8), plus chunk 7: `fraction.test.ts` (12), `clientOps.test.ts` (10 — applyOpsLocal + invertOps round-trips), `speciesColors.test.ts` (3); chunk 8: `snapping.test.ts` (9), `collision.test.ts` (8), `registry.test.ts` (4 — `forContext` coverage added in peer review); chunk 9 bonus: `explode.test.ts` (5); chunk 10: `cutlist.test.ts` (7 — buildCutlistOpts, cutlistToCsv, cutlistToHtml)

### `@tenon/web` — Chunk 7 (viewport)

**3D viewport** (`src/viewport/`):
- `Viewport.tsx` — R3F `<Canvas>`: orbit controls (drei `OrbitControls makeDefault`), board meshes (flat species color), selection/hover edge outlines, drei `TransformControls` gizmo (translate/rotate, G/R), point-to-point Measure, drei `Line`/`Html` readouts. Camera view presets (iso/front/top) frame model bounds.
- `viewportResources.ts` — all theme-driven WebGL objects (grid major/minor `LineSegments`, overlay materials, scene background `Color`) assembled into the `ViewportScene` that `syncViewportTheme` (§20.3) drives. Wood/species colors are **not** here — physical, never themed.
- `bounds.ts` — world AABB of all boards for camera framing.

**Model store** (`src/lib/modelStore.ts` — Zustand): model load, **optimistic** op dispatch (applies locally, POSTs, reconciles on returned rev), undo/redo via inverse-op stacks, selection/mode/gizmoMode/panel state, snap grid, view requests, SSE subscription. Remote `model_changed` (rev ahead of ours) refetches and **clears undo history** (§3.3) with a toast.

**Client ops** (`src/lib/clientOps.ts`): `applyOpsLocal` is a **faithful twin of the server `applyOps`** (keep in lock-step) for optimistic application; `invertOps` computes undo ops. The UI supplies explicit ids on every add (core id generators) so optimistic and server ids never disagree — no temp-id reconciliation.

**Supporting:** `modelApi.ts` (fetch model / POST ops), `fraction.ts` (decimal↔fractional inches, §2.1), `speciesColors.ts` (flat per-species color + warm fallback), `speciesApi.ts` (cached species list + `useSpecies`). UI: `Inspector.tsx` (board dims/species/transform/lock/delete), `AddBoardDialog.tsx` (numeric-first), `InchInput.tsx` (fractional input).

**Command registry:** `viewportCommands.ts` overwrites the registry stubs with real store-backed impls (select/add/measure/undo/redo/delete/joint/view presets/panel toggles), gated on `ctx.scene !== null` (non-null only while the viewport is mounted). Imported for its side effect in `main.tsx`. `AppCtx` now carries `selection`/`mode`/`scene`, populated by `AppContextProvider` from the store.

**`DesignerShell` is the sole `CommandPalette` host** in the designer — it owns the palette state and handles ⌘K via its keydown handler. Do not add another palette instance in router or any designer child. The rail's search button and the ⌘K shortcut both open the same instance.

**Code-split:** the designer route is `React.lazy`-loaded (`router.tsx`) so three.js/R3F (~934 KB) is a separate chunk — the jobs/photos PWA stays ~398 KB.

### `@tenon/web` — Chunk 8 (snapping · collision · outliner tree · context menu)

Design mini-spec: `docs/chunk8-design.md` (decisions + tunables; read it before extending chunk 8).

**Snapping** (`src/viewport/snapping.ts` — pure, 9 tests): `solveSnap()` does **per-axis** face/edge/end magnetism against nearby boards' world AABBs. Because v1 rotations are 90° multiples, AABBs are *exact*, so faces/edges/ends all fall out of one plane-snap solver. Wired into the gizmo's `onObjectChange` in `Viewport.tsx`: drag-start caches all AABBs, each frame pulls the dragged board toward the nearest face/edge/end within an ~8px (screen-space → world) threshold, else grid. **Alt suspends** magnetism. Magnetic guides render as dashed `--vp-snap` lines. `TransformControls translationSnap` is now **null** — the handler owns both grid and magnetic snap so they don't fight; `commitTransform` no longer re-grid-snaps (it would undo magnetic snaps).

**Collision broadphase** (`src/lib/collision.ts` — pure, 8 tests): `recomputeWarnings(model)` does pairwise AABB penetration → `UNRESOLVED_COLLISION` per pair not governed by an enabled joint. Uses a **positive-overlap epsilon (0.005")** so flush contact (butt joints, a shelf on a side) does NOT flag — only real penetration does (the §2.4 joint-completeness signal). The store recomputes warnings on **every** model mutation (load/op/undo/redo/SSE) so lint is live during optimistic edits. **Authority note:** chunk 9 moves collision to the server Manifold narrowphase via `OpResult.warnings`; the store currently ignores `result.warnings` and uses the client broadphase — switch that in ch.9.

**Outliner tree** (`DesignerShell.tsx` `Outliner`/`BoardRow`): collapsible group nodes + ungrouped boards; group row click selects members; per-group ungroup button; a "Group N boards" button appears when ≥2 selected. **No drag-and-drop** (deferred). Groups are **selection/organization only** — the gizmo stays single-board.

**Context menu** (`src/ui/ViewportContextMenu.tsx`, Radix): registry-driven via a new `Command.contexts?: CommandContext[]` (`'board'|'multi'|'empty'`) tag + `registry.forContext(target, ctx)`. Tag is **additive** — the ⌘K palette ignores it. Right-button pointerdown sets `store.menuTarget` (board/multi via `Viewport` mesh handler, empty via `onPointerMissed`) before the native contextmenu opens the menu. Entries: board/multi → Duplicate (⌘D) · Group (⌘G) · Delete; empty → Add Board + a View submenu. Highlight styling is `.ctx-item[data-highlighted]` in `index.css` (inline styles can't target Radix's data attr).

**New store actions** (`modelStore.ts`): `duplicateSelected` (emits `add_board` with explicit ids + `[2,0,2]` offset — **not** the non-invertible `duplicate_board`; copy always starts `locked: false`), `groupSelected` (emits `group` with an explicit `grp_` id so it's undoable), `ungroup`, `setMenuTarget`. ⌘D/⌘G handled in `DesignerShell` keydown. `menuTarget` is cleared via `ContextMenu.Root onOpenChange` when the menu closes.

**`liveMembers` helper** (`src/lib/groups.ts`): filters `group.members` to ids still present in `model.boards`. Use this everywhere group membership is consumed — currently the `Outliner` in `DesignerShell.tsx`. Do NOT prune on `remove_board` (would break undo).

### `@tenon/web` — the drawing-first designer (2026-12-15)

Spec `docs/superpowers/specs/2026-12-13-new-designer-design.md` (§9 slice 1 is its acceptance). The approved mockup is the reference: `docs/superpowers/mockups/2026-12-14-designer/Main.dc.html`, with `digest.md` beside it listing every region, interaction, piece of copy and colour.

**Routes:** `/designer/:modelId` is the new screen (`designer/ui/DesignerScreen.tsx`). `/designer/:modelId/classic` is the old three.js `DesignerShell`, kept until Brian has used the new one; the piece menu in the top bar opens it. `?render=…` on either route is still `RenderShell`.

**Layout** (`packages/web/src/designer/`):
- `model/` — pure, no React: `readDoor` reads a model as a door (stiles, rails, panels, slab, joint kinds; `null` for anything else, which opens in a plain generic mode), `doorOps` builds every edit's ops, plus the why trees, cut-list rows, story stick, joint facts and hardware placement.
- `drawing/` — pure: the orthographic SVG painter (`projection.ts`, `stagePaths.ts`), the door, generic and joint close-up scenes, and the dimension labels (`dims.ts`).
- `ui/` — React: the shell, top bar, numbers column, stage, cards, cut list, hardware tray, Doors shelf and save popover. `transitions.ts` holds every pick and close-up state change; `useCommit.ts` is the one way to change the piece (one edit = one validated batch through `modelStore.dispatch` = one undo step).
- `screenStore.ts` — screen-only state (zustand); the model stays in `lib/modelStore.ts`.
- `designer.css` — the screen's one stylesheet: every selector under `.dz`, colours as custom properties on `.dz`. Instrument Sans is bundled from `@fontsource-variable/instrument-sans` so the PWA has it offline.

**The engine owns every number and refusal.** The screen formats what `evaluateRules`, `generateCutlist`, `fitPanel`, `jointLayout`, `hardwareBox`/`hardwareWarnings` and `validateOps` return, and shows engine refusals verbatim. It never works out a size itself; if the engine can't give a value, change core, not the screen.

**Why SVG, not three.js:** the approved mockup is an orthographic SVG painter and the screen ports it. Dimension lines, their violet and white labels, and dashed hidden edges sit exactly on the drawing. Each face path carries `data-part`/`data-axis`/`data-sign`, so picking and hardware drops are plain DOM events. With no WebGL, the whole screen runs in jsdom, so its tests drive the real screen. three.js still renders `RenderShell` (thumbnails, `render.png`, MCP `render_view`) and the classic designer, which share the lazy designer chunk.

**Doors shelf on an empty piece**: "Start from this door" makes the open, empty piece that door (`model/fillOps.ts`) instead of making a second piece. A piece with no size gets one in a batch of its own (creating a piece can't be undone); the door is the next batch, so it is one undo step back to empty. The ops keep the item's ids and set `piece.from` (`set_piece_size`'s optional `from`), so the result is the copy `create_model` with `from_library_id` makes. A piece still called "Untitled" takes the door's name.

**Phone** (`lib/useIsMobile.ts`, under 768px): read-only, as spec §5.5 says. The drawing, then the picked part's card and the cut list; no numbers column, tray, choices, steppers, note editor, Undo/Redo, Doors shelf, "Save as a new style", piece menu or hints about changing the door, and the sizes on the drawing are text. Turning, picking and the joint close-up still work.

**Tests:** build core first (`@tenon/core` resolves to `core/dist`), then `cd packages/web && corepack pnpm exec vitest run src/designer`. `__tests__/harness.tsx` (`renderScreen`) renders the app's real routes, stores and engine with only the network faked; every other `*.test.tsx` there drives the screen through it. `acceptance.test.tsx` walks spec §9 slice 1 end to end.

### Blocks, layout edits, How I build and conversion (build 1, 2026-12-16)

**Blocks** (`core/src/rules/blocks/`). `Model.blocks` holds the record of what a door is (`doc_version` 3). It only *names* real boards, openings and numbers; the boards keep their own placement rules (`divide` for a divider, `span` with `extend`, `fills` for a panel), so nothing downstream changes. A section is split or filled, never both; glass is a fill (`held`: `rout_after`, `rabbet_first`, `in_groove`, with its four stop boards or none). Ids: blocks `blk_…`, sections `sec_…`; a divider is a board of its own (no repeat copies). `blockRefusals` checks the record against the boards when a batch ends, so a batch may write them in any order. `makeFrameDoorOps` / `makeSlabDoorOps` make a plain door and its record. `partNames` / `withNames` keep the names in step with the layout ("Lock rail" and "Intermediate rail" by height on doors over 60″, "Mullion", "Panel, upper section"); a name Brian typed is listed in the block's `renamed` and left alone. The screen reads a door with `readDoor` (`designer/model/door.ts`) **from the block**: a model with no block draws as plain boards, and the screen never works out what a door is from its boards.

**Layout edits** (`split.ts`, `arrange.ts`, `fill.ts`). Each is a pure function that returns one batch of ordinary ops plus a `set_block` (empty when it would change nothing), and the batch is validated like any other, so a door that can't take it is refused in shop words and left as it was: `splitSection`, `setSplitCount`, `removeSplit`, `setDividerPosition`, `spaceEvenly`, `setSplitSpacing`, `sameInSiblings` ("Do the same in the other panels") and `setSectionFill` (panel or glass). They take the shop's defaults and an `IdMaker`; every create op carries an id from it (never a generated copy's), and `invertOps` (`core/src/invert.ts`, re-exported by `web/src/lib/clientOps.ts`) inverts every op kind, so one edit is one batch and one undo step. `spaceEvenly` on a set divider also flattens its split back into the even split above it when that runs the same way, with the same tenon number and joints, so spacing every set divider evenly again gives back one even row. The screen runs them through `designer/ui/useBlockEdit.ts` (waits for How I build to load; the Divide, divider, glass and rename controls are hidden on a phone). The connector has the same edits as tools in `server/src/mcp/layoutTools.ts`: `get_door_layout` (read it first: section and divider ids, rev), `split_section`, `set_split_count`, `remove_split`, `set_divider_position`, `space_evenly`, `same_split_in_other_panels`, `set_split_spacing`, `set_section_fill`, `rename_part`, `get_how_i_build`, `set_how_i_build`. Every one but `get_door_layout`, `get_how_i_build` and `set_how_i_build` is an edit: it takes `model_id` and `expected_rev`, goes through `commitEdit` (`lib/modelService.ts`) into the same pipeline as `apply_model_ops`, and answers with the same OpResult; `rename_part` ends its batch with core `withNames`, as the screen's rename does, so a set divider's position label follows the new name. `get_door_layout` takes only `model_id` and changes nothing (it gives the rev the edits need); `get_how_i_build` takes nothing and `set_how_i_build` takes a `patch`: they read and merge the shop's defaults, which belong to no model, so they have no rev.

**How I build** (`core/src/shop.ts`, `server/src/lib/howIBuild.ts`). The shop's defaults, which a part starts from when it is made: `joints` (tenon thickness and length fractions, the width over which a rail gets double tenons, the gap left between tenons meeting from both sides) and `doors` (mullion width, how glass is held, glass thickness and clearance, how dry a panel is cut). Stored as JSON in the `settings` row `how_i_build` (a row that is missing or no longer parses means the defaults); `GET`/`PUT /api/how-i-build` (a PUT merges); the page is `/how-i-build` (`pages/HowIBuildPage.tsx`, `lib/useHowIBuild.ts`). A number it starts follows a live rule (`source: 'how_i_build'`), so the tenon grows with the stile until someone types over it.

**Conversion** (`core/src/rules/blocks/convert.ts`, `server/src/lib/convertDocs.ts`). `upgradeDoc(doc)` turns a version-2 door into the block form: each middle rail and panel the old rules repeated becomes its own board with `generated: null`, keeping every id (the `<id>__<k>` ones too, so hardware and history still point at the right parts); a door it can't hold exactly is bumped to version 3 and left as plain boards. `openDb` runs `convertDocs` after the migrations over `models` (rev + 1), `model_snapshots` and `library_items`: one backup first (`pre-convert-<time>.db` in the data dir, made only when something is to be converted; if it fails the server doesn't start), one transaction, a row it can't read or convert left as it is and logged (a line each; the library items the rules refuse once converted, which stay as they were until fixed and saved again, share one line at each start); a second start does nothing. The three starters the first seeding made are frozen in `rules/blocks/legacy/` (`oldStarters()`); `seedStarterLibrary` replaces one only when the whole stored door still matches, puts the nine new starters on the Doors shelf once (`library_items.starter_key`, migration 007), and keeps a door Brian saved, converted. The nine starters are built by running the layout edits (`rules/starters/`), so each carries a block.

**Mullions across the whole door (2026-12-18, `docs/superpowers/specs/2026-12-18-door-mullions-design.md`).**
- **The row.** "Your numbers" has a Mullions row under Middle rails, with − count +, typing, and "Add one".
- **The edits.** `doorMullionsOps` and `doorMullionCount` live in `web/src/designer/model/doorOps.ts`.
  - On a door with middle rails, the rails run through and every panel between them gets the same mullions, lined up, sharing one width.
  - On a door without middle rails, the mullions run full height.
  - The count is null when the panels differ, and the row says so.
- **Middle rails keep the mullions.** `midRailsOps` keeps the door's mullions as its rails change:
  - a new panel gets them;
  - no rails leaves them full height;
  - a rail added to full-height mullions runs through them.
- **One batch.** Each of these chains core's layout edits on the model the previous one leaves (`chain`), so it is still one batch and one undo step.
- **`sameInSections`.** Core's `sameInSections` (arrange.ts) makes a split again in a given list of panels. `sameInSiblings` is that helper applied to the row. The door-wide edit needs it because a rail split of its own, like the six-panel door's frieze rail, puts its panels outside the lower row.

**Tests.** `packages/web/src/designer/__tests__/layouts.acceptance.test.tsx` walks door design §9 through the screen (one test per item, plus the coverage map's glass-front door); `divide`, `glass` and `names` `.test.tsx` pin the cards. Core's `rules/blocks/__tests__/` cover the edits and conversion, `server/src/mcp/layout.test.ts` the connector, `server/src/lib/convertDocs.test.ts` the start-up conversion.

---

## Open Decision — Right-button pan (resolve before or during chunk 9)

Chunk 8 disabled right-button pan in OrbitControls to free right-click for the context menu. This is fine for a mouse (middle-button pans), but may strand trackpad users.

**Decision needed:** what input device is at the shop PC?

- **(a) Mouse with middle button** — leave as-is. Middle-button pan works; no code change needed.
- **(b) Trackpad / no middle button** — implement a drag-distance guard: suppress `contextmenu` if `pointerDelta > 3px`, emit it only on a clean right-click. Right-drag restores pan.
- **(c) Trackpad, prefer scroll-to-pan** — enable `screenSpacePanning` in `OrbitControls`; two-finger scroll pans. Right-click still opens context menu. No right-drag pan.

This does not block chunk 9. It can be applied as a one-commit patch at any point.

---

## What Is NOT Built Yet (Remaining Chunks)

| Chunk | What | Depends on |
|---|---|---|
| ~~7~~ | ~~Viewport: R3F scene, orbit, board render, transform gizmo, Select/Add/Measure modes~~ | **DONE** |
| ~~8~~ | ~~Snapping (face/edge/end magnetism), collision broadphase, outliner tree, context menu~~ | **DONE** |
| ~~9~~ | ~~Manifold WASM geometry evaluator in web worker; joint evaluation pipeline; housing/rabbet/half-lap/bridle/butt/M&T (box/dovetail deferred)~~ | **DONE** |
| ~~10~~ | ~~Cut list (board → rough stock → waste factors), species cost, materials summary~~ | **DONE** (minimal-engine scope; glue-up/movement + `get_cutlist` MCP deferred) |
| ~~11~~ | ~~Joint dialog + lint resolve flow; face-pick; MCP model loop; `render_view`~~ | **DONE** |
| ~~12~~ | ~~Mortise & tenon (full §5.6 param set)~~ | **DONE** (photo capture shipped in chunk 4, not 12) |
| ~~13~~ | ~~`apply_model_ops`/`get_model`/`validate_model` MCP + "errors must teach" pass~~ | **DONE** |
| ~~14~~ | ~~`render_view` (Puppeteer) + thumbnails~~ | **DONE** |
| ~~16~~ | ~~Box joint + dovetail spacing solver + carve~~ | **DONE** |
| **17 (§15)** | **Router mode: bit store + edge profiles (§3.5) + `CutterProfile` swept cutter + cutlist notes + viewport arris picking** — `docs/chunk17-design.md` (derivation verified 2026-07-07, ready to implement) | 9, 2 — **the real NEXT unbuilt feature** |
| 18 (§15) | Bid engine (materials + hardware from cut list × waste × cost + labor categories + overhead + margin), estimate-vs-actual, printable bid, `estimate_bid` MCP tool | 15/cut-list |
| 18.5–20 (§15) | 3D print export (3MF), profiles/turnings, settings screen full impl, wood textures, shop-mode density | various |

**Phase boundary:** Chunks 1–6 = Phase 1 ("Foundation") — the spec's survival milestone. Jobs/photos/MCP is a complete usable product. **Chunk 7 begins Phase 2 ("Assembly").**

---

## Known Issues / Gotchas

1. **Port 3000 is Grafana** on mini-canterbury — Tenon runs on **3001**. The env file at `/etc/tenon/env` has `PORT=3001`. Do not change this.

2. **`corepack pnpm` not bare `pnpm`** — the dev Mac's Node is v20, project requires v22. `corepack pnpm` works; `pnpm` alone gets "command not found" because corepack shims aren't in PATH.

3. **Express 5 wildcard syntax** — SPA fallback must use `'/{*path}'` not `'*'`. Express 5 (in prod) uses path-to-regexp v8 which rejects bare `*`.

4. **CSS specificity trap** — The `html:not([data-theme])` fallback in `index.css` must stay as `html:not([data-theme])`, NOT `:root`. Both `:root` and `[data-theme]` have specificity (0,1,0); if the fallback is `:root` and comes later in the compiled output, it wins over the theme blocks. This was a P0 bug that was fixed — don't regress it.

5. **`--ease-out` is `cubic-bezier(0,0,0.2,1)`** — decelerate/ease-out. The prior value `(0.2,0,0,1)` was ease-in. Both files (`index.css` and `tokens.css`) must have the same value.

6. **`tailscale funnel` on 443 is the calorie app** — Do not run `tailscale funnel --bg 3001` without `--https=8443`. Running it without specifying the port overwrites the root `/` mapping on 443 and breaks the calorie app.

7. **Migrations are copied at build time** — `tsup.config.ts` runs `mkdir -p dist/migrations && cp migrations/* dist/migrations/` on success. The old version ran `cp -r migrations dist/migrations` which created a nested `dist/migrations/migrations/` directory and broke the server at startup.

8. **`sudo` on mini-canterbury** requires a terminal for password — passwordless sudo is configured only for `systemctl`, `cp`, `journalctl`. The deploy script uses `ssh -t` for the remote step.

9. **MCP rate limit is global not per-client** — Tailscale Funnel proxies to localhost so `req.ip` is always `127.0.0.1`. The 60 req/min cap is effectively a single global window. This is documented in the server source and is acceptable for single-user use.

10. **`clientOps.applyOpsLocal` and the server share one `applyOps`** — both call core's `applyOps(model, ops)` (`packages/core/src/apply.ts`), so optimistic state and the server's cannot drift; change op semantics once, in core, and rebuild core before server or web tests. The store has a rev safety net: an `ok` response whose rev ≠ optimistic rev triggers a refetch.

11. **Undo is inverse-op based and goes through the validated pipeline** — `invertOps` builds undo ops; undo/redo POST them like any edit. A remote edit via SSE clears the undo stack (§3.3). The UI supplies explicit ids on every add so undo/redo are deterministic. `duplicate_board` is intentionally **not** invertible (server-assigned id) — the viewport never emits it (duplicate is done as `add_board` in chunk 8). Likewise `groupSelected` supplies an explicit `grp_` id so `group` is invertible (`invertOps` returns `[]` for an id-less `group`).

12. **Do not `dispose()` `useMemo`-created THREE objects in effect cleanups** — under React StrictMode (dev) the cleanup runs while the memo is retained, leaving the remount with dead materials. The viewport relies on WebGL context teardown (Canvas unmount) to free GPU memory instead. See comments in `Viewport.tsx` / `viewportResources.ts`.

13. **`set_model_meta` routes `name` to top-level, `notes` to `meta.notes`** — `m.name` is a top-level field; `m.meta` (`ModelMetaSchema` is `.strict()`) has no `name` key. Both `clientOps.applyOpsLocal` and `server/applyOps` are correct. The inverse in `invertOps` was already correct. No viewport UI emits this op yet; relevant when MCP model-rename lands.

14. **`syncViewportTheme` now has a module-level active scene** — `setViewportScene(scene)` registers it; `theme.ts applyTheme()` calls `syncViewportTheme()` (no arg) on every theme/density change and it recolors the registered scene. The Viewport registers on mount and clears on unmount. Wood/species colors are physical and never themed.

15. **OrbitControls right-button is remapped (chunk 8)** — right-click is reserved for the context menu (§19.3), so `Viewport.tsx` sets `OrbitControls mouseButtons` to LEFT=rotate, MIDDLE=pan, RIGHT=disabled (wheel still zooms). OrbitControls `preventDefault`s the native contextmenu but doesn't `stopPropagation`, so the event still bubbles to the Radix `ContextMenu.Trigger` wrapping the canvas. If you re-enable right-drag pan, the context menu will pop after every right-drag — don't. (See also Open Decision above.)

16. **The gizmo owns grid + magnetic snap, not `TransformControls`** — `translationSnap` is `null`; all snapping happens in `onObjectChange` via `snapping.ts` `solveSnap`, and `commitTransform` only rounds float noise. If you re-add `translationSnap` or re-grid-snap in `commitTransform`, magnetic snaps get clobbered. Snap tunables (8px threshold, `[0.01,2]"` clamp, Alt-to-suspend, `[2,0,2]` duplicate offset) are in `Viewport.tsx` / `modelStore.ts` — snapping is meant to be iterated; see `docs/chunk8-design.md`.

17. **Warnings are recomputed on every model set** — `modelStore` calls `recomputeWarnings` everywhere `model` is assigned (load/optimistic/reconcile/reject/undo/redo/SSE). If you add a new code path that sets `model`, set `warnings` alongside or lint goes stale. (Server-side narrowphase is authoritative since chunk 9 — see "Architecture contracts" above.)

18. **Group members are soft references — filter at consumption, not on delete** — `remove_board` intentionally does NOT prune `group.members` because doing so would make remove non-invertible. Use `liveMembers(model, group)` (`src/lib/groups.ts`) everywhere member ids are consumed (outliner, cutlist, evaluator).

19. **✅ FIXED (2026-06-17) — Isolate (chunk 9 bonus stage) ghost depth-sort.** The "isolate selected" view (fade non-selected boards; `store.isolate`, applied per-board in `Viewport.tsx` `BoardMesh`) used to render the **tenon at the wrong height where a ghosted board interpenetrated the solid selected board at a joint** — **bottom half clipped, top flush with the mortise**, ghost outline bleeding through the solid. **The "inherent forward-renderer limitation" diagnosis was wrong.** Real cause: the ghost material was `transparent` but kept `depthWrite` at its default `true`, so it z-fought (a) its own faces — Three.js sorts transparent *objects* back-to-front but never sorts triangles *within* a mesh, so buffer order decides which survive — and (b) the coincident solid board at equal depth. **Fix: `depthWrite={!ghosted}` on the `BoardMesh` material** — the ghost stops writing depth while `depthTest` stays on, so the solid still occludes it correctly. The "holes in the solid" worry that kept depthWrite on was unfounded (the solid writes its depth in the opaque pass before any ghost pixel draws). Geometry was always correct (full-opacity renders pristine), and the once-considered alternatives (global uniform opacity, dropping the tool, order-independent transparency) were unnecessary. **Explode + highlight** are independent and unaffected. See `docs/chunk9-design.md` "Bonus Stage → FIXED".

---

## Context Management — Headroom Compress

The `headroom` MCP tool is configured to help:

**When to use:** During tasks with massive Bash/Build output that threatens context limits. Typical triggers:
- Large `pnpm build` or full test suite runs (hundreds of lines of output)
- Recursive file searches or dumps (`find`, `grep -r`, `git log`)
- Multi-step commands that produce verbose intermediate output

**How to use:**
1. When you see output approaching or exceeding ~3000 lines (or consuming >30% of available tokens), pause.
2. Use the `headroom` MCP compress tool (e.g., `mcp__headroom__headroom_compress`) to summarize/deduplicate the output.
3. Pass the compressed output back into context for analysis/next steps.

**Example:** If a full test run dumps 5000 lines, don't paste all of it — ask headroom to extract the summary (test counts, error lines, final status).

This keeps the conversation window efficient without losing signal on failures or critical details.

---

## Deploy Workflow

```bash
# From dev Mac, in repo root:
./deploy/deploy.sh

# What it does:
# 1. corepack pnpm typecheck + test (all 3 packages)
# 2. Build core → server → web
# 3. Stage: server/index.js + server/migrations/ + web/ + systemd/tenon.service
# 4. tar + scp to ~/releases/<timestamp>/
# 5. npm install --omit=dev (builds better-sqlite3 + sharp native modules)
# 6. sudo cp systemd unit, daemon-reload, enable
# 7. ln -sfn ~/releases/<timestamp> ~/current
# 8. sudo systemctl restart tenon
# 9. Verify: sudo systemctl is-active tenon || print journal
# 10. Prune: keep last 5 releases
```

**Rollback:**
```bash
ssh bhughes@mini-canterbury
ln -sfn ~/releases/<previous-timestamp> ~/current
sudo systemctl restart tenon
```

### Deploying build 1

Build 1 changes the stored documents and the schema (migration 007), so it is the one deploy that needs care. Deploy only with Brian's OK, and never push or merge to `main` without it. Live is a0b11f2. Every path here is absolute. The PC side runs in Git Bash on the Windows PC, with `export PATH="$HOME/tools/node22:$PATH"` (Node 24 can't build better-sqlite3 9.6), `corepack pnpm@9.15.9` and `PUPPETEER_SKIP_DOWNLOAD=1`; Git Bash turns `/c/...` into `C:\...` for node. On the server (`bhughes@mini-canterbury`) the data is in `/home/bhughes/data` (`DATA_DIR` in `/etc/tenon/env`), the release in `/home/bhughes/current`, and node in `/home/bhughes/.volta/bin`. There is no `sqlite3` CLI to count on there, so the copies and the backup are made by node with the running release's own better-sqlite3 (`VACUUM INTO`, which is safe while the service runs in WAL mode; a bare `cp` of `tenon.db` is not). `VACUUM INTO` refuses a file that already exists.

**1. Rehearse on two copies of the live database, on the PC: a0b11f2 on copy A, this build on copy B.** Nothing here changes the live server.

a. Copy the database (read-only on the live file) and bring it to the PC:

```bash
ssh bhughes@mini-canterbury bash -s <<'REMOTE'
cd /home/bhughes/current/server
/home/bhughes/.volta/bin/node -e "
  const db = require('better-sqlite3')('/home/bhughes/data/tenon.db', { readonly: true, fileMustExist: true })
  db.exec(\"VACUUM INTO '/home/bhughes/data/tenon-rehearsal.db'\")
  db.close()
  console.log('copied')"
REMOTE
mkdir -p /c/Users/FullC/tenon-rehearsal/a /c/Users/FullC/tenon-rehearsal/b
scp bhughes@mini-canterbury:/home/bhughes/data/tenon-rehearsal.db /c/Users/FullC/tenon-rehearsal/a/tenon.db
cp /c/Users/FullC/tenon-rehearsal/a/tenon.db /c/Users/FullC/tenon-rehearsal/b/tenon.db
ssh bhughes@mini-canterbury rm /home/bhughes/data/tenon-rehearsal.db
```

b. Build a0b11f2 in a worktree beside the repo (the repo's branch is not switched). tsup's migrations copy fails on Windows (it leaves a stray `packages/server/-p` and an empty `dist/migrations`), so copy them by hand:

```bash
git -C /c/Users/FullC/Documents/Code/tenon worktree add --detach /c/Users/FullC/tenon-rehearsal/a0b11f2 a0b11f2
corepack pnpm@9.15.9 -C /c/Users/FullC/tenon-rehearsal/a0b11f2 install --frozen-lockfile --prefer-offline
corepack pnpm@9.15.9 -C /c/Users/FullC/tenon-rehearsal/a0b11f2/packages/core build
corepack pnpm@9.15.9 -C /c/Users/FullC/tenon-rehearsal/a0b11f2/packages/server build   # ends in the migrations error
rm -rf /c/Users/FullC/tenon-rehearsal/a0b11f2/packages/server/-p /c/Users/FullC/tenon-rehearsal/a0b11f2/packages/server/dist/migrations
mkdir -p /c/Users/FullC/tenon-rehearsal/a0b11f2/packages/server/dist/migrations
cp /c/Users/FullC/tenon-rehearsal/a0b11f2/packages/server/migrations/*.sql /c/Users/FullC/tenon-rehearsal/a0b11f2/packages/server/dist/migrations/
```

c. Build this build the same way in `/c/Users/FullC/Documents/Code/tenon` (core, then server, then the migrations by hand: all seven, `007_starters_and_glass.sql` included; a server without one refuses to start and names it, `REQUIRED_MIGRATIONS` in `db.ts`).

d. Start the two, each on its own copy and port. B is on 3000 so the web dev server, which sends `/api` to :3000, shows it. A finds its copy at migration 6 and changes nothing; B runs migration 007, the conversion and the seeding, as the live start will:

```bash
DATA_DIR=/c/Users/FullC/tenon-rehearsal/a PORT=3311 NODE_ENV=production node /c/Users/FullC/tenon-rehearsal/a0b11f2/packages/server/dist/index.js > /c/Users/FullC/tenon-rehearsal/a.log 2>&1 &
DATA_DIR=/c/Users/FullC/tenon-rehearsal/b PORT=3000 NODE_ENV=production node /c/Users/FullC/Documents/Code/tenon/packages/server/dist/index.js > /c/Users/FullC/tenon-rehearsal/b.log 2>&1 &
```

e. Read B's start log, `/c/Users/FullC/tenon-rehearsal/b.log`:
   - `convertDocs: converted N models, M snapshots, K library items to the current document version; the database before it is …\pre-convert-<time>.db`. N is every model (`GET http://127.0.0.1:3311/api/models` counts them) and M every snapshot;
   - no line beginning `convertDocs: left`. Such a line is a row the conversion couldn't read or convert (one line each), or the library items the rules refuse once converted (one line names them all): stop and look at each before going on;
   - `starter library: replaced the untouched old starter "…" (lib_…)` for each old starter Brian never changed, and `starter library: kept "…" (lib_…): <why>` for one he did: tell him it stays on the Doors shelf beside the new one of that name;
   - `"items":9,"msg":"starter doors and hardware put on the library shelves"`: the nine doors (the hardware shelf already has its types);
   - then stop B and start it again with the same command: the second start logs no `convertDocs: converted` line and no `starter library` line.

f. Compare the two, model by model:

```bash
node /c/Users/FullC/Documents/Code/tenon/packages/server/scripts/compare-cutlists.mjs http://127.0.0.1:3311 http://127.0.0.1:3000 --core-a /c/Users/FullC/tenon-rehearsal/a0b11f2/packages/core
```

It only reads (GET). For every model it compares the cut list (`GET /api/models/:id/cutlist`: rows, materials, total, warnings) and the rule errors; no read-only route gives those, so it evaluates the document each server gives (`GET /api/models/:id`) with the core of the build that served it (`--core-a`; `--core-b` defaults to the repo's own). It does the same for the rule errors of every library item off the hardware shelf. The old starters only on A and the nine only on B are listed, not counted. It prints what differs and exits 0 when nothing does, 1 when anything does and 2 when it can't run. Every door should come out the same. A model or item whose rule errors grow (a rule this build added refuses it) or whose cut list changed is a finding: show it to Brian, and don't deploy over a change nobody can explain.

g. Look at the screen too, where the rehearsal's numbers are shown: `corepack pnpm@9.15.9 -C /c/Users/FullC/Documents/Code/tenon --filter @tenon/web dev`, open http://localhost:5173/, and in the pocket door and a cabinet door from the job list read the Cut view's notes for the rails, mullions and stiles and the story sticks.

h. Clean up: stop both servers (`kill %1 %2` in that shell), `git -C /c/Users/FullC/Documents/Code/tenon worktree remove --force /c/Users/FullC/tenon-rehearsal/a0b11f2` (on Windows it can stop at node_modules with "Result too large": then `rm -rf` the folder and `git -C /c/Users/FullC/Documents/Code/tenon worktree prune`), and delete `/c/Users/FullC/tenon-rehearsal`: it holds a copy of Brian's data.

**2. Back up the real database**, on the server, just before the new release starts:

```bash
ssh bhughes@mini-canterbury bash -s <<'REMOTE'
cd /home/bhughes/current/server
/home/bhughes/.volta/bin/node -e "
  const db = require('better-sqlite3')('/home/bhughes/data/tenon.db', { readonly: true, fileMustExist: true })
  db.exec(\"VACUUM INTO '/home/bhughes/data/pre-deploy-build1.db'\")
  db.close()
  console.log('backed up')"
REMOTE
```

At its first start the server also writes `/home/bhughes/data/pre-migrate-<time>.db` before migration 007 and `/home/bhughes/data/pre-convert-<time>.db` before the conversion, each once. Rolling back the code alone is not enough: a0b11f2 can't read version 3 documents or the 007 schema. A rollback is: Brian stops the service (`sudo systemctl stop tenon`), `/home/bhughes/data/pre-deploy-build1.db` is copied over `/home/bhughes/data/tenon.db` (and `tenon.db-wal` and `tenon.db-shm` are removed), `/home/bhughes/current` is pointed back at the previous release, and he starts it.

**3. Deploy.** `deploy.sh` assumes a Mac and passwordless sudo; from the Windows PC its steps are done by hand, as the last two deploys were: the gate (typecheck and test the three packages), the build (core, server, web; then the migrations by hand, as in 1c), the stage and tarball exactly as `deploy.sh` makes them, `scp` to `/home/bhughes/releases/<timestamp>/`, unpack there, and `/home/bhughes/.volta/bin/npm install --omit=dev` in its `server` folder. `deploy/tenon.service` has not changed since a0b11f2, so the unit needs no copy. Then `ln -sfn /home/bhughes/releases/<timestamp> /home/bhughes/current`, and restart: `kill $(systemctl show -p MainPID --value tenon)`, and systemd starts it again in about 5 s (or Brian runs `sudo systemctl restart tenon`).

**4. Check the start** in the service's log (`journalctl -u tenon --since "15 min ago"`, with sudo if bhughes can't read the system journal). It should say what B's log said in the rehearsal: the conversion counts (plus whatever Brian saved since the copy), no `convertDocs: left` line, the same old starters replaced or kept, and nine items put on the shelves. `/home/bhughes/data` should hold the new `pre-migrate-<time>.db` and `pre-convert-<time>.db`.

**5. Reload every open Tenon tab and the installed app** (PC, phone): the old page can't read the new doors (its `ModelSchema` refuses version 3 documents), and a stale service worker shows "Failed to fetch dynamically imported module" once, which a reload clears. Then open the pocket door and one cabinet door from the job list, and check each cut list against what the rehearsal showed.

### Deploying build 2a

Build 2a converts no stored document. It adds two things at the first start:
- migration 008, which adds one species, ¼″ plywood;
- the version-3 seeding of the library shelves, which builds every starter from Brian's stored How I build.

Deploy only with Brian's OK, and never push or merge to `main` without it. Live is build 1, b528a7d, in release `/home/bhughes/releases/20261217T122940`.

Everything in "Deploying build 1" about the tools still holds:
- absolute paths;
- on the PC: Git Bash with `export PATH="$HOME/tools/node22:$PATH"`, `corepack pnpm@9.15.9` and `PUPPETEER_SKIP_DOWNLOAD=1`;
- on the server: node from `/home/bhughes/.volta/bin`;
- copies and backups made with `VACUUM INTO` through the running release's better-sqlite3.

**1. Rehearse on two copies of the live database, on the PC: b528a7d on copy A, this build on copy B.** Nothing here changes the live server. This rehearsal matters more than build 1's did. The seeding builds all fourteen starters (nine doors, five cabinets) from his real How I build, and only a copy of his database has that.

a. Copy the database to `/c/Users/FullC/tenon-rehearsal/a/tenon.db` and `/c/Users/FullC/tenon-rehearsal/b/tenon.db`, exactly as in build 1's step 1a.

b. Build b528a7d in a worktree beside the repo, as in build 1's step 1b:

```bash
git -C /c/Users/FullC/Documents/Code/tenon worktree add --detach /c/Users/FullC/tenon-rehearsal/b528a7d b528a7d
corepack pnpm@9.15.9 -C /c/Users/FullC/tenon-rehearsal/b528a7d install --frozen-lockfile --prefer-offline
corepack pnpm@9.15.9 -C /c/Users/FullC/tenon-rehearsal/b528a7d/packages/core build
corepack pnpm@9.15.9 -C /c/Users/FullC/tenon-rehearsal/b528a7d/packages/server build   # ends in the migrations error
rm -rf /c/Users/FullC/tenon-rehearsal/b528a7d/packages/server/-p /c/Users/FullC/tenon-rehearsal/b528a7d/packages/server/dist/migrations
mkdir -p /c/Users/FullC/tenon-rehearsal/b528a7d/packages/server/dist/migrations
cp /c/Users/FullC/tenon-rehearsal/b528a7d/packages/server/migrations/*.sql /c/Users/FullC/tenon-rehearsal/b528a7d/packages/server/dist/migrations/
```

c. Build this build the same way in `/c/Users/FullC/Documents/Code/tenon`:
- build core, then the server, whose build ends in the migrations error on Windows;
- run `rm -rf /c/Users/FullC/Documents/Code/tenon/packages/server/-p`;
- run `mkdir -p /c/Users/FullC/Documents/Code/tenon/packages/server/dist/migrations`;
- copy `/c/Users/FullC/Documents/Code/tenon/packages/server/migrations/*.sql` into `/c/Users/FullC/Documents/Code/tenon/packages/server/dist/migrations/` by hand.

`ls /c/Users/FullC/Documents/Code/tenon/packages/server/dist/migrations` must list `001_init.sql` to `008_cabinets.sql`. A server without 008 refuses to start and names it (`REQUIRED_MIGRATIONS` in `db.ts`).

d. Start the two, each on its own copy and port:

```bash
DATA_DIR=/c/Users/FullC/tenon-rehearsal/a PORT=3311 NODE_ENV=production node /c/Users/FullC/tenon-rehearsal/b528a7d/packages/server/dist/index.js > /c/Users/FullC/tenon-rehearsal/a.log 2>&1 &
DATA_DIR=/c/Users/FullC/tenon-rehearsal/b PORT=3000 NODE_ENV=production node /c/Users/FullC/Documents/Code/tenon/packages/server/dist/index.js > /c/Users/FullC/tenon-rehearsal/b.log 2>&1 &
```

- A finds its copy at migration 7 and changes nothing.
- B writes `pre-migrate-<time>.db` beside its copy, runs migration 008, then seeds the shelves from version 2 to 3.

e. Read B's start log, `/c/Users/FullC/tenon-rehearsal/b.log`:
- **No `could not seed the starter library` line. This is the check that matters most.**
  - `seedStarterLibrary` builds every starter, doors and cabinets, from the How I build stored in the database, in one transaction.
  - A setting that makes one starter impossible (`StarterRefused`, or a rule error once it is built) no longer stops the seeding: that starter alone is built from the defaults, with the line below.
  - Anything else that throws is caught by `index.ts`, as it has been since build 1, so the server still starts and serves. But the whole seeding is rolled back: no cases, no new hardware, no keys, no saved-over starter released. It fails again at every start.
  - If the line is there, stop and show Brian the message. Fix what it names, then rehearse again.
- **Note any `seeded from the defaults` line**: `starter library: "<name>" can't be built with How I build as it is (<reason>), so it is seeded from the defaults`.
  - The seeding went through; only that starter's shelf picture is the defaults' one.
  - Starting it on a piece still builds it from his How I build, so it is refused, in the same words, until the setting changes.
  - Tell Brian which starter and why. No such line means his How I build builds all fourteen.
- **`"items":9,"msg":"starter doors, cabinets and hardware put on the library shelves"`, once.** The nine are:
  - the five cases: "Base cabinet, drawer over door", "Base cabinet, two drawers over a pair", "Drawer bank, four drawers", "Sink base, fixed front over a pair" and "Wall cabinet, a pair and two shelves";
  - the four new hardware entries: "Side-mount slide, full extension", "Undermount slide, full extension", "Concealed hinge, face frame, 1/2″ overlay" and "Concealed hinge, inset".
- **One line for each starter door Brian saved over in build 1** (its `updated_at` is not its `created_at`): `starter library: "<name>" (lib_…) was saved over since it was made, so it is no longer a starter`.
  - Its `starter_key` is cleared, so from then on starting it copies the door as he stored it instead of rebuilding it from How I build.
  - Tell Brian which doors these are. No such line means he saved over none.
- **Nothing else from the seeding.**
  - The six old hardware entries (pocket hanger, flush pull, edge pull, butt hinge, knob, bar pull) get their keys with no line.
  - A door starter he deleted stays deleted: none of the nine is a door. A hardware starter he deleted also stays deleted.
- **No `convertDocs:` line.** Build 2a converts no document; they have been at version 3 since build 1.
- **Stop B and start it again with the same command.** The second start logs no `items` line and no `starter library` line, not even a `seeded from the defaults` one.

f. Compare the two, model by model:

```bash
node /c/Users/FullC/Documents/Code/tenon/packages/server/scripts/compare-cutlists.mjs http://127.0.0.1:3311 http://127.0.0.1:3000 --core-a /c/Users/FullC/tenon-rehearsal/b528a7d/packages/core
```

- It must exit 0, with 0 rows differing for every stored model and every library item off the hardware shelf. Every door must come out the same: build 2a promises the same cut lists.
- The five cases are listed as items only on B (new starters), not counted.
- A model or item whose cut list changed, or whose rule errors grew, is a finding. Show it to Brian, and don't deploy over a change nobody can explain.

g. Look at the screen, after f, since a piece started here exists only on B:
- Run `corepack pnpm@9.15.9 -C /c/Users/FullC/Documents/Code/tenon --filter @tenon/web dev` and open http://localhost:5173/.
- The Hardware page lists the ten starter entries, and any of his own.
- The Cases shelf shows the five cabinets. Start one on a new piece in a throwaway job and read its cut list.
- Open his stored doors, and check their cut lists read as before.

h. Clean up as in build 1's step 1h, with the `b528a7d` worktree:
- stop both servers;
- remove the worktree;
- delete `/c/Users/FullC/tenon-rehearsal`, which holds a copy of Brian's data.

**2. Stage the new release while build 1 still serves.** None of this touches the live database or `current`, so the app stays up through all of it. As in build 1's step 3:
1. Run the gate: typecheck, and test the three packages, the web suite on its own.
2. Build core, the server and the web.
3. Copy all eight migrations by hand, as in 1c (`mkdir -p` first). `deploy.sh` stages `packages/server/dist/migrations`, which the Windows build leaves short.
4. Make the stage and the tarball exactly as `deploy.sh` makes them.
5. `scp` the tarball to `/home/bhughes/releases/<timestamp>/` and unpack it.
6. Run `/home/bhughes/.volta/bin/npm install --omit=dev` in its `server` folder.
7. Check the migration is in the release: `ls /home/bhughes/releases/<timestamp>/server/migrations` lists `001_init.sql` to `008_cabinets.sql`.

`deploy/tenon.service` has not changed since b528a7d, so the unit needs no copy.

**3. Stop, back up, switch and start.** Only this step keeps the app down, for seconds rather than the length of the build.

a. Brian stops the service (`sudo systemctl stop tenon`). Nothing may write to the database from here until the new release starts.

b. Back up the real database and its raw files, on the server. `current` still points at build 1, whose better-sqlite3 makes the copy:

```bash
ssh bhughes@mini-canterbury bash -s <<'REMOTE'
cd /home/bhughes/current/server
/home/bhughes/.volta/bin/node -e "
  const Database = require('better-sqlite3')
  const db = new Database('/home/bhughes/data/tenon.db', { readonly: true, fileMustExist: true })
  db.exec(\"VACUUM INTO '/home/bhughes/data/pre-deploy-build2a.db'\")
  db.close()
  const copy = new Database('/home/bhughes/data/pre-deploy-build2a.db', { readonly: true, fileMustExist: true })
  console.log('backed up:', copy.pragma('integrity_check', { simple: true }), 'schema', copy.pragma('user_version', { simple: true }))
  copy.close()"
mkdir /home/bhughes/data/pre-deploy-build2a-files
cp -p /home/bhughes/data/tenon.db* /home/bhughes/data/pre-deploy-build2a-files/
ls -l /home/bhughes/data/pre-deploy-build2a.db /home/bhughes/data/pre-deploy-build2a-files
REMOTE
```

- Expect `backed up: ok schema 7`.
- The raw files (`tenon.db` and any `-wal` and `-shm`) are a second copy, in case the `VACUUM INTO` copy is ever in doubt.
- At its first start the new release also writes `/home/bhughes/data/pre-migrate-<time>.db` before migration 008, once.

c. Run `ln -sfn /home/bhughes/releases/<timestamp> /home/bhughes/current`.

d. Brian starts the service (`sudo systemctl start tenon`).

**4. Check the start** in the service's log (`journalctl -u tenon --since "15 min ago"`, with sudo if bhughes can't read the system journal). It should say what B's log said in the rehearsal:
- migration 008 ran, and `/home/bhughes/data/pre-migrate-<time>.db` exists;
- no `could not seed the starter library` line;
- `"items":9`;
- the same "was saved over" lines;
- the same `seeded from the defaults` lines, if the rehearsal had any;
- no `convertDocs:` line.

A `seeded from the defaults` line the rehearsal didn't have means a How I build setting changed since the copy. The server is up and every shelf is seeded; tell Brian which starter and why. If the `could not seed` line is there after all, the server is up with the shelves as build 1 left them. Show Brian the message, then either fix what it names and restart, or roll back.

**5. Reload every open Tenon tab and the installed app** (PC, phone). A stale bundle or service worker shows "Failed to fetch dynamically imported module" once, and a reload clears it. Then open the Cases shelf, the Hardware page and a stored door, and check them against what the rehearsal showed.

**Rollback.** As in build 1:
1. Brian stops the service (`sudo systemctl stop tenon`).
2. Copy `/home/bhughes/data/pre-deploy-build2a.db` over `/home/bhughes/data/tenon.db`, and remove `tenon.db-wal` and `tenon.db-shm`.
3. Point `/home/bhughes/current` back at `/home/bhughes/releases/20261217T122940` (build 1, b528a7d).
4. Brian starts it.

Roll the database back with the code: the version-3 shelves hold cabinets and hardware fields that build 1 was never written for. Anything saved since the deploy is lost, so tell Brian before rolling back.

---

## Local Verification

**Running the stack locally:**

The server `dev` script (`tsx`) **fails** — CJS + `@tenon/core` ESM-only export hits `ERR_PACKAGE_PATH_NOT_EXPORTED`. Always run the built bundle:

```bash
# Terminal 1 — API server
corepack pnpm --filter @tenon/server build
DATA_DIR="$PWD/data" PORT=3000 NODE_ENV=development node packages/server/dist/index.js

# Terminal 2 — Vite dev server (proxies /api → :3000)
corepack pnpm --filter @tenon/web dev
```

Create a model — either click "New model" on `/models`, or from the CLI (useful for
scripting/MCP-style testing without the UI):
```bash
MID=$(curl -s -X POST http://localhost:3000/api/models \
  -H 'Content-Type: application/json' -d '{"name":"Smoke Test"}' \
  | python3 -c "import sys,json;print(json.load(sys.stdin)['id'])")
echo "open http://localhost:5173/designer/$MID"
```

**Headless R3F screenshots:** use `puppeteer-core` with `--use-angle=swiftshader` (software WebGL). Do **not** use `chrome --headless --screenshot --virtual-time-budget` — R3F's rAF loop never lets virtual time drain. Full recipe in chunk 7 commit / git log.

Chunk 7 was verified headless (0 JS errors, canvas + inspector + theme bridge correct). Screenshots in `docs/screenshots/chunk7/` (git-ignored).
