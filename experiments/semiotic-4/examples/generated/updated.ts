import type { MountedChart } from "@semiotic-experiment/static-host"
import type { FrameworkScatter } from "@semiotic-experiment/scatter-host/framework"
import type { StaticRequest } from "@semiotic-experiment/static-host"
import type { ScatterRequest } from "@semiotic-experiment/scatter-host"
import line from "./line/request.json"
import bar from "./bar/request.json"
import scatter from "./scatter/request.json"

export const populatedScatter = scatter as ScatterRequest

export const updated = {
  line: { ...line, rows: [...line.rows, { id: "extra-line", x: 12, y: 17 }] } as StaticRequest,
  bar: { ...bar, rows: [...bar.rows, { id: "extra-bar", category: "Additional", value: 17 }] } as StaticRequest,
  scatter: { ...scatter, commands: [...scatter.commands, { op: "append", expectedRevision: scatter.commands.length,
    row: { id: "extra-scatter", x: 7, y: 17 } }] } as ScatterRequest
}

export function tripFeed() {
  let line: MountedChart | null = null
  let bar: MountedChart | null = null
  let scatter: FrameworkScatter | null = null
  let sample = 0
  return {
    line(chart: MountedChart | null) { line = chart },
    bar(chart: MountedChart | null) { bar = chart },
    scatter(chart: FrameworkScatter | null) { scatter = chart },
    push() {
      if (!line || !bar || !scatter) return
      sample++
      void line.push({ id: "pushed-line-" + sample, x: sample + 7, y: 22 })
      void bar.push({ id: "pushed-bar-" + sample, category: "Sample " + sample, value: 11 })
      void scatter.push({ id: "pushed-scatter-" + sample, x: 4, y: 22 })
    }
  }
}
