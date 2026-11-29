import { describe, expect, it } from "vitest"
import { auditAccessibility, type A11yFinding } from "./auditAccessibility"
import { declaredDataStates, declaredTextureFill, declaresMovingTexture } from "./auditAccessibilityStyles"

const data = [{ category: "a", value: 3 }, { category: "b", value: 5 }]
const audit = (props: Record<string, unknown>, component = "BarChart") =>
  auditAccessibility(component, { data, title: "Throughput", ...props })
const find = (props: Record<string, unknown>, id: string, component?: string): A11yFinding | undefined =>
  audit(props, component).findings.find((finding) => finding.id === id)

const projected = [{ when: { field: "category", eq: "b" }, style: { dataState: "projected" } }]
const pending = [{ style: { dataState: "pending" } }]

describe("what a config declares", () => {
  it("lists the states, other than settled data, that its rules set", () => {
    expect(declaredDataStates({ styleRules: [...projected, ...pending] })).toEqual(["projected", "pending"])
    expect(declaredDataStates({ styleRules: [{ style: { dataState: "settled" } }] })).toEqual([])
    expect(declaredDataStates({ styleRules: [{ style: () => ({ dataState: "pending" }) }] })).toEqual([])
    expect(declaredDataStates({})).toEqual([])
  })

  it("counts a state as a texture", () => {
    expect(declaredTextureFill({ styleRules: projected })).toBe("dataState")
    expect(declaredTextureFill({ styleRules: [{ style: { fillPattern: "grid", dataState: "projected" } }] })).toBe("fillPattern")
    expect(declaredTextureFill({ styleRules: [{ style: { dataState: "settled" } }] })).toBeNull()
  })

  it("knows which textures move", () => {
    expect(declaresMovingTexture({ styleRules: pending })).toBe(true)
    expect(declaresMovingTexture({ styleRules: [{ style: { fillPattern: "pulse" } }] })).toBe(true)
    expect(declaresMovingTexture({ styleRules: [{ style: { fillPattern: { motion: true } } }] })).toBe(true)
    expect(declaresMovingTexture({ styleRules: [{ style: { fillPattern: { motion: { period: 900 } } } }] })).toBe(true)
    expect(declaresMovingTexture({ styleRules: projected })).toBe(false)
    expect(declaresMovingTexture({ styleRules: [{ style: { fillPattern: "grid" } }] })).toBe(false)
    expect(declaresMovingTexture({ styleRules: [{ style: { fillPattern: { motion: false } } }] })).toBe(false)
  })
})

describe("auditAccessibility with data states", () => {
  const id = "understandable.data-state-explained"

  it("warns when a state is drawn but never explained in text", () => {
    const finding = find({ styleRules: projected }, id)!
    expect(finding.status).toBe("warn")
    expect(finding.message).toContain("projected")
    expect(finding.fix).toContain("dataStateLegend")
  })

  it("asks for a check, not a fix, once there is a description or summary", () => {
    expect(find({ styleRules: projected, description: "Bars after June are projected." }, id)!.status).toBe("manual")
    expect(find({ styleRules: projected, summary: "June is a projection." }, id)!.status).toBe("manual")
  })

  it("names every state in use", () => {
    expect(find({ styleRules: [...projected, ...pending] }, id)!.message).toContain("projected and pending")
  })

  it("says nothing for settled data or no rules", () => {
    expect(find({}, id)).toBeUndefined()
    expect(find({ styleRules: [{ style: { dataState: "settled" } }] }, id)).toBeUndefined()
  })

  it("treats a projected state as uncertainty to explain", () => {
    expect(find({ styleRules: projected }, "understandable.uncertainty")?.status).toBe("manual")
    expect(find({ styleRules: pending }, "understandable.uncertainty")).toBeUndefined()
  })

  it("treats pending data as motion: flashing to check and animation to control", () => {
    expect(find({ styleRules: pending }, "perceivable.seizure-risk")!.message).toContain("pending data state")
    const motion = find({ styleRules: pending }, "flexible.reduced-motion")!
    expect(motion.status).toBe("warn")
    expect(motion.message).toContain("animates continuously")
    // A still chart keeps the built-in pass.
    expect(find({ styleRules: projected }, "flexible.reduced-motion")!.status).not.toBe("warn")
  })

  it("reports the state as the texture in use when color also encodes meaning", () => {
    const finding = find({ styleRules: projected, colorBy: "category" }, "flexible.textures-adjustable")!
    expect(finding.message).toContain("dataState")
  })
})
