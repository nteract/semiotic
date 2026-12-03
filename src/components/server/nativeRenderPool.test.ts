import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { createBoundedRenderer } from "./boundedRender"

describe.skipIf(process.platform === "win32")("bounded native rendering", () => {
  let directory: string
  let binary: string
  beforeAll(() => {
    directory = mkdtempSync(join(tmpdir(), "semiotic-frame-test-"))
    binary = join(directory, "fixture.mjs")
    writeFileSync(binary, `#!/usr/bin/env node
let pending = Buffer.alloc(0)
for await (const chunk of process.stdin) {
  pending = Buffer.concat([pending, chunk])
  while (pending.length >= 4 && pending.length >= 4 + pending.readUInt32LE()) {
    const end = 4 + pending.readUInt32LE()
    const input = JSON.parse(pending.subarray(4,end))
    pending = pending.subarray(end)
    if (input.wait) continue
    const payload = Buffer.from(JSON.stringify({svg:"<svg/>",evidence:{markCount:2},semanticScene:{id:input.id,pid:process.pid}}))
    const header = Buffer.alloc(4)
    header.writeUInt32LE(input.oversize ? 90000000 : payload.length)
    process.stdout.write(header.subarray(0,2))
    await new Promise(r => setTimeout(r,5))
    process.stdout.write(header.subarray(2))
    if (!input.oversize) process.stdout.write(payload)
  }
}`)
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
    } finally { renderer.close() }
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
    } finally { renderer.close() }
  })

  it("bounds time, input, framed output and rendered marks", async () => {
    const renderer = createBoundedRenderer({ nativeBinary:binary, maxInputBytes:32, maxOutputBytes:256, maxMarks:1, timeoutMs:500 })
    try {
      await expect(renderer.native("x".repeat(33))).rejects.toMatchObject({code:"INPUT_LIMIT"})
      await expect(renderer.native('{"wait":true}')).rejects.toMatchObject({code:"DEADLINE"})
      await expect(renderer.native('{"oversize":true}')).rejects.toMatchObject({code:"OUTPUT_LIMIT"})
      await expect(renderer.native("{}")).rejects.toMatchObject({code:"MARK_LIMIT"})
    } finally { renderer.close() }
  })
})
