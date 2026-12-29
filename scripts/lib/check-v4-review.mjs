import assert from "node:assert/strict"
import { text } from "node:stream/consumers"
import { expect } from "@playwright/test"
import { reviewSamples } from "../../experiments/semiotic-4/scripts/review-chart-requests.mjs"
import { hoverCanvasReading } from "../../experiments/semiotic-4/scripts/canvas-mark-check.mjs"

export async function verifyReview(page) {
  const original = page.viewportSize()
  await page.goto("/v4/reference/adapters?sample=arc&runtime=javascript")
  const gallery = page.getByRole("region", { name: "Adapter gallery" })
  const select = gallery.getByRole("combobox", { name: "Chart sample" })
  const button = name => gallery.getByRole("button", { name, exact: true })
  const surface = gallery.locator(".rt-single")
  const canvas = surface.locator("canvas").first()
  const tip = gallery.getByRole("tooltip")
  const tab = name => gallery.locator("[data-runtime=" + name + "]")
  const notes = gallery.locator(".rt-notes")
  async function choose(id) {
    await select.selectOption(id)
    await expect(gallery).toHaveAttribute("data-sample", id)
  }
  async function mounted(runtime) {
    await expect(surface).toHaveAttribute("data-target", runtime)
    await expect(surface).toHaveAttribute("aria-busy", "false")
    await expect(gallery.getByRole("alert")).toHaveCount(0)
    await expect(canvas).toBeVisible()
    await expect(surface.locator("tbody tr").first()).toBeAttached()
  }
  async function dismiss() {
    await page.keyboard.press("Escape")
    await expect(tip).toHaveCount(0)
    await page.mouse.move(0, 0)
  }
  // Recover the middle of the drawn Press → Bind arc from the quadratic
  // in the independently built Rust image. Check it again after camera moves.
  await mounted("javascript")
  await tab("rust").click()
  const anchor = await gallery.locator("img.rt-svg").evaluate(img => {
    const svg = new DOMParser().parseFromString(decodeURIComponent(img.src.split(",")[1]), "image/svg+xml")
    const path = svg.querySelector('[data-edge-id="sheets"]').getAttribute("d")
    const [x, y, cx, cy, u, v] = path.slice(1).split(/[ Q,]+/).map(Number)
    return [(x + 2*cx + u)/4, (y + 2*cy + v)/4]
  })
  await tab("javascript").click()
  await mounted("javascript")
  async function edge(zoomed) {
    await canvas.scrollIntoViewIfNeeded()
    const bounds = await canvas.boundingBox()
    const x = bounds.x + (zoomed ? 2 * anchor[0] - 300 - 48 : anchor[0]) * bounds.width / 600
    const y = bounds.y + (zoomed ? 2 * anchor[1] - 200 : anchor[1]) * bounds.height / 400
    await page.mouse.move(x, y)
    await expect(tip).toHaveText(/Press → Bind.*8/)
    const box = await tip.boundingBox()
    assert.ok(Math.hypot(Math.max(0, box.x - x, x - box.x - box.width),
      Math.max(0, box.y - y, y - box.y - box.height)) < 32, "Tooltip faces the curved link")
    await dismiss()
  }
  await edge(false)
  const plot = canvas.locator('xpath=ancestor::*[@tabindex="0"][1]')
  await plot.focus()
  await page.keyboard.press("+")
  await page.keyboard.press("Alt+ArrowRight")
  await edge(true)
  await page.setViewportSize({ width: 390, height: 850 })
  await edge(true)
  assert.ok(await page.evaluate(() => document.body.scrollWidth <= innerWidth + 1))
  await page.setViewportSize(original)
  await notes.locator("summary").click()
  await notes.locator("textarea").fill("First reading")
  await button("Show update").click()
  await expect(surface.locator("tbody")).toContainText("Bind → Depot")
  await expect(notes.locator("textarea")).toBeVisible()
  await expect(notes.locator("textarea")).toHaveValue("")
  await notes.locator("textarea").fill("Second reading")
  await tab("python").click()
  await expect(gallery.locator(".rt-readings tbody")).toContainText("booksBindDepot6")
  await page.reload()
  await notes.locator("summary").click()
  const [download] = await Promise.all([page.waitForEvent("download"), notes.getByRole("link").click()])
  const responses = await text(await download.createReadStream())
  assert.match(responses, /Arc diagram · JavaScript · Original\s+First reading/)
  assert.match(responses, /Arc diagram · JavaScript · Updated\s+Second reading/)
  page.once("dialog", dialog => dialog.accept())
  await button("Clear all notes").click()
  await expect(notes.getByRole("link")).toHaveCount(0)
  await tab("javascript").click()
  await mounted("javascript")
  await button("Restore original").click()
  await expect(surface.locator("tbody")).toContainText("Bind → Shop")

  // Aim for an actual reading, including ties, a zero, a stationary
  // session, a flat interval and a measured loss.
  const targets = {
    force: /Press.*4 links/, radial: /Press.*4 links/,
    sessions: /Thu.*open 19.*close 23/, intervals: /Wed.*low 4.*high 4/, priorities: /Ship.*5, 5.*Plan/,
    ridges: /Noon.*density.*12 to 20/, boxes: /Early.*median.*6/,
    forecast: /Orders.*Jul.*58.*projected/, capacity: /North.*Starting.*23.*pending/, allocation: /Invoices.*32.*pending/,
    shares: /North.*Bike.*8/, survey: /Hours.*Disagree.*4/,
    value: /Orders shipped.*870.*87%/, calendar: /2026-02-17.*0$/,
    pile: /parcel.*Shipping.*4/, swarm: /North.*sample n1.*35/, galton: /lot-a.*38/,
    gauntlet: /risk, remains.*Transit.*67/, events: /pulse-a.*12/, custom: /Bag 1.*Lobby.*2/, crucible: /bronze.*Product.*1/
  }
  assert.deepEqual(["arc", ...Object.keys(targets)].sort(), reviewSamples.map(s => s.id).sort())
  for (const [id, match] of Object.entries(targets)) {
    await choose(id)
    await mounted("javascript")
    for (const width of [original.width, 390]) {
      await page.setViewportSize({ width, height: original.height })
      await hoverCanvasReading(surface, match)
      await dismiss()
    }
    await page.setViewportSize(original)
  }

  // Moving the reporting date changes the rule and the values. All ten
  // environments must report the new boundary in words as well as ink.
  await choose("forecast")
  for (const runtime of ["javascript", "react", "vue", "angular", "svelte", "elements", "python", "rust", "node", "mcp"]) {
    await tab(runtime).click()
    await expect(tab(runtime)).toHaveAttribute("aria-pressed", "true")
    const native = ["python", "rust", "node", "mcp"].includes(runtime)
    if (!native) await mounted(runtime)
    const table = native ? gallery.locator(".rt-readings") : surface
    const row = month => table.locator("tbody tr").filter({ hasText: "Orders · " + month })
    await expect(row("Jul")).toContainText("projected")
    await button("Show update").click()
    await expect(row("Jul")).toContainText("settled")
    await expect(row("Aug")).toContainText("pending")
    await expect(row("Sep")).toContainText("projected")
    if (native) {
      const states = await gallery.locator("img.rt-svg").evaluate(img => {
        const svg = new DOMParser().parseFromString(decodeURIComponent(img.src.split(",")[1]), "image/svg+xml")
        return [...svg.querySelectorAll("[data-state]")].filter(mark => mark.getAttribute("fill")?.startsWith("url(#"))
          .map(mark => mark.getAttribute("data-state"))
      })
      assert.deepEqual(states, ["pending", "projected"], runtime)
    }
    await button("Restore original").click()
    await expect(row("Jul")).toContainText("projected")
  }
  // Rasterize the exported SVG. The shape may exist inside a definition
  // even when the browser cannot resolve its mask or its color token.
  await choose("capacity")
  await expect(tab("mcp")).toHaveAttribute("aria-pressed", "true")
  const chevrons = await gallery.locator("img.rt-svg").evaluate(async img => {
    await img.decode()
    const canvas = document.createElement("canvas")
    canvas.width = img.naturalWidth
    canvas.height = img.naturalHeight
    const ctx = canvas.getContext("2d")
    ctx.drawImage(img, 0, 0)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    let count = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (Math.abs(pixels[i] - 153) < 10 && Math.abs(pixels[i+1] - 81) < 10 &&
        Math.abs(pixels[i+2] - 35) < 10 && pixels[i+3] > 200) count++
    }
    return count
  })
  assert.ok(chevrons > 100, "The native preview paints the custom copper cells")
  await tab("javascript").click()
  await mounted("javascript")
  await choose("gauntlet")
  await mounted("javascript")
  await button("Before review").click()
  await expect(surface).toContainText("59")
  await button("Apply review gate").click()
  await expect(surface).toContainText("67")
  await choose("crucible")
  await mounted("javascript")
  await button("Start over").click()
  for (const stage of ["Charge", "Mix", "Combine", "Pour"]) {
    await button("Step").click()
    await expect(gallery.getByRole("group", { name: "Batch phases" })).toContainText(stage)
  }
  await hoverCanvasReading(surface, targets.crucible)
  await dismiss()
  await choose("galton")
  await mounted("javascript")
  await button("Simulate peg turns").click()
  await expect(gallery).toContainText("32 of 32")
  await button("Start over").click()
  await button("Step").click()
  await expect(gallery).toContainText(/1 of 32.*[LR]( [LR]){5} · [0-6] right turns/)
  await button("Measured yields").click()
  await expect(gallery).toContainText("Each value fixes its bin")

  // Check the changes between the endpoints while motion is enabled.
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await choose("events")
  await mounted("javascript")
  const arrivals = gallery.getByRole("group", { name: "Arrival order" })
  await button("Start over").click()
  await expect(arrivals).toContainText("0 of 7")
  for (let i = 0; i < 4; i++) await button("Step").click()
  await expect(arrivals).toContainText("pulse-d · event time 9 · window [0, 10) · watermark 10 · Late")
  await expect(surface.locator("tbody")).toContainText("pulse-d, late")
  await expect(surface.locator("tbody")).not.toContainText("pulse-e")
  await button("Step").click()
  await button("Step").click()
  await expect(arrivals).toContainText("window [10, 20) · watermark 19 · On time")
  await button("Show all").click()
  await expect(arrivals).toContainText("watermark 20 · Late")
  await button("Replay arrivals").click()
  await expect(arrivals).toContainText("1 of 7")
  await button("Pause").click()
  await button("Show all").click()
  await expect(arrivals).toContainText("7 of 7")
  await button("Replay arrivals").click()
  await choose("custom")
  await mounted("javascript")
  await expect(arrivals).toContainText("Bag 7 · Mobile · 1")
  await expect(gallery.locator(".rt-recipe")).toContainText("request.mark = bookBag")
  await expect(surface).toContainText("North")
  await arrivals.getByRole("slider").press("Home")
  await button("Step").click()
  await expect(arrivals).toContainText("Bag 1 · Lobby · 2")
  await button("Show all").click()
  for (const id of ["arc", "force", "sessions", "intervals", "value", "/charts/area-chart", "/charts/grouped-bar-chart", "/charts/gauge-chart",
    "/charts/histogram", "/charts/heatmap", "/charts/waterfall-chart"]) {
    await choose(id)
    await mounted("javascript")
    const originalCanvas = await canvas.elementHandle()
    const originalInk = await canvas.evaluate(c => c.toDataURL())
    await button("Show update").click()
    await expect(button("Restore original")).toBeVisible()
    await expect(surface).toHaveAttribute("aria-busy", "true")
    const moving = await canvas.evaluate(async c => {
      const frames = new Set()
      const host = c.closest(".rt-single")
      while (host.getAttribute("aria-busy") === "true" && frames.size < 3) {
        frames.add(c.toDataURL())
        await new Promise(requestAnimationFrame)
      }
      return frames.size
    })
    assert.ok(moving >= 2, id + " has an intermediate drawing")
    assert.equal(await canvas.evaluate((c, old) => c === old, originalCanvas), true, id)
    await originalCanvas.dispose()
    await mounted("javascript")
    assert.notEqual(await canvas.evaluate(c => c.toDataURL()), originalInk, id + " reaches a different endpoint")
  }
  await page.emulateMedia({ reducedMotion: "reduce" })
  await choose("shares")
  await tab("elements").click()
  await mounted("elements")
  const data = surface.locator("details > summary").first()
  await expect(data).toBeVisible()
  await data.click()
  await expect(surface.locator("tbody tr").first()).toBeVisible()
  await data.click()
  const bike = surface.getByRole("button", { name: "Bike" })
  await bike.click()
  await page.mouse.move(0, 0)
  await expect(bike).toHaveAttribute("aria-pressed", "true")
  await bike.press("Escape")
  await expect(bike).toHaveAttribute("aria-pressed", "false")
  for (const [chart, label] of [["tree-diagram", /Library/], ["orbit-diagram", /Library/],
    ["circle-pack", /Mars/], ["treemap", /Space/]]) {
    await choose("/charts/" + chart)
    await mounted("elements")
    const before = await canvas.evaluate(c => c.toDataURL())
    await button("Show update").click()
    await expect(button("Restore original")).toBeVisible()
    await mounted("elements")
    assert.notEqual(await canvas.evaluate(c => c.toDataURL()), before, chart + " changed its drawing")
    await hoverCanvasReading(surface, label)
    await dismiss()
  }
  await choose("/charts/chord-diagram")
  await mounted("elements")
  for (const width of [original.width, 390]) {
    await page.setViewportSize({ width, height: original.height })
    await canvas.scrollIntoViewIfNeeded()
    const box = await canvas.boundingBox()
    // Pick ink within the ring so this can never pass by hovering a node.
    const [u, v] = await canvas.evaluate(c => {
      const { width: w, height: h } = c
      const data = c.getContext("2d").getImageData(0, 0, w, h).data
      for (let y = Math.round(h * .29); y < h * .7; y += 4)
        for (let x = Math.round(w * .36); x < w * .64; x += 4)
          if (data[4 * (y * w + x) + 3] > 80) return [x / w, y / h]
      throw Error("No chord ribbon ink")
    })
    const x = box.x + u * box.width, y = box.y + v * box.height
    const before = await canvas.evaluate(c => c.toDataURL())
    await page.mouse.move(x, y)
    await expect(tip).toHaveText(/→.*[0-9]+.*\/.*→.*[0-9]+/)
    const bounds = await tip.boundingBox()
    assert.ok(Math.hypot(Math.max(0, bounds.x - x, x - bounds.x - bounds.width),
      Math.max(0, bounds.y - y, y - bounds.y - bounds.height)) < 36)
    assert.notEqual(await canvas.evaluate(c => c.toDataURL()), before)
    await dismiss()
  }
  await page.setViewportSize(original)
  await choose("/charts/sankey-diagram")
  await mounted("elements")
  async function returnLink(u, v, reading) {
    await canvas.scrollIntoViewIfNeeded()
    const box = await canvas.boundingBox()
    const x = box.x + box.width * u, y = box.y + box.height * v
    await page.mouse.move(x, y)
    await expect(tip).toHaveText(reading)
    const bounds = await tip.boundingBox()
    assert.ok(Math.hypot(Math.max(0, bounds.x - x, x - bounds.x - bounds.width),
      Math.max(0, bounds.y - y, y - bounds.y - bounds.height)) < 36)
    await dismiss()
    await expect(surface.locator("tbody tr")).toHaveCount(9)
  }
  await returnLink(.348, .41, /Review → Press.*return.*8/)
  await button("Show update").click()
  await expect(button("Restore original")).toBeVisible()
  await mounted("elements")
  // The two fading ends of the vertical overflow share a single reading.
  for (const width of [original.width, 390]) {
    await page.setViewportSize({ width, height: original.height })
    for (const v of [.916, .084]) await returnLink(.591, v, /Ship → Intake.*overflow.*4/)
  }
  await page.setViewportSize(original)
  await choose("/charts/funnel-chart")
  await mounted("elements")
  await button("Show vertical").click()
  await mounted("elements")
  await expect(button("Show horizontal")).toBeVisible()
  const reference = new Map()
  for (const runtime of ["javascript", "react", "vue", "angular", "svelte", "elements"]) {
    // Exercise direct entry into each environment. A single synthetic run
    // otherwise exceeds WebKit's replaceState rate limit.
    await page.goto("/v4/reference/adapters?sample=arc&runtime=" + runtime)
    await mounted(runtime)
    for (const { id, source, updated, prepare } of reviewSamples) {
      await choose(id)
      await expect(gallery.locator("[data-runtime]")).toHaveCount(source ? 10 : 6)
      if (prepare) await expect(gallery.locator(".rt-recipe")).toContainText(prepare + "(input)")
      for (const edition of updated ? ["original", "updated"] : ["original"]) {
        if (edition === "updated") {
          await button("Show update").click()
          await expect(button("Restore original")).toBeVisible()
        }
        await mounted(runtime)
        const rows = await surface.locator("tbody tr").allTextContents()
        const key = id + " " + edition
        if (runtime === "javascript") reference.set(key, rows)
        else assert.deepEqual(rows, reference.get(key), runtime + " " + key)
      }
    }
  }
  for (const { id, source, updated } of reviewSamples.filter(item => item.source)) {
    await page.goto("/v4/reference/adapters?sample=" + id + "&runtime=python")
    await expect(gallery).toHaveAttribute("data-sample", id)
    for (const edition of updated ? ["original", "updated"] : ["original"]) {
      if (edition === "updated") {
        await button("Show update").click()
        await expect(button("Restore original")).toBeVisible()
      }
      for (const runtime of ["python", "rust", "node", "mcp"]) {
        await tab(runtime).click()
        await expect(tab(runtime)).toHaveAttribute("aria-pressed", "true")
        const image = gallery.locator("img.rt-svg")
        await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBeGreaterThan(0)
        await expect(gallery.locator(".rt-readings tbody tr").first()).toBeAttached()
        const request = JSON.parse(await gallery.locator(".rt-recipe pre").last().textContent())
        assert.deepEqual(runtime === "mcp" ? request.nativeSource : request, edition === "updated" ? updated.source : source)
      }
    }
  }
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await page.evaluate(() => sessionStorage.removeItem("handbook-runtime"))
}
