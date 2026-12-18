import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { ChevronDown, Pencil, Link2, Link2Off, Trash2, Box, Ruler, Wrench } from 'lucide-react'
import { useModelStore } from '../lib/modelStore.js'
import { updateModelMeta as patchModelMeta, deleteModel as deleteModelApi } from '../lib/jobsApi.js'
import { AssignJobDialog } from './AssignJobDialog.js'

const menuItemStyle: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 'var(--sp-2)',
  padding: 'var(--sp-2) var(--sp-3)', fontSize: 'var(--text-sm)', color: 'var(--text)',
  borderRadius: 'var(--radius-s)', cursor: 'pointer', outline: 'none',
}

const triggerStyle: React.CSSProperties = {
  fontWeight: 600, fontSize: 'var(--text-sm)', color: 'var(--text)',
  display: 'flex', alignItems: 'center', gap: 4, padding: '0 var(--sp-2)', height: 26,
  borderRadius: 'var(--radius-s)', border: 'none', background: 'transparent', cursor: 'pointer',
  maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
}

// Model-level actions (rename / job assignment / delete) — separate from the
// board/joint ops pipeline: rename goes through set_model_meta (undoable, rev-
// consistent); job assignment is a PATCH on the `models` row (job_id lives there,
// not in the doc); delete has no undo, hence the confirm. Lifted out of DesignerShell
// so the designer screen's top bar has it too: there the trigger takes the screen's
// class (`triggerClassName`) and the menu offers the classic designer (`classic`).
export function ModelMenu({ modelName, jobId, triggerClassName, classic = false }: {
  modelName: string
  jobId: string | null
  triggerClassName?: string
  classic?: boolean
}) {
  const navigate = useNavigate()
  const [assignOpen, setAssignOpen] = useState(false)

  const rename = () => {
    const next = window.prompt('Rename model', modelName)
    if (next && next.trim() && next.trim() !== modelName) {
      void useModelStore.getState().dispatch([{ op: 'set_model_meta', patch: { name: next.trim() } }])
    }
  }

  const unassign = async () => {
    const id = useModelStore.getState().modelId
    if (!id) return
    await patchModelMeta(id, { job_id: null })
    useModelStore.getState().setJobId(null)
  }

  const assign = async (newJobId: string) => {
    const id = useModelStore.getState().modelId
    if (!id) return
    await patchModelMeta(id, { job_id: newJobId })
    useModelStore.getState().setJobId(newJobId)
    setAssignOpen(false)
  }

  const remove = async () => {
    const id = useModelStore.getState().modelId
    if (!id) return
    if (!window.confirm(`Delete "${modelName}"? This can't be undone.`)) return
    await deleteModelApi(id)
    navigate('/models')
  }

  const openClassic = () => {
    const id = useModelStore.getState().modelId
    if (id) navigate(`/designer/${id}/classic`)
  }

  return (
    <>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button className={triggerClassName} style={triggerClassName ? undefined : triggerStyle}>
            <span>{modelName}</span> <ChevronDown size={12} />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="start" sideOffset={4} style={{
            minWidth: 200, background: 'var(--surface-overlay)', border: '1px solid var(--border-strong)',
            borderRadius: 'var(--radius-l)', boxShadow: '0 16px 48px rgba(0,0,0,0.4)',
            padding: 'var(--sp-1)', zIndex: 210,
          }}>
            <DropdownMenu.Item style={menuItemStyle} onSelect={rename}>
              <Pencil size={14} /> Rename
            </DropdownMenu.Item>
            <DropdownMenu.Item style={menuItemStyle} onSelect={() => setAssignOpen(true)}>
              <Link2 size={14} /> Assign to job…
            </DropdownMenu.Item>
            {jobId && (
              <DropdownMenu.Item style={menuItemStyle} onSelect={() => void unassign()}>
                <Link2Off size={14} /> Unassign from job
              </DropdownMenu.Item>
            )}
            {classic && (
              <DropdownMenu.Item style={menuItemStyle} onSelect={openClassic}>
                <Box size={14} /> Open in the classic designer
              </DropdownMenu.Item>
            )}
            <DropdownMenu.Item style={menuItemStyle} onSelect={() => navigate('/how-i-build')}>
              <Ruler size={14} /> How I build
            </DropdownMenu.Item>
            <DropdownMenu.Item style={menuItemStyle} onSelect={() => navigate('/hardware')}>
              <Wrench size={14} /> Hardware
            </DropdownMenu.Item>
            <DropdownMenu.Separator style={{ height: 1, background: 'var(--border)', margin: 'var(--sp-1) 0' }} />
            <DropdownMenu.Item
              style={{ ...menuItemStyle, color: 'var(--danger)' }}
              onSelect={() => void remove()}
            >
              <Trash2 size={14} /> Delete model
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <AssignJobDialog open={assignOpen} onClose={() => setAssignOpen(false)} onAssign={(id) => void assign(id)} />
    </>
  )
}
