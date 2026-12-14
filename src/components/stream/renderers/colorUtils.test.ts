import { describe, it, expect, afterEach, beforeEach, vi } from "vitest"

let parseCanvasColor: typeof import("./colorUtils").parseCanvasColor
let buildLinearFillGradient: typeof import("./canvasRenderHelpers").buildLinearFillGradient

/**
 * Fake canvas context focused on `fillStyle` round-tripping. Real browsers
 * normalize valid CSS color assignments (hex/named/hsl → hex or rgba; CSS
 * Color 4 oklch/oklab/color-mix/color(srgb) → space-separated serialization)
 * and silently ignore invalid ones, leaving fillStyle at the previous value.
 */
function makeCtx(initial: string | object = "#000000") {
  let fillStyle: string | object = initial
  return {
    get fillStyle() { return fillStyle },
    set fillStyle(v: string | object) {
      if (typeof v === "object" && v !== null) {
        // CanvasGradient / CanvasPattern — accept as-is.
        fillStyle = v
        return
      }
      if (typeof v !== "string") return
      const s = v.trim().toLowerCase()
      // Valid hex — normalize to canonical #rrggbb.
      const hex6 = s.match(/^#([0-9a-f]{6})$/)
      if (hex6) { fillStyle = `#${hex6[1]}` ; return }
      const hex3 = s.match(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/)
      if (hex3) { fillStyle = `#${hex3[1]}${hex3[1]}${hex3[2]}${hex3[2]}${hex3[3]}${hex3[3]}` ; return }
      // A handful of named colors (enough for our tests).
      const named: Record<string, string> = {
        red: "#ff0000", blue: "#0000ff", steelblue: "#4682b4", black: "#000000",
      }
      if (s in named) { fillStyle = named[s] ; return }
      // rgb(r,g,b) — accept and normalize to a uniform rgba string like Firefox.
      const rgb = s.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/)
      if (rgb) { fillStyle = `rgb(${rgb[1]}, ${rgb[2]}, ${rgb[3]})` ; return }
      // CSS Color 4 forms — browsers preserve space-separated serializations.
      if (/^(?:oklch|oklab|color|color-mix)\(/.test(s)) {
        fillStyle = s
        return
      }
      // Anything else — reject silently (browser behavior).
    },
  } as unknown as CanvasRenderingContext2D
}

function installFakeScratchCanvas(
  pixelMap: Record<string, [number, number, number, number]>,
  onFillRect?: (fillStyle: string) => void,
) {
  class FakeOffscreenCanvas {
    width: number
    height: number
    constructor(width: number, height: number) {
      this.width = width
      this.height = height
    }
    getContext() {
      let currentFill = "#000000"
      let pixel: [number, number, number, number] = [0, 0, 0, 0]
      return {
        get fillStyle() { return currentFill },
        set fillStyle(v: string) { currentFill = v },
        clearRect() { pixel = [0, 0, 0, 0] },
        fillRect() {
          onFillRect?.(currentFill)
          if (currentFill === "#010203") {
            pixel = [1, 2, 3, 255]
          } else if (currentFill in pixelMap) {
            pixel = pixelMap[currentFill]
          } else {
            pixel = [0, 0, 0, 0]
          }
        },
        getImageData() {
          return { data: new Uint8ClampedArray(pixel) }
        },
      }
    }
  }
  vi.stubGlobal("OffscreenCanvas", FakeOffscreenCanvas)
}

describe("parseCanvasColor", () => {
  beforeEach(async () => {
    // A scratch canvas belongs to its module, just like the raster cache.
    vi.resetModules()
    parseCanvasColor = (await import("./colorUtils")).parseCanvasColor
    buildLinearFillGradient = (await import("./canvasRenderHelpers")).buildLinearFillGradient
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("parses #rrggbb hex", () => {
    expect(parseCanvasColor(makeCtx(), "#4e79a7")).toEqual([78, 121, 167])
  })

  it("expands #rgb short-form via canvas normalization", () => {
    expect(parseCanvasColor(makeCtx(), "#f00")).toEqual([255, 0, 0])
  })

  it("resolves named colors", () => {
    expect(parseCanvasColor(makeCtx(), "steelblue")).toEqual([70, 130, 180])
  })

  it("parses rgb() strings", () => {
    expect(parseCanvasColor(makeCtx(), "rgb(200, 100, 50)")).toEqual([200, 100, 50])
  })

  it("parses CSS Color 4 color(srgb ...) strings directly", () => {
    expect(parseCanvasColor(makeCtx(), "color(srgb 0.8 0.2 0.1)")).toEqual([204, 51, 26])
    expect(parseCanvasColor(makeCtx(), "color(srgb 1.2 -0.1 0.5 / 0.5)")).toEqual([255, 0, 128])
  })

  it("preserves RGB even when the source alpha would quantize to zero", () => {
    installFakeScratchCanvas({ "oklch(0.65 0.15 30)": [219, 102, 86, 255] })
    for (const alpha of ["0", "0.001", "0.01"]) {
      expect(parseCanvasColor(makeCtx(), "oklch(0.65 0.15 30 / " + alpha + ")")).toEqual([219, 102, 86])
    }
  })

  it("rasterizes CSS Color 4 oklch(), oklab(), and color-mix() via 1x1 scratch canvas", () => {
    const rasterized: string[] = []
    installFakeScratchCanvas(
      {
        "oklch(0.62 0.22 25)": [214, 48, 39, 255],
        "oklab(0.62 0.2 0.09)": [214, 48, 39, 255],
        "color-mix(in oklab, #dc2626 80%, white)": [226, 97, 89, 255],
      },
      (fill) => { if (fill !== "#010203") rasterized.push(fill) },
    )

    expect(parseCanvasColor(makeCtx(), "oklch(0.62 0.22 25)")).toEqual([214, 48, 39])
    expect(parseCanvasColor(makeCtx(), "oklab(0.62 0.2 0.09)")).toEqual([214, 48, 39])
    expect(parseCanvasColor(makeCtx(), "color-mix(in oklab, #dc2626 80%, white)")).toEqual([226, 97, 89])

    // Second lookup of the same normalized color hits the cache instead of rasterizing again.
    expect(parseCanvasColor(makeCtx(), "oklch(0.62 0.22 25)")).toEqual([214, 48, 39])
    expect(rasterized).toEqual([
      "oklch(0.62 0.22 25)",
      "oklab(0.62 0.2 0.09)",
      "color-mix(in oklab, #dc2626 80%, white)",
    ])
  })

  it("falls back cleanly when scratch canvas does not rasterize pixels (stubbed DOM)", () => {
    class NoopOffscreenCanvas {
      getContext() {
        return {
          fillStyle: "#000000",
          clearRect() {},
          fillRect() {},
          getImageData() { return { data: new Uint8ClampedArray([0, 0, 0, 0]) } },
        }
      }
    }
    vi.stubGlobal("OffscreenCanvas", NoopOffscreenCanvas)
    expect(parseCanvasColor(makeCtx(), "oklch(0.55 0.2 140)")).toEqual([78, 121, 167])
  })

  it("uses resolved CSS Color 4 RGB values in linear gradient stops with opacity", () => {
    installFakeScratchCanvas({
      "oklch(0.58 0.24 27)": [220, 38, 38, 255],
    })
    const stops: Array<[number, string]> = []
    const ctx = Object.assign(makeCtx(), {
      createLinearGradient: () => ({
        addColorStop: (offset: number, color: string) => stops.push([offset, color]),
      }),
    }) as unknown as CanvasRenderingContext2D

    buildLinearFillGradient(
      ctx,
      { stops: [{ offset: 0, opacity: 0.7 }, { offset: 1, opacity: 0.05 }] },
      "oklch(0.58 0.24 27)",
      0, 0, 0, 100,
    )

    expect(stops).toEqual([
      [0, "rgba(220,38,38,0.7)"],
      [1, "rgba(220,38,38,0.05)"],
    ])
  })

  it("returns the fallback for invalid color strings, even when prev was a string", () => {
    // Previous fillStyle is a valid color. An invalid assignment leaves
    // fillStyle at that string. A naive round-trip would mis-parse as the
    // prior color; the sentinel probe prevents that.
    const ctx = makeCtx("#abcdef")
    expect(parseCanvasColor(ctx, "not a color")).toEqual([78, 121, 167])
  })

  it("returns the fallback when prev fillStyle is a non-string (CanvasGradient)", () => {
    const ctx = makeCtx({ __kind: "gradient" })
    expect(parseCanvasColor(ctx, "not a color")).toEqual([78, 121, 167])
  })

  it("restores the previous fillStyle after the probe", () => {
    const ctx = makeCtx("#abcdef")
    parseCanvasColor(ctx, "steelblue")
    expect(ctx.fillStyle).toBe("#abcdef")
  })

  it("parses the sentinel itself as a valid color (no false rejection)", () => {
    // #010203 is used internally as the rejection sentinel. Make sure a user
    // actually passing that color doesn't get the fallback.
    expect(parseCanvasColor(makeCtx(), "#010203")).toEqual([1, 2, 3])
  })
})
