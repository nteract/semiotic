import assert from "node:assert/strict"
import { resolve } from "node:path"
import { readFile } from "node:fs/promises"
import { pathToFileURL } from "node:url"
import { createRequire } from "node:module"

const [tool, file] = process.argv.slice(2)
const cases = {
  "axis-labels": [{ root: "#chart", mark: "[data-mark]", tip: "#tip" }],
  "network-author": ["node", "edge"].map((kind) => ({
    root: "#plot > svg",
    mark: '.mark[data-type="' + kind + '"]',
    tip: "#tip"
  })),
  animation: [
    {
      root: "#plot [data-review-canvas], #plot svg[role=group]",
      mark: ".mark[data-type=edge]",
      tip: "#tip",
      button: '[data-view="routes"]'
    }
  ],
  "time-charts": ["waterfall", "swarm"].map((kind) => ({
    root: "#" + kind + " svg",
    mark: "[data-id]",
    tip: "#" + kind + " [role=tooltip]",
    button: "#push"
  })),
  "stream-updates": ["network", "physics", "histogram", "heatmap"].map((value) => ({
    root: "#plot > svg",
    mark:
      value === "physics"
        ? ".body-mark"
        : value === "network"
          ? ".mark[data-type=edge]"
          : ".mark[data-count]",
    tip: "#layout-tip",
    select: "#family",
    value,
    button: "#next"
  }))
}
assert.ok(cases[tool] && file, "Pass a review tool and its packed HTML file")
const engine = process.env.REVIEW_BROWSER ?? "chromium"
const browser = await createRequire(import.meta.url)("playwright")[engine].launch()
try {
  const context = await browser.newContext({
    offline: true,
    viewport: { width: 1100, height: 900 },
    reducedMotion: "reduce"
  })
  const live = await context.newPage(),
    ref = await context.newPage(),
    errors = []
  for (const p of [live, ref]) p.on("pageerror", (e) => errors.push(e.message))
  const base = pathToFileURL(resolve(file)),
    reference = new URL(base)
  reference.searchParams.set("renderer", "svg")
  for (const scenario of cases[tool]) {
    await Promise.all([live.goto(base.href), ref.goto(reference.href)])
    for (const p of [live, ref]) {
      if (scenario.select) await p.locator(scenario.select).selectOption(scenario.value)
      if (scenario.button) await p.locator(scenario.button).click()
      if (tool === "stream-updates")
        await p.waitForFunction(
          () =>
            document.querySelector("#calls").textContent === "1" &&
            !document.querySelector("#next").disabled
        )
    }
    const plot = live.locator(scenario.root).first(),
      other = ref.locator(scenario.root).first()
    const canvas = plot.locator("canvas")
    await canvas.waitFor()
    assert.equal(await plot.locator(scenario.mark).count(), 0, "No per-mark DOM in the live view")
    assert.equal(await other.locator("canvas").count(), 0, "Reference keeps its own SVG geometry")
    await other.locator(scenario.mark).first().waitFor({ state: "attached" })
    const downloads = ref.locator("details").filter({ has: ref.getByText("Save SVG", { exact: true }) })
    await downloads.locator("summary").click()
    const [file] = await Promise.all([
      ref.waitForEvent("download"),
      downloads.getByRole("button").first().click()
    ])
    const saved = await readFile(await file.path(), "utf8")
    assert.match(saved, /<svg\b/)
    assert.doesNotMatch(saved, /<canvas\b/)
    await downloads.locator("summary").click()
    for (const width of [1100, 650]) {
      await Promise.all([
        live.setViewportSize({ width, height: 900 }),
        ref.setViewportSize({ width, height: 900 })
      ])
      await other.scrollIntoViewIfNeeded()
      await canvas.scrollIntoViewIfNeeded()
      const target = await other.evaluate((root, selector) => {
        const view = root.viewBox.baseVal,
          inverse = root.getScreenCTM().inverse()
        const candidates = [...root.querySelectorAll(selector)]
        let fallback
        for (const mark of candidates) {
          const shape = mark.matches("rect,circle,path") ? mark : mark.querySelector("circle,rect,path")
          if (!shape) continue
          const b = shape.getBoundingClientRect(),
            points = [[b.left + b.width / 2, b.top + b.height / 2]]
          if (shape.getTotalLength)
            for (const f of [0.5, 0.35, 0.65, 0.25, 0.75]) {
              const p = shape
                .getPointAtLength(shape.getTotalLength() * f)
                .matrixTransform(shape.getScreenCTM())
              points.push([p.x, p.y])
            }
          const matrix = shape.getScreenCTM().inverse()
          const style = getComputedStyle(shape)
          const hits = (x, y) => {
            if (document.elementFromPoint(x, y)?.closest(selector) !== mark) return false
            const local = new DOMPoint(x, y).matrixTransform(matrix)
            return (
              (style.fill !== "none" && shape.isPointInFill(local)) ||
              (style.stroke !== "none" && shape.isPointInStroke(local))
            )
          }
          for (const [cx, cy] of points) {
            const x = Math.round(cx),
              y = Math.round(cy)
            if (!hits(x, y)) continue
            const point = new DOMPoint(x, y).matrixTransform(inverse)
            const hit = {
              x,
              y,
              fx: (point.x - view.x) / view.width,
              fy: (point.y - view.y) / view.height
            }
            if (hits(x - 1, y) && hits(x + 1, y) && hits(x, y - 1) && hits(x, y + 1)) return hit
            fallback ??= hit
          }
        }
        return fallback
      }, scenario.mark)
      assert.ok(target, tool + " reference has reachable " + scenario.mark)
      await ref.mouse.move(target.x, target.y)
      const tip = live.locator(scenario.tip),
        referenceTip = ref.locator(scenario.tip)
      await referenceTip.waitFor()
      const expected = await referenceTip.innerText()
      assert.ok(expected)
      const hit = await canvas.evaluate((c, p) => {
        const b = c.getBoundingClientRect()
        return {
          x: b.left + p.fx * b.width,
          y: b.top + p.fy * b.height,
          ink: c
            .getContext("2d")
            .getImageData(Math.floor(p.fx * c.width), Math.floor(p.fy * c.height), 1, 1).data[3]
        }
      }, target)
      assert.ok(hit.ink, tool + " paints the source geometry")
      await live.mouse.move(hit.x, hit.y)
      await tip.waitFor({ timeout: 3000 }).catch(async (error) => {
        const surface = await live.evaluate(
          ({ x, y }) => document.elementFromPoint(x, y)?.outerHTML.slice(0, 80),
          hit
        )
        throw new Error(
          [tool, scenario.value ?? scenario.mark, width, expected, surface, JSON.stringify(hit)].join(
            " / "
          ),
          { cause: error }
        )
      })
      assert.equal(await tip.innerText(), expected, tool + " reads the same source")
      const b = await tip.boundingBox()
      assert.ok(
        Math.hypot(
          Math.max(0, b.x - hit.x, hit.x - b.x - b.width),
          Math.max(0, b.y - hit.y, hit.y - b.y - b.height)
        ) < 60
      )
      async function checkViewportReading(page, tooltip) {
        const reading = await tooltip.innerText()
        await page.setViewportSize({ width, height: 910 })
        await page.evaluate(
          () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
        )
        assert.ok(
          await tooltip.isVisible(),
          [
            tool,
            scenario.value,
            width,
            page.url().split("?")[1],
            reading,
            "keyboard reading after resize"
          ].join(" / ")
        )
        assert.equal(await tooltip.innerText(), reading)
        const scroll = await tooltip.evaluate((tip) => {
          const y = window.scrollY
          const top = tip.getBoundingClientRect().top
          window.scrollBy(0, y >= 32 ? -32 : 32)
          return { top, distance: window.scrollY - y }
        })
        assert.ok(Math.abs(scroll.distance) >= 1, "The page scrolls underneath the reading")
        await page.waitForFunction(
          ({ selector, top, distance }) => {
            const tip = document.querySelector(selector)
            const expected = Math.max(2, Math.min(top - distance, innerHeight - tip.offsetHeight - 2))
            return !tip.hidden && Math.abs(tip.getBoundingClientRect().top - expected) <= 2
          },
          { selector: scenario.tip, ...scroll },
          { timeout: 3000 }
        )
        assert.equal(await tooltip.innerText(), reading)
      }
      if (tool === "stream-updates") {
        await live.bringToFront()
        await plot.focus()
        await plot.press("Home")
        await live.mouse.down()
        await live.mouse.up()
        assert.equal(await tip.innerText(), expected)
        await live.mouse.move(0, 0)
        await tip.waitFor({ state: "hidden", timeout: 3000 })

        await ref.bringToFront()
        await ref.mouse.move(0, 0)
        await ref.locator("#next").focus()
        await other.locator(scenario.mark).first().focus()
        await referenceTip.waitFor({ timeout: 3000 })
        await checkViewportReading(ref, referenceTip)
      }
      await live.bringToFront()
      await live.mouse.move(0, 0)
      await plot.focus()
      await plot.press("Home")
      await tip.waitFor()
      const first = await tip.innerText()
      if (tool === "stream-updates") await checkViewportReading(live, tip)
      await plot.press("ArrowRight")
      assert.notEqual(await tip.innerText(), first)
      await plot.press("Escape")
      await tip.waitFor({ state: "hidden" })
    }
  }
  if (tool === "network-author") {
    await live.locator("#chart").selectOption("circular")
    const row = live.locator("#routes tbody tr").first()
    const route = await row.getAttribute("data-id")
    await row.getByRole("button").click()
    const plot = live.locator("#plot [data-review-canvas]")
    assert.ok(await plot.evaluate((root) => root === document.activeElement))
    assert.ok((await live.locator("#tip").innerText()).includes(route))
    await plot.press("Escape")
    assert.equal(await row.getAttribute("data-selected"), "false")
  }
  if (tool === "animation") {
    const plot = live.locator("#plot [data-review-canvas]")
    await plot.focus()
    await plot.press("Home")
    const id = (await live.locator("#tip").innerText()).split("\n")[0]
    await live.locator("#step").evaluate((button) => button.click())
    await live.waitForFunction(() => document.querySelector("#status").dataset.displayed === "1")
    assert.ok(await plot.evaluate((root) => root === document.activeElement))
    assert.ok((await live.locator("#tip").innerText()).startsWith(id))
  }
  assert.deepEqual(errors, [])
  console.log(
    engine +
      " verified " +
      tool +
      " Canvas paint, pointer identity, keyboard reading and resize against its SVG reference"
  )
} finally {
  await browser.close()
}
