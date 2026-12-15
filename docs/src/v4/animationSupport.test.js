import { expect, it } from "vitest"
import { nativeGuides } from "./catalog.js"
import { getFeatureSupport } from "./featureSupport.js"

it("links motion features to the current animation contract and identifies each v3 boundary", () => {
  const paths = nativeGuides.map((guide) => guide.path)
  expect(paths).toContain("/v4/reference/animation")
  expect(paths).toContain("/v4/reference/motion-annotations")
  expect(paths).toContain("/v4/reference/animation-research")
  // Data states and fill patterns are drawn by the theme; themeSupport.test.js covers them.
  const motionFeatures = [
    "/features/motion-encodings",
    "/features/motion-timing",
    "/features/realtime-encoding",
    "/playground/animation",
  ]
  for (const path of motionFeatures) {
    const note = getFeatureSupport(path)
    expect(note.status).toBe("partial")
    expect(note.available).toBeTruthy()
    expect(note.remaining).toBeTruthy()
    expect(note.related.href).toBe("/v4/reference/animation")
    expect(note.evidence).toBe("experiments/semiotic-4/packages/animation/src/animation.ts")
  }
})
