import { useSearchParams } from 'react-router-dom'
import { DesignerShell } from '../ui/DesignerShell.js'
import { RenderShell } from '../ui/RenderShell.js'
import { DesignerScreen } from '../designer/ui/DesignerScreen.js'

// Thin route wrapper. /designer/:modelId is the drawing-first designer screen; /classic after it
// is the three.js DesignerShell (chunk 7), kept until the new screen has replaced it. With
// ?render=<view> either route is the chrome-less RenderShell that render_view and the thumbnails
// screenshot (§11.3).
export function DesignerPage({ classic = false }: { classic?: boolean }) {
  const [params] = useSearchParams()
  if (params.has('render')) return <RenderShell />
  return classic ? <DesignerShell /> : <DesignerScreen />
}
