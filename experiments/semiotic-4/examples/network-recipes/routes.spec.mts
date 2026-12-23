import { expect, test, type Locator } from "@playwright/test"

// Keep the route and the expected layout together. If a page stops routing
// through the V4 frame, the presence of some other V3 canvas cannot pass it.
const routes: Record<string, string[]> = {
  "blog/an-interoperability-layer": ["mermaidDagLayout"],
  "blog/making-better-custom-charts": ["lineageDagLayout"],
  "charts/boundary-loom-chart": ["boundaryLoomLayout", "componentCutawayLayout"],
  "charts/dependency-forest-chart": ["dependencyForestLayout"],
  "charts/motif-braid-chart": ["layoutBraidGeometry"],
  "charts/resolution-atlas-chart": ["resolutionAtlasLayout", "componentCutawayLayout"],
  "custom-charts/custom-layouts": ["flextreeLayout", "htmlCardLayout", "layout", "layout"],
  "examples/art-movement-genealogy": ["chronologicalInfluenceLayout"],
  "examples/atlas-acceptance": ["dependencyForestLayout"],
  "examples/compositional-dag": ["layout"],
  "examples/data-centers-isotype": ["resourceFlowLayout"],
  "examples/dependency-xray": ["dependencyForestLayout"],
  "examples/erie-railroad-organization": ["railroadOrganizationLayout"],
  "examples/gestalt-principles?chapter=common-fate": ["linkLayout"],
  "examples/gestalt-principles?chapter=past-experience": ["netLayout"],
  "examples/how-a-hit-travels": ["similarityConstellationLayout", "similarityConstellationLayout"],
  "examples/insight-forge": ["traveledPathLayout"],
  "examples/isometric-infrastructure": ["infrastructureLayout"],
  "examples/lake-travis-isotype": ["watershedIsotypeLayout"],
  "examples/lines-of-thought": ["transitDiagramLayout", "transitDiagramLayout"],
  "examples/machine-semiosphere": ["mapWithActiveChapter"],
  "examples/network-visualization?chapter=finding-structure": ["nodeLinkLayout"],
  "examples/network-visualization?chapter=hairball": ["nodeLinkLayout"],
  "examples/network-visualization?chapter=network-toy": ["nodeLinkLayout"],
  "examples/network-visualization?chapter=reading-edges": ["edgeEncodingLayout"],
  "examples/network-visualization?chapter=reading-nodes": ["nodeLinkLayout"],
  "examples/network-visualization?chapter=static-layouts": ["nodeLinkLayout"],
  "examples/novel-network-lab": ["layoutBraidGeometry"],
  "examples/octopus-metaphor": ["wasteOctopusLayout", "semioticOctopusLayout"],
  "examples/parataxis-machine": ["constellationLayout"],
  "examples/pipeline-explorer": ["layout"],
  "examples/plane-day": ["airportLayout"],
  "examples/semiotic-architecture": ["semioticArchitectureLayout"],
  "examples/sentence-structure": ["anonymous"],
  "examples/the-last-scarcity": ["courtLayout", "palaceLayout"],
  "examples/urine-wheel": ["urineWheelLayout"],
  "features/perspective": ["lineageDagLayout"],
  "interoperability/gofish#boba": ["anonymous"],
  "interoperability/gofish#bottle": ["anonymous"],
  "interoperability/gofish#flower": ["anonymous"],
  "interoperability/gofish#polarribbon": ["anonymous"],
  "interoperability/gofish#python": ["anonymous"],
  "interoperability/gofish#treemap": ["anonymous"],
  "interoperability/mermaid": ["mermaidDagLayout"],
  "recipes/adjacency-flow": ["adjacencyFlowLayout"],
  "recipes/kstreams": ["lineageDagLayout", "lineageDagLayout"],
  "recipes/net-ensemble": ["netEnsembleLayout"],
  "recipes/satellites-in-space": ["packedClusterMatrix"],
  "recipes/transit-diagram": ["transitDiagramLayout"]
}

async function checkChart(frame: Locator, decorative = false) {
  const plot = frame.locator('[data-network] > [role="group"]')
  await expect(plot).toBeVisible()
  await expect(frame).toHaveAttribute("data-recipe-marks", decorative ? "0" : /^[1-9]\d*$/)
  await plot.scrollIntoViewIfNeeded()
  await expect.poll(() => plot.evaluate(element => {
    const bitmap = element.querySelector("canvas")
    if (bitmap) {
      const pixels = bitmap.getContext("2d")!.getImageData(0, 0, bitmap.width, bitmap.height)
      for (let i = 3; i < pixels.data.length; i += 4) if (pixels.data[i]) return true
    }
    // Some recipes supply all visible art in HTML or SVG over checked targets.
    return Array.from(element.closest("[data-recipe]")!.querySelectorAll(
      "svg :is(path,rect,circle,polygon), .semiotic-network-html-mark"
    )).some(mark => mark.getClientRects().length && mark.getBoundingClientRect().width > 0)
  })).toBe(true)
  // The Python memory diagram consists entirely of literals. It has no bound data.
  if (decorative) {
    await expect(plot.locator("[data-plot-layer] svg path").first()).toBeAttached()
    return
  }
  await plot.press("Home")
  const live = frame.locator("[data-reading]")
  await expect(live).toHaveText(/\S/)
  await plot.press("Escape")
  await expect(live).toHaveText("")
}

for (const [path, layouts] of Object.entries(routes)) {
  test(path, async ({ page }) => {
    const errors: string[] = []
    page.on("pageerror", error => errors.push(error.message))
    await page.route(/^https?:\/\/(?!127\.0\.0\.1:3000)/, route => route.abort())
    await page.goto("/" + path, { waitUntil: "domcontentloaded" })
    if (path.endsWith("insight-forge")) await page.locator("#insight-forge-tool-paths").click()
    if (path.endsWith("plane-day")) await page.getByLabel("View", { exact: true }).selectOption("network")
    if (path.endsWith("novel-network-lab"))
      await page.getByRole("combobox", { name: "View A", exact: true }).selectOption("braid")
    if (path.startsWith("interoperability/gofish#")) {
      const counts = new Map([["flower", 6], ["polarribbon", 30], ["treemap", 300], ["bottle", 5], ["boba", 12], ["python", 0]])
      await expect(page.locator("[data-recipe]")).toHaveAttribute("data-recipe-marks", String(counts.get(path.split("#")[1])))
    }
    for (const [index, name] of layouts.entries()) {
      const occurrence = layouts.slice(0, index).filter(n => n === name).length
      // Scrolling from the article into the explorer unmounts its sticky story.
      const layout = '[data-recipe="' + name + '"]'
      const target = path.endsWith("how-a-hit-travels") && occurrence
        ? page.locator(".hat-explorer__chart").locator(layout) : page.locator(layout).nth(occurrence)
      await checkChart(target, path.endsWith("#python"))
      if (name === "flextreeLayout") {
        const wires = target.locator('[data-plot-layer="background"] path[stroke^="var(--semiotic-border"]')
        await expect(wires).toHaveCount(14)
        await target.evaluate(frame => frame.style.setProperty("--semiotic-border", "#283c66"))
        await expect(wires.first()).toHaveCSS("stroke", "rgb(40, 60, 102)")
        const point = await wires.first().evaluate((wire: SVGPathElement) => {
          const { x, y } = wire.getPointAtLength(wire.getTotalLength() / 2).matrixTransform(wire.getScreenCTM()!)
          return { x, y }
        })
        await page.mouse.move(point.x, point.y)
        const tip = target.locator(".stream-network-tooltip")
        await expect(tip).toContainText("root → tutorials")
        await page.keyboard.press("Escape")
        await expect(tip).toHaveCount(0)
      }
    }
    if (path.endsWith("static-layouts")) {
      await page.getByRole("tab", { name: /Adjacency matrix/ }).click()
      await checkChart(page.locator('[data-recipe="matrixLayout"]'))
    }
    expect(errors).toEqual([])
  })
}
