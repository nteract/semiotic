import { expect, it } from "vitest"
import { nativeGuides } from "./catalog.js"
import { getFeatureSupport } from "./featureSupport.js"

it("links appearance features to the theming contract and identifies each v3 boundary", () => {
  expect(nativeGuides.map((guide) => guide.path)).toContain("/v4/reference/theming")
  const appearanceFeatures = [
    "/features/style-rules",
    "/features/fill-patterns",
    "/features/data-states",
    "/server/themes",
    "/theming",
    "/theming/styling",
    "/theming/theme-provider",
    "/theming/semantic-colors",
  ]
  for (const path of appearanceFeatures) {
    const note = getFeatureSupport(path)
    expect(note.status).toBe("partial")
    expect(note.available).toBeTruthy()
    expect(note.remaining).toBeTruthy()
    expect(note.related.href).toBe("/v4/reference/theming")
    expect(note.evidence).toBe("experiments/semiotic-4/contracts/theming.md")
  }
  // The preset editor is a v3 tool with no v4 counterpart.
  expect(getFeatureSupport("/theming/theme-explorer").status).toBe("planned")
})
