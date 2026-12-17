// A model as the library keeps it on a shelf (designer part A, Task 11), and the words for what is
// wrong with a document. Saving to the library uses shelvedDoc (lib/library.ts), and so does the
// conversion of stored documents at start (lib/convertDocs.ts, which openDb runs): so this file
// must not import the database, or db.ts would import itself through it.
import { ModelSchema, evaluateRules } from '@tenon/core'
import type { Model } from '@tenon/core'
import { LibraryError } from './libraryError.js'

// shelvedDoc's refusal when the rules are refusing the piece: its name and the rules' own words, so
// the conversion at start can say every such piece in one line (convertDocs.ts).
export class RulesRefuseShelving extends LibraryError {
  constructor(message: string, readonly piece: string, readonly rules: string[]) {
    super(message)
  }
}

export const issuesOf = (error: { issues: Array<{ path: Array<string | number>; message: string }> }, root: string): string =>
  error.issues.map((i) => `${[root, ...i.path].join('.')}: ${i.message}`).join('; ')

// A model as it is kept on a shelf: the rules' generated copies left out (evaluation makes them
// again), rev 0, a plain meta, and no origin — the item IS the original, not a copy of one. The
// job is a column of the models table, not part of the doc, so it never comes along. Refused
// when the rules are refusing the piece, because a model could not be made from it.
export function shelvedDoc(model: Model, now: string): Model {
  const copy = JSON.parse(JSON.stringify(model)) as Model
  copy.boards = copy.boards.filter((b) => b.generated == null)
  copy.joints = copy.joints.filter((j) => j.generated == null)
  copy.rev = 0
  copy.meta = { notes: '', created_at: now, updated_at: now }
  if (copy.piece) copy.piece.from = null

  const parsed = ModelSchema.safeParse(copy)
  if (!parsed.success) {
    throw new LibraryError(
      `The piece "${model.name}" can't go on the shelf: its document is not valid — ${issuesOf(parsed.error, 'doc')}.`,
      500,
    )
  }
  const { errors } = evaluateRules(parsed.data)
  if (errors.length > 0) {
    const rules = errors.map((e) => e.msg)
    throw new RulesRefuseShelving(
      `The piece "${model.name}" can't go on the shelf while the rules are refusing it: ` +
        `${rules.join(' ')} Fix that (or undo the change that caused it), then save again.`,
      model.name,
      rules,
    )
  }
  return parsed.data
}
