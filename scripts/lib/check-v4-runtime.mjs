import { verifyReview } from "./check-v4-review.mjs"
import assert from "node:assert/strict"
import { expect } from "@playwright/test"
import { hoverCanvasReading } from "../../experiments/semiotic-4/scripts/canvas-mark-check.mjs"

export async function verifyRuntime(page) {
  const original = page.viewportSize()
  await page.goto("/v4/examples/runtime-dashboard?runtime=javascript")
  const grid = page.locator(".rt-grid")
  const count = page.locator("[data-count]")
  const panel = kind => grid.locator("[data-panel=" + kind + "]")
  const tip = grid.getByRole("tooltip")
  const button = name => page.getByRole("button", { name, exact: true })
  const brush = page.getByLabel("Books per transfer", { exact: true })
  async function ready(runtime) {
    await page.locator("[data-runtime=" + runtime + "]").click()
    await expect(grid).toHaveAttribute("data-target", runtime)
    await expect(grid).toHaveAttribute("data-ready", "true")
  }
  async function dismiss() {
    await page.keyboard.press("Escape")
    await expect(tip).toHaveCount(0)
    await page.mouse.move(0, 0)
  }
  async function nearMark(x, y) {
    const bounds = await tip.boundingBox()
    assert.ok(Math.hypot(Math.max(0, bounds.x - x, x - bounds.x - bounds.width),
      Math.max(0, bounds.y - y, y - bounds.y - bounds.height)) < 32, "Tooltip faces the hovered mark")
  }
  async function hovers() {
    const { point } = await hoverCanvasReading(panel("process"), /Run 101.*Press → Fold.*54.*0 to 4/, 0, true)
    await nearMark(point.x, point.y)
    await expect(panel("bubble").locator("[data-link-highlights]")).toBeVisible()
    await dismiss()
    await hoverCanvasReading(panel("bubble"), /Run 101/)
    await expect(panel("process").locator("[data-link-highlights]")).toBeVisible()
    await dismiss()
    // Four transfers share the second bar. Each segment links only its own run.
    const bars = panel("histogram").locator("[data-chart-brush]")
    await bars.scrollIntoViewIfNeeded()
    const plot = await bars.boundingBox()
    for (const [row, station, run] of [[1, "Press", 102], [3, "Fold", 105], [5, "Check", 108], [7, "Bind", 110]]) {
      const x = plot.x + plot.width * 3 / 8
      const y = plot.y + plot.height * row / 8
      await page.mouse.move(x, y)
      await expect(tip).toContainText("[20, 40), station " + station + ", Count 1")
      await nearMark(x, y)
      await expect(page.locator(".rt-tools [role=status]")).toHaveText("Run " + run)
      await expect(panel("bubble").locator("[data-link-highlights]")).toBeVisible()
      await dismiss()
    }
  }
  async function drag(surface) {
    await surface.scrollIntoViewIfNeeded()
    const box = await surface.boundingBox()
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + box.width * .04, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width * .49, y, { steps: 12 })
    await page.mouse.up()
    await page.mouse.move(0, 0)
    await expect(brush).toHaveValue("0,40")
    await expect(count).toHaveText("5 / 12")
  }
  for (const runtime of ["javascript", "react", "vue", "angular", "svelte", "elements"]) {
    await ready(runtime)
    await expect(grid.locator("canvas:not([data-link-highlights])")).toHaveCount(3)
    await hovers()
    await drag(panel("histogram").locator("[data-chart-brush]"))
    await expect(panel("bubble").locator("[data-link-veiled]")).toHaveAttribute("data-link-veiled", "7")
    await button("Step").click()
    await expect(count).toHaveText("6 / 13")
    await expect(panel("process")).toContainText("13 transfers")
    await expect(panel("bubble")).toContainText("13 points")
    await expect(panel("histogram")).toContainText("13 of 13")
    await button("Reset").click()
    await expect(panel("process")).toContainText("12 transfers")
    await expect(count).toHaveText("12 / 12")
  }
  const drawing = panel("process").locator("canvas").first()
  await page.setViewportSize({ width: 390, height: 850 })
  // CSS can shrink the desktop bitmap before the charts finish redrawing.
  await expect.poll(() => drawing.evaluate(canvas => canvas.width / devicePixelRatio)).toBeLessThan(360)
  await expect(grid).toHaveAttribute("data-ready", "true")
  await expect.poll(async () => (await drawing.boundingBox())?.width).toBeLessThan(360)
  await hovers()
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth + 1))
  await brush.selectOption("40,80")
  await button("Step").click()
  for (const runtime of ["python", "rust", "node", "mcp"]) {
    await ready(runtime)
    await expect(count).toHaveText("7 / 13")
    await expect(grid.locator("canvas")).toHaveCount(0)
    await expect(grid.locator("img")).toHaveCount(3)
    await expect.poll(() => grid.locator("img").evaluateAll(images => images.every(img => img.naturalWidth > 0))).toBe(true)
    const segments = await panel("histogram").locator("img").evaluate(img => {
      const svg = new DOMParser().parseFromString(decodeURIComponent(img.src.split(",")[1]), "image/svg+xml")
      return Array.from(svg.querySelectorAll('rect[aria-label*="[20, 40)"]'), mark => ({
        x: +mark.getAttribute("x"), y: +mark.getAttribute("y"), height: +mark.getAttribute("height"),
        color: mark.getAttribute("fill"), label: mark.getAttribute("aria-label")
      })).sort((a, b) => a.y - b.y)
    })
    assert.equal(segments.length, 4)
    assert.equal(new Set(segments.map(mark => mark.color)).size, 4)
    assert.match(segments[2].label, /station Check, Count 2/)
    assert.equal(segments[2].height, 2 * segments[0].height)
    for (const [index, segment] of segments.slice(1).entries()) {
      assert.equal(segment.x, segments[index].x)
      assert.equal(segment.y, segments[index].y + segments[index].height)
    }
    await expect(brush).toHaveValue("40,80")
    await expect(page.locator(".rt-caption")).toContainText("Build-time render")
  }
  await button("Reset").click()
  await drag(grid.locator(".rt-drag"))
  await ready("vue")
  await expect(count).toHaveText("5 / 12")
  await expect(panel("bubble").locator("[data-link-veiled]")).toHaveAttribute("data-link-veiled", "7")
  await button("Clear").click()
  await button("Play").click()
  await expect(count).toHaveText("13 / 13")
  await button("Pause").click()
  for (let n = 14; n <= 24; n++) {
    await button("Step").click()
    await expect(count).toHaveText(n + " / " + n)
  }
  await expect(button("Step")).toBeDisabled()
  await expect(panel("process")).toContainText("24 transfers")
  await expect(panel("bubble")).toContainText("24 points")
  await expect(panel("histogram")).toContainText("24 of 24")
  await ready("rust")
  const process = await panel("process").locator("img").evaluate(img => {
    const svg = new DOMParser().parseFromString(decodeURIComponent(img.src.split(",")[1]), "image/svg+xml")
    return { lanes: Array.from(svg.querySelectorAll('[data-axis="y"]'), node => node.textContent),
      links: svg.querySelectorAll('path[data-transfer-id][d*="C"]').length,
      label: svg.querySelector('[data-transfer-id="Run 101"]')?.getAttribute("aria-label") }
  })
  assert.deepEqual(process.lanes, ["Press", "Fold", "Bind", "Check", "Ship"])
  assert.equal(process.links, 24)
  assert.match(process.label, /Press → Fold.*54.*0 to 4/)
  await expect(page.locator(".rt-recipe").nth(1)).toContainText("semiotic4_network::render_chart")
  await button("Reset").click()
  await expect(count).toHaveText("12 / 12")
  await page.setViewportSize(original)
  await page.goto("/charts/process-sankey?runtime=svelte")
  const example = page.locator(".rt-compare")
  await expect(example.locator("canvas")).toHaveCount(1)
  await example.locator("[data-runtime=rust]").click()
  await expect(example.locator("img")).toHaveCount(1)
  await page.goto("/charts/histogram")
  await page.locator(".rt-compare > summary").click()
  await expect(example.locator("[data-runtime=rust]")).toHaveAttribute("aria-pressed", "true")
  await example.locator("[data-runtime=elements]").click()
  await expect(example.locator("semiotic-histogram canvas")).toHaveCount(1)
  await page.goto("/charts/heatmap?runtime=javascript")
  for (const width of [original.width, 390]) {
    await page.setViewportSize({ width, height: original.height })
    let reference
    for (const runtime of ["javascript", "react", "vue", "python", "rust", "node", "mcp"]) {
      const tab = example.locator("[data-runtime=" + runtime + "]")
      await tab.click()
      await expect(tab).toHaveAttribute("aria-pressed", "true")
      const chart = example.locator(["javascript", "react", "vue"].includes(runtime)
        ? `.rt-single[data-target="${runtime}"][aria-busy="false"] canvas` : ".rt-native img")
      await expect(chart).toBeVisible()
      const frame = await chart.evaluate(el => {
        const box = el.getBoundingClientRect()
        const panel = el.closest(".rt-compare").getBoundingClientRect()
        return [box.left - panel.left, box.top - panel.top, box.width, box.height]
      })
      reference ??= frame
      assert.ok(frame.every((value, i) => Math.abs(value - reference[i]) < 1),
        runtime + " moved the heatmap at width " + width + " from " + reference + " to " + frame)
    }
  }
  await page.setViewportSize(original)
  await page.evaluate(() => sessionStorage.removeItem("handbook-runtime"))
}

// The adapter gallery ships one SVG after checking all four native
// renderers for equality. Check what a reader actually sees between bars.
export async function verifyWaterfallConnectors(page) {
  await page.goto("/v4/reference/adapters?runtime=python&sample=%2Fcharts%2Fwaterfall-chart")
  const gallery = page.getByRole("region", { name: "Adapter gallery" })
  const tab = runtime => gallery.locator("[data-runtime=" + runtime + "]")
  let gaps
  for (const runtime of ["python", "rust", "node", "mcp"]) {
    await tab(runtime).click()
    await expect(tab(runtime)).toHaveAttribute("aria-pressed", "true")
    const recipe = JSON.parse(await gallery.locator(".rt-recipe pre").last().textContent())
    assert.equal((recipe.nativeSource ?? recipe).view.connectors, true)
    await expect(gallery.locator(".rt-readings tbody tr").last()).toContainText("USD 98.00")
    const points = await gallery.locator("img.rt-svg").evaluate(async img => {
      await img.decode()
      const svg = new DOMParser().parseFromString(decodeURIComponent(img.src.split(",")[1]), "image/svg+xml")
      const steps = [...svg.querySelectorAll("text")].map(label => label.textContent)
      for (const name of ["Start", "Sales", "Returns", "Rent", "Wages", "Fees", "Credit"])
        if (!steps.includes(name)) throw Error("Missing waterfall step " + name)
      const bars = [...svg.querySelectorAll("rect[data-source-id]")]
      const origin = svg.documentElement.viewBox.baseVal
      const canvas = document.createElement("canvas")
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const ctx = canvas.getContext("2d")
      ctx.drawImage(img, 0, 0)
      return [...svg.querySelectorAll('[data-layer="connectors"] line')].map((line, i) => {
        const x1 = line.x1.baseVal.value, x2 = line.x2.baseVal.value, y = line.y1.baseVal.value
        const prev = bars[i], next = bars[i + 1]
        if (Math.abs(x1 - prev.x.baseVal.value - prev.width.baseVal.value) > .001 ||
            Math.abs(x2 - next.x.baseVal.value) > .001 || x1 >= x2 || line.y2.baseVal.value !== y)
          throw Error("Waterfall connector misses a bar")
        const point = [(x1 + x2) / 2 - origin.x, y - origin.y]
        const pixels = ctx.getImageData(point[0], point[1] - 1, 1, 3).data
        if (pixels[3] + pixels[7] + pixels[11] < 180) throw Error("Missing waterfall connector ink")
        // Compare the same location on high-DPI live canvases.
        return [point[0] / canvas.width, point[1] / canvas.height]
      })
    })
    assert.equal(points.length, 6, runtime + " should connect seven steps")
    gaps ??= points
    assert.deepEqual(points, gaps)
  }
  await tab("javascript").click()
  const canvas = gallery.locator('.rt-single[aria-busy="false"] canvas')
  await expect.poll(() => canvas.evaluate((el, gaps) => gaps.every(([x, y]) => {
    const pixels = el.getContext("2d").getImageData(x * el.width, y * el.height - 1, 1, 3).data
    return pixels[3] + pixels[7] + pixels[11] >= 180
  }), gaps)).toBe(true)
}

// Render every registered browser sample through every live adapter, with
// independent checks for the chart surface and its accessible table.
export async function verifyAdapterGallery(page) {
  await verifyReview(page)
  await verifyWaterfallConnectors(page)
  await page.goto("/v4/reference/adapters?runtime=svelte")
  const gallery = page.getByRole("region", { name: "Adapter gallery" })
  const picker = gallery.getByRole("combobox", { name: "Chart sample" })
  const { gallery: requests, nativeName } = await import("../../experiments/semiotic-4/scripts/gallery-requests.mjs")
  for (const runtime of ["svelte", "elements", "angular", "react", "vue", "javascript"]) {
    await gallery.locator("[data-runtime=" + runtime + "]").click()
    for (const { kind, component } of requests) {
      const label = runtime + " " + component
      await picker.selectOption({ label: nativeName(component) })
      const mount = gallery.locator(".rt-single[data-kind=" + kind + "]")
      await expect(mount, label).toHaveAttribute("aria-busy", "false")
      await expect(gallery.getByRole("alert"), label).toHaveCount(0)
      await expect(mount.locator("canvas, svg").first(), label).toBeVisible()
      await expect(mount.locator("tbody tr").first(), label).toBeAttached()
    }
  }
  await page.evaluate(() => sessionStorage.removeItem("handbook-runtime"))
}
