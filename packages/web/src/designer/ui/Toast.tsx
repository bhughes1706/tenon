// The screen's toast (digest §1.7): a dark pill above the tray. screenStore.showToast shows it and
// takes it away after 2800 ms.

import { useScreenStore } from '../screenStore.js'

export function Toast() {
  const toast = useScreenStore((s) => s.toast)
  if (!toast) return null
  return (
    <div className="toast" role="status">
      {toast.msg}
    </div>
  )
}
