// A pending mount draws into its own element. Disposing a late result can
// never remove the marks of the next chart mounted at the same location.
export function bindMount(mount) {
  return (element, inputs, changed, failed) => {
    const surface = element.ownerDocument.createElement("div")
    element.appendChild(surface)
    let active = true
    let chart
    let published = false
    const { request, data, source, animation, animationSource } = inputs
    async function open() {
      try {
        const configuration = data === undefined ? request : { ...request, data }
        const owner = await mount(surface, configuration, {
          source, animation: animation ?? request?.animation, animationSource,
        })
        if (!active) {
          owner.dispose()
          return
        }
        chart = owner
        if (owner.ready) await owner.ready
      } catch (error) {
        if (!active) return
        chart?.dispose()
        chart = undefined
        surface.setAttribute("role", "alert")
        surface.textContent = error instanceof Error ? error.message : String(error)
        failed?.(error)
        return
      }
      if (active) {
        published = true
        changed?.(chart)
      }
    }
    void open()
    return () => {
      if (!active) return
      active = false
      surface.remove()
      chart?.dispose()
      if (published) changed?.(null)
    }
  }
}
