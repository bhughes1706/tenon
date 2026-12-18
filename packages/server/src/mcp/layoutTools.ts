// The connector's door layout tools (build 1, door layouts, Task 13): the same layout edits the
// screen has (split a panel, change the count, set a divider's place, hold glass, rename a part),
// and a way to read and change How I build. Each is a thin adapter: the edit itself is a pure
// function in @tenon/core (rules/blocks) that gives one batch of ordinary ops plus a set_block,
// and commitEdit (lib/modelService.ts) runs it and sends the batch through the same pipeline as
// apply_model_ops, so every tool returns the same OpResult and a refused edit changes nothing.
// The descriptions are what Claude reads: shop words, and each says which edit it makes. The section and
// divider edits work in a cabinet's face frame and case interior too (build 2a), whose ids get_cabinet gives.
import { z } from 'zod'
import type pino from 'pino'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import {
  SHOP_DEFAULTS, SpacingSchema, isFaceFrame, removeSplit, sameInSiblings, setDividerPosition, setSectionFill, setSplitCount, setSplitSpacing,
  spaceEvenly, splitSection, withNames,
} from '@tenon/core'
import type { CaseBlock, FrameBlock, IdMaker, Model, Op, ShopDefaults } from '@tenon/core'
import { blockNaming, frameWithDivider, frameWithSection, getDoorLayout } from '../lib/doorLayout.js'
import { HowIBuildError, getHowIBuild, setHowIBuild } from '../lib/howIBuild.js'
import { commitEdit, loadModel, type EditBuild } from '../lib/modelService.js'
import { err, text, told } from './reply.js'

const NO_MODEL = 'model not found — use list_models for valid ids'

// What a door edit is given when the id it names isn't in the door: a refusal that says where to look.
const noSection = (id: string): { refusal: string } => ({
  refusal: `This piece has no door or cabinet section with the id "${id}". Call get_door_layout to see a door's sections and their ids (get_cabinet for a cabinet's face frame and case), then try again with one of those.`,
})
const noDivider = (id: string): { refusal: string } => ({
  refusal: `This piece has no middle rail or mullion with the id "${id}". Call get_door_layout to see each split's dividers and their ids (get_cabinet for a cabinet's), then try again with one of those.`,
})

// An edit of a block whose sections split: a door's frame, or a cabinet's face frame or case.
type DoorEdit = (block: FrameBlock | CaseBlock, model: Model, shop: ShopDefaults, ids: IdMaker) => Op[] | { refusal: string }

// How I build's sections and their settings, as the defaults have them (so a section added later is
// named without anyone remembering to): "joints (tenon_t_fraction, …); doors (…); …".
const SECTIONS = Object.keys(SHOP_DEFAULTS)
const SETTINGS = Object.entries(SHOP_DEFAULTS).map(([section, set]) => `${section} (${Object.keys(set).join(', ')})`).join('; ')

// An edit of the section `id`: found in whichever of the piece's doors, face frames or cases holds it, or refused.
const onSection = (id: string, edit: DoorEdit): EditBuild => (model, shop, ids) => {
  const block = frameWithSection(model, id)
  return block ? edit(block, model, shop, ids) : noSection(id)
}

// An edit of the divider `id` (a middle rail or a mullion), found the same way.
const onDivider = (id: string, edit: DoorEdit): EditBuild => (model, shop, ids) => {
  const block = frameWithDivider(model, id)
  return block ? edit(block, model, shop, ids) : noDivider(id)
}

export function registerLayoutTools(server: McpServer, auditLog: pino.Logger): void {
  // Every layout edit says which model, and the rev it was read at.
  const model = {
    model_id: z.string(),
    expected_rev: z.number().int().nonnegative().describe('The model\'s rev when you read it (get_door_layout gives it); a stale one is refused with the current rev'),
  }
  const sectionId = z.string().describe('A section id (sec_…) from get_door_layout, or from get_cabinet for a cabinet\'s face frame or case')
  const dividerId = z.string().describe('A divider id (brd_…) from get_door_layout (or get_cabinet): a middle rail or a mullion')

  // Runs one layout edit and answers with its OpResult, in shop words as the cabinet tools answer (told):
  // ok:false is a valid, teaching answer to read and correct from, not a tool error. The audit line
  // follows the commit, so it records what happened: the tool's own arguments, and whether it committed.
  const run = (tool: string, args: { model_id: string; expected_rev: number }, build: EditBuild) => {
    const outcome = commitEdit(args.model_id, args.expected_rev, build)
    if (!outcome) return err(NO_MODEL)
    auditLog.info({ tool, ...args, ok: outcome.result.ok, rev: outcome.result.rev }, 'mcp mutating call')
    return { content: [text(told(outcome.result))] }
  }

  // ── get_door_layout ───────────────────────────────────────────────────────
  server.registerTool('get_door_layout', {
    description:
      'Read how a door is laid out, a door on its own or each door in a cabinet (get_cabinet reads the cabinet: its ' +
      'face frame\'s openings and its case interior, whose sections and dividers these layout tools take too, so a ' +
      'door or cabinet\'s sections are split, spaced and filled with the same tools): a door\'s panels as a tree of ' +
      'sections, from the whole door down. Each section has an ' +
      'id (sec_…) and either holds a panel or a pane of glass (its board id and name, and for glass the way it is held ' +
      'and how many stops) or is split by middle rails or mullions: the split says how it is spaced (even, ' +
      'graduated, openings or set; change it with set_split_spacing) and lists its dividers (board id, name, and ' +
      'where each is centred, in inches, from the bottom for a rail or from the left for a mullion, lowest first) and ' +
      'its sections in the same order. "where" says in words which part of the door a section is ("top section", ' +
      '"left section, upper section"). Also the door\'s stiles and top and bottom rails with their board ids, and how ' +
      'many panels and panes it has. Every size is in inches. ' +
      'A split\'s dividers all share one width, kept in a named number; the tree names it (width.number, with its ' +
      'label and value). To make the dividers of that split wider or narrower, change that number with ' +
      'apply_model_ops set_number (name and the new value): every divider in the split follows. ' +
      'Call this first: the other layout tools take the section and divider ids from here, and the rev here is the ' +
      'expected_rev they want.',
    inputSchema: { model_id: z.string() },
  }, async ({ model_id }) => {
    const m = loadModel(model_id)
    if (!m) return err(NO_MODEL)
    const doors = getDoorLayout(m)
    return {
      content: [text({
        model_id,
        rev: m.rev,
        doors,
        ...(doors.length === 0
          ? { note: 'This piece has no door layout: its boards are not a frame-and-panel door or a slab door that the layout tools know. Use get_cabinet to read a cabinet, or get_model to read its boards.' }
          : {}),
      })],
    }
  })

  // ── split_section ─────────────────────────────────────────────────────────
  server.registerTool('split_section', {
    description:
      'Split a door panel (a section) into several with middle rails or mullions, spaced evenly. dir "rails" cuts the ' +
      'section across the door into rows with middle rails; "mullions" cuts it up and down into columns with mullions. ' +
      'count is how many rails or mullions to put in, a whole number from 1 to 20 (two rails make three panels). Each ' +
      'new part is named from where it is, gets the door\'s joints, and every new panel gets its own groove and ' +
      'opening. The panel that was there is replaced; if the section held glass, the new sections hold panels. ' +
      'Does nothing if the section is already split (use set_split_count). Refused, in words, if the door can\'t take ' +
      'it: no room for that many, or tenons that would meet. Use get_door_layout to find section ids. In a cabinet ' +
      '(get_cabinet\'s section ids) it splits a face frame opening with middle rails or mullions, or the case interior ' +
      'with fixed shelves or partitions, and each new opening holds what the one split held.',
    inputSchema: {
      ...model,
      section_id: sectionId,
      dir: z.enum(['rails', 'mullions']),
      count: z.number().int().min(1).max(20),
    },
  }, async (args) => run('split_section', args,
    onSection(args.section_id, (b, m, shop, ids) => splitSection(m, b.id, args.section_id, args.dir, args.count, shop, ids))))

  // ── set_split_count ───────────────────────────────────────────────────────
  server.registerTool('set_split_count', {
    description:
      'Change how many middle rails or mullions a split section has: count is the new number, a whole number from 0 ' +
      'to 20. 0 takes the split out: the section becomes one panel again with everything inside it removed, the same ' +
      'as remove_split. Otherwise rails or mullions are added or taken away at the top end of an evenly spaced ' +
      'split of rails, or the right end of one of mullions, and the split is spaced evenly again; a section that ' +
      'goes takes everything inside it, and the section at that end keeps what is in it. Does nothing if the ' +
      'section isn\'t split, already has that many, or has a divider set to a position (use space_evenly on that ' +
      'divider first). Refused, in words, if the door can\'t take that many. Use get_door_layout to find section ids.',
    inputSchema: { ...model, section_id: sectionId, count: z.number().int().min(0).max(20) },
  }, async (args) => run('set_split_count', args,
    onSection(args.section_id, (b, m, shop, ids) => setSplitCount(m, b.id, args.section_id, args.count, shop, ids))))

  // ── remove_split ──────────────────────────────────────────────────────────
  server.registerTool('remove_split', {
    description:
      'Take a split out of a door: the section becomes one panel again, and everything inside it is removed: its ' +
      'middle rails or mullions, every panel or pane in it, and any split inside those. The same as set_split_count ' +
      'with 0. Does nothing if the section isn\'t split. Use get_door_layout to find section ids.',
    inputSchema: { ...model, section_id: sectionId },
  }, async (args) => run('remove_split', args,
    onSection(args.section_id, (b, m, shop, ids) => removeSplit(m, b.id, args.section_id, shop, ids))))

  // ── set_divider_position ──────────────────────────────────────────────────
  server.registerTool('set_divider_position', {
    description:
      'Set where one middle rail or mullion sits: centre_in is the distance, in inches, from the bottom of the door ' +
      'to the centre of a rail, or from the left edge of the door to the centre of a mullion. The other dividers of ' +
      'its split stay evenly spaced either side of it, and every part keeps its id, joints, panels and hardware. Its ' +
      'position is a named number of its own (get_door_layout shows where each divider is centred now), and calling ' +
      'this again moves it. Refused, in words, if it would put the divider into a stile or rail or against another ' +
      'divider. space_evenly spaces it with the others again. Use get_door_layout to find divider ids.',
    inputSchema: { ...model, divider_id: dividerId, centre_in: z.number().finite() },
  }, async (args) => run('set_divider_position', args,
    onDivider(args.divider_id, (b, m, shop, ids) => setDividerPosition(m, b.id, args.divider_id, args.centre_in, shop, ids))))

  // ── space_evenly ──────────────────────────────────────────────────────────
  server.registerTool('space_evenly', {
    description:
      'Space a divider evenly with the others of its split again, after set_divider_position set it to a position: ' +
      'the split goes back to equal openings between its two ends, and the position number goes. It also joins ' +
      'its split back into the even split above it, when that runs the same way with the same tenon number and ' +
      'joints, so spacing every set divider evenly gives back one even row. Does nothing if the divider is ' +
      'already evenly spaced. Use get_door_layout to find divider ids.',
    inputSchema: { ...model, divider_id: dividerId },
  }, async (args) => run('space_evenly', args,
    onDivider(args.divider_id, (b, m) => spaceEvenly(m, b.id, args.divider_id))))

  // ── same_split_in_other_panels ────────────────────────────────────────────
  server.registerTool('same_split_in_other_panels', {
    description:
      'Make the same split in the other panels beside a split section: the same rails or mullions, the same number, ' +
      'the same width, evenly spaced, in every other section of its row that is still one panel or one pane of ' +
      'glass. section_id is the section that is split already. Use it to finish a layout: split one section, then ' +
      'call this, for two rails with a mullion in each of the three rows. Each panel that is split this way is ' +
      'replaced. Does nothing when there is nothing to match (no other panels in the row, or all already split). ' +
      'Use get_door_layout to find section ids.',
    inputSchema: { ...model, section_id: sectionId },
  }, async (args) => run('same_split_in_other_panels', args,
    onSection(args.section_id, (b, m, shop, ids) => sameInSiblings(m, b.id, args.section_id, shop, ids))))

  // ── set_split_spacing ─────────────────────────────────────────────────────
  server.registerTool('set_split_spacing', {
    description:
      'Change how a split\'s middle rails or mullions are spaced: section_id is the split section (get_door_layout ' +
      'shows the section ids, and how each split is spaced now). spacing is one of: {"kind": "even"}, every panel ' +
      'the same size, the way a split starts; {"kind": "graduated", "step": 1, "from": "min"}, each panel a set ' +
      'amount (step, in inches) bigger than the one before it, like the drawers of a chest, or {"kind": "graduated", ' +
      '"ratio": 1.5, "from": "min"}, each a set multiple of the one before (give step or ratio, not both); or ' +
      '{"kind": "openings", "sizes": [6, 7], "from": "min"}, you give the size of each panel, one size for each rail ' +
      'or mullion, so one fewer than the panels, and the last panel takes what is left. "from" is the end the ' +
      'counting starts at: "min" is the bottom of the door for rails, the left for mullions; "max" is the top or ' +
      'right. For graduated, the panel at that end is the smallest. The rails or mullions keep their ids, joints, ' +
      'widths and names; only where they sit changes. Does nothing if the split is spaced that way already, if the ' +
      'section isn\'t split, or if one of its dividers is set to a position (space_evenly on it first). Refused, in ' +
      'words, if the sizes don\'t fit in the room. A later set_split_count on a by-openings split is refused, because ' +
      'its sizes are kept: give it new sizes here, or spacing "even", first. Use get_door_layout to find section ids.',
    inputSchema: { ...model, section_id: sectionId, spacing: SpacingSchema },
  }, async (args) => run('set_split_spacing', args,
    onSection(args.section_id, (b, m) => setSplitSpacing(m, b.id, args.section_id, args.spacing))))

  // ── set_section_fill ──────────────────────────────────────────────────────
  server.registerTool('set_section_fill', {
    description:
      'Say what a door section holds: a wooden panel floating in the groove (fill "panel"), or a pane of glass (fill ' +
      '"glass"). The old panel or glass is replaced, and the section keeps its id. For glass, held is how the frame ' +
      'holds it: "rout_after" (groove the parts as for a panel; after glue-up, rout the back lip of the groove away ' +
      'and square the corners by hand, leaving a rabbet; four wooden stops hold the glass), "rabbet_first" (rabbet ' +
      'the parts on the back before glue-up, so the joints at the glass\'s corners get stepped shoulders; four stops) ' +
      'or "in_groove" (the pane sits in the panel groove: no rabbet, no stops). When held is left out, glass is held ' +
      'the way How I build says (get_how_i_build). held is only for glass. The glass is cut to size with a small ' +
      'clearance and shows in the cut list on its own, with no wood. Does nothing if the section already holds that, ' +
      'or if it is split (its sections hold the fills). Use get_door_layout to find section ids.',
    inputSchema: {
      ...model,
      section_id: sectionId,
      fill: z.enum(['panel', 'glass']),
      held: z.enum(['rout_after', 'rabbet_first', 'in_groove']).optional(),
    },
  }, async (args) => run('set_section_fill', args,
    onSection(args.section_id, (b, m, shop, ids) => {
      // A cabinet's sections hold fronts and shelves, which the cabinet tools make.
      if (b.type === 'case' || isFaceFrame(b)) {
        return { refusal: 'That is a section of a cabinet, which holds no panel or glass: fill_opening fills a face frame opening, and set_shelves a section of the case.' }
      }
      if (args.fill === 'panel') {
        if (args.held) return { refusal: 'held is only for glass: leave it out when the section is to hold a panel.' }
        return setSectionFill(m, b.id, args.section_id, { kind: 'panel' }, shop, ids)
      }
      return setSectionFill(m, b.id, args.section_id, { kind: 'glass', held: args.held ?? shop.doors.glass_held }, shop, ids)
    })))

  // ── rename_part ───────────────────────────────────────────────────────────
  server.registerTool('rename_part', {
    description:
      'Name a part of a door yourself: board_id is the board\'s id (get_door_layout gives them: a divider\'s ' +
      'divider_id, a panel\'s or pane\'s board_id, and the stiles and top and bottom rails under parts). The board ' +
      'is renamed and kept in the door\'s list of renamed parts, in one step, so every later layout edit leaves the ' +
      'name alone, though it renames the parts that are not on that list to fit the layout ("Mullion", "Panel, ' +
      'upper section"). A divider placed by set_divider_position has its position number relabelled with the new ' +
      'name in the same step. A board that no door names is just renamed. Calling it again changes the name again.',
    inputSchema: { ...model, board_id: z.string().describe('A board id (brd_…)'), name: z.string().trim().min(1) },
  }, async (args) => run('rename_part', args, (m) => {
    const board = m.boards.find((b) => b.id === args.board_id)
    if (!board) {
      return { refusal: `This piece has no board with the id "${args.board_id}". get_door_layout lists the ids of a door's parts; get_model lists every board.` }
    }
    const block = blockNaming(m, args.board_id)
    const ops: Op[] = []
    if (board.name !== args.name) ops.push({ op: 'update_board', id: args.board_id, patch: { name: args.name } })
    if (block && !block.renamed.includes(args.board_id)) {
      ops.push({ op: 'set_block', block: { ...block, renamed: [...block.renamed, args.board_id] } })
    }
    // Then what the new name brings, in the same batch, as the screen's rename does (core withNames):
    // a set divider's position is labelled with its divider's name ("Centre stile, centre from the left").
    return ops.length > 0 && m.blocks.length > 0 ? withNames(m, ops) : ops
  }))

  // ── get_how_i_build ───────────────────────────────────────────────────────
  server.registerTool('get_how_i_build', {
    description:
      `Read How I build: the shop's own defaults, which every new part starts from. Its sections are ${SECTIONS.join(', ')}, ` +
      `with these settings: ${SETTINGS}. Among them, joints: tenon_t_fraction (how ` +
      'thick a tenon is, as a fraction of the stock\'s thickness, to the nearest 1/16″), tenon_len_fraction (how long ' +
      'a tenon is, as a fraction of the stile width, rounded down to 1/16″), double_tenon_over (a new rail wider than ' +
      'this, in inches, gets double tenons), divider_tenon_clear (inches of wood left between tenons meeting from ' +
      'both sides of a rail). doors: mullion_w ("stile" for as wide as the stile, or a width in inches), glass_held ' +
      '("rout_after", "rabbet_first" or "in_groove": how new glass is held), glass_t (glass thickness, in), glass_clear ' +
      '(clearance on each side of a pane, in), panel_cut_at ("dry", "mid" or "humid": how dry the stock is when a ' +
      'panel is cut, so how much of its seasonal movement the blank leaves out, all, half or none). The cabinet ' +
      'settings (doors\' cabinet_fit, overlay, inset_gap, pair_gap, cabinet_door and hinge; cases; drawers) say how a ' +
      'new cabinet\'s case, face frame, doors and drawers are made; a library id (cabinet_door, hinge, slide) names a ' +
      'Doors or Hardware shelf entry; null is, for cabinet_door, the built-in Shaker door, and for hinge and slide the ' +
      'Hardware shelf\'s starter entry for the role as it stands there (the concealed hinge for the fit, the side-mount ' +
      'slide; the built-in one only if that entry is gone); slide "runners" is wooden runners, with drawers\' ' +
      'runner_side and runner_top clearances. Every figure is in inches.',
    inputSchema: {},
  }, async () => ({ content: [text(getHowIBuild())] }))

  // ── set_how_i_build ───────────────────────────────────────────────────────
  server.registerTool('set_how_i_build', {
    description:
      `Change How I build (see get_how_i_build for what each setting means; its sections are ${SECTIONS.join(', ')}). patch holds only the settings to ` +
      'change, like {"doors": {"mullion_w": 3}} or {"joints": {"tenon_len_fraction": 0.5}}; the rest stay as they ' +
      'are. Returns the whole of How I build as saved. It applies to parts made from now on (a new split\'s ' +
      'mullions, the next glass); parts already in a door keep the numbers they have. A setting that isn\'t one, or ' +
      'a value it can\'t take, is refused in words and nothing is saved.',
    inputSchema: { patch: z.record(z.unknown()) },
  }, async ({ patch }) => {
    try {
      const saved = setHowIBuild(patch)
      auditLog.info({ tool: 'set_how_i_build', patch, ok: true }, 'mcp mutating call')
      return { content: [text(saved)] }
    } catch (e) {
      if (!(e instanceof HowIBuildError)) throw e
      auditLog.info({ tool: 'set_how_i_build', patch, ok: false }, 'mcp mutating call')
      return err(e.message)
    }
  })
}
