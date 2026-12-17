export interface ChartSpecLike {
  name: string
  description: string
  required: string[]
  dataShape?: unknown
  dataAccessors: string[]
  category: string
  importPath?: string
  docsRoute?: string
}

export interface PropSpecLike {
  type: string | string[]
  enum?: readonly unknown[]
  description?: string
  default?: unknown
  omitFromSchema?: boolean
}

export interface GeneratedSchemaToolEntry {
  type: "function"
  function: {
    name: string
    description: string
    "x-semiotic-import-path"?: string
    parameters: {
      type: "object"
      properties: Record<string, unknown>
      required: string[]
    }
  }
}

export interface GeneratedValidationMapEntry {
  required: string[]
  dataShape: unknown
  dataAccessors: string[]
  props: Record<string, { type: string | string[]; enum?: readonly unknown[] }>
}

export interface ChartClinicChartSpecLike extends ChartSpecLike {
  capabilities: { supportsSSR: boolean }
}

export interface ChartDefinitionLike {
  chartFamily: string
  runtime: { implementation: { module: string } }
  metadata: {
    support: { server: { mode: string } }
    propDocs: { route: string }
  }
}

export interface GeneratedChartClinicMetadataEntry {
  category: string
  recommendedImport: string
  serverImport?: "semiotic/server"
  docsRoute?: string
  definition?: true
}

export function generateSchemaToolEntry(
  spec: ChartSpecLike,
  composedProps: Record<string, PropSpecLike>
): GeneratedSchemaToolEntry

export function generateSchemaToolEntryFromChartDefinition(
  definition: {
    chartKind: string
    metadata: { description: string; importPath?: string }
    wire: { schema: { required: readonly string[] } }
    runtime: { propMetadata: Readonly<Record<string, PropSpecLike>> }
  }
): GeneratedSchemaToolEntry

export function generateValidationMapEntry(
  spec: ChartSpecLike,
  composedProps: Record<string, PropSpecLike>
): GeneratedValidationMapEntry

export function generateValidationMap<TSpec extends ChartSpecLike>(
  chartSpecs: Record<string, TSpec>,
  composeProps: (spec: TSpec) => Record<string, PropSpecLike>
): Record<string, GeneratedValidationMapEntry>

export function generateValidationMapModule(
  validationMap: Record<string, GeneratedValidationMapEntry>,
  chartSpecs: Record<string, ChartSpecLike>,
  propBags: Record<string, unknown>,
  custom?: {
    common: Record<string, unknown>
    entries: readonly {
      name: string
      required: readonly string[]
      own: Record<string, unknown>
    }[]
  },
  recipeTools?: readonly import("../../src/components/ai/builtInChartRecipes").BuiltInRecipeSchemaTool[]
): string

export function generateKnownChartComponentsModule(
  chartSpecs: Record<string, unknown>,
  validationMap: Record<string, GeneratedValidationMapEntry>
): string

export function generateChartClinicMetadata<TSpec extends ChartClinicChartSpecLike>(
  chartSpecs: Record<string, TSpec>,
  chartDefinitions: Readonly<Record<string, ChartDefinitionLike>>
): Record<string, GeneratedChartClinicMetadataEntry>

export function generateChartClinicMetadataModule(
  metadata: Record<string, GeneratedChartClinicMetadataEntry>
): string

export function generateMetadataEntry(spec: ChartSpecLike): {
  name: string
  category: string
}
