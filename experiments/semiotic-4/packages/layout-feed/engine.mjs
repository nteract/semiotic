// A compiled module is shared, and so is one instance of it. Every chart on a page that uses a
// module keeps its Rust state at its own handle in that instance, so the charts on a page are not
// counted against a browser's limit on WebAssembly instances.
const encoder = new TextEncoder()
const decoder = new TextDecoder()
const modules = new Map()

export function encode(value) {
  return encoder.encode(JSON.stringify(value, (key, item) => {
    if (typeof item === "number" && !Number.isFinite(item))
      throw new TypeError("Chart data must contain finite numbers")
    if (["undefined", "function", "symbol", "bigint"].includes(typeof item)) throw new TypeError("Expected JSON chart data")
    return item
  }))
}

export async function compileEngine(source) {
  if (source instanceof WebAssembly.Module) return source
  if (source instanceof ArrayBuffer || ArrayBuffer.isView(source))
    return WebAssembly.compile(source)
  const url = String(source)
  if (!modules.has(url)) {
    modules.set(url, (async () => {
      const response = await fetch(url)
      if (!response.ok) throw Error(`Unable to load layout engine (${response.status})`)
      if (response.headers.get("content-type")?.split(";")[0].trim() === "application/wasm" && WebAssembly.compileStreaming)
        return WebAssembly.compileStreaming(response)
      return WebAssembly.compile(await response.arrayBuffer())
    })().catch(error => {
      modules.delete(url)
      throw error
    }))
  }
  return modules.get(url)
}

/**
 * Guard every call into one engine instance. A refusal passes through and
 * leaves the engine as it was. A trap, such as a panic, an overflow or an
 * exhausted memory, leaves Rust state borrowed or half applied: it is
 * reported with the code `engineFault`, `release` lets go of the instance,
 * and each later call reports the same fault without entering the engine.
 * This file is shipped as a copy, so it states the rule the host core's
 * loader states and imports nothing. `fault` builds the error a caller sees.
 */
export function guardEngine(what, release = () => {},
    fault = message => Object.assign(Error(message), { code: "engineFault", diagnostic: { error: "engineFault" } })) {
  let stopped
  return operation => {
    if (stopped) throw stopped
    try { return operation() } catch (error) {
      if (!(error instanceof WebAssembly.RuntimeError)) throw error
      stopped = fault("The " + what + " engine stopped and cannot continue: " + error.message)
      release()
      throw stopped
    }
  }
}

// The instance of each module that charts now share, and the one still loading.
const live = new WeakMap()
const loading = new WeakMap()
const room = (module, instance) => ({ module, exports: instance.exports, lanes: {} })

async function sharedRoom(module) {
  if (live.has(module)) return live.get(module)
  if (!loading.has(module)) {
    loading.set(module, WebAssembly.instantiate(module).then(instance => {
      loading.delete(module)
      if (!live.has(module)) live.set(module, room(module, instance))
      return live.get(module)
    }, error => {
      loading.delete(module)
      throw error
    }))
  }
  return loading.get(module)
}

/** An instance that stopped is never entered again. The next chart to need its module makes another. */
function retire(shared) {
  if (live.get(shared.module) === shared) live.delete(shared.module)
  shared.exports = null
}

function claim(shared, lane) {
  if (typeof shared.exports[lane] !== "function") return 0
  const seats = shared.lanes[lane] ??= { free: [], next: 0 }
  return seats.free.pop() ?? seats.next++
}

// Finalization can be delayed indefinitely. Only explicit disposal guarantees release.
const dropped = typeof FinalizationRegistry === "function" ? new FinalizationRegistry(leave => leave()) : undefined

/**
 * One chart's place in the instance that the charts of a module share.
 * `enter(operation)` runs `operation(exports, handle)`, and the chart passes
 * `handle` to every export that keeps state. `leave()` lets go of that state,
 * and `follow(holder)` requests best-effort cleanup if the caller forgets.
 *
 * `check(exports)` throws for a module this chart cannot use. `lane` names
 * the export that lets go of one handle: handles are counted per lane, and a
 * module without the export keeps nothing and is given handle zero.
 *
 * A refusal passes through and leaves the engine as it was. A trap, such as a
 * panic, an overflow or an exhausted memory, leaves Rust state borrowed or
 * half applied, so the instance is never entered again. The chart whose call
 * trapped reports the code `engineFault` from then on. So does every other
 * chart that kept state in that instance, since its state went with it,
 * unless it gives `restore(exports, handle)`: that is called once in a fresh
 * instance, before the chart's next operation, to put back what it kept.
 * `fault` builds the error a caller sees.
 */
export async function seatEngine(source, { what = "chart", check = () => {}, lane, restore,
    fault = message => Object.assign(Error(message), { code: "engineFault", diagnostic: { error: "engineFault" } }) } = {}) {
  const module = await compileEngine(source)
  let shared = await sharedRoom(module)
  check(shared.exports)
  let handle = claim(shared, lane), stopped, left = false
  const stop = reason => stopped = fault("The " + what + " engine stopped and cannot continue: " + reason)
  function run(operation) {
    try { return operation(shared.exports, handle) } catch (error) {
      if (!(error instanceof WebAssembly.RuntimeError)) throw error
      retire(shared)
      throw stop(error.message)
    }
  }
  const seat = {
    enter(operation) {
      if (stopped) throw stopped
      if (left) throw Error("Chart is disposed")
      if (!shared.exports) {
        if (!restore) throw stop("another chart stopped the engine they shared")
        if (!live.has(module)) live.set(module, room(module, new WebAssembly.Instance(module)))
        shared = live.get(module)
        handle = claim(shared, lane)
        try { run(restore) } catch (error) {
          if (stopped) throw stopped
          // Only this owner's restore failed. The shared instance is usable.
          seat.leave()
          throw stop("restore failed: " + (error instanceof Error ? error.message : String(error)))
        }
      }
      return run(operation)
    },
    leave() {
      if (left) return
      left = true
      dropped?.unregister(seat)
      if (stopped || !shared.exports || typeof shared.exports[lane] !== "function") return
      try {
        shared.exports[lane](handle)
        shared.lanes[lane].free.push(handle)
      } catch (error) {
        if (!(error instanceof WebAssembly.RuntimeError)) throw error
        retire(shared)
      }
    },
    follow(holder) { dropped?.register(holder, seat.leave, seat) }
  }
  return seat
}

/**
 * One chart's use of a byte-exchanging engine. `motionRoutes` asks the
 * network engine for motion routes in every reply to this chart. `renews`
 * says that each call carries everything it needs, so that a call made after
 * another chart stopped the shared instance simply runs in a fresh one. An
 * engine that keeps a chart's data between calls must export `feed_close`.
 */
export async function loadEngine(source, { motionRoutes = false, renews = false } = {}) {
  const seat = await seatEngine(source, {
    lane: "feed_close",
    restore: renews ? () => {} : undefined,
    check(runtime) {
      const refused = !renews && typeof runtime.feed_close !== "function" ? "Chart WASM keeps a single chart"
        : motionRoutes && typeof runtime.feed_motion_routes !== "function" ? "Network WASM lacks motion routes" : undefined
      if (refused) throw Object.assign(Error(refused), { code: "incompatibleWasm", diagnostic: { error: "incompatibleWasm" } })
    }
  })
  const engine = {
    call(operation, bytes) {
      return seat.enter((runtime, handle) => {
        // The instance is shared, and only some of its charts read motion routes.
        runtime.feed_motion_routes?.(motionRoutes ? 1 : 0)
        if (bytes) {
          const ptr = runtime.feed_input(bytes.length)
          if (!ptr) throw RangeError("Input exceeds the chart limit")
          new Uint8Array(runtime.memory.buffer, ptr, bytes.length).set(bytes)
        }
        const status = runtime[operation](handle)
        const output = decoder.decode(new Uint8Array(runtime.memory.buffer, runtime.feed_output_ptr(), runtime.feed_output_len()))
        if (status !== 0) throw Error(JSON.parse(output).error)
        return output
      })
    },
    dispose() { seat.leave() }
  }
  seat.follow(engine)
  return engine
}
