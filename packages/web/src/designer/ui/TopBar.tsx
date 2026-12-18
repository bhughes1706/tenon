// The top bar (digest §1.1): the brand, the door's name for screen readers, the job and its doors
// as tabs, where the piece is saved, then Undo, Redo, the Doors shelf, the Cases shelf, "Save as a new
// style" and the piece's menu (rename, job, delete, the classic designer). Read-only (a phone), it
// leaves off those last six, as each changes the piece, the job or a shelf (spec §5.5 "No editing").
// The brand and the job are the ways out of the designer, on a phone too (an installed app has no
// back button): the brand links to the jobs board, the job's name to the job's page. With no
// model (loading, or a piece that would not load) there is no save line: the stage says why.

import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { getJob } from '../../lib/jobsApi.js'
import type { JobDetail } from '../../lib/jobsApi.js'
import { useModelStore } from '../../lib/modelStore.js'
import { ModelMenu } from '../../ui/ModelMenu.js'
import { useScreenStore } from '../screenStore.js'

// The job the piece is in, fetched again when the piece changes (a door started from the shelf is
// a new tab). The last answer stays while the next is on its way. The shelves name the job too.
export function useJob(jobId: string | null, modelId: string | null): JobDetail | null {
  const [job, setJob] = useState<JobDetail | null>(null)
  useEffect(() => {
    if (!jobId) return
    let live = true
    getJob(jobId)
      .then((j) => live && setJob(j))
      .catch(() => live && setJob(null))
    return () => {
      live = false
    }
  }, [jobId, modelId])
  return jobId && job?.id === jobId ? job : null
}

export function TopBar({ readOnly }: { readOnly: boolean }) {
  const navigate = useNavigate()
  const modelId = useModelStore((s) => s.modelId)
  const model = useModelStore((s) => s.model)
  const jobId = useModelStore((s) => s.jobId)
  const saving = useModelStore((s) => s.saving)
  const error = useModelStore((s) => s.error)
  const refused = useModelStore((s) => s.refusal !== null)
  const canUndo = useModelStore((s) => s.undoStack.length > 0)
  const canRedo = useModelStore((s) => s.redoStack.length > 0)
  const job = useJob(jobId, modelId)

  // A refusal's words are in `error` too; they are the refusal's to show, not a failed save.
  const failed = error !== null && !refused
  const saved = saving ? 'Saving…' : failed ? `Not saved: ${error}` : job ? `Saved in the ${job.title} job` : 'Saved'
  const store = () => useModelStore.getState()
  const screen = () => useScreenStore.getState()

  return (
    <header className="top">
      <Link className="brand" to="/jobs">
        Tenon
      </Link>
      <div className="piece">
        <h1 className="sr">{model?.name}</h1>
        {job && (
          <Link className="job" to={`/jobs/${job.id}`}>
            {job.title}
          </Link>
        )}
        {job && (
          <nav className="tabs" aria-label="Doors in this job">
            {job.models.map((m) => {
              const on = m.id === modelId
              return (
                <button
                  key={m.id}
                  className={on ? 'tab on' : 'tab'}
                  aria-current={on ? 'true' : undefined}
                  onClick={() => !on && navigate(`/designer/${m.id}`)}
                >
                  {on && model ? model.name : m.name}
                </button>
              )
            })}
          </nav>
        )}
        {model && (
          <span className="saved">
            {!saving && !failed && (
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            )}
            {saved}
          </span>
        )}
      </div>
      {!readOnly && (
        <div className="topacts">
          <button className="tb" disabled={!canUndo} onClick={() => void store().undo()}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M6 3 2.5 6.5 6 10M3 6.5h6.5a4 4 0 0 1 0 8H7" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Undo
          </button>
          <button className="tb" disabled={!canRedo} onClick={() => void store().redo()}>
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M10 3l3.5 3.5L10 10M13 6.5H6.5a4 4 0 0 0 0 8H9" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Redo
          </button>
          <button className="tb" onClick={() => screen().set({ shelfOpen: true, shelf: 'doors', saveOpen: false, why: null })}>
            Doors shelf
          </button>
          <button className="tb" onClick={() => screen().set({ shelfOpen: true, shelf: 'cases', saveOpen: false, why: null })}>
            Cases shelf
          </button>
          <button className="tb" onClick={() => screen().set({ saveOpen: !screen().saveOpen, shelfOpen: false })}>
            Save as a new style
          </button>
          {model && <ModelMenu modelName={model.name} jobId={jobId} triggerClassName="tb" classic />}
        </div>
      )}
    </header>
  )
}
