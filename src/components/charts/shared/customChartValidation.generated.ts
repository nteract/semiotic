// Generated from the public CustomChart props by scripts/regenerate-schema.ts.
import type { ComponentSpec, PropDef } from "./validateProps"

const common: Record<string, PropDef> = {
  "layout": {
    "type": "function"
  },
  "layoutConfig": {
    "type": "object"
  },
  "onLayoutError": {
    "type": "function"
  },
  "recipe": {
    "type": "object"
  },
  "recipeId": {
    "type": "string"
  },
  "enableHover": {
    "type": "boolean"
  },
  "annotations": {
    "type": "array"
  },
  "colorBy": {
    "type": [
      "string",
      "function"
    ]
  },
  "colorScheme": {
    "type": [
      "string",
      "array",
      "object"
    ]
  },
  "tooltip": {
    "type": [
      "boolean",
      "string",
      "object",
      "function"
    ],
    "enum": [
      "multi"
    ]
  },
  "frameProps": {
    "type": "object"
  },
  "mode": {
    "type": "string",
    "enum": [
      "context",
      "mobile",
      "primary",
      "sparkline"
    ]
  },
  "width": {
    "type": "number"
  },
  "height": {
    "type": "number"
  },
  "margin": {
    "type": [
      "number",
      "object"
    ]
  },
  "responsiveWidth": {
    "type": "boolean"
  },
  "responsiveHeight": {
    "type": "boolean"
  },
  "maxDevicePixelRatio": {
    "type": "number"
  },
  "responsiveRules": {
    "type": "array"
  },
  "mobileSemantics": {
    "type": "object"
  },
  "mobileInteraction": {
    "type": [
      "boolean",
      "object"
    ]
  },
  "className": {
    "type": "string"
  },
  "title": {
    "type": "string"
  },
  "selection": {
    "type": "object"
  },
  "linkedHover": {
    "type": [
      "string",
      "boolean",
      "object"
    ]
  },
  "linkedBrush": {
    "type": [
      "string",
      "object"
    ]
  },
  "onObservation": {
    "type": "function"
  },
  "chartId": {
    "type": "string"
  },
  "loading": {
    "type": "boolean"
  },
  "loadingLabel": {
    "type": "string"
  },
  "loadingContent": {
    "type": [
      "string",
      "number",
      "boolean",
      "object"
    ]
  },
  "emptyContent": {
    "type": [
      "string",
      "number",
      "boolean",
      "object"
    ]
  },
  "color": {
    "type": "string"
  },
  "stroke": {
    "type": "string"
  },
  "strokeWidth": {
    "type": "number"
  },
  "opacity": {
    "type": "number"
  },
  "description": {
    "type": "string"
  },
  "summary": {
    "type": "string"
  },
  "accessibleTable": {
    "type": [
      "boolean",
      "object"
    ]
  },
  "onClick": {
    "type": "function"
  },
  "hoverHighlight": {
    "type": [
      "boolean",
      "string"
    ],
    "enum": [
      "series"
    ]
  },
  "hoverRadius": {
    "type": "number"
  },
  "pointIdAccessor": {
    "type": [
      "string",
      "function"
    ]
  },
  "dataIdAccessor": {
    "type": [
      "string",
      "function"
    ]
  },
  "emphasis": {
    "type": "string",
    "enum": [
      "primary",
      "secondary"
    ]
  },
  "autoPlaceAnnotations": {
    "type": [
      "boolean",
      "object"
    ]
  },
  "animate": {
    "type": [
      "boolean",
      "object"
    ]
  },
  "axisExtent": {
    "type": "string",
    "enum": [
      "exact",
      "nice",
      "rounded"
    ]
  }
}

export const CUSTOM_CHART_VALIDATION: Record<string, ComponentSpec> = {
  XYCustomChart: { required: ["data","layout"], dataShape: "none", dataAccessors: [], props: { ...common, data: {"type":"array"}, xExtent: {"type":"array"}, yExtent: {"type":"array"}, showAxes: {"type":"boolean"}, showGrid: {"type":"boolean"}, showLegend: {"type":"boolean"}, legend: {"type":["string","number","boolean","object"]}, legendInteraction: {"type":"string","enum":["highlight","isolate","none"]}, legendPosition: {"type":"string","enum":["bottom","left","right","top"]}, xLabel: {"type":"string"}, yLabel: {"type":"string"}, xFormat: {"type":"function"}, yFormat: {"type":"function"} } },
  OrdinalCustomChart: { required: ["data","layout"], dataShape: "none", dataAccessors: [], props: { ...common, data: {"type":"array"}, categoryAccessor: {"type":["string","function"]}, valueAccessor: {"type":["string","function","array"]}, oExtent: {"type":"array"}, rExtent: {"type":"array"}, projection: {"type":"string","enum":["horizontal","radial","vertical"]}, showAxes: {"type":"boolean"}, showGrid: {"type":"boolean"} } },
  NetworkCustomChart: { required: ["nodes","edges","layout"], dataShape: "none", dataAccessors: [], props: { ...common, nodes: {"type":"array"}, edges: {"type":"array"}, perspective: {"type":["string","object"],"enum":["cabinet","dimetric","flat","isometric","military","pixel"]}, nodeIDAccessor: {"type":["string","function"]}, sourceAccessor: {"type":["string","function"]}, targetAccessor: {"type":["string","function"]} } },
  GeoCustomChart: { required: ["layout"], dataShape: "none", dataAccessors: [], props: { ...common, points: {"type":"array"}, areas: {"type":"array"}, lines: {"type":"array"}, projection: {"type":["function","string","object"],"enum":["albersUsa","equalEarth","equirectangular","mercator","naturalEarth","orthographic"]}, xAccessor: {"type":["string","function"]}, yAccessor: {"type":["string","function"]}, lineDataAccessor: {"type":["string","function"]} } },
}
