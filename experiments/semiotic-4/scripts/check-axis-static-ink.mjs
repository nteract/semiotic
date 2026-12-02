import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { resolve } from "node:path"

const binary = resolve(process.argv[2] ?? "target/release/semiotic4-static")
const wasm = resolve(
  process.argv[3] ??
    "target/wasm32-unknown-unknown/release/semiotic_static_wasm.wasm"
)
const { instance } = await WebAssembly.instantiate(readFileSync(wasm))
const api = instance.exports
const engine = process.env.AXIS_BROWSER ?? "chromium"
const browser = await createRequire(import.meta.url)("playwright")[
  engine
].launch()

function frameFor(categories, width) {
  const request = JSON.stringify({
    version: 3,
    chart: "bar",
    plot: { width, height: 100 },
    rows: categories.map((category, i) => ({
      id: String(i),
      category,
      value: i + 1
    }))
  })
  const source = Buffer.from(request)
  const ptr = api.static_input(source.length)
  assert.ok(ptr > 0)
  new Uint8Array(api.memory.buffer, ptr, source.length).set(source)
  assert.equal(api.static_render(), 0)
  const wasmFrame = Buffer.from(
    api.memory.buffer,
    api.static_output_ptr(),
    api.static_output_len()
  ).toString("utf8")
  const native = execFileSync(binary, ["frame"], {
    input: request,
    encoding: "utf8"
  }).trimEnd()
  assert.equal(wasmFrame, native)
  return JSON.parse(native)
}

async function inkColumns(chart, node) {
  await node.evaluate((text) => text.setAttribute("data-ink", "show"))
  const png = await chart.screenshot({ scale: "css" })
  await node.evaluate((text) => text.removeAttribute("data-ink"))
  return chart.evaluate(async (_, content) => {
    const bitmap = new Image()
    await new Promise((ok, fail) => {
      bitmap.onload = ok
      bitmap.onerror = fail
      bitmap.src = "data:image/png;base64," + content
    })
    const canvas = document.createElement("canvas")
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const context = canvas.getContext("2d")
    context.drawImage(bitmap, 0, 0)
    const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height)
    let first = bitmap.width,
      last = -1
    for (let i = 0; i < data.length; i += 4) {
      // Includes color glyphs as well as monochrome text on the white page.
      if (data[i + 3] && Math.min(data[i], data[i + 1], data[i + 2]) < 225) {
        const x = (i / 4) % bitmap.width
        first = Math.min(first, x)
        last = Math.max(last, x)
      }
    }
    return { first, last, width: bitmap.width }
  }, png.toString("base64"))
}

try {
  const page = await browser.newPage({ viewport: { width: 2400, height: 620 } })
  for (const [name, categories, width, selected, proportional] of [
    ["CJK at 120px", ["西西西西西西", "東京東京東京"], 120, [0]],
    [
      "CJK at the exact boundary",
      ["西西西西西西", "東京東京東京"],
      212,
      [0, 1]
    ],
    ["Color emoji", ["😀".repeat(6), "🚆".repeat(6)], 212, [0, 1]],
    [
      "Combining marks",
      ["e\u0301".repeat(4), "n\u0303".repeat(4)],
      212,
      [0, 1]
    ],
    [
      "Wide proportional capitals",
      ["W".repeat(6), "M".repeat(6)],
      164,
      [0, 1],
      true
    ],
    [
      "Proportional capitals",
      ["H".repeat(6), "B".repeat(6)],
      140,
      [0, 1],
      true
    ],
    ["Wide punctuation", ["@".repeat(6), "%".repeat(6)], 164, [0, 1], true],
    ["Punctuation", [":".repeat(6), ";".repeat(6)], 116, [0, 1], true],
    ["Wide margin at one plot pixel", ["漢".repeat(120)], 1, [0]],
    [
      "One long name and five short ones",
      ["First category with a long name", "A", "B", "C", "D", "E"],
      120,
      [1, 2, 3, 4, 5]
    ]
  ]) {
    const { svg, scene } = frameFor(categories, width)
    assert.deepEqual(
      scene.ticks.x.map((tick) => tick.label),
      selected.map((i) => categories[i]),
      name
    )
    for (const [i, tick] of scene.ticks.x.entries()) {
      assert.equal(
        tick.pixel,
        (selected[i] + 0.5) * (width / categories.length)
      )
    }
    await page.setContent(svg)
    await page.addStyleTag({
      content:
        "body { margin:0; background:white } svg * { visibility:hidden } svg [data-ink=show] { visibility:visible }" +
        (proportional
          ? "svg [data-layer=axes] { font-family:Arial,sans-serif }"
          : "")
    })
    await page.evaluate(() => document.fonts.ready)
    const chart = page.locator("svg").first()
    const texts = await chart.locator("[data-axis=x] text").all()
    assert.deepEqual(
      await Promise.all(texts.map((t) => t.textContent())),
      selected.map((i) => categories[i]),
      name
    )
    let previous
    for (const text of texts) {
      const box = await inkColumns(chart, text)
      assert.ok(
        box.first <= box.last && box.first > 0 && box.last < box.width - 1,
        name + ": clipped or empty painted label"
      )
      // Rasterization can color the edge device pixel on either side.
      if (previous)
        assert.ok(
          box.first - previous.last - 1 >= 9,
          name + ": painted labels violate clearance"
        )
      previous = box
    }
  }
  console.log(
    engine +
      ": ten category axes passed native/WASM parity, painted glyph clearance and viewport checks"
  )
} finally {
  await browser.close()
}
