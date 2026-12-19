import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { execFileSync } from "node:child_process"
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { createBoundedRenderer } from "./boundedRender"
import { NativeRenderPool } from "./nativeRenderPool"

const lines = (file: string) => existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean) : []
const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
async function until(test: () => boolean, ms = 2000) {
  const end = Date.now() + ms
  while (!test() && Date.now() < end) await pause(10)
  return test()
}

describe.skipIf(process.platform === "win32")("bounded native rendering", () => {
  let directory: string
  let binary: string
  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), "semiotic-frame-test-"))
    binary = join(directory, "fixture.mjs")
    writeFileSync(binary, `#!/usr/bin/env node
import { appendFileSync } from "node:fs"
appendFileSync(process.argv[1] + ".starts", process.pid + "\\n")
let pending = Buffer.alloc(0)
for await (const chunk of process.stdin) {
  pending = Buffer.concat([pending, chunk])
  while (pending.length >= 4 && pending.length >= 4 + pending.readUInt32LE()) {
    const end = 4 + pending.readUInt32LE()
    const input = JSON.parse(pending.subarray(4,end))
    pending = pending.subarray(end)
    if (input.wait) continue
    if (input.panic) {
      process.stderr.write("x".repeat(input.panic) + "\\nthread 'main' panicked at src/lib.rs:1:1:\\nattempt to add with overflow\\n")
      process.exit(101)
    }
    const payload = Buffer.from(JSON.stringify({svg:"<svg/>",evidence:{markCount:2},semanticScene:{id:input.id,pid:process.pid}}))
    const header = Buffer.alloc(4)
    header.writeUInt32LE(input.oversize ? 90000000 : payload.length)
    process.stdout.write(header.subarray(0,2))
    await new Promise(r => setTimeout(r,5))
    process.stdout.write(header.subarray(2))
    if (!input.oversize) process.stdout.write(payload)
  }
}
// The request stream closed: this is the engine's clean way out.
appendFileSync(process.argv[1] + ".exits", process.pid + "\\n")`)
    chmodSync(binary, 0o755)
  })
  afterAll(() => rmSync(directory, { recursive: true, force: true }))

  it("reuses idle native engines and returns the matching independent source", async () => {
    const renderer = createBoundedRenderer({ nativeBinary: binary })
    try {
      const a = await renderer.native('{\n"id":1\n}')
      const b = await renderer.native('{"id":2}')
      expect([a.semanticScene.id,b.semanticScene.id]).toEqual([1,2])
      expect(a.semanticScene.pid).toEqual(b.semanticScene.pid)
    } finally { await renderer.close() }
  })

  it("shares admission with v3, reaps a cancelled request and accepts the next", async () => {
    const renderer = createBoundedRenderer({ nativeBinary: binary, maxConcurrent: 1 })
    const controller = new AbortController()
    try {
      const pending = renderer.native('{"wait":true}', controller.signal)
      await expect(renderer("{}")).rejects.toMatchObject({ code:"BUSY" })
      controller.abort()
      await expect(pending).rejects.toMatchObject({ code:"CANCELLED" })
      expect((await renderer.native('{"id":42}')).semanticScene.id).toBe(42)
      const next = renderer.native('{"wait":true}')
      renderer.close()
      await expect(next).rejects.toMatchObject({ code:"CANCELLED" })
      await expect(renderer.native("{}")).rejects.toMatchObject({ code:"CANCELLED" })
    } finally { await renderer.close() }
  })

  it("bounds time, input, framed output and rendered marks", async () => {
    const renderer = createBoundedRenderer({ nativeBinary:binary, maxInputBytes:32, maxOutputBytes:256, maxMarks:1, timeoutMs:500 })
    try {
      await expect(renderer.native("x".repeat(33))).rejects.toMatchObject({code:"INPUT_LIMIT"})
      await expect(renderer.native(JSON.stringify("é".repeat(16)))).rejects.toMatchObject({code:"INPUT_LIMIT"})
      await expect(renderer.native('{"wait":true}')).rejects.toMatchObject({code:"DEADLINE"})
      await expect(renderer.native('{"oversize":true}')).rejects.toMatchObject({code:"OUTPUT_LIMIT"})
      await expect(renderer.native("{}")).rejects.toMatchObject({code:"MARK_LIMIT"})
    } finally { await renderer.close() }
  })

  it("enforces native frame limits even with higher caller budgets", async () => {
    const renderer = createBoundedRenderer({
      nativeBinary: binary, maxInputBytes: 8 * 1024 * 1024, maxOutputBytes: 100_000_000
    })
    try {
      const starts = lines(binary + ".starts").length
      await expect(renderer.native("x".repeat(4 * 1024 * 1024 + 1))).rejects.toMatchObject({ code: "INPUT_LIMIT" })
      expect(lines(binary + ".starts")).toHaveLength(starts)
      await expect(renderer.native('{"oversize":true}')).rejects.toMatchObject({ code: "OUTPUT_LIMIT" })
    } finally { await renderer.close() }
  })

  it("says why an engine died without putting it in the message", async () => {
    const renderer = createBoundedRenderer({ nativeBinary: binary })
    try {
      const died = await renderer.native('{"panic":1}').catch(error => error)
      expect(died).toMatchObject({ code: "RENDER_FAILED", message: "Native renderer exited before returning a frame" })
      expect(died.diagnostic).toContain("attempt to add with overflow")
      expect(JSON.stringify(died)).not.toContain("attempt to add with overflow")
      expect({ ...died }).not.toHaveProperty("diagnostic")
      // A long stderr keeps its end, where a panic states its cause.
      const long = await renderer.native('{"panic":20000}').catch(error => error)
      expect(Buffer.byteLength(long.diagnostic)).toBeLessThanOrEqual(4096)
      expect(long.diagnostic).toContain("attempt to add with overflow")
      // The pool recovers: the next request gets a fresh engine.
      expect((await renderer.native('{"id":7}')).semanticScene.id).toBe(7)
    } finally { await renderer.close() }
  })

  it("reports an engine that cannot start, and names no path", async () => {
    const missing = join(directory, "absent-engine")
    const unusable = join(directory, "not-executable")
    writeFileSync(unusable, "")
    for (const [path, code] of [[missing, "ENOENT"], [unusable, "EACCES"]]) {
      const renderer = createBoundedRenderer({ nativeBinary: path })
      const failed = await renderer.native("{}").catch(error => error)
      expect(failed).toMatchObject({ code: "RENDER_FAILED" })
      expect(failed.diagnostic).toBe("The native renderer could not start (" + code + ")")
      expect(failed.message + failed.diagnostic).not.toContain(directory)
      await renderer.close()
    }
  })

  it("keeps an idle engine for the next request and lets it leave cleanly afterwards", async () => {
    const exits = binary + ".exits"
    const renderer = createBoundedRenderer({ nativeBinary: binary, nativeIdleMs: 150 })
    try {
      const first = (await renderer.native('{"id":1}')).semanticScene.pid as number
      await pause(60)
      expect((await renderer.native('{"id":2}')).semanticScene.pid).toBe(first)
      // Past the idle period its input closes and it ends its own loop.
      expect(await until(() => lines(exits).includes(String(first)))).toBe(true)
      expect(await until(() => !alive(first))).toBe(true)
      expect((await renderer.native('{"id":3}')).semanticScene.pid).not.toBe(first)
    } finally { await renderer.close() }
    for (const bad of [0, -1, 1.5, 2 ** 31]) {
      expect(() => createBoundedRenderer({ nativeBinary: binary, nativeIdleMs: bad })).toThrow(RangeError)
    }
  })

  it("an idle engine does not hold the event loop open", async () => {
    const held = () => process.getActiveResourcesInfo().filter(kind => kind === "PipeWrap" || kind === "ProcessWrap").length
    // libuv releases the previous child's pipe handles on the turn after close.
    await pause(0)
    const before = held()
    const renderer = createBoundedRenderer({ nativeBinary: binary })
    try {
      await renderer.native('{"id":1}')
      expect(held()).toBe(before)
      // A request takes the handles back for as long as it runs.
      const controller = new AbortController()
      const pending = renderer.native('{"wait":true}', controller.signal)
      expect(held()).toBeGreaterThan(before)
      controller.abort()
      await expect(pending).rejects.toMatchObject({ code: "CANCELLED" })
    } finally { await renderer.close() }
    // Handles of a reaped engine finish closing a turn after its exit is reported.
    expect(await until(() => held() === before)).toBe(true)
  })

  it("close resolves after every engine is gone", async () => {
    const renderer = createBoundedRenderer({ nativeBinary: binary, maxConcurrent: 2 })
    const idle = (await renderer.native('{"id":1}')).semanticScene.pid as number
    // Two requests in flight: one takes the idle engine, one starts another.
    const cancelled = [renderer.native('{"wait":true}'), renderer.native('{"wait":true}')]
      .map(request => request.catch(error => error))
    await renderer.close()
    for (const outcome of await Promise.all(cancelled)) expect(outcome).toMatchObject({ code: "CANCELLED" })
    expect(alive(idle)).toBe(false)
    // Closing twice is harmless.
    await renderer.close()
  })

  it("lets a script await close even when the only child is idle", () => {
    // A test runner would keep the event loop alive for the renderer.
    const pid = execFileSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", `
      import { createBoundedRenderer } from "./src/components/server/boundedRender.ts"
      const renderer = createBoundedRenderer({ nativeBinary: process.argv[1] })
      const result = await renderer.native("{}")
      await renderer.close()
      console.log(result.semanticScene.pid)
    `, binary], { encoding: "utf8", timeout: 4000 })
    expect(Number(pid)).toBeGreaterThan(0)
    expect(alive(Number(pid))).toBe(false)
  })

  it("a request that is already over starts no engine", async () => {
    const starts = binary + ".starts"
    const pool = new NativeRenderPool(binary)
    const count = lines(starts).length
    const far = performance.now() + 60_000
    await expect(pool.render("{}", AbortSignal.abort(), far, 1024, 10)).rejects.toMatchObject({ code: "CANCELLED" })
    await expect(pool.render("{}", undefined, performance.now() - 1, 1024, 10)).rejects.toMatchObject({ code: "DEADLINE" })
    await pause(50)
    expect(lines(starts).length).toBe(count)
    await pool.close()
  })
})
