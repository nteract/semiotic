import { mountSnapshot, type SnapshotRenderer, type SnapshotState } from "./index.js"
import { MAX_ARTIFACT_BYTES } from "./artifact.js"

type Session = Awaited<ReturnType<typeof mountSnapshot>>
interface Callbacks {
  onChange?: (state: SnapshotState) => void
  onError?: (error: unknown) => void
}

async function fetchArtifact(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw Error(`Artifact request failed (${response.status})`)
  const reader = response.body?.getReader()
  if (!reader) throw Error("Artifact response has no body")
  const chunks: Uint8Array[] = []
  let length = 0
  try {
    for (;;) {
      const next = await reader.read()
      if (next.done) break
      length += next.value.length
      if (length > MAX_ARTIFACT_BYTES) {
        await reader.cancel()
        throw Error("Artifact exceeds the player byte limit")
      }
      chunks.push(next.value)
    }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.length
  }
  return bytes
}

/** Bind a framework's isolated container to a compiled artifact URL. A new URL
 * supersedes pending loads and replaces a successfully validated prior scene. */
export function connectSnapshot(element: HTMLElement, fallback: HTMLElement, callbacks: Callbacks = {}) {
  let disposed = false
  let owner: Session | undefined
  let ownerRenderer: SnapshotRenderer | undefined
  let pending: AbortController | undefined
  const status = element.ownerDocument.createElement("p")
  status.setAttribute("role", "alert")
  function dispose() {
    disposed = true
    pending?.abort()
    owner?.dispose()
    status.remove()
    fallback.hidden = false
  }
  async function update(url: string, renderer: SnapshotRenderer = "canvas") {
    if (disposed) return
    pending?.abort()
    const load = new AbortController()
    pending = load
    status.remove()
    try {
      const bytes = await fetchArtifact(url, load.signal)
      if (load.signal.aborted) return
      if (owner && renderer === ownerRenderer) await owner.replace(bytes, { signal: load.signal })
      else {
        const mounted = await mountSnapshot(element, bytes, {
          renderer, signal: load.signal,
          onChange: (state) => callbacks.onChange?.(state)
        })
        if (load.signal.aborted) {
          mounted.dispose()
          return
        }
        owner?.dispose()
        owner = mounted
        ownerRenderer = renderer
      }
      if (!load.signal.aborted) fallback.hidden = true
    } catch (error) {
      if (!load.signal.aborted) {
        status.textContent = error instanceof Error ? error.message : String(error)
        element.after(status)
        callbacks.onError?.(error)
      }
    } finally {
      if (pending === load) pending = undefined
    }
  }
  return { update, dispose }
}
