// How a connector tool answers: one text block of JSON, or an error in the same shape. Shared by the
// tools in server.ts, layoutTools.ts and cabinetTools.ts so they can't answer in two formats.
import { inWords } from '@tenon/core'
import type { RuleError } from '@tenon/core'
import type { EditResult } from '../lib/modelService.js'

export type ContentBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }

export const text = (obj: unknown): ContentBlock => ({ type: 'text', text: JSON.stringify(obj) })
export const err = (msg: string) => ({ content: [text({ error: msg })] as ContentBlock[], isError: true as const })

export type Told = Omit<EditResult, 'rule_errors'> & { rule_errors: Omit<RuleError, 'code'>[] }

// An edit's OpResult as a person reads it, the words the cards show: the refusals in shop words (core
// inWords: a rule's code and the place in the batch taken off each, each said once), and the rules'
// standing refusals without their codes. The layout and cabinet tools answer with it.
export function told(result: EditResult): Told {
  return {
    ...result,
    errors: result.errors.length > 0 ? [inWords(result.errors)] : [],
    rule_errors: result.rule_errors.map(({ code: _code, ...rest }) => rest),
  }
}
