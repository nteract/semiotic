import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { fileURLToPath, pathToFileURL } from "node:url"
import { resolve } from "node:path"
import { paintedPoint } from "./network-painted-point.mjs"
import { serve } from "./serve-consumer.mjs"

const playwright = createRequire(import.meta.url)("playwright")
const supplied = process.argv[2]
const server = supplied
  ? undefined
  : await serve(resolve(fileURLToPath(new URL("../", import.meta.url))))
const url = supplied
  ? /^(file|https?):/.test(supplied)
    ? supplied
    : pathToFileURL(resolve(supplied)).href
  : server.url + "examples/stream-updates/"
const engine = process.env.STREAM_BROWSER ?? "chromium"
const errors = [],
  offlineRequests = []
let browser
try {
  browser = await playwright[engine].launch()
  const page = await browser.newPage({ viewport: { width: 960, height: 875 } })
  page.on("pageerror", (error) => errors.push(error.message))
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text())
  })
  if (url.startsWith("file:"))
    await page.route(/^https?:/, (route) => {
      offlineRequests.push(route.request().url())
      return route.abort()
    })
  await page.goto(url)
  const status = page.locator("#status")
  async function ready(expected) {
    await page.waitForFunction(
      (calls) => {
        const result = document.querySelector("#status").dataset.match
        return (
          result === "false" ||
          (result === "true" &&
            !document.querySelector("#reset").disabled &&
            document.querySelector("#calls").textContent === String(calls))
        )
      },
      expected,
      { timeout: 20000 }
    )
    assert.equal(
      await status.getAttribute("data-match"),
      "true",
      await status.textContent()
    )
  }
  const isCount = (family) => ["heatmap", "histogram"].includes(family)
  const coord = async (family) => {
    if (family === "scatter") {
      const canvas = page.locator("#plot canvas")
      await canvas.scrollIntoViewIfNeeded()
      return canvas.evaluate((c) => {
        const scene = JSON.parse(document.getElementById("output").textContent)
        const [id, x, y] = scene.marks.find(([id]) => id === 5)
        const { plotRect, viewport } = scene.presentation
        const xx = (plotRect.x + x) / viewport.width,
          yy = (plotRect.y + y) / viewport.height
        const pixel = c
          .getContext("2d")
          .getImageData(
            Math.floor(xx * c.width),
            Math.floor(yy * c.height),
            1,
            1
          ).data
        const color = scene.presentation.legend.fill
        if (
          pixel[3] !== 255 ||
          [0, 1, 2].some(
            (i) => pixel[i] !== parseInt(color.slice(1 + 2 * i, 3 + 2 * i), 16)
          )
        )
          throw Error("Canvas mark was not painted at its projected center")
        const box = c.getBoundingClientRect()
        return {
          x: box.x + xx * box.width,
          y: box.y + yy * box.height,
          text: String(id)
        }
      })
    }
    if (family === "network") {
      const point = await paintedPoint(
        page.locator(".mark[data-type=edge]").last()
      )
      assert.ok(point, "A painted dependency must remain reachable")
      return { ...point, text: "Link · " }
    }
    const el = isCount(family)
      ? page.locator('.mark[data-count]:not([data-count="0"]) rect').first()
      : family === "physics"
        ? page.locator(".body-mark .dot").last()
        : page.locator("[data-source-id=S5]")
    await el.scrollIntoViewIfNeeded()
    const b = await el.boundingBox()
    return {
      x: b.x + b.width / 2,
      y: b.y + b.height / 2,
      text: isCount(family)
        ? "shipment"
        : family === "physics"
          ? "center"
          : "S5"
    }
  }
  async function hover(family) {
    const p = await coord(family)
    await page.mouse.move(p.x, p.y)
    const tip = page.locator("[role=tooltip]:visible")
    await tip.waitFor({ timeout: 3000 })
    assert.ok((await tip.textContent()).includes(p.text))
    const b = await tip.boundingBox(),
      { width, height } = page.viewportSize()
    assert.ok(
      b.x >= -1 &&
        b.y >= -1 &&
        b.x + b.width <= width + 1 &&
        b.y + b.height <= height + 1,
      "tooltip fits viewport"
    )
    assert.ok(
      b.x <= p.x + 56 &&
        b.x + b.width >= p.x - 56 &&
        b.y <= p.y + 56 &&
        b.y + b.height >= p.y - 56,
      "tooltip is near its mark"
    )
    await page.mouse.move(1, 1)
    await tip.waitFor({ state: "hidden", timeout: 2000 })
  }
  for (const family of [
    "scatter",
    "line",
    "bar",
    "histogram",
    "heatmap",
    "network",
    "physics"
  ]) {
    await page.setViewportSize({ width: 960, height: 875 })
    if (family === "line") {
      const reference = new URL(url)
      reference.searchParams.set("renderer","svg")
      await page.goto(reference.href)
    }
    if (family !== "scatter") await page.selectOption("#family", family)
    await ready(0)
    assert.equal(await page.textContent("#count"), "4")
    const firstCell = isCount(family)
      ? await page.locator(".mark[data-key]").first().elementHandle()
      : null
    await page.click("#next")
    await ready(1)
    await page.click("#batch")
    await ready(2)
    assert.equal(
      await page.textContent("#count"),
      family === "scatter" || isCount(family) ? "8" : "9"
    )
    assert.ok(
      parseInt(await page.textContent("#sent")) <
        parseInt(await page.textContent("#full"))
    )
    if (family === "scatter")
      assert.match(
        await page.textContent("#reply"),
        /scene patch with 4 literal rows and new axis geometry/
      )
    if (family === "line")
      assert.equal(
        await page
          .locator("#plot tbody tr")
          .filter({ hasText: "Omitted (missing y)" })
          .count(),
        1
      )
    if (family === "network")
      assert.equal(await page.locator(".mark[data-type=node]").count(), 11)
    if (isCount(family)) {
      assert.equal(
        await firstCell.evaluate(
          (el) => el === document.querySelector(".mark[data-key]")
        ),
        true,
        "Bin mark identity survives pushes"
      )
      assert.equal(
        await page.locator(".mark[data-key]").count(),
        family === "heatmap" ? 16 : 4
      )
      const scene = JSON.parse(await page.textContent("#output"))
      assert.equal(scene.retained, scene.counted + scene.omitted)
      assert.ok(scene.omitted > 0)
      assert.match(
        await page.textContent("#reply"),
        /B patch for \d+ changed bins/
      )
    }
    if (family === "physics")
      assert.ok((await page.locator(".body-mark").count()) >= 9)
    await hover(family)
    await page.setViewportSize({ width: 455, height: 740 })
    await hover(family)
    if (family === "scatter") {
      await page.locator("[data-scatter-plot]").focus()
      await page.keyboard.press("Home")
    } else {
      const mark =
        family === "network"
          ? page.locator(".mark[data-type=node]").first()
          : isCount(family)
            ? page.locator(".mark[data-key]").first()
            : family === "physics"
              ? page.locator(".body-mark").first()
              : page.locator("[data-source-id=S1]")
      await mark.focus()
    }
    const tip = page.locator("[role=tooltip]:visible")
    await tip.waitFor({ timeout: 2000 })
    assert.ok((await tip.textContent()).length >= 4)
    await page.keyboard.press("Escape")
    await tip.waitFor({ state: "hidden", timeout: 2000 })
    await page.click("#reset")
    await ready(0)
  }
  for (const profile of ["Waterfall", "Swarm"]) {
    await page.getByRole("link", { name: profile, exact: true }).click()
    assert.equal(new URL(page.url()).hash, "#" + profile.toLowerCase())
    await page.locator("#" + profile.toLowerCase() + " canvas").waitFor()
    await page.goBack()
    await ready(0)
  }
  assert.deepEqual(errors, [])
  assert.deepEqual(offlineRequests, [])
  console.log(
    "Seven streaming examples passed static parity, batch updates, real mark hover at two widths and keyboard inspection in " +
      engine
  )
} finally {
  await browser?.close()
  await server?.close()
}
