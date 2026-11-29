import React from "react"
import { act, fireEvent, render } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { TemporalHistogram } from "./RealtimeHistogram"
import { setupCanvasMock } from "../../../test-utils/canvasMock"
import type { Datum } from "../shared/datumTypes"

// A chart fed a controlled array that is replaced as new readings arrive.
// The pointer rests on a bar while that happens.
const readings = (count: number) => Array.from({ length: count }, (_unused, i) => ({ time: i, value: 1 + (i % 3) }))

describe("TemporalHistogram hover while its data updates", () => {
  let restore: () => void
  beforeEach(() => { restore = setupCanvasMock() })
  afterEach(() => restore())

  const chart = (data: Datum[], onHover?: (hover: Datum | null) => void) => (
    <TemporalHistogram
      data={data}
      binSize={10}
      timeAccessor="time"
      valueAccessor="value"
      timeExtent={[0, 300]}
      valueExtent={[0, 30]}
      width={300}
      height={100}
      margin={{ top: 0, right: 0, bottom: 0, left: 0 }}
      showAxes={false}
      onHover={onHover}
    />
  )
  const settle = () => act(async () => { await Promise.resolve() })
  const tooltipText = (container: HTMLElement) =>
    container.querySelector(".stream-frame-tooltip")?.textContent ?? null

  it("keeps the tooltip, with the new values, when the array changes length", async () => {
    const onHover = vi.fn()
    const view = render(chart(readings(250), onHover))
    await settle()
    // The first bin's column is x 0..10; its bar reaches up from the baseline.
    fireEvent.mouseMove(view.container.querySelector(".stream-xy-frame > div[role='img']")!, { clientX: 5, clientY: 95 })
    await settle()
    expect(tooltipText(view.container)).toContain("total:19")
    const hovers = onHover.mock.calls.length

    // More rows than before: the chart's derived buffer size changes with them.
    const next = readings(260).map((row) => (row.time < 10 ? { ...row, value: row.value + 1 } : row))
    view.rerender(chart(next, onHover))
    await settle()
    expect(tooltipText(view.container)).toContain("total:29")
    // The refresh is the chart's own: it is not reported as a new hover.
    expect(onHover.mock.calls.length).toBe(hovers)
  })

  it("drops the tooltip when the bar under the pointer is gone", async () => {
    const view = render(chart(readings(250)))
    await settle()
    fireEvent.mouseMove(view.container.querySelector(".stream-xy-frame > div[role='img']")!, { clientX: 5, clientY: 95 })
    await settle()
    expect(tooltipText(view.container)).not.toBeNull()
    view.rerender(chart(readings(260).filter((row) => row.time >= 10)))
    await settle()
    expect(tooltipText(view.container)).toBeNull()
  })
})
