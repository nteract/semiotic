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
  await notes.locator("summary").click()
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
  // session, a flat interval and the second link at a crossing.
  const targets = {
    force: /Press.*3 links/, radial: /Press.*3 links/,
    sessions: /Thu.*open 19.*close 23/, intervals: /Wed.*low 4.*high 4/, priorities: /Ship.*5, 5.*Plan/,
    ridges: /Noon.*density.*12 to 20/, boxes: /Early.*median.*6/,
    shares: /North.*Bike.*8/, survey: /Hours.*Disagree.*4/,
    value: /Orders shipped.*870.*87%/, calendar: /2026-02-17.*0$/,
    pile: /parcel.*Shipping.*4/, swarm: /North.*sample n1.*35/, galton: /lot-a.*38/,
    events: /pulse-a.*12/, packet: /top → bottom.*5/, process: /batch-a.*Review.*4/,
    chain: /Brief.*done → Build.*ready/, gauntlet: /risk, remains.*Transit.*67/,
    crucible: /copper → bronze.*9/, circuit: /Input, queue 0 → Review, queue 16/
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
  await page.evaluate(() => sessionStorage.removeItem("handbook-runtime"))
}
