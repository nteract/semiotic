import type { ChartPropSpec } from "./chartSpecCore"

const NUMBER_OR_STRING_SCHEMA = {
  type: ["number", "string"]
} as const

const TWO_NUMBER_TUPLE_SCHEMA = {
  type: "array",
  items: { type: "number" },
  minItems: 2,
  maxItems: 2
} as const

/** JSON-safe subset of `HatchFill` accepted by declarative style rules. */
export const HATCH_FILL_WIRE_SCHEMA = {
  type: "object",
  properties: {
    type: { const: "hatch" },
    background: { type: "string" },
    stroke: { type: "string" },
    lineWidth: { type: "number" },
    spacing: { type: "number" },
    angle: { type: "number" },
    lineOpacity: { type: "number" }
  },
  required: ["type"],
  additionalProperties: false
} as const

/** Serializable pictograms; datum callbacks are available only in React. */
export const PHYSICS_GLYPH_WIRE_SCHEMA = {
  type: "object",
  properties: {
    viewBox: TWO_NUMBER_TUPLE_SCHEMA,
    anchor: TWO_NUMBER_TUPLE_SCHEMA,
    parts: {
      type: "array",
      items: {
        type: "object",
        properties: {
          d: { type: "string" },
          fill: { type: "string" },
          stroke: { type: "string" },
          strokeWidth: { type: "number" },
          opacity: { type: "number" },
          strokeLinecap: { enum: ["butt", "round", "square"] },
          strokeLinejoin: { enum: ["miter", "round", "bevel"] }
        },
        required: ["d"],
        additionalProperties: false
      }
    }
  },
  required: ["parts"],
  additionalProperties: false
} as const

const UNIT_INTERVAL_SCHEMA = { type: "number", minimum: 0, maximum: 1 } as const

const FILL_PATTERN_ANCHOR_SCHEMA = { type: "string", enum: ["auto", "mark", "plot"] } as const

/**
 * JSON-safe `fillPattern`: a preset name, `"none"`, or a `FillPattern`
 * descriptor. A per-cell recipe function is available only in React.
 */
export const FILL_PATTERN_WIRE_SCHEMA = {
  oneOf: [
    { type: "string", enum: ["grid", "pulse", "none"] },
    {
      type: "object",
      properties: {
        cell: {
          oneOf: [
            {
              type: "string",
              enum: [
                "dot",
                "square",
                "circle",
                "triangle",
                "diamond",
                "star",
                "cross",
                "wye",
                "chevron"
              ]
            },
            PHYSICS_GLYPH_WIRE_SCHEMA
          ]
        },
        pitch: {
          oneOf: [{ type: "number", exclusiveMinimum: 0 }, TWO_NUMBER_TUPLE_SCHEMA]
        },
        size: { type: "number", exclusiveMinimum: 0 },
        scale: { type: "number", exclusiveMinimum: 0 },
        color: { type: "string" },
        opacity: {
          oneOf: [
            UNIT_INTERVAL_SCHEMA,
            {
              type: "object",
              properties: {
                from: UNIT_INTERVAL_SCHEMA,
                to: UNIT_INTERVAL_SCHEMA,
                direction: {
                  type: "string",
                  enum: ["up", "down", "left", "right", "outward", "inward"]
                }
              },
              required: ["from", "to"],
              additionalProperties: false
            }
          ]
        },
        background: { type: "string" },
        backgroundOpacity: UNIT_INTERVAL_SCHEMA,
        density: {
          oneOf: [
            UNIT_INTERVAL_SCHEMA,
            {
              type: "object",
              properties: {
                from: UNIT_INTERVAL_SCHEMA,
                to: UNIT_INTERVAL_SCHEMA,
                direction: {
                  type: "string",
                  enum: ["up", "down", "left", "right", "outward", "inward"]
                },
                order: { type: "string", enum: ["ordered", "random"] },
                edge: { type: "boolean" }
              },
              required: ["from", "to"],
              additionalProperties: false
            }
          ]
        },
        fit: { type: "string", enum: ["whole", "center"] },
        anchor: {
          oneOf: [
            FILL_PATTERN_ANCHOR_SCHEMA,
            { type: "array", items: FILL_PATTERN_ANCHOR_SCHEMA, minItems: 2, maxItems: 2 }
          ]
        },
        padding: { type: "number", minimum: 0 },
        snap: { type: "boolean" },
        motion: {
          oneOf: [
            { type: "boolean" },
            {
              type: "object",
              properties: {
                period: { type: "number", exclusiveMinimum: 0 },
                amount: UNIT_INTERVAL_SCHEMA
              },
              additionalProperties: false
            }
          ]
        }
      },
      additionalProperties: false
    }
  ]
} as const

/** JSON-safe declarative threshold; predicate functions remain React-only. */
function thresholdSchema(axes: readonly string[]) {
  return {
    oneOf: [
      { type: "boolean" },
      {
        type: "object",
        properties: {
          axis: { type: "string", enum: axes },
          field: { type: "string" },
          gt: { type: "number" },
          gte: { type: "number" },
          lt: { type: "number" },
          lte: { type: "number" },
          eq: NUMBER_OR_STRING_SCHEMA,
          ne: NUMBER_OR_STRING_SCHEMA,
          within: TWO_NUMBER_TUPLE_SCHEMA,
          outside: TWO_NUMBER_TUPLE_SCHEMA,
          in: {
            type: "array",
            items: NUMBER_OR_STRING_SCHEMA
          }
        },
        additionalProperties: false
      }
    ]
  } as const
}

export const STYLE_RULE_WHEN_WIRE_SCHEMA = /* @__PURE__ */ thresholdSchema(["x", "y", "value"])

/** Nested authoring contract shared by every chart with wired `styleRules`. */
export const STYLE_RULES_WIRE_SCHEMA = {
  items: {
    type: "object",
    properties: {
      id: { type: "string" },
      label: { type: "string" },
      when: STYLE_RULE_WHEN_WIRE_SCHEMA,
      style: {
        type: "object",
        properties: {
          mark: {
            type: "string",
            enum: [
              "circle",
              "halo",
              "faceted",
              "pill",
              "diamond",
              "square",
              "triangle",
              "hexagon"
            ]
          },
          glyph: PHYSICS_GLYPH_WIRE_SCHEMA,
          fill: {
            oneOf: [{ type: "string" }, HATCH_FILL_WIRE_SCHEMA]
          },
          fillOpacity: { type: "number" },
          fillPattern: FILL_PATTERN_WIRE_SCHEMA,
          dataState: { type: "string", enum: ["settled", "pending", "projected"] },
          stroke: { type: "string" },
          strokeWidth: { type: "number" },
          strokeDasharray: { type: "string" },
          opacity: { type: "number" },
          cursor: { type: "string" }
        },
        additionalProperties: false
      }
    },
    required: ["style"],
    additionalProperties: false
  }
} as const

/**
 * Shared chart-registry prop for the serializable `StyleRule` contract.
 * React callers may additionally use predicate `when` and functional `style`
 * values; those function variants are absent from JSON Schema.
 */
export const STYLE_RULES_PROP_SPEC = {
  type: "array",
  description:
    "Ordered declarative style rules; matching styles merge in order and the last value wins per property. Wire configs accept boolean/declarative-threshold `when` values and object styles (including cursor, solid or HatchFill fill, a fillPattern that lays the fill color down as a lattice of whole cells such as squares, and dataState). dataState marks data as \"settled\" (final, the default), \"pending\" (still arriving) or \"projected\" (estimated); each mark type draws the state in its own color: filled marks solid, a shaded grid that pulses, or a shaded grid with a dashed outline; lines solid, faded, or dashed; points filled, faint, or lightly filled with a dashed outline. A theme's dataStates replaces any of those looks. Other keys set by the rules win over the state's look, and \"settled\" resets an earlier rule. Predicate and style functions are React-only.",
  schema: STYLE_RULES_WIRE_SCHEMA
} as const satisfies ChartPropSpec

/** Only the bar family evaluates rules against the drawn category order. */
export const BAR_STYLE_RULES_PROP_SPEC = {
  ...STYLE_RULES_PROP_SPEC,
  schema: {
    items: {
      ...STYLE_RULES_WIRE_SCHEMA.items,
      properties: {
        ...STYLE_RULES_WIRE_SCHEMA.items.properties,
        when: /* @__PURE__ */ thresholdSchema(["x", "y", "value", "index", "indexFromEnd"])
      }
    }
  }
} as const satisfies ChartPropSpec
