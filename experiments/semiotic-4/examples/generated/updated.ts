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
