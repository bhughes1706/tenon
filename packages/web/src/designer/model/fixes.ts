// The fix a refusal offers, as the batch its button sends (digest §2.15). Two refusals have one:
// a tenon too long for its stile ("Make it a through tenon") and a middle-rail count under 1
// ("Remove the middle rail": core's removeSplit, the section filled with one panel again). Every
// other refusal's words already say what to change, so it has no button. The engine's refusal
// text is shown as it is; only the button label is the screen's. Pure: no React.

import { removeSplit } from '@tenon/core'
import type { Model, Op, RuleError } from '@tenon/core'
import type { Door } from './door.js'
import { throughOps } from './doorOps.js'

export interface Fix {
  label: string
  ops: Op[]
}

// `model` and `door` are the door as it is, before the refused edit: a fix replaces the edit
// (the typed tenon length is dropped; the door goes through instead).
export function fixFor(e: RuleError, model: Model, door: Door | null): Fix | null {
  if (!door) return null
  switch (e.code) {
    case 'RULE_TENON_TOO_LONG': {
      // A loose tenon has no through form: its refusal says to make it shorter.
      if (namesLooseTenon(model, e)) return null
      const ops = throughOps(model, door, true)
      return ops.length > 0 ? { label: 'Make it a through tenon', ops } : null
    }
    case 'RULE_BAD_COUNT': {
      // The split of rails whose count is wrong: the one the refusal names a rail of.
      const split = door.groups.find(
        (g) => g.which === 'divider' && g.dir === 'rails' && (!e.boards || e.boards.some((id) => g.ids.includes(id))),
      )
      const ops = split ? removeSplit(model, door.block.id, split.key) : []
      return ops.length > 0 ? { label: 'Remove the middle rail', ops } : null
    }
    default:
      return null
  }
}

// Whether a joint the error names is a loose tenon (a rules copy carries its source's params).
function namesLooseTenon(model: Model, e: RuleError): boolean {
  return (e.joints ?? []).some((id) => {
    const j = model.joints.find((x) => x.id === id)
    return j?.type === 'mortise_tenon' && j.params.loose === true
  })
}
