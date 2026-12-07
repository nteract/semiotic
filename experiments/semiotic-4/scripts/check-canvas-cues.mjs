import assert from "node:assert/strict"
import { withPackedBrowser } from "./packed-browser-consumer.mjs"

const [tarball] = process.argv.slice(2)
assert.ok(tarball, "Pass the packed animation tarball")
await withPackedBrowser(tarball, async ({ page }) => {
  const checked = await page.evaluate(async () => {
    const { paintAnimationOverlay } = await import("@semiotic-experiment/animation")
    const canvas = document.createElement("canvas")
    const scale = 4, inset = 5
    canvas.width = 500
    canvas.height = 320
    const ctx = canvas.getContext("2d", { willReadFrequently: true })
    ctx.scale(scale, scale)
    ctx.translate(inset, inset)
    ctx.beginPath()
    ctx.rect(0, 0, 110, 66)
    ctx.clip()
    ctx.beginPath()
    ctx.rect(2, 60, 4, 4)
    ctx.globalAlpha = 0.5
    ctx.setLineDash([9, 1])
    ctx.strokeStyle = "#abcdef"
    const foreground = "#008000"
    const point = (id, x, y, props) => ({ id, x, y, kind: "point", width: 8, height: 8, ...props })
    const rect = (id, x, y) => ({ id, x, y, kind: "rect", width: 12, height: 12 })
    const frame = {
      marks: [
        point("alarm", 16, 15, { highlight: 0.5, attention: "critical" }),
        point("pending", 45, 15, { dataState: "pending" }),
        point("projected", 70, 15, { dataState: "projected" }),
        { ...rect("box", 90, 9), dataState: "projected" },
        point("added", 15, 35, { change: "added" }),
        point("removed", 30, 35, { change: "removed" }),
        point("updated", 61, 35, { change: "updated", previous: [40, 35] }),
        rect("moving", 78, 48)
      ],
      trails: [{ id: "trail", points: [[0, 51], [20, 51]] }],
      particles: [
        { id: "edge", x: 38, y: 51, stationary: false, angle: 0 },
        { id: "other", x: 60, y: 52, stationary: true, angle: Math.PI / 2 },
        { id: "clipped", x: 110, y: 30, stationary: false, angle: 0 }
      ],
      flowColors: new Map([["edge", "#0000ff"]]),
      texture: 0.5, textureAreas: [rect("moving", 78, 30), rect("still", 96, 48)]
    }
    const spec = { highlight: { color: "#ff00aa" }, flow: { color: "#ff0000", radius: 3, opacity: 1 } }
    const pixel = (x, y) => Array.from(ctx.getImageData((x + inset) * scale, (y + inset) * scale, 1, 1).data)
    // Probe interiors of strokes and fills in plot units. Alpha is coverage times the caller's layer opacity.
    const verify = (label, x, y, rgb, alpha, tolerance = 5) => {
      const actual = pixel(x, y)
      if (Math.abs(actual[3] - alpha) > tolerance ||
          (alpha && rgb.some((v, i) => Math.abs(v - actual[i]) > 6))) {
        throw Error(label + " at " + [x, y] + ": expected " + [...rgb, alpha] + ", got " + actual)
      }
    }
    const green = [0, 128, 0], magenta = [255, 0, 170], blue = [0, 0, 255], red = [255, 0, 0]
    paintAnimationOverlay(ctx, frame, spec, foreground)
    verify("highlight", 24, 15, magenta, 64)
    verify("critical outer ring", 27, 15, magenta, 128)
    verify("open ring center", 16, 15, [], 0)
    verify("pending circle", 52, 15, green, 128, 20)
    verify("projected diamond", 72, 10, green, 128)
    verify("projected box dash", 92, 9, green, 128)
    verify("projected box gap", 96, 9, [], 0)
    verify("added cross", 15, 37, green, 128)
    verify("removed cross", 32, 37, green, 128)
    verify("updated diamond", 62, 33, green, 128)
    verify("previous position vector", 41, 35, green, 77)
    verify("trail", 10, 51, green, 70)
    verify("trail arrowhead", 16, 52.25, green, 128)
    verify("particle uses route color", 38, 51, blue, 128)
    verify("stationary arrow uses flow color", 62, 47, red, 128)
    verify("plot clip edge inside", 109, 30, red, 128)
    verify("plot clip edge outside", 111, 30, [], 0)
    verify("moving texture", 81, 51, green, 64)
    verify("settled texture", 99, 51, green, 64)
    verify("texture gap", 84, 51, [], 0)
    verify("vacated bounds", 81, 33, [], 0)

    ctx.fill()
    verify("preserved caller path", 3, 61, [0, 0, 0], 128)
    const preserved = { alpha: ctx.globalAlpha, dash: ctx.getLineDash(), stroke: ctx.strokeStyle }
    ctx.clearRect(0, 0, 110, 60)
    paintAnimationOverlay(ctx, { ...frame, marks: [], trails: [], particles: [] }, spec, "#0000ff")
    verify("sparse frame restores target bounds with the new foreground", 81, 33, blue, 64)
    verify("former animation bounds clear", 81, 51, [], 0)
    verify("other drawing survives overlay", 3, 61, [0, 0, 0], 128)
    return preserved
  })
  assert.deepEqual(checked, { alpha: 0.5, dash: [9, 1], stroke: "#abcdef" })
}, "@semiotic-experiment/animation")
console.log("Verified packed Canvas cue geometry, colors, opacity, texture bounds, clipping and drawing-state preservation.")
