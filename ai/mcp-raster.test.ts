import { describe, expect, it } from "vitest"
import { rasterTimeoutSeconds, svgToPngBuffer } from "./mcp-raster"

const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#336699"/></svg>'

describe("MCP PNG rasterization", () => {
  it("gives the image library the stage limit in whole seconds", () => {
    expect(rasterTimeoutSeconds(1)).toBe(1)
    expect(rasterTimeoutSeconds(1_000)).toBe(1)
    expect(rasterTimeoutSeconds(1_001)).toBe(2)
    expect(rasterTimeoutSeconds(10_000)).toBe(10)
    // The library accepts at most an hour, and zero would mean no limit at all.
    expect(rasterTimeoutSeconds(86_400_000)).toBe(3_600)
    for (const value of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(rasterTimeoutSeconds(value)).toBe(1)
    }
  })

  it("rasterizes within the limit and refuses an image past the pixel cap", async () => {
    // The server's own import is indirect, which the test runner cannot follow.
    const load = () => import("sharp")
    const png = await svgToPngBuffer(svg, 10_000, { load })
    expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    // Width and height are big-endian in the header chunk.
    expect(png.readUInt32BE(16)).toBe(40)
    expect(png.readUInt32BE(20)).toBe(20)
    await expect(
      svgToPngBuffer(svg, 10_000, { load, env: { MCP_MAX_RASTER_PIXELS: "100" } })
    ).rejects.toThrow()
    // A library that is not installed is reported as such, for the caller's SVG fallback.
    const missing = Object.assign(new Error("Cannot find package 'sharp'"), { code: "ERR_MODULE_NOT_FOUND" })
    await expect(svgToPngBuffer(svg, 10_000, { load: () => Promise.reject(missing) })).rejects.toBe(missing)
  })
})
