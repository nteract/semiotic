import { describe, expect, it } from "vitest"
import { COMPONENT_REGISTRY } from "./componentRegistry"
import { renderMcpChartOnce } from "./mcp-render-chart"
import { renderHOCToSVG } from "./renderHOCToSVG"
import {
  atlasStory,
  atlasStoryNames,
  type AtlasStoryId
} from "../scripts/network-atlas/stories/atlasStories"

describe("MCP recipe rendering", () => {
  it.each(Object.keys(COMPONENT_REGISTRY))(
    "rejects unknown props for %s before rendering",
    (component) => {
      const result = renderHOCToSVG(component, { bogusProp: true })
      expect(result.svg).toBeNull()
      expect(result.error).toContain('Unknown prop "bogusProp"')
    }
  )

  it.each(["CalendarHeatmapRecipe", "ParallelCoordinatesRecipe"])(
    "checks required props, types, data and recipe identity for %s",
    (component) => {
      const result = renderMcpChartOnce(component, {
        data: [],
        recipeId: "wrong",
        layoutConfig: "wrong",
        titlle: "Example"
      })
      expect(result.svg).toBeNull()
      expect(result.error).toContain('"title" is required')
      expect(result.error).toContain('Did you mean "title"?')
      expect(result.error).toContain('"layoutConfig" should be object')
      expect(result.error).toContain('"recipeId"')
      expect(result.error).toContain("non-empty array")
    }
  )

  it.each(Object.getOwnPropertyNames(Object.prototype))(
    "returns an unknown-component error for %s",
    (component) => {
      const result = renderHOCToSVG(component, {})
      expect(result.svg).toBeNull()
      expect(result.error).toContain(`Unknown component "${component}"`)
    }
  )

  it.each(Object.keys(atlasStoryNames) as AtlasStoryId[])(
    "renders the %s Atlas story through MCP's component registry",
    (id) => {
      const story = atlasStory(id)
      const props = JSON.parse(JSON.stringify(story.props))
      const result = renderHOCToSVG(story.component, props)
      expect(result.error).toBeNull()
      expect(result.svg).toContain('role="img"')
      const expectedDatum =
        story.component === "MotifBraidChart"
          ? "Step 1"
          : story.component === "DependencyForestChart"
            ? "world"
            : story.props.edition.label
      expect(result.svg).toContain(expectedDatum)
      expect(result.svg).not.toMatch(/NaN|Infinity/)
    }
  )

  it.each([
    { name: "React SSR", render: renderHOCToSVG },
    { name: "MCP", render: renderMcpChartOnce }
  ])("renders both schema-visible recipes through $name", ({ render }) => {
    const parallel = render("ParallelCoordinatesRecipe", {
      data: [
        { id: "a", mpg: 32, power: 88, weight: 2100 },
        { id: "b", mpg: 18, power: 155, weight: 3400 }
      ],
      layoutConfig: { fields: ["mpg", "power", "weight"] },
      title: "Vehicle profiles",
      description: "Vehicle profiles across independently scaled measures.",
      summary: "The profiles cross.",
      accessibleTable: true
    })
    const calendar = render("CalendarHeatmapRecipe", {
      data: [
        { date: "2026-01-01", count: 4 },
        { date: "2026-01-02", count: 9 }
      ],
      layoutConfig: {
        dateAccessor: "date",
        valueAccessor: "count",
        year: 2026
      },
      title: "Daily activity",
      description: "Daily activity by calendar week and weekday.",
      summary: "January 2 is highest.",
      accessibleTable: true
    })

    expect(parallel.error).toBeNull()
    expect(parallel.svg).toContain("<svg")
    expect(parallel.svg).toContain('width="600" height="400"')
    expect(parallel.svg).toContain("Vehicle profiles")
    expect(calendar.error).toBeNull()
    expect(calendar.svg).toContain("<svg")
    expect(calendar.svg).toContain('width="600" height="400"')
    expect(calendar.svg).toContain("Daily activity")
  })
})
