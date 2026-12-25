import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { svgToPngBuffer } from "../../../ai/mcp-raster.ts"

const sharp = createRequire(import.meta.url)("sharp")
export const difference = (a, b) => Math.max(...a.map((value, i) => Math.abs(value - b[i])))

export async function pixels(png, { width, height }) {
  const { data, info } = await sharp(png).flatten({ background: "white" }).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  assert.ok(Math.abs(info.width - width) < 1 && info.height === height, JSON.stringify(info))
  return (x, y) => {
    x = Math.floor(x)
    y = Math.floor(y)
    assert.ok(x >= 0 && x < info.width && y >= 0 && y < info.height)
    const start = (y * info.width + x) * 3
    return [...data.subarray(start, start + 3)]
  }
}

export function center(plot, { x, y, width = 0, height = 0 }) {
  return [plot.x + x + width / 2, plot.y + y + height / 2]
}

// The exterior may be another series or a neighboring bin. Compare to
// the native image there instead of assuming the plot background.
export async function checkRectangles(page, evidence, rows, native, live, name) {
  const rects = rows.filter(row => row.shape.kind === "rect")
  if (!rects.length) return
  function check({ id, shape }, draw) {
    const left = evidence.plot.x + shape.x, top = evidence.plot.y + shape.y
    const right = left + shape.width, bottom = top + shape.height
    const fill = native(...center(evidence.plot, shape))
    let contrasting = 0
    for (const t of [0.25, 0.5, 0.75]) {
      const cx = left + t * shape.width, cy = top + t * shape.height
      for (const [x, y] of [[left - 2.5, cy], [right + 2.5, cy], [cx, top - 2.5], [cx, bottom + 2.5]]) {
        if (x < 0 || y < 0 || x >= evidence.width || y >= evidence.height) continue
        const expected = native(x, y)
        if (difference(expected, fill) > 48) contrasting++
        assert.ok(difference(draw(x, y), expected) <= 20,
          name + " outside rectangle " + JSON.stringify({ id, x, y, expected, actual: draw(x, y) }))
      }
    }
    assert.ok(contrasting, name + " needs an exposed edge for " + id)
  }
  for (const row of rects) check(row, live)

  // Paint an oversized copy into the screenshot only. The chart still
  // reports the original shape, and all its interior probes still pass.
  const row = rects[1] ?? rects[0]
  const { x, y, width, height } = row.shape
  const color = native(...center(evidence.plot, row.shape))
  const enlarged = await pixels(await page.screenshot({
    scale: "css", clip: { x: 0, y: 0, width: evidence.width, height: evidence.height },
    style: `body::after { content: ""; position: absolute; z-index: 9999; pointer-events: none;
      left: ${evidence.plot.x + x - 5}px; top: ${evidence.plot.y + y - 5}px;
      width: ${width + 10}px; height: ${height + 10}px; background: rgb(${color.join(",")}); }`
  }), evidence)
  assert.throws(() => check(row, enlarged), /outside rectangle/)
}

export function checkInk(sample, background, labels, name) {
  assert.ok(difference(sample(3, 3), background) <= 2, name + " background")
  for (const { text, x, y, width, height, annotation } of labels) {
    let ink = 0, paper = 0
    for (let i = Math.ceil(x); i < x + width; i++)
      for (let j = Math.ceil(y); j < y + height; j++) {
        const color = sample(i, j)
        if (annotation) {
          // The lead is dark text on a white label in both themes. Its text
          // color is close to the dark plot background. Count neither bare
          // background nor the underlying bar as evidence for the label.
          if (Math.min(...color) > 235) paper++
          if (difference(color, background) > 8 && Math.max(...color) < 150) ink++
        } else if (difference(color, background) > 48) ink++
      }
    assert.ok(ink >= text.length * 2, name + " missing ink for " + text)
    if (annotation) assert.ok(paper > width * height / 3, name + " missing label behind " + text)
  }
}

export async function rasterPixels(svg, evidence) {
  return pixels(await svgToPngBuffer(svg, 5000, { load: async () => sharp }), evidence)
}
