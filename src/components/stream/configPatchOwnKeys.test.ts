import { expect, it } from "vitest"
import { classifyXYConfigPatch } from "./pipelineStoreUpdateResults"
import { classifyOrdinalConfigPatch } from "./ordinalPipelineUpdateResults"
import { classifyGeoConfigPatch } from "./geoPipelineUpdateResults"
import { classifyNetworkConfigPatch } from "./networkPipelineUpdateResults"
import { classifyPhysicsConfigPatch } from "./physics/physicsPipelineUpdateResults"

it.each([
  ["xy", classifyXYConfigPatch],
  ["ordinal", classifyOrdinalConfigPatch],
  ["geo", classifyGeoConfigPatch],
  ["network", classifyNetworkConfigPatch],
  ["physics", classifyPhysicsConfigPatch]
] as const)("treats prototype names as unknown %s config keys", (_family, classify) => {
  const expected = classify(["unknown-extension-option"])
  for (const key of Object.getOwnPropertyNames(Object.prototype)) {
    expect(classify([key])).toEqual(expected)
  }
})

it("rebuilds retained accessor data even for style and geometry changes", () => {
  for (const key of ["colorAccessor", "sizeAccessor", "symbolAccessor", "pointIdAccessor"]) {
    expect(classifyXYConfigPatch([key]).retainedData).toBe("rebuild")
  }
  for (const key of ["colorAccessor", "symbolAccessor", "connectorAccessor", "dataIdAccessor", "dynamicColumnWidth"]) {
    expect(classifyOrdinalConfigPatch([key]).retainedData).toBe("rebuild")
  }
})

it("moving ports invalidates link geometry without restarting force layout", () => {
  const result = classifyNetworkConfigPatch(["edgePortGap"], "force")
  expect(result.retainedData).toBe("preserve")
  expect(result.invalidations.has("scene-geometry")).toBe(true)
  expect(result.invalidations.has("layout")).toBe(false)
  expect(classifyNetworkConfigPatch(["nodeSize"], "force").invalidations.has("layout")).toBe(true)
})
