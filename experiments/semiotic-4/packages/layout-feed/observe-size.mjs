// A second async mount can finish inside WebKit's resize delivery for a
// sibling at the same depth. Start observing at the next frame boundary.
// The initial delivery includes any size change since the mount.
export function observeSize(element, deliver) {
  const win = element.ownerDocument.defaultView
  if (!win?.ResizeObserver || !win.requestAnimationFrame || !win.cancelAnimationFrame) return
  const observer = new win.ResizeObserver(deliver)
  let pending = win.requestAnimationFrame(() => {
    pending = undefined
    observer.observe(element)
  })
  return {
    disconnect() {
      if (pending !== undefined) win.cancelAnimationFrame(pending)
      observer.disconnect()
    }
  }
}
