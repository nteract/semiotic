import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { Family, Request } from "./fixtures.mts"

export function moduleName(family: Family) {
  if (family === "axis-labels" || family === "annotations")
    return "semiotic_static_wasm.wasm"
  return family === "physics" ? "physics_feed.wasm" : "network_author.wasm"
}

export function wasm(dir: string, family: Family) {
  const module = new WebAssembly.Module(
    readFileSync(join(dir, moduleName(family)))
  )
  const exports = new WebAssembly.Instance(module).exports as Record<
    string,
    any
  >
  const prefix =
    family === "physics"
      ? "feed"
      : family === "axis-labels" || family === "annotations"
        ? "static"
        : "network"
  const input =
    exports[family === "axis-labels" ? "axis_input" : prefix + "_input"]
  const solve =
    exports[
      family === "physics"
        ? "feed_open"
        : family === "axis-labels"
          ? "axis_solve"
          : family === "annotations"
            ? "static_place_annotations"
            : "network_render"
    ]
  const ptr = exports[prefix + "_output_ptr"]
  const len = exports[prefix + "_output_len"]
  function output() {
    return Buffer.from(exports.memory.buffer, ptr(), len())
  }
  return function prepare(request: Request) {
    const bytes = Buffer.from(JSON.stringify(request))
    return function run(expected?: Buffer): number | Buffer {
      const buffer = input(bytes.length)
      if (!buffer) throw Error("WASM rejected fixture length")
      new Uint8Array(exports.memory.buffer, buffer, bytes.length).set(bytes)
      if (expected) {
        const start = process.hrtime.bigint()
        const status = solve()
        const ns = Number(process.hrtime.bigint() - start)
        if (status) throw Error(output().toString("utf8"))
        if (!expected.equals(output()))
          throw Error("nondeterministic WASM output")
        return ns
      }
      if (solve()) throw Error(output().toString("utf8"))
      return Buffer.from(output())
    }
  }
}
