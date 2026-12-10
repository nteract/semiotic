import { describe, expect, it } from "vitest"
import { OrdinalStyleResolver } from "./OrdinalStyleResolver"
import type { OrdinalPipelineConfig } from "./ordinalTypes"

const baseConfig: OrdinalPipelineConfig = {
  chartType: "bar",
  windowSize: 500,
  windowMode: "sliding",
  extentPadding: 0.05,
  projection: "vertical"
}

describe("OrdinalStyleResolver", () => {
  it("treats inherited barColors keys as unmapped categories", () => {
    const resolver = new OrdinalStyleResolver()

    expect(
      resolver.resolvePieceStyle(
        { ...baseConfig, barColors: {} },
        { category: "constructor" },
        "constructor"
      )
    ).toEqual({ fill: "#007bff" })
  })

  it("uses the gradient tip only for a bar with an inherited state color", () => {
    const resolver = new OrdinalStyleResolver()
    const config = {
      ...baseConfig,
      colorScheme: ["#ff9900"],
      gradientFill: { stops: [{ offset: 0, color: "#3366cc" }, { offset: 1, color: "#99bbee" }] },
      pieceStyle: () => ({ dataState: "projected" as const })
    }
    const datum = { category: "A" }
    expect(resolver.resolvePieceStyle(config, datum, "A").fill).toBe("#3366cc")
    expect(resolver.resolvePieceStyle({
      ...config, pieceStyle: () => ({ dataState: "projected", fill: "#b32480" })
    }, datum, "A").fill).toBe("#b32480")
    expect(resolver.resolvePieceStyle({ ...config, chartType: "point" }, datum, "A").fill).toBe("#ff9900")
  })

  it("keeps own barColors entries authoritative", () => {
    const resolver = new OrdinalStyleResolver()

    expect(
      resolver.resolvePieceStyle(
        { ...baseConfig, barColors: { constructor: "#123456" } },
        { category: "constructor" },
        "constructor"
      )
    ).toEqual({ fill: "#123456" })
  })
})
