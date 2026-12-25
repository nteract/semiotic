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
