// The refusal over the stage (digest §1.7, §2.15): "Not changed." and why, with OK, and a fix
// when the refusal has one. It shows the screen's own refusal (a parse error, a haunch check) or
// else the engine's, in the engine's words: the first refusal it gave, without the code its
// string starts with. Either way without the locator an engine error starts with, "ops[0]
// (add_hardware): ", which tells Claude where in its batch the error is; the rest is word for
// word. The fix is fixFor's, for that rule refusal, on the door as it is (the
// refused edit never landed); it commits as its own step and names the row the refusal was about.
// On a cabinet (build 2a) the engine's refusals are told as the connector tells them (core's inWords):
// every one, without its code or locator, the first few with how many more (a cabinet edit can be
// refused for several parts at once).

import { inWords } from '@tenon/core'
import { useModelStore } from '../../lib/modelStore.js'
import type { Refusal as StoreRefusal } from '../../lib/modelStore.js'
import { fixFor } from '../model/fixes.js'
import { useScreenStore } from '../screenStore.js'
import { removalToast } from './NumbersColumn.js'
import { dismissRefusals } from './transitions.js'
import { useCommit } from './useCommit.js'
import { useDesignerData } from './useDesignerData.js'

// Where in a batch the engine found an error: written for the connector, so the screen leaves it off.
const LOCATOR = /^ops\[\d+\](?: \([a-z_]+\))?: /

// The rule refusal the first error string is (`${code}: ${msg}`), if it is one.
function firstRule(r: StoreRefusal) {
  const first = r.errors[0]
  return r.ruleErrors.find((e) => `${e.code}: ${e.msg}` === first) ?? null
}

export function Refusal() {
  const local = useScreenStore((s) => s.localRefusal)
  const closeUp = useScreenStore((s) => s.joint !== null)
  const refusal = useModelStore((s) => s.refusal)
  const { model, door, cabinet } = useDesignerData()
  const commit = useCommit()
  if (!local && !refusal) return null

  const rule = !local && refusal ? firstRule(refusal) : null
  const engine = cabinet && refusal ? inWords(refusal.errors) : (rule?.msg ?? refusal?.errors[0] ?? '')
  const words = (local ? local.msg : engine).replace(LOCATOR, '')
  const fix = rule && model ? fixFor(rule, model, door) : null
  const runFix = () => {
    if (!fix) return
    const key = useScreenStore.getState().refusalKey ?? undefined
    void commit(fix.ops, { key, toast: removalToast(fix.ops) })
  }

  return (
    <div className={closeUp ? 'refuse low' : 'refuse'} role="alert">
      <p className="rmsg">
        <strong>Not changed.</strong> {words}
      </p>
      <div className="ract">
        {fix && (
          <button className="btn primary" onClick={runFix}>
            {fix.label}
          </button>
        )}
        <button className="btn" onClick={dismissRefusals}>
          OK
        </button>
      </div>
    </div>
  )
}
