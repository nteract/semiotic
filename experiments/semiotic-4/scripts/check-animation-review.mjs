import assert from "node:assert/strict"
import { createRequire } from "node:module"
import { resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { serve } from "./serve-consumer.mjs"
import { paintedPoint } from "./network-painted-point.mjs"

const playwright = createRequire(import.meta.url)("playwright")
const supplied = process.argv[2]
const server = supplied
  ? null
  : await serve(resolve(fileURLToPath(new URL("../", import.meta.url))))
const url = supplied
  ? /^(https?:|file:)/.test(supplied)
    ? supplied
    : pathToFileURL(resolve(supplied)).href
  : server.url + "examples/animation/"
const engine = process.env.ANIMATION_BROWSER ?? "chromium"
const failures = []
const offlineRequests = []
let browser, page
try {
  browser = await playwright[engine].launch()
  page = await browser.newPage({
    viewport: { width: 1100, height: 850 },
    reducedMotion: "no-preference"
  })
  page.setDefaultTimeout(8500)
  page.on("pageerror", (error) => failures.push(error.message))
  if (url.startsWith("file:"))
    await page.route(/^https?:/, (route) => {
      offlineRequests.push(route.request().url())
      return route.abort()
    })
  const reference = new URL(url)
  reference.searchParams.set("renderer","svg")
  const response = await page.goto(reference.href)
  if (response)
    assert.ok(response.ok(), "Review returned HTTP " + response.status())
  const status = page.locator("#status")
  const packet = async (n) =>
    page.waitForFunction(
      (expected) =>
        document.getElementById("status").dataset.received ===
          String(expected) &&
        document.getElementById("status").dataset.ready === "true",
      n
    )
  const settle = async () =>
    page.waitForFunction(() => !document.getElementById("reset").disabled)
  await packet(0)
  const vessels = page.locator(
    '#plot [data-layer="marks"] circle[data-record-id]'
  )
  assert.equal(await vessels.count(), 6)
  const cue = (name, id) =>
    page.locator(
      '#plot [data-animation-cue="' +
        name +
        '"][data-animation-id="' +
        id +
        '"]'
    )
  await cue("pending", "Lark").waitFor()
  await cue("projected", "Tern").waitFor()
  assert.match(
    await page.locator("#observation-key").innerText(),
    /Awaiting confirmation · Lark.*Forecast · Tern/
  )
  const lark = page.locator('#plot circle[data-source-id="Lark"]')
  const originalX = await lark.getAttribute("cx")
  await page.locator("#step").click()
  await packet(1)
  await page.waitForFunction(
    (x) =>
      document
        .querySelector('#plot circle[data-source-id="Lark"]')
        .getAttribute("cx") !== x,
    originalX
  )
  await page.locator('#plot [data-animation-cue="direction"]').first().waitFor()
  await page.locator("#burst").click()
  await packet(5)
  await page.waitForFunction(() => !document.querySelector("#step").disabled)
  assert.equal(await vessels.count(), 6)
  await page.locator("#pause").click()
  const held = await page.locator("#plot table").innerText()
  await page.locator("#step").click()
  await packet(6)
  assert.equal(await status.getAttribute("data-displayed"), "5")
  assert.equal(await page.locator("#plot table").innerText(), held)
  await page.locator("#pause").click()
  await page.waitForFunction(() =>
    document.querySelector("#plot table").textContent.includes("Auk")
  )
  assert.equal(await status.getAttribute("data-displayed"), "6")

  const config = page.locator("#config")
  await page.locator("#highlight-mode").selectOption("attention")
  await page.waitForFunction(() =>
    document
      .getElementById("config-status")
      .textContent.includes("thresholds applied")
  )
  assert.equal(
    JSON.parse(await config.inputValue()).highlight.criticalAbove,
    12
  )
  const critical = await page
    .locator('#plot [data-animation-cue="critical"]')
    .count()
  const highlighted = await page
    .locator('#plot [data-animation-cue="highlight"]')
    .count()
  assert.ok(
    critical > 0 && critical < highlighted,
    "Some high readings must receive a second critical ring"
  )
  const candidate = {
    transition: false,
    highlight: true,
    age: { basis: "rank", minOpacity: 0.4 },
    trail: true,
    stale: { afterMs: 250 },
    changes: true,
    dataState: {
      Lark: "pending",
      Tern: "projected",
      "node:quay": "pending",
      "node:depot": "projected"
    },
    texture: { amount: 0.15, periodMs: 1200, when: "pending" },
    flow: {
      speed: 44,
      spacing: 32,
      colorBy: "source",
      colors: { Waterfront: "#167d75", Handling: "#a36035" }
    }
  }
  await config.fill(JSON.stringify(candidate))
  await page.locator("#apply").click()
  await page.waitForFunction(() =>
    document.getElementById("config-status").textContent.includes("Applied")
  )
  assert.deepEqual(JSON.parse(await config.inputValue()), candidate)
  assert.equal(await page.locator("#channel-age").isChecked(), true)
  await page.locator("#step").click()
  await packet(7)
  await page.waitForFunction(() =>
    Array.from(document.querySelectorAll("#plot [data-animation-status]")).some(
      (node) => /stale|expired/i.test(node.textContent)
    )
  )
  await config.fill('{"unknownChannel": true}')
  await page.locator("#apply").click()
  await page.waitForFunction(() => {
    const text = document.getElementById("config-status").textContent
    return text && !text.includes("Applied")
  })
  assert.equal(
    await vessels.count(),
    6,
    "Invalid JSON configuration must preserve the mounted chart"
  )
  await page.locator("#preference").selectOption("reduced")
  await page.locator("#step").click()
  await packet(8)
  await cue("projected", "Tern").waitFor()
  await cue("pending", "Lark").waitFor()

  async function hoverVessel() {
    const mark = page.locator('#plot circle[data-source-id="Lark"]')
    await mark.scrollIntoViewIfNeeded()
    const point = await mark.evaluate((node) => {
      const box = node.getBoundingClientRect()
      // The plot boundary can clip the center pixel of a mark at a domain extreme.
      for (let y = Math.ceil(box.top); y < box.bottom; y++)
        for (let x = Math.ceil(box.left); x < box.right; x++)
          if (document.elementFromPoint(x, y) === node) return { x, y }
      return null
    })
    assert.ok(point, "Expected a painted pixel on the outermost vessel")
    await page.mouse.move(point.x, point.y)

    const tip = page.locator('#plot [role="tooltip"]')
    await tip.waitFor({ state: "visible" })
    assert.match(await tip.innerText(), /Lark/)
    assert.match(await tip.innerText(), /Speed \(knots\)/)
    const bounds = await tip.boundingBox()
    assert.ok(
      bounds.x >= -1 && bounds.x + bounds.width <= page.viewportSize().width + 1
    )
    await page.mouse.move(0, 0)
    await tip.waitFor({ state: "hidden" })
  }
  await hoverVessel()
  const priorWidth = await page
    .locator('#plot svg[role="img"]')
    .getAttribute("viewBox")
  await page.setViewportSize({ width: 440, height: 800 })
  await page.waitForFunction(
    (previous) =>
      document.querySelector("#plot svg")?.getAttribute("viewBox") !== previous,
    priorWidth
  )
  await hoverVessel()
  const plot = page.locator("[data-scatter-plot]")
  await plot.focus()
  await page.keyboard.press("Home")
  await page.locator('#plot [role="tooltip"]').waitFor({ state: "visible" })
  await page.keyboard.press("Escape")
  await page.locator('#plot [role="tooltip"]').waitFor({ state: "hidden" })

  await page.locator('[data-view="routes"]').click()
  await packet(0)
  const edges = page.locator('#plot .mark[data-type="edge"]')
  assert.ok((await edges.count()) >= 3)
  await page
    .locator('#plot [data-animation-cue="flowDirection"]')
    .first()
    .waitFor()
  await page.locator("#preference").selectOption("system")
  await page
    .locator('#plot circle[data-animation-cue="particle"]')
    .first()
    .waitFor()
  const firstParticle = page
    .locator('#plot circle[data-animation-cue="particle"]')
    .first()
  const sourceColors = await page
    .locator('#plot circle[data-animation-cue="particle"]')
    .evaluateAll((nodes) =>
      [...new Set(nodes.map((node) => node.getAttribute("fill")))].sort()
    )
  assert.deepEqual(sourceColors, ["#167d75", "#a36035"])
  const before = await firstParticle.getAttribute("cx")
  await page.waitForFunction(
    (x) =>
      document
        .querySelector('#plot circle[data-animation-cue="particle"]')
        ?.getAttribute("cx") !== x,
    before
  )
  const texture = page.locator("#plot [data-animation-texture]")
  await texture.locator("rect").first().waitFor()
  assert.equal(
    await texture.locator("rect").count(),
    1,
    "Only the quay carries pending cargo"
  )
  const opacity = await texture.getAttribute("opacity")
  await page.waitForFunction(
    (value) =>
      document
        .querySelector("#plot [data-animation-texture]")
        ?.getAttribute("opacity") !== value,
    opacity
  )
  await page.emulateMedia({ reducedMotion: "reduce" })
  await cue("pending", "node:quay").waitFor()
  await cue("projected", "node:depot").waitFor()
  assert.match(
    await page.locator("#observation-key").innerText(),
    /Awaiting confirmation · Quay.*Forecast · Rail depot/
  )
  await page
    .locator('#plot [data-animation-cue="flowDirection"]')
    .first()
    .waitFor()
  assert.equal(
    await page.locator('#plot circle[data-animation-cue="particle"]').count(),
    0
  )
  await page.locator("#step").click()
  await packet(1)
  const edge = page
    .locator('#plot .mark[data-type="edge"][data-id="inbound-2"]')
    .first()
  for (const width of [920, 420]) {
    await page.setViewportSize({ width, height: 820 })
    const point = await paintedPoint(edge)
    assert.ok(point, "Expected a painted segment of the selected freight route")
    await page.mouse.move(point.x, point.y)
    const tip = page.locator("#tip")
    await tip.waitFor({ state: "visible" })
    assert.match(await tip.innerText(), /Dry dock/)
    assert.match(await tip.innerText(), /Cargo shed/)
    const box = await tip.boundingBox()
    assert.ok(box.x >= 0 && box.x + box.width <= width + 1)
    await page.keyboard.press("Escape")
    await tip.waitFor({ state: "hidden" })
  }
  await edge.focus()
  await page.locator("#tip").waitFor({ state: "visible" })
  await page.keyboard.press("Escape")
  await page.locator("#tip").waitFor({ state: "hidden" })
  const routesBeforePause = await edges.count()
  await page.locator("#pause").click()
  await page.locator("#step").click()
  await packet(2)
  assert.equal(await edges.count(), routesBeforePause)
  await page.locator("#pause").click()
  assert.equal(await edges.count(), routesBeforePause + 1)
  await page.locator("#live").click()
  await packet(3)
  await page.locator("#live").click()
  await page.locator("#reset").click()
  await settle()
  await packet(0)
  await page.locator("#channel-flow").uncheck()
  await page.waitForFunction(
    () => JSON.parse(document.querySelector("#config").value).flow === false
  )
  assert.equal(
    await page.locator('#plot [data-animation-cue="flowDirection"]').count(),
    0
  )
  assert.equal(await edges.count(), 3)
  await config.fill("false")
  await page.locator("#apply").click()
  await page.waitForFunction(
    () =>
      document.querySelector("#pause").disabled &&
      !document.querySelector("#step").disabled
  )
  assert.equal(await page.locator("#plot [data-animation-cue]").count(), 0)
  await page.locator("#step").click()
  await packet(1)
  assert.equal(await edges.count(), 4)
  assert.deepEqual(failures, [])
  assert.deepEqual(offlineRequests, [])
  console.log(
    "Verified native animation, interruption, stationary directions, pause, stale source, JSON admission and mark interaction in " +
      engine
  )
} catch (error) {
  if (page) {
    const state = await page.evaluate(() => ({
      chart: document.getElementById("plot-title")?.textContent,
      update: document.getElementById("status")?.outerHTML,
      source: document.querySelector("[data-animation-status]")?.textContent,
      config: document.getElementById("config-status")?.textContent,
      cues: [
        ...new Set(
          Array.from(
            document.querySelectorAll("[data-animation-cue]"),
            (el) => el.dataset.animationCue
          )
        )
      ]
    }))
    console.error("Animation review state", state, failures)
  }
  throw error
} finally {
  await browser?.close()
  await server?.close()
}
