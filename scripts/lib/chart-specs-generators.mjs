/**
 * Pure generators that turn a `ChartSpec` (from chartSpecs.ts) into the
 * shapes consumed by schema.json, runtime validation, Chart Clinic, and
 * componentMetadata.cjs. Tested directly against the BarChart slice of
 * each canonical file in Phase 1; Phase 2+ will use them to overwrite
 * full files.
 */

// The runtime PropType set is broader than JSON Schema's — it includes
// `"function"` (accessors, callbacks, tooltip/format renderers), which is not a
// value type in JSON Schema Draft 2020-12 and makes the schema fail metaschema
// validation. `resolveSchemaType` keeps only standards-valid types in the JSON
// Schema `type` keyword and preserves the FULL runtime type list (including
// `"function"`) in the `x-semiotic-runtime-types` extension, so agents still
// learn a prop accepts a function while the emitted schema stays wire-valid.
// A prop whose only runtime type is a function emits no `type` (a schema
// without `type` matches any value) plus the extension + description.
// Use `omitFromSchema: true` on a spec to hide a prop entirely (e.g. `frameProps`).
const JSON_SCHEMA_TYPES = new Set([
  "null", "boolean", "object", "array", "number", "string", "integer",
])
function resolveSchemaType(typeOrTypes) {
  const types = Array.isArray(typeOrTypes) ? typeOrTypes : [typeOrTypes]
  const jsonTypes = types.filter((t) => JSON_SCHEMA_TYPES.has(t))
  const hasRuntimeOnly = types.some((t) => !JSON_SCHEMA_TYPES.has(t))
  const result = {}
  if (jsonTypes.length === 1) result.type = jsonTypes[0]
  else if (jsonTypes.length > 1) result.type = jsonTypes
  // jsonTypes.length === 0 → omit `type` (a function-only prop has no wire type)
  if (hasRuntimeOnly) result.runtimeTypes = [...types]
  return result
}

// Annotation prop spec is a single shared blob across every chart that
// supports annotations. Keeping it here prevents schema.json from
// repeating ~30 lines of identical text per tool entry.
const ANNOTATIONS_PROP_SCHEMA = {
  type: "array",
  description: "Annotation objects to render on the chart. Each must have a `type` field. Position using your data field names (e.g. { type: \"widget\", month: \"Jan\", revenue: 500 }). Supported types: \"widget\" (arbitrary HTML/React content via foreignObject — v3 replacement for htmlAnnotationRules), \"label\" (callout with connector), \"callout\" (circle + label), \"text\" (plain data-anchored label), \"frame-text\" (serializable plot-relative text for endpoints and chart-adjacent chrome), \"y-threshold\" (horizontal reference line), \"x-threshold\" (vertical reference line), \"band\" (shaded y-region), \"x-band\" (shaded x-region), \"enclose\" (circle around points), \"rect-enclose\" (rect around points), \"highlight\" (colored dots on filtered points), \"trend\" (regression line), \"envelope\" (upper/lower bounds), \"anomaly-band\" (mean ± stddev), \"forecast\" (extrapolated trend). Frame-text annotations accept: label or text, position (\"top-left\"|\"top-center\"|\"top-right\"|\"middle-left\"|\"center\"|\"middle-right\"|\"bottom-left\"|\"bottom-center\"|\"bottom-right\"), dx, dy, fill/color, fontSize, fontWeight. Widget annotations accept: content (ReactNode), dx, dy, width, height, anchor (\"fixed\"|\"latest\"|\"sticky\"). Threshold annotations accept: value, label, color, labelColor (label text color; defaults to color), labelBackground, strokeWidth, strokeDasharray. Band annotations accept `y0`/`y1`; x-band annotations accept `x0`/`x1`; either bound may be omitted to extend to the axis extent. Either band may use `color` as its solid-fill alias or `gradient: { stops: [{ offset: 0-1, color, opacity? }], direction?: \"horizontal\"|\"vertical\" }`; y-bands default vertical and x-bands horizontal. Band labels also accept `labelColor`. Enclose annotations accept: coordinates (array of data objects), label, color, padding.",
  items: {
    type: "object",
    properties: {
      type: {
        type: "string",
        enum: [
          "widget", "label", "callout", "text", "frame-text", "bracket",
          "y-threshold", "x-threshold", "band", "x-band",
          "enclose", "rect-enclose", "highlight",
          "trend", "envelope", "anomaly-band", "forecast",
        ],
        description: "Annotation type",
      },
    },
    required: ["type"],
  },
}

/**
 * Generate the schema.tools[] entry for one chart. Result is the tool
 * object as published in ai/schema.json, with `function.parameters`
 * carrying the JSON Schema for the chart's prop surface.
 */
export function generateSchemaToolEntry(spec, composedProps) {
  const properties = {}
  for (const [propName, propSpec] of Object.entries(composedProps)) {
    if (propSpec.omitFromSchema) continue

    if (propName === "annotations") {
      // Use the shared annotations blob rather than the bare
      // `{ type: "array" }` from PROP_BAGS so LLM tool definitions get
      // the full per-annotation-type guidance.
      properties[propName] = ANNOTATIONS_PROP_SCHEMA
      continue
    }

    const { type, runtimeTypes } = resolveSchemaType(propSpec.type)
    const entry = {}
    if (type !== undefined) entry.type = type
    if (propSpec.enum) entry.enum = [...propSpec.enum]
    if (propSpec.description) entry.description = propSpec.description
    if (propSpec.default !== undefined) entry.default = propSpec.default
    // Nested authoring contracts belong in JSON Schema, not in the deliberately
    // shallow runtime validation map. Spread last so a chart spec can refine
    // `items`, `oneOf`, bounds, and other standard schema keywords.
    if (propSpec.schema) Object.assign(entry, propSpec.schema)
    // Runtime-only types (e.g. "function") live in an extension keyword so the
    // JSON Schema `type` stays wire-valid but agents still see the full surface.
    if (runtimeTypes) entry["x-semiotic-runtime-types"] = runtimeTypes
    properties[propName] = entry
  }

  return {
    type: "function",
    function: {
      name: spec.name,
      description: spec.description,
      ...(spec.importPath ? { "x-semiotic-import-path": spec.importPath } : {}),
      parameters: {
        type: "object",
        properties,
        required: [...spec.required],
      },
    },
  }
}

/**
 * Project a ChartDefinition into the existing AI tool-schema registry shape.
 * Definitions migrate incrementally by family. Runtime prop metadata is
 * retained so mixed string/function props
 * keep their `x-semiotic-runtime-types` guidance on the React-facing schema.
 */
export function generateSchemaToolEntryFromChartDefinition(definition) {
  return generateSchemaToolEntry(
    {
      name: definition.chartKind,
      description: definition.metadata.description,
      importPath: definition.metadata.importPath,
      required: definition.wire.schema.required,
    },
    definition.runtime.propMetadata,
  )
}

/**
 * Generate the VALIDATION_MAP entry for one chart. Result mirrors the
 * `ComponentSpec` shape consumed by validateProps.ts: keeps the full
 * runtime type set (including "function") and drops schema-only fields
 * (description, default).
 */
export function generateValidationMapEntry(spec, composedProps) {
  const props = {}
  for (const [propName, propSpec] of Object.entries(composedProps)) {
    const entry = { type: propSpec.type }
    if (propSpec.enum) entry.enum = [...propSpec.enum]
    props[propName] = entry
  }
  return {
    required: [...spec.required],
    dataShape: spec.dataShape,
    dataAccessors: [...spec.dataAccessors],
    props,
  }
}

/**
 * Generate the complete runtime validation map in registry insertion order.
 * Keeping this composition here gives the writer and drift checker one exact
 * implementation, while the emitted runtime module remains independent of the
 * documentation-rich chart-spec registry.
 */
export function generateValidationMap(chartSpecs, composeProps) {
  const validationMap = {}
  for (const [name, spec] of Object.entries(chartSpecs)) {
    validationMap[name] = generateValidationMapEntry(spec, composeProps(spec))
  }
  return validationMap
}

/**
 * Serialize the runtime map as a deterministic TypeScript module.
 *
 * The generated file interns repeated prop types, enums and prop bags.
 * Its small decoder clones every public type/enum array, preserving
 * VALIDATION_MAP's existing mutable object shape without making the rich chart
 * registry part of the browser graph. One chart remains on each generated line
 * so chart-specific changes still produce localized diffs.
 */
export function generateValidationMapModule(
  validationMap,
  chartSpecs,
  propBags,
  custom,
  recipeTools = [],
) {
  const propTypes = []
  const propTypeIndexes = new Map()
  const propEnums = []
  const propEnumIndexes = new Map()

  const intern = (values, indexes, value) => {
    const key = JSON.stringify(value)
    const existing = indexes.get(key)
    if (existing !== undefined) return existing
    const index = values.length
    values.push(value)
    indexes.set(key, index)
    return index
  }

  const encodeProps = (props) => {
    const encodedProps = {}
    for (const [propName, propSpec] of Object.entries(props)) {
      const typeIndex = intern(
        propTypes,
        propTypeIndexes,
        propSpec.type,
      )
      encodedProps[propName] = propSpec.enum
        ? [
            typeIndex,
            intern(propEnums, propEnumIndexes, propSpec.enum),
          ]
        : typeIndex
    }
    return encodedProps
  }

  const bagNames = Object.keys(propBags)
  const encodedPropBags = bagNames.map((name) => encodeProps(propBags[name]))

  const chartLines = Object.entries(chartSpecs).map(([name, spec]) => {
    const entry = validationMap[name]
    if (!entry) {
      throw new Error(`Missing validation entry for ChartSpec ${name}`)
    }
    const omittedBagProps = [...(spec.omitBagProps ?? [])]
    const bagIndices = spec.propBags.map((key) => {
      const index = bagNames.indexOf(key)
      if (index === -1) throw new Error(`${name}: unknown prop bag ${key}`)
      return index
    })
    const inherited = Object.assign({}, ...bagIndices.map((i) => encodedPropBags[i]))
    for (const key of omittedBagProps) delete inherited[key]
    const own = Object.entries(encodeProps(spec.ownProps)).filter(([key, value]) =>
      JSON.stringify(value) !== JSON.stringify(inherited[key]))
    const encodedEntry = [
      entry.required,
      entry.dataShape,
      entry.dataAccessors,
      bagIndices,
      Object.fromEntries(own),
      ...(omittedBagProps.length > 0 ? [omittedBagProps] : []),
    ]
    // The emitted decoder rebuilds each chart from bags, omissions, and own
    // props. Prove here that it reproduces the composed registry entry, so a
    // future composition rule cannot make the runtime map disagree silently.
    const decoded = Object.assign(
      {},
      ...spec.propBags.map((propBag) => propBags[propBag]),
    )
    for (const propName of omittedBagProps) delete decoded[propName]
    Object.assign(decoded, spec.ownProps)
    const decodedShape = Object.fromEntries(
      Object.entries(decoded).map(([propName, propSpec]) => [
        propName,
        propSpec.enum
          ? { type: propSpec.type, enum: [...propSpec.enum] }
          : { type: propSpec.type },
      ]),
    )
    for (const propName of new Set([
      ...Object.keys(decodedShape),
      ...Object.keys(entry.props),
    ])) {
      if (
        JSON.stringify(decodedShape[propName]) !==
        JSON.stringify(entry.props[propName])
      ) {
        throw new Error(
          `${name}.${propName}: the encoded validation map would decode to a ` +
            "different prop than composeProps() produces",
        )
      }
    }
    return `  /* ${name} */ ${JSON.stringify(encodedEntry)}`
  })
  const customBag = encodedPropBags.length
  const customEntries = (custom?.entries ?? []).map(({ required, own }) => [
    required, "none", [], [customBag], encodeProps(own),
  ])
  if (custom) encodedPropBags.push(encodeProps(custom.common))
  const customNames = custom?.entries.map(entry => entry.name) ?? []
  // Recipes expose a narrower JSON surface than their custom chart hosts.
  // Encode only their declared props, including the fixed recipe identifier.
  for (const { function: { name, parameters } } of recipeTools) {
    const { recipeId, ...props } = parameters.properties
    customNames.push(name)
    customEntries.push([
      parameters.required,
      "array",
      [],
      [],
      encodeProps({
        recipeId: { type: recipeId.type, enum: [recipeId.const] },
        ...props,
      }),
    ])
  }
  return `/**
 * AUTO-GENERATED from chartSpecs.ts by scripts/regenerate-schema.ts.
 * Do not edit by hand; run \`npm run docs:chart-specs:schema\`.
 */
import type { ComponentSpec, PropDef } from "./validateProps"
import type { DataShape, PropType } from "./chartSpecCore"
import { KNOWN_CHART_COMPONENTS } from "./knownChartComponents"

type EncodedProp = number | readonly [number, number]
type EncodedComponent = readonly [
  readonly string[],
  DataShape,
  readonly string[],
  readonly number[],
  Readonly<Record<string, EncodedProp>>,
  (readonly string[])?
]

const PROP_TYPES = ${JSON.stringify(propTypes)} as const
const PROP_ENUMS = ${JSON.stringify(propEnums)} as const
const ENCODED_PROP_BAGS = ${JSON.stringify(encodedPropBags)} as const

// Entries share the generated name registry's order. Chart names are stored
// once even when a consumer uses both validation and accessibility auditing.
const ENCODED_VALIDATION_MAP = [
${chartLines.join(",\n")}
] as const

function decodeProp(encoded: EncodedProp): PropDef {
  const [typeIndex, enumIndex] = Array.isArray(encoded)
    ? encoded
    : [encoded, undefined]
  const encodedType = PROP_TYPES[typeIndex] as PropType | readonly PropType[]
  const type: PropType | PropType[] = Array.isArray(encodedType)
    ? [...encodedType]
    : (encodedType as PropType)
  return enumIndex === undefined
    ? { type }
    : { type, enum: [...PROP_ENUMS[enumIndex]] }
}

function createValidationMap(rows: readonly EncodedComponent[], names: readonly string[]): Record<string, ComponentSpec> {
  return Object.fromEntries(
    rows.map(
      (
        [required, dataShape, dataAccessors, propBags, ownProps, omitted],
        index
      ) => {
        const encodedProps = Object.assign(
          {},
          ...propBags.map((index) => ENCODED_PROP_BAGS[index])
        ) as Record<string, EncodedProp>
        // Bag props the chart's public type omits (ChartSpec.omitBagProps).
        for (const propName of omitted ?? []) delete encodedProps[propName]
        Object.assign(encodedProps, ownProps)
        return [
          names[index],
          {
            required: [...required],
            dataShape,
            dataAccessors: [...dataAccessors],
            props: Object.fromEntries(
              Object.entries(encodedProps).map(([propName, encoded]) => [
                propName,
                decodeProp(encoded)
              ])
            )
          }
        ]
      }
    )
  )
}

// Decoding only allocates this module's own data. Let consumers that use
// lightweight AI/a11y helpers discard the full validation catalog.
export const VALIDATION_MAP = /* @__PURE__ */ createValidationMap(ENCODED_VALIDATION_MAP, KNOWN_CHART_COMPONENTS)
export const CUSTOM_CHART_VALIDATION = /* @__PURE__ */ createValidationMap(
  ${JSON.stringify(customEntries)}, ${JSON.stringify(customNames)}
)
`
}

/**
 * Serialize the compact chart-name registry used by config serialization.
 * Generating it alongside the richer artifacts keeps the root bundle lean
 * without introducing a second hand-maintained chart catalog.
 */
export function generateKnownChartComponentsModule(chartSpecs, validationMap) {
  const textProps = ["title", "description", "summary"]
  const unsupportedText = Object.fromEntries(
    textProps.map((prop) => [
      prop,
      Object.keys(chartSpecs).filter((name) => !validationMap[name].props[prop]),
    ]),
  )
  return `/**
 * AUTO-GENERATED from chartSpecs.ts by scripts/regenerate-schema.ts.
 * Do not edit by hand; run \`npm run docs:chart-specs:schema\`.
 *
 * This compact registry is separate from validation metadata:
 * config serialization and accessibility auditing only need chart names
 * and the supported text props, not the entire prop-validation catalog.
 */
export const KNOWN_CHART_COMPONENTS = ${JSON.stringify(Object.keys(chartSpecs), null, 2)} as const

const KNOWN_CHART_COMPONENT_SET: ReadonlySet<string> = /* @__PURE__ */ new Set(
  KNOWN_CHART_COMPONENTS,
)

export function isKnownChartComponent(componentName: string): boolean {
  return KNOWN_CHART_COMPONENT_SET.has(componentName)
}

export type AccessibilityTextProp = "title" | "description" | "summary"

const UNSUPPORTED_TEXT_COMPONENTS: Record<AccessibilityTextProp, readonly string[]> = ${JSON.stringify(unsupportedText, null, 2)}

export function supportsChartAccessibilityText(
  componentName: string,
  prop: AccessibilityTextProp
): boolean {
  return isKnownChartComponent(componentName) && !UNSUPPORTED_TEXT_COMPONENTS[prop].includes(componentName)
}
`
}

/**
 * Generate the small metadata projection consumed by Chart Clinic bundle
 * guidance. Definitions override the general family recommendation,
 * while other charts derive their facade and renderChart support directly
 * from ChartSpec.
 */
export function generateChartClinicMetadata(chartSpecs, chartDefinitions) {
  const metadata = {}
  for (const [name, spec] of Object.entries(chartSpecs)) {
    const definition = chartDefinitions[name]
    if (definition) {
      metadata[name] = {
        category: definition.chartFamily,
        recommendedImport: definition.runtime.implementation.module,
        ...(definition.metadata.support.server.mode === "render-chart"
          ? { serverImport: "semiotic/server" }
          : {}),
        docsRoute: definition.metadata.propDocs.route,
        definition: true,
      }
      continue
    }

    metadata[name] = {
      category: spec.category,
      recommendedImport: spec.importPath ?? `semiotic/${spec.category}`,
      ...(spec.docsRoute ? { docsRoute: spec.docsRoute } : {}),
      ...(spec.capabilities.supportsSSR
        ? { serverImport: "semiotic/server" }
        : {}),
    }
  }
  return metadata
}

/** Serialize Chart Clinic's projection as a deterministic runtime module. */
export function generateChartClinicMetadataModule(metadata) {
  const chartLines = Object.entries(metadata).map(
    ([name, entry]) => `  ${JSON.stringify(name)}: ${JSON.stringify(entry)}`,
  )
  return `/**
 * AUTO-GENERATED from chartSpecs.ts and chartDefinitions.ts by
 * scripts/regenerate-schema.ts.
 * Do not edit by hand; run \`npm run docs:chart-specs:schema\`.
 */
import type { ChartCategory } from "../charts/shared/chartSpecs"

interface ChartClinicMetadata {
  readonly category: ChartCategory
  readonly recommendedImport: string
  readonly serverImport?: "semiotic/server"
  readonly docsRoute?: string
  readonly definition?: true
}

export const CHART_CLINIC_METADATA: Readonly<Record<string, ChartClinicMetadata>> = {
${chartLines.join(",\n")}
}
`
}

/**
 * Generate the per-chart bucket entry for componentMetadata.cjs.
 * componentMetadata.cjs stores a category → name[] map; this returns
 * the (category, name) pair so the orchestrator can build the map.
 */
export function generateMetadataEntry(spec) {
  return { name: spec.name, category: spec.category }
}
