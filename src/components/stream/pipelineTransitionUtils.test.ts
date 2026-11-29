import { afterEach, describe, expect, it, vi } from "vitest"
import {
  computeEasing,
  computeRawProgress,
  introSignature,
  now,
  resolveAnimateConfig
} from "./pipelineTransitionUtils"

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("transition utility runtime contracts", () => {
  it.each([undefined, "ease-out", "ease-out-cubic"] as const)(
    "uses cubic progress for %s easing",
    (easing) => {
      expect(computeEasing(0, easing)).toBe(0)
      expect(computeEasing(0.5, easing)).toBe(0.875)
      expect(computeEasing(1, easing)).toBe(1)
      expect(computeEasing(0.5, "linear")).toBe(0.5)
    }
  )

  it("prefers the host's monotonic clock", () => {
    vi.stubGlobal("performance", { now: () => 125.5 })
    vi.spyOn(Date, "now").mockReturnValue(1000)
    expect(now()).toBe(125.5)
  })

  it("supports hosts without a performance clock", () => {
    vi.stubGlobal("performance", undefined)
    vi.spyOn(Date, "now").mockReturnValue(1000)
    expect(now()).toBe(1000)
  })

  it("explicit false overrides legacy transitions without querying media", () => {
    const matchMedia = vi.fn()
    vi.stubGlobal("window", { matchMedia })
    expect(resolveAnimateConfig(false, { duration: 100 })).toEqual({
      transition: undefined,
      introEnabled: false,
      intro: null
    })
    expect(matchMedia).not.toHaveBeenCalled()
  })

  it("retains legacy transitions without enabling intro", () => {
    const transition = { duration: 100 }
    const resolved = resolveAnimateConfig(undefined, transition)
    expect(resolved.transition).toBe(transition)
    expect(resolved.introEnabled).toBe(false)
  })

  it("supports default animation in hosts without a window", () => {
    vi.stubGlobal("window", undefined)
    expect(resolveAnimateConfig(true, undefined)).toEqual({
      transition: { duration: 300 },
      introEnabled: true,
      intro: { kind: "auto", stagger: 0, order: undefined, duration: undefined, delay: 0, replayKey: undefined }
    })
  })

  it.each(["linear", "ease-out"] as const)(
    "preserves %s options and the intro opt-out",
    (easing) => {
      vi.stubGlobal("window", undefined)
      expect(
        resolveAnimateConfig({ duration: 120, easing, intro: false }, undefined)
      ).toEqual({
        transition: { duration: 120, easing },
        introEnabled: false,
        intro: null
      })
    }
  )

  it("respects the host's reduced-motion preference", () => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: true }) })
    expect(resolveAnimateConfig(true, undefined)).toEqual({
      transition: { duration: 300 },
      introEnabled: false,
      intro: null
    })
  })

  describe("intro settings", () => {
    const intro = (animate: Parameters<typeof resolveAnimateConfig>[0]) => {
      vi.stubGlobal("window", undefined)
      return resolveAnimateConfig(animate, undefined).intro
    }

    it("preserves an instant entrance independently of the update duration", () => {
      const resolved = resolveAnimateConfig({ duration: 400, intro: { duration: 0 } }, undefined)
      expect(resolved.intro?.duration).toBe(0)
      expect(resolved.transition?.duration).toBe(400)
    })

    it("accepts a kind, a config, or a boolean", () => {
      expect(intro({ intro: "fade" })).toMatchObject({ kind: "fade", stagger: 0, delay: 0 })
      expect(intro({ intro: { kind: "scale", stagger: 0.5, order: "y", duration: 900, delay: 120, replayKey: "a" } }))
        .toEqual({ kind: "scale", stagger: 0.5, order: "y", duration: 900, delay: 120, replayKey: "a" })
      expect(intro({ intro: true })).toMatchObject({ kind: "auto" })
      expect(intro({ intro: false })).toBeNull()
    })

    it("clamps stagger, drops unusable numbers, and warns on an unknown kind", () => {
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
      expect(intro({ intro: { stagger: 4 } })?.stagger).toBe(0.9)
      expect(intro({ intro: { stagger: -1, duration: -5, delay: Number.NaN } }))
        .toMatchObject({ stagger: 0, duration: undefined, delay: 0 })
      expect(intro({ intro: { kind: "spin" as never } })?.kind).toBe("auto")
      expect(String(warn.mock.calls[0][0])).toContain("spin")
      warn.mockRestore()
    })

    it("inherits duration and easing from a legacy transition the animate object leaves unset", () => {
      vi.stubGlobal("window", undefined)
      expect(resolveAnimateConfig({ intro: "fade" }, { duration: 800, easing: "linear" }).transition)
        .toEqual({ duration: 800, easing: "linear" })
      expect(resolveAnimateConfig({ duration: 200, intro: "fade" }, { duration: 800 }).transition)
        .toEqual({ duration: 200, easing: "ease-out" })
    })

    it("gives equal settings an equal signature", () => {
      const a = intro({ intro: { kind: "grow", stagger: 0.3, replayKey: 1 } })
      const b = intro({ intro: { kind: "grow", stagger: 0.3, replayKey: 1 } })
      const c = intro({ intro: { kind: "grow", stagger: 0.3, replayKey: 2 } })
      expect(introSignature(a)).toBe(introSignature(b))
      expect(introSignature(a)).not.toBe(introSignature(c))
      expect(introSignature(null)).toBe("")
    })
  })

  it("holds a delayed transition at zero until its start", () => {
    expect(computeRawProgress(50, { startTime: 100, duration: 200 })).toBe(0)
    expect(computeRawProgress(200, { startTime: 100, duration: 200 })).toBe(0.5)
  })
})
