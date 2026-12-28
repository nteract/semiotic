import React, { useCallback, useEffect, useState } from "react"

function reading(input, row) {
  if (!row) return "Ready for the first arrival."
  if (input.chart === "EventDropChart") {
    const start = row.window * input.spec.width
    return `${row.id} · event time ${row.time} · window [${start}, ${start + input.spec.width}) · watermark ${row.watermarkAtArrival} · ${row.status}`
  }
  if (input.chart === "GaltonBoardChart") return `${row.id} · yield ${row.value} · bin ${row.bin + 1} of ${input.spec.bins}`
  return `${row.label} · ${row.column ?? row.category} · ${row.amount}`
}

export function Arrivals({ view, chart, input, live, onError }) {
  const rows = view.request.data
  const phases = view.stages
  const length = phases?.length ?? rows.length
  const mechanical = live.prepare === "galtonView"
  const [count, setCount] = useState(length)
  const [playing, setPlaying] = useState(false)
  const show = useCallback(position => {
    try {
      chart.reset(view.frame(position))
      setCount(Math.ceil(position))
    } catch (reason) {
      setPlaying(false)
      onError(reason.message)
    }
  }, [chart, view, onError])
  const seek = useCallback(index => {
    setPlaying(false)
    show(index)
  }, [show])

  useEffect(() => {
    if (!playing) return
    const media = matchMedia("(prefers-reduced-motion: reduce)")
    const start = performance.now()
    const perItem = phases ? 1900 : mechanical ? 1100 : input.chart === "EventDropChart" ? 1300 : 620
    const duration = phases ? 1640 : mechanical ? 1020 : 510
    let frame, last
    function draw(now) {
      const elapsed = Math.max(0, now - start) / perItem
      const i = Math.floor(elapsed)
      if (i >= length) return seek(length)
      // Leave each reading at rest long enough to follow the cutoff.
      const t = Math.min(1, (elapsed - i) * perItem / duration)
      const position = i + (media.matches ? 1 : t)
      if (position !== last) show(position)
      last = position
      frame = requestAnimationFrame(draw)
    }
    frame = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(frame)
  }, [playing, input.chart, length, phases, mechanical, seek, show])

  return <div className="rt-arrivals" role="group" aria-label={phases ? "Batch phases" : "Arrival order"}>
    <div className="rt-tools">
      <button type="button" onClick={() => playing ? seek(count) : setPlaying(true)}>{playing ? "Pause" : phases ? "Replay batch" : "Replay arrivals"}</button>
      <button type="button" onClick={() => seek(0)} disabled={!count && !playing}>Start over</button>
      <button type="button" onClick={() => seek(count + 1)} disabled={count === length}>Step</button>
      <button type="button" onClick={() => seek(length)} disabled={count === length && !playing}>{phases ? "Show output" : "Show all"}</button>
      <label>{phases ? "Phase" : "Arrivals"} {count} of {length}
        <input type="range" min={0} max={length} value={count} onChange={e => seek(Number(e.target.value))} />
      </label>
    </div>
    <p className="rt-caption" aria-live={playing ? "off" : "polite"}>{phases ? ["Ready to charge", "Charge · hold unused stock aside", "Mix · watch the ingredient colors", "Combine · record product and loss", "Pour · separate the two outputs"][count]
      : mechanical && count ? rows[count - 1].label + " · " + rows[count - 1].bin + " right turns" : reading(input, rows[count - 1])}</p>
  </div>
}
