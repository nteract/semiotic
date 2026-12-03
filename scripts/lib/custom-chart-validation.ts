import { loadPublicChartPropTypes } from "./public-chart-prop-types"

/** Callback-based custom charts have a TypeScript surface but no JSON chart spec. */
export function generateCustomChartValidation(root: string): string {
  const inputs: Record<string, string[]> = {
    XYCustomChart: ["data"], OrdinalCustomChart: ["data"],
    NetworkCustomChart: ["nodes", "edges"], GeoCustomChart: [],
  }
  const { props, missing } = loadPublicChartPropTypes(root, Object.keys(inputs))
  if (missing.length) throw new Error(`Missing custom chart declarations: ${missing.join(", ")}`)
  const entries = [...props].map(([name, members]) => {
    const definitions = Object.fromEntries([...members].map(([key, prop]) => {
      const types = [...prop.runtimeTypes].filter(type => type !== "null")
      // The public config parameter is constrained to object.
      const type = key === "layoutConfig" ? "object" : types.includes("unknown")
        ? ["string", "number", "boolean", "array", "object", "function"]
        : types.length === 1 ? types[0] : types
      const values = prop.broadString ? [] : [...prop.stringLiterals].sort()
      return [key, { type, ...(values.length && { enum: values }) }]
    }))
    return [name, { required: [...inputs[name], "layout"], dataShape: "none", dataAccessors: [], props: definitions }] as const
  })
  // Fold identical inherited properties into a shared object.
  const common = Object.fromEntries(Object.entries(entries[0][1].props).filter(([key, value]) =>
    entries.every(([, entry]) => JSON.stringify(entry.props[key]) === JSON.stringify(value))))
  const lines = entries.map(([name, entry]) => {
    const own = Object.entries(entry.props).filter(([key]) => !(key in common))
    return `  ${name}: { required: ${JSON.stringify(entry.required)}, dataShape: "none", dataAccessors: [], props: { ...common, ${own.map(([key, def]) => `${key}: ${JSON.stringify(def)}`).join(", ")} } },`
  })
  return `// Generated from the public CustomChart props by scripts/regenerate-schema.ts.
import type { ComponentSpec, PropDef } from "./validateProps"

const common: Record<string, PropDef> = ${JSON.stringify(common, null, 2)}

export const CUSTOM_CHART_VALIDATION: Record<string, ComponentSpec> = {
${lines.join("\n")}
}
`
}
