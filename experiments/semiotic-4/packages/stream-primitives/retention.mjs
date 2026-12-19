import { compileEngine, guardEngine } from "./engine.mjs"

const problems = ["ok", "invalidCapacity", "staleRevision", "duplicateId", "missingId", "revisionOverflow", "invalidOwner", "invalidCommand"]
function accepted(code) {
  if (code !== 0) throw Object.assign(Error("Retention rejected: " + problems[code]), { code: problems[code] })
}
function u32(value) {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) throw RangeError("Expected an unsigned 32-bit integer")
  return value
}

export async function createRetention(capacity, { source = new URL("./retention.wasm", import.meta.url) } = {}) {
  u32(capacity)
  let runtime = (await WebAssembly.instantiate(await compileEngine(source))).exports
  if (runtime.retention_abi_version?.() !== 1) throw Error("Unsupported retention engine")
  // A rejected step leaves the owner as it was. A trap does not, so the owner stops.
  const guard = guardEngine("retention", () => { runtime = undefined })
  guard(() => accepted(runtime.retention_open(capacity)))
  function active() {
    if (!runtime) throw Error("Retention owner is disposed")
    return runtime
  }
  function step(op, value, revision) {
    return guard(() => {
      const api = active()
      accepted(api.retention_step(u32(revision === undefined ? (api.retention_revision() >>> 0) : revision), op, u32(value)))
      return api.retention_revision() >>> 0
    })
  }
  return {
    append(id, revision) { return step(1, id, revision) },
    select(id, revision) { return step(id === null ? 3 : 2, id === null ? 0 : id, revision) },
    resize(size, revision) { return step(4, size, revision) },
    snapshot() {
      return guard(() => {
        const api = active()
        const selected = api.retention_selected()
        return { revision: api.retention_revision() >>> 0, capacity: api.retention_capacity(),
          ids: Array.from({ length: api.retention_length() }, (_, index) => api.retention_id(index)),
          selected: selected < 0 ? null : selected }
      })
    },
    dispose() { runtime = undefined }
  }
}
