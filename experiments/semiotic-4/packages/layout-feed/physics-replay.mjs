// Replays use Plot so the visible bodies, tooltip, hit areas and table
// change together on a seek. Time is the sole input to each frame.
import { settledView } from "./settled-view.mjs"

const text = (x, y, value, size = 13) => ({ shape: "text", x, y, text: value, fontSize: size, fill: "text" })
const dot = (x, y, radius, fill) => ({ shape: "point", x, y, radius, fill })
const line = (points, stroke, strokeWidth = 1) => ({ shape: "path", points, stroke, strokeWidth })
const clamp = n => Math.min(1, Math.max(0, n))
const mix = (a, b, t) => a + (b - a) * t
const ease = t => t * t * (3 - 2 * t)
const layout = ({ rows }) => rows.map(({ id, datum }) => ({ id, x: datum.cx, y: datum.cy }))
const bead = (x, y, radius, color) => [
  dot(x, y, radius, color),
  { ...dot(x - radius * .3, y - radius * .35, radius * .26, "#ffffff"), opacity: .55 }
]

/** Show a single bounded charge as parcels. The declared combine, never the
 * animation, determines the amount of product and the loss. */
export function crucibleView({ spec }) {
  const { data, combines } = structuredClone(spec)
  settledView({ chart: "CrucibleChart", spec: { data, combines } })
  const total = data.reduce((n, row) => n + row.amount, 0)
  if (combines.length !== 1 || data.length > 6 || total > 64 || data.some(row => !row.amount))
    throw RangeError("Replay one combine with up to six positive lots and 64 units. Use settledView for larger ledgers.")
  const [{ product, sources, loss }] = combines
  const colors = ["#b65b29", "#657d94", "#347361", "#7c53a2", "#bf4867", "#2764a5"]
  const lots = data.map(({ id, amount }, i) => ({ id, amount, fill: colors[i],
    y: 50 + (i + .5) * 258 / data.length, used: sources.includes(id) }))
  const charge = lots.reduce((n, lot) => n + (lot.used ? lot.amount : 0), 0)
  const outputRows = Math.ceil(Math.max(loss, charge - loss) / 6)
  const inputRows = Math.ceil(Math.max(...lots.map(lot => lot.amount)) / 6)
  const radius = Math.min(10, 29 / outputRows, Math.min(20, 72 / data.length) / inputRows)
  const shelf = Math.min(23, 85 / data.length)
  const packed = (i, n, cx, cy, columns) => {
    const start = i - i % columns
    return [cx + (i % columns - (Math.min(n - start, columns) - 1) / 2) * radius * 2.15,
      cy + (Math.floor(i / columns) - (Math.ceil(n / columns) - 1) / 2) * radius * 2.15]
  }
  const stages = ["Charge", "Mix", "Combine", "Pour"]
  function frame(time) {
    if (!Number.isFinite(time) || time < 0 || time > stages.length) throw RangeError("Expected a phase between 0 and 4")
    let index = 0
    return lots.flatMap((lot, lotIndex) => Array.from({ length: lot.amount }, (_, i) => {
      const [x, y] = packed(i, lot.amount, 85, lot.y, 6)
      const unit = { id: "parcel-" + lotIndex + "-" + i, label: lot.id + " · unit " + (i + 1), amount: 1 }
      if (!lot.used) return { ...unit, state: "Unchanged", cx: x, cy: y, fill: lot.fill }
      const k = index++, turn = k * Math.PI * (3 - Math.sqrt(5)) + clamp(time - 1) * Math.PI * 1.5
      const distance = 83 * Math.sqrt((k + .5) / charge) * (1 - .28 * ease(clamp(time - 2)))
      const enter = ease(clamp(time * 1.45 - k / charge * .45))
      const leave = ease(clamp((time - 3) * 1.6 - k / charge * .6))
      const pooled = time >= 3, lost = k >= charge - loss
      const [endX, endY] = lost ? packed(k - charge + loss, loss, 520, 265, 6)
        : packed(k, charge - loss, 520, 124, 6)
      const number = lost ? k - (charge - loss) + 1 : k + 1
      return { ...unit, label: pooled ? (lost ? "Loss" : product) + " · unit " + number : unit.label,
        state: pooled ? lost ? "Lost" : "Product" : time < 1 ? "Charge" : "In vessel",
        fill: pooled ? lost ? "#945065" : "#ab7619" : lot.fill,
        cx: mix(mix(x, 300 + Math.cos(turn) * distance, enter), endX, leave),
        cy: mix(mix(y, 167 + Math.sin(turn) * distance, enter ** 2), endY, leave ** 2) }
    }))
  }
  return { mount: "mountPlot", kind: "plot", stages, frame, request: {
    title: "From ingredients to " + product, axes: false, plot: { width: 600, height: 330 },
    data: frame(4), x: "state", y: "amount", label: "label", layout,
    background() {
      return [text(85, 23, "Inputs"), text(300, 23, "Crucible"), text(520, 23, "Outputs"),
        ...lots.flatMap(lot => [text(85, lot.y - shelf - 6, lot.id + " · " + lot.amount),
          line([[18, lot.y + shelf], [152, lot.y + shelf]], lot.fill, 2)]),
        dot(300, 167, 109, "#d8e6e9"), dot(300, 167, 101, "#f3f7f7"),
        ...[1, .72].map(portion => ({ ...dot(300, 167, portion * 101, "none"), stroke: "#7796a2", dash: [4, 5] })),
        text(300, 301, charge + " units charged"),
        text(520, 61, product + " · " + (charge - loss)), text(520, 206, "Loss · " + loss),
        ...[116, 257].map(y => line([[448, y - 27], [448, y + 43], [592, y + 43], [592, y - 27]], "#76909c", 2))]
    },
    mark: ({ fill }, { x, y }) => bead(x, y, radius, fill)
  } }
}

/** Replay the actual L/R decisions from the Rust galton-sample command.
 * With one more bin than peg rows, final column = number of right turns. */
export function galtonView({ bins, balls, pegRows }) {
  if (!Number.isInteger(bins) || bins < 2 || bins > 8 || pegRows !== bins - 1 || !Array.isArray(balls) || !balls.length || balls.length > 64)
    throw RangeError("Expected 2–8 bins, one fewer peg row and 1–64 balls")
  const counts = Array(bins).fill(0), seen = new Set()
  const rows = balls.map(({ id, turns, bin }) => {
    if (!id || seen.has(id) || !Array.isArray(turns) || turns.length !== pegRows || turns.some(v => typeof v !== "boolean") ||
      turns.filter(Boolean).length !== bin) throw RangeError("Inconsistent mechanical trace")
    seen.add(id)
    return { id, turns: [...turns], bin, rank: counts[bin]++, label: turns.map(t => t ? "R" : "L").join(" ") }
  })
  const pitch = 440 / bins, dx = pitch / 2, dy = 166 / pegRows
  const radius = Math.min(8, 72 / Math.max(...counts))
  function frame(time) {
    if (!Number.isFinite(time) || time < 0 || time > rows.length) throw RangeError("Expected an arrival count within the sample")
    return rows.slice(0, Math.ceil(time)).map(({ id, label, turns, rank, bin }, i) => {
      const step = clamp(time - i) * (pegRows + 1), row = Math.min(pegRows, Math.floor(step)), t = step - row
      const x = 260 + turns.slice(0, row).reduce((n, right) => n + (right ? dx : -dx), 0)
      const y = 24 + dy * row
      return { id, label: id + " · " + label, bin, amount: 1, landed: time - i >= 1,
        cx: row === pegRows ? x : x + (turns[row] ? dx : -dx) * t,
        cy: mix(y, row === pegRows ? 349 - radius * (2 * rank + 1) : y + dy, t ** 2) }
    })
  }
  return { mount: "mountPlot", kind: "plot", frame, request: {
    title: "Seeded turns · right turns determine the bin", axes: false, plot: { width: 520, height: 382 },
    data: frame(rows.length), x: "bin", y: "amount", label: "label", layout,
    background: ({ rows: present }) => [
      ...Array.from({ length: pegRows }, (_, row) => Array.from({ length: row + 1 }, (_, i) =>
        dot(260 + (2 * i - row) * dx, 24 + dy * row + radius + 3, 3, "#637a90"))).flat(),
      ...counts.map((_, i) => text(40 + (i + .5) * pitch, 368,
        i + "R · " + present.filter(row => row.datum.bin === i && row.datum.landed).length, 11)),
      ...Array.from({ length: bins + 1 }, (_, i) => line([[40 + i * pitch, 196], [40 + i * pitch, 350]], "#bac9d5")),
      line([[40, 350], [480, 350]], "#627e8e")
    ],
    mark: (_, { x, y }) => bead(x, y, radius, "#087c81")
  } }
}
