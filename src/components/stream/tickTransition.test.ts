import { scaleBand, scaleLinear, scaleLog, scaleTime } from "d3-scale"
import { describe, expect, it } from "vitest"
import { tweenTicks } from "./tickTransition"

describe("tick transitions", () => {
  it.each([scaleLinear(), scaleLog()])("joins by value and projects through both scales", scale => {
    const from = scale.domain([1, 100]).range([100, 0])
    const to = from.copy().domain([1, 200])
    const ticks = (s: typeof scale, values: number[]) =>
      values.map(value => ({ value, pixel: s(value), label: "same" }))
    const [kept, enter, exit] = tweenTicks(
      { ticks: ticks(from, [50, 100]), scale: from },
      { ticks: ticks(to, [100, 200]), scale: to }, 0.25
    )
    for (const tick of [kept, enter, exit]) {
      expect(tick.pixel).toBeCloseTo(from(tick.value) * 0.75 + to(tick.value) * 0.25)
    }
    expect(kept.opacity).toBeUndefined()
    expect(enter.opacity).toBe(0.25)
    expect(exit).toMatchObject({ opacity: 0.75, exiting: true })
  })

  it("matches distinct Date objects by time even when formatting changes", () => {
    const scale = scaleTime().domain([0, 1000]).range([0, 100])
    const ticks = [{ value: new Date(500), pixel: 50, label: "before" }]
    expect(tweenTicks({ ticks, scale }, {
      ticks: [{ value: new Date(500), pixel: 25, label: "after" }],
      scale: scale.copy().domain([0, 2000])
    }, 0.5)).toMatchObject([{ pixel: 37.5, label: "after" }])
  })

  it("slides reordered categories and fades missing bands in place", () => {
    const state = (domain: string[]) => {
      const scale = scaleBand().domain(domain).range([0, 100])
      return { scale, ticks: domain.map(value => ({ value, label: value, pixel: scale(value)! + 25 })) }
    }
    expect(tweenTicks(state(["A","B"]), state(["B","C"]), 0.5)).toMatchObject([
      { value: "B", pixel: 50 },
      { value: "C", pixel: 75, opacity: 0.5 },
      { value: "A", pixel: 25, opacity: 0.5, exiting: true }
    ])
  })
})
