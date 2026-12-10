import type { ChartPropSpec } from "./chartSpecCore"

const INTRO_KIND_SCHEMA = { enum: ["auto", "grow", "scale", "fade", "reveal"] } as const

/** JSON form of `IntroConfig`: how marks enter on first render. */
export const INTRO_WIRE_SCHEMA = {
  oneOf: [
    { type: "boolean" },
    INTRO_KIND_SCHEMA,
    {
      type: "object",
      properties: {
        kind: INTRO_KIND_SCHEMA,
        stagger: { type: "number", minimum: 0, maximum: 0.9 },
        order: { enum: ["x", "y", "index"] },
        duration: { type: "number", minimum: 0 },
        delay: { type: "number", minimum: 0 },
        replayKey: { type: ["string", "number"] }
      },
      additionalProperties: false
    }
  ]
} as const

/** JSON form of `TravelDuration`: the steps of a duration scale. */
const TRAVEL_DURATION_WIRE_SCHEMA = {
  type: "array",
  minItems: 1,
  items: {
    type: "object",
    properties: {
      upTo: { type: "number", minimum: 0 },
      duration: { type: "number", minimum: 0 }
    },
    required: ["duration"],
    additionalProperties: false
  }
} as const

/** The `animate` prop: `true`, or timing plus an intro. */
export const ANIMATE_PROP_SPEC: ChartPropSpec = {
  type: ["boolean", "object"],
  description:
    'Animate marks on first render and on data change: true, or { duration?, easing?: "linear" | "ease-out", travelDuration?, intro? }. travelDuration (XY and ordinal charts): steps such as [{ upTo: 80, duration: 150 }, { duration: 300 }] that set the duration from how far marks move, in pixels, in place of duration. intro: false skips the entrance; a kind ("auto" | "grow" | "scale" | "fade" | "reveal") or { kind?, stagger?, order?, duration?, delay?, replayKey? } chooses it. "auto" is the chart\'s own entrance (bars grow, lines draw left to right, wedges sweep). stagger (0–0.9) starts marks one after another in order ("x" | "y" | "index"); a changed replayKey replays the intro. Reduced motion and server renders draw the final state.',
  schema: {
    oneOf: [
      { type: "boolean" },
      {
        type: "object",
        properties: {
          duration: { type: "number", minimum: 0 },
          easing: { enum: ["linear", "ease-out"] },
          travelDuration: TRAVEL_DURATION_WIRE_SCHEMA,
          intro: INTRO_WIRE_SCHEMA
        },
        additionalProperties: false
      }
    ]
  }
}
