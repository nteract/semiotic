import { nextMarkStamp, pushCommand } from "./input.js"
import { loadScatterRuntime, ScatterError } from "./runtime.js"
import type { ScatterFrame, ScatterOwner } from "./types.js"
import type { Failure, WorkerInput, WorkerOutput } from "./worker-protocol.js"

const port: {
  postMessage(message: WorkerOutput): void
  onmessage: ((message: MessageEvent<WorkerInput>) => void) | null
  onmessageerror: ((message: MessageEvent) => void) | null
} = self

function failure(error: unknown): Failure {
  if (error instanceof ScatterError) return { message: error.message, diagnostic: error.diagnostic }
  return { message: error instanceof Error ? error.message : String(error) }
}

// This module runs in a dedicated worker with one persistent engine instance.
let owner: ScatterOwner
let revision = 0
let stamp = { generation: 0, revision: 0 }
let canvas = false
let sharedProjector = false
let opening: Promise<void> | undefined

function frame(): ScatterFrame {
  return canvas && owner.scene ? { scene: owner.scene(), svg: "" } : owner.frame()
}

async function open(message: Extract<WorkerInput, { type: "open" }>) {
  const runtime = await loadScatterRuntime(message.source)
  owner = runtime.createOwner(message.request)
  canvas = message.canvas
  const initial = frame()
  revision = initial.scene.sourceRevision
  if (owner.project) {
    try {
      port.postMessage({ type: "ready", frame: initial, projectionModule: runtime.module })
      sharedProjector = true
      return
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "DataCloneError")) throw error
    }
  }
  port.postMessage({ type: "ready", frame: initial })
}

function apply(message: Exclude<WorkerInput, { type: "open" }>) {
  if (message.type === "semantics") {
    try {
      if (!owner.semanticScene) throw new Error("This chart engine does not support semantic scenes")
      port.postMessage({ type: "semantics", id: message.id, page: owner.semanticScene(message.offset, message.limit) })
    } catch (error) { port.postMessage({ type: "semanticError", id: message.id, error: failure(error) }) }
    return
  }
  if (message.type !== "frame") {
    const command = message.type === "command" ? message.command : message.type === "push"
      ? pushCommand(message.rows, revision) : { op: "replace" as const, expectedRevision: revision, rows: message.rows }
    const receipt = owner.dispatch(command)
    if ("revision" in receipt) {
      revision = receipt.revision
      stamp = nextMarkStamp(stamp, command, revision)
    }
    const sourceChanged = "revision" in receipt && !["select", "resizeViewport", "setCapacity"].includes(command.op)
    port.postMessage({ type: "receipt", id: message.id, receipt, sourceChanged })
    return
  }
  try {
    const delta = message.fullOnly ? undefined : owner.delta?.(message.baseRevision)
    if (delta && (!delta.geometry || (sharedProjector && (canvas || owner.chrome)))) {
      port.postMessage({ type: "frame", id: message.id, delta, stamp, chrome: delta.geometry && !canvas ? owner.chrome!() : undefined })
    } else port.postMessage({ type: "frame", id: message.id, frame: frame(), stamp })
  } catch (error) {
    port.postMessage({ type: "frameError", id: message.id, revision, error: failure(error) })
  }
}

port.onmessage = ({ data }) => {
  if (data.type === "open") {
    if (opening) return
    opening = open(data)
    void opening.catch(error => port.postMessage({ type: "fatal", error: failure(error) }))
  } else if (!opening) {
    // Nothing can answer a message that arrives before the chart is opened.
    // Say so, so the sender does not wait on a reply that will never come.
    port.postMessage({ type: "fatal", error: { message: "The scatterplot worker received a message before it was opened" } })
  } else {
    // Pre-init commands run in receive order once asynchronous compilation completes.
    void opening.then(() => {
      try { apply(data) } catch (error) { port.postMessage({ type: "fatal", error: failure(error) }) }
    }, () => {})
  }
}

port.onmessageerror = () =>
  port.postMessage({ type: "fatal", error: { message: "The scatterplot worker could not deserialize its input" } })
