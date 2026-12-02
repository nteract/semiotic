import { test, expect } from "@playwright/test"
import AxeBuilder from "@axe-core/playwright"
import { createRequire } from "node:module"
import { execFileSync } from "node:child_process"
import { createElement } from "react"
import { svgReferenceFailures, svgStructureFailures } from "../src/test-utils/svgStructure"
import { structureProps, svgStructureFixtures } from "../src/test-utils/svgStructureFixtures"

// Exercise the published entry points after the normal integration build.
const requirePackage = createRequire(__filename)
const { renderChart, renderDashboard } = requirePackage("semiotic/server")
const { makeShade, withAlpha } = requirePackage("semiotic/recipes/core")
const data = [
  { x: 0, y: 2 },
  { x: 1, y: 5 }
]

for (const fixture of svgStructureFixtures) {
  test(`${fixture.family} dashboard preserves scoped structure and references`, async ({ page }) => {
    const chart = { component: fixture.component, props: structureProps(fixture) }
    await page.setContent(`<main>${renderDashboard([chart, chart], { width: 1100 })}</main>`)
    const roots = page.locator(`.stream-${fixture.family}-frame`)
    await expect(roots).toHaveCount(2)
    expect(await roots.evaluateAll(svgReferenceFailures)).toEqual([])
    for (const root of await roots.all()) {
      expect(await root.evaluate(svgStructureFailures, fixture)).toEqual([])
      // In a browser these groups must also have measurable painted content.
      for (const selector of [".semiotic-annotations", ".semiotic-legend"]) {
        const bounds = await root.locator(selector).boundingBox()
        expect(bounds?.width).toBeGreaterThan(0)
        expect(bounds?.height).toBeGreaterThan(0)
      }
    }
  })
}

test("standalone split paths preserve browser-measured lengths and dash phase", async ({ page }) => {
  const props = {
    data: [3, 8, 4, 10, 6].map((y, x) => ({ x, y })),
    width: 340, height: 180, showAxes: false, showGrid: false, curve: "monotoneX",
    styleRules: [
      { when: { axis: "x", gt: 1.2 }, style: { stroke: "#1369be", strokeDasharray: "5 3" } },
      { when: { axis: "x", gt: 2.7 }, style: { stroke: "#822810", strokeDasharray: "5 3" } }
    ]
  }
  const shared = renderChart("LineChart", props)
  const portable = renderChart("LineChart", props, { seriesParts: "paths" })
  await page.setContent(`<main><section>${shared}</section><section>${portable}</section></main>`)
  const original = page.locator("section").first()
  const parts = page.locator("section").last()
  await expect(original.locator("use")).toHaveCount(3)
  await expect(parts.locator("use, clipPath")).toHaveCount(0)
  const fullLength = await original.locator("defs path[id]").evaluate(path => (path as SVGPathElement).getTotalLength())
  const paths = parts.locator('path[fill="none"][stroke-width]')
  await expect(paths).toHaveCount(3)
  const lengths = await paths.evaluateAll(nodes => nodes.map(node => ({
    length: (node as SVGPathElement).getTotalLength(),
    offset: Number(node.getAttribute("stroke-dashoffset"))
  })))
  let previous = 0
  for (const part of lengths) {
    expect(Math.abs(previous - part.offset)).toBeLessThan(0.1)
    previous += part.length
  }
  expect(Math.abs(previous - fullLength)).toBeLessThan(0.1)
})

test("a cut on a vertical step preserves both colors and the dashed corners", async ({ page }) => {
  const props = {
    data: [{ x: 0, y: 2 }, { x: 10, y: 8 }], yExtent: [0, 10],
    width: 120, height: 120, margin: 0, curve: "step", showAxes: false, showGrid: false,
    styleRules: [
      { style: { stroke: "#ff0000", strokeWidth: 8, strokeDasharray: "9 5" } },
      { when: { axis: "x", gt: 5 }, style: { stroke: "#0000ff" } }
    ]
  }
  async function paintedStep(seriesParts: "use" | "paths") {
    await page.setContent(renderChart("LineChart", props, { seriesParts }))
    return page.locator("body > svg").screenshot()
  }
  const shared = await paintedStep("use")
  const portable = await paintedStep("paths")
  expect(portable.equals(shared)).toBe(true)
})

test("exported custom SVG styles paint each chart's local gradient", async ({
  page
}) => {
  const svgs = ["#ff0000", "#0000ff"].map((color) =>
    renderChart("DonutChart", {
      data: [{ category: "A", value: 1 }],
      width: 300,
      height: 300,
      showLegend: false,
      centerContent: createElement(
        "g",
        null,
        createElement("style", null, "#shape { fill: url('#paint.a') }"),
        createElement(
          "defs",
          null,
          createElement(
            "linearGradient",
            { id: "paint.a" },
            createElement("stop", { offset: 0, stopColor: color }),
            createElement("stop", { offset: 1, stopColor: color })
          )
        ),
        createElement("rect", {
          id: "shape",
          x: -20,
          y: -20,
          width: 40,
          height: 40
        })
      )
    })
  )
  await page.setContent(`<main>${svgs.join("")}</main>`)
  expect(await page.locator("main > svg").evaluateAll(svgReferenceFailures)).toEqual([])
  const samples = await page.evaluate(async (markup) => {
    const roots = [...document.querySelectorAll("main > svg")]
    return Promise.all(
      roots.map(async (root, index) => {
        const rect = root.querySelector('[id$="-shape"]')!
        const gradient = root.querySelector('[id$="-paint.a"]')!
        const bounds = root.getBoundingClientRect()
        const mark = rect.getBoundingClientRect()
        const image = new Image()
        image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup[index])}`
        await image.decode()
        const canvas = document.createElement("canvas")
        canvas.width = image.naturalWidth
        canvas.height = image.naturalHeight
        const ctx = canvas.getContext("2d")!
        ctx.drawImage(image, 0, 0)
        return {
          local: getComputedStyle(rect).fill.includes(`#${gradient.id}`),
          pixel: [
            ...ctx.getImageData(
              mark.x + mark.width / 2 - bounds.x,
              mark.y + mark.height / 2 - bounds.y,
              1,
              1
            ).data
          ]
        }
      })
    )
  }, svgs)
  expect(samples.map((sample) => sample.local)).toEqual([true, true])
  // WebKit's image color conversion can round a saturated channel by 1/255.
  const expected = [
    [255, 0, 0, 255],
    [0, 0, 255, 255]
  ]
  samples.forEach((sample, index) =>
    sample.pixel.forEach((channel, component) =>
      expect(
        Math.abs(channel - expected[index][component])
      ).toBeLessThanOrEqual(1)
    )
  )
  // The exporter escapes the dot in each scoped CSS URL. Removing its target
  // must still fail the same validator when it runs inside a real browser.
  const removed = await page.locator("main > svg linearGradient").evaluateAll(nodes =>
    nodes.map(node => {
      const id = node.id
      node.remove()
      return id
    })
  )
  expect(removed).toHaveLength(2)
  expect(await page.locator("main > svg").evaluateAll(svgReferenceFailures)).toEqual(
    removed.map((id, index) => `Chart ${index}: unresolved stylesheet #${id}`)
  )
})

test("exported custom HTML labels focus their scoped input", async ({
  page
}) => {
  const svg = renderChart("DonutChart", {
    data: [{ category: "A", value: 1 }],
    centerContent: createElement(
      "div",
      { style: { pointerEvents: "auto" } },
      createElement("label", { htmlFor: "field" }, "Chart name"),
      createElement("input", { id: "field" })
    )
  })
  await page.setContent(`<main>${svg}</main>`)
  await page.getByText("Chart name", { exact: true }).click()
  await expect(page.getByRole("textbox", { name: "Chart name" })).toBeFocused()
})

test("default SVG identifiers remain distinct across ESM and CJS server entry points", async ({
  page
}) => {
  // Playwright transforms imports. Use Node's native loaders to exercise both
  // published formats in the same process, then inspect their combined SVG.
  const { svgs, hashes }: { svgs: string[]; hashes: string[] } = JSON.parse(
    execFileSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
          import { createRequire } from "node:module"
          const require = createRequire(import.meta.url)
          const entries = ["semiotic/server", "semiotic/server/node", "semiotic/server/edge"]
          const modules = await Promise.all(entries.map(entry => import(entry)))
          const renderers = [
            ...entries.map(entry => require(entry)),
            ...modules
          ]
          const data = JSON.parse(process.argv[1])
          process.stdout.write(JSON.stringify({
            svgs: renderers.map((renderer, i) =>
              renderer.renderChart("AreaChart", { data, title: "Entry " + i, gradientFill: true })
            ),
            hashes: renderers.map(renderer =>
              renderer.renderChartWithEvidence("AreaChart", { data, gradientFill: true }).evidence.sceneHash
            )
          }))
        `,
        JSON.stringify(data)
      ],
      { encoding: "utf8" }
    )
  )
  expect(new Set(hashes).size).toBe(1)
  await page.setContent(`<main>${svgs.join("")}</main>`)
  expect(await page.locator("main > svg").evaluateAll(svgReferenceFailures)).toEqual([])
  const ids = await page
    .locator("[id]")
    .evaluateAll((nodes) => nodes.map((node) => node.id))
  expect(new Set(ids).size).toBe(ids.length)
  for (let i = 0; i < svgs.length; i++)
    await expect(page.getByRole("img", { name: `Entry ${i}` })).toBeVisible()
})

test("repeated inline exports retain local references and accessible names", async ({
  page
}) => {
  const a = renderChart("AreaChart", {
    data,
    title: "Red sales",
    color: "#f00",
    gradientFill: true,
    width: 200,
    height: 160
  })
  const b = renderChart("AreaChart", {
    data,
    title: "Blue sales",
    color: "#00f",
    gradientFill: true,
    width: 500,
    height: 320
  })
  await page.setContent(`<main>${a}${b}</main>`)
  expect(await page.locator("main > svg").evaluateAll(svgReferenceFailures)).toEqual([])
  await expect(page.getByRole("img", { name: "Red sales" })).toBeVisible()
  await expect(page.getByRole("img", { name: "Blue sales" })).toBeVisible()
  const references = await page.evaluate(() => {
    const roots = [...document.querySelectorAll("main > svg")]
    const ids = [...document.querySelectorAll("[id]")].map((node) => node.id)
    return {
      unique: new Set(ids).size === ids.length,
      widths: roots.map(
        (root) =>
          root
            .querySelector<SVGGraphicsElement>('[id$="-data-area"]')!
            .getBBox().width
      )
    }
  })
  expect(references.unique).toBe(true)
  expect(references.widths[0]).toBeGreaterThan(0)
  expect(references.widths[1]).toBeGreaterThan(references.widths[0])
  const audit = await new AxeBuilder({ page })
    .withRules(["svg-img-alt", "aria-valid-attr-value"])
    .analyze()
  expect(audit.violations).toEqual([])
})

test("native dashboard viewports paint both cells as an SVG image", async ({
  page
}) => {
  const svg = renderDashboard(
    [
      {
        component: "BarChart",
        props: {
          data: [{ category: "A", value: 4 }],
          categoryAccessor: "category",
          valueAccessor: "value",
          color: "#f00"
        }
      },
      {
        component: "BarChart",
        props: {
          data: [{ category: "B", value: 7 }],
          categoryAccessor: "category",
          valueAccessor: "value",
          color: "#00f"
        }
      }
    ],
    {
      title: "Sales dashboard",
      layout: { columns: 2 },
      width: 800,
      height: 300
    }
  )
  await page.setContent(`<main>${svg}</main>`)
  expect(await page.locator("foreignObject").count()).toBe(0)
  await expect(
    page.getByRole("group", { name: "Sales dashboard", exact: true })
  ).toBeVisible()
  const paint = await page.evaluate(async (markup) => {
    const image = new Image()
    image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`
    await image.decode()
    const canvas = document.createElement("canvas")
    canvas.width = image.naturalWidth
    canvas.height = image.naturalHeight
    const ctx = canvas.getContext("2d")!
    ctx.drawImage(image, 0, 0)
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    let red = 0
    let blue = 0
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] > 100 && pixels[i] > 150 && pixels[i + 2] < 80) red++
      if (pixels[i + 3] > 100 && pixels[i + 2] > 150 && pixels[i] < 80) blue++
    }
    return { red, blue }
  }, svg)
  expect(paint.red).toBeGreaterThan(1000)
  expect(paint.blue).toBeGreaterThan(1000)
})

test("recipe shades and alpha resolve CSS-variable colors in the browser", async ({
  page
}) => {
  const shade = makeShade("var(--brand)")
  const colors = [
    shade(0),
    shade(0.5),
    shade(1),
    withAlpha("var(--brand)", 0.2),
    withAlpha("rgb(10% 40% 60% / 50%)", 0.2),
    withAlpha("hsl(240 100% 50% / 0.5)", 0.2),
    withAlpha("rgba(25.5,102,153,0.5)", 0.2),
    withAlpha("hsl(0.25turn,100%,50%,50%)", 0.2)
  ]
  await page.setContent('<main style="--brand:rgba(78,121,167,0.5)"></main>')
  const { samples, alphaReferences } = await page.evaluate(
    (inputs) => {
      const sample = (color: string) => {
        const swatch = document.createElement("div")
        swatch.style.backgroundColor = color
        document.querySelector("main")!.appendChild(swatch)
        const resolved = getComputedStyle(swatch).backgroundColor
        const canvas = document.createElement("canvas")
        canvas.width = canvas.height = 1
        const ctx = canvas.getContext("2d")!
        ctx.fillStyle = resolved
        ctx.fillRect(0, 0, 1, 1)
        return { resolved, pixel: [...ctx.getImageData(0, 0, 1, 1).data] }
      }
      return {
        samples: inputs.map(sample),
        // Exact CSS and pixel comparisons against the same browser's sRGB
        // rendering avoid platform-dependent canvas unpremultiplication.
        // Keep legacy RGB syntax for those references: browsers also round
        // fractional RGB channels and alpha before mixing the source color.
        alphaReferences: [
          "color-mix(in srgb, rgba(78,121,167,0.5) 20%, transparent)",
          "color-mix(in srgb, rgb(10% 40% 60% / 50%) 20%, transparent)",
          "color(srgb 0 0 1 / 0.1)",
          "color-mix(in srgb, rgba(25.5,102,153,0.5) 20%, transparent)",
          "color(srgb 0.5 1 0 / 0.1)"
        ].map(sample)
      }
    },
    colors
  )
  expect(samples[1].pixel[0]).toBeCloseTo(78, -1)
  expect(samples[1].pixel[2]).toBeCloseTo(167, -1)
  expect(samples[0].pixel.slice(0, 3).reduce((a, b) => a + b)).toBeGreaterThan(
    samples[1].pixel.slice(0, 3).reduce((a, b) => a + b)
  )
  expect(samples[2].pixel.slice(0, 3).reduce((a, b) => a + b)).toBeLessThan(
    samples[1].pixel.slice(0, 3).reduce((a, b) => a + b)
  )
  expect(samples.slice(3)).toEqual(alphaReferences)
})
