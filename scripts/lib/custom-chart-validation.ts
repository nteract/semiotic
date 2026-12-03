import { join } from "node:path"
import { REACT_NODE_TYPES } from "../../src/components/charts/shared/chartSpecCore"
import { loadPublicChartPropTypes } from "./public-chart-prop-types"

/** Callback-based custom charts have a TypeScript surface but no JSON chart spec. */
export function customChartEntries(root: string) {
  const inputs: Record<string, string[]> = {
    XYCustomChart: ["data"],
    OrdinalCustomChart: ["data"],
    NetworkCustomChart: ["nodes", "edges"],
    GeoCustomChart: []
  }
  const names = Object.keys(inputs)
  const sources = names.map(name => join(root, "src/components/charts/custom", name + ".tsx"))
  const { props, missing } = loadPublicChartPropTypes(root, names, sources)
  if (missing.length)
    throw new Error(`Missing custom chart declarations: ${missing.join(", ")}`)
  const entries = [...props].map(([name, members]) => {
    const definitions = Object.fromEntries(
      [...members].map(([key, prop]) => {
        const reactNode =
          key === "emptyContent" || key === "loadingContent" || key === "legend"
        const types = reactNode
          ? REACT_NODE_TYPES
          : [...prop.runtimeTypes].filter((type) => type !== "null")
        // The public config parameter is constrained to object.
        const type =
          key === "layoutConfig"
            ? "object"
            : types.includes("unknown")
              ? ["string", "number", "boolean", "array", "object", "function"]
              : types.length === 1
                ? types[0]
                : types
        const values = prop.broadString ? [] : [...prop.stringLiterals].sort()
        return [key, { type, ...(values.length ? { enum: values } : {}) }]
      })
    )
    return [
      name,
      {
        required: [...inputs[name], "layout"],
        dataShape: "none",
        dataAccessors: [],
        props: definitions
      }
    ] as const
  })
  // Fold identical inherited properties into a shared object.
  const common = Object.fromEntries(
    Object.entries(entries[0][1].props).filter(([key, value]) =>
      entries.every(
        ([, entry]) =>
          JSON.stringify(entry.props[key]) === JSON.stringify(value)
      )
    )
  )
  return {
    common,
    entries: entries.map(([name, entry]) => ({
      name,
      required: entry.required,
      own: Object.fromEntries(
        Object.entries(entry.props).filter(
          ([key]) => !Object.hasOwn(common, key)
        )
      )
    }))
  }
}
