export type SummaryKind = "line" | "histogram" | "frequency"
type Value = string | number | null
type Point = { label: string; value: number }
type Series = { kind: "frequency" | "histogram"; points: Point[] }
  | { kind: "line"; points: { label: string; value: number | null }[] }

export function columnSeries(values: readonly Value[], kind?: SummaryKind): Series | undefined {
  const present = values.filter((v): v is string | number => v != null && String(v).trim() !== "")
  if (present.length < 2) return
  const numbers = present.map(Number)
  if (kind === "frequency" || !numbers.every(Number.isFinite)) {
    if (kind && kind !== "frequency") return
    const counts = new Map<string, number>()
    for (const v of present) counts.set(String(v), (counts.get(String(v)) ?? 0) + 1)
    if (!kind && counts.size === present.length) return
    return { kind: "frequency", points: Array.from(counts, ([label, value]) => ({ label, value })) }
  }
  if (kind === "line") {
    return { kind, points: values.map((v, i) => ({
      label: String(i + 1), value: v == null || String(v).trim() === "" ? null : Number(v)
    })) }
  }
  let low = Infinity, high = -Infinity
  for (const n of numbers) { low = Math.min(low, n); high = Math.max(high, n) }
  if (low === high) return { kind: "histogram", points: [{ label: String(low), value: numbers.length }] }
  const bins = Math.min(12, Math.ceil(Math.sqrt(numbers.length)))
  const width = (high - low) / bins
  if (!(width > 0 && Number.isFinite(width))) return
  const boundaries = Array.from({ length: bins }, (_, i) => low + width * i)
  const points = boundaries.map((start, i) => ({
    label: "[" + start + ", " + (i === bins - 1 ? high + "]" : boundaries[i + 1] + ")"), value: 0
  }))
  for (const n of numbers) {
    let i = bins - 1
    while (i && n < boundaries[i]) i--
    points[i].value++
  }
  return { kind: "histogram", points }
}

// A compact chart has one keyboard stop. Its exact values open on demand,
// so the detail table never recursively constructs more column charts.
export function columnChart(host: HTMLElement, name: string, series?: Series) {
  const doc = host.ownerDocument
  const previous = host.querySelector<HTMLButtonElement>("button[data-column-chart]")
  if (!series) { previous?.remove(); return }
  const { points, kind } = series
  const button = previous ?? doc.createElement("button")
  const title = name + " " + kind
  button.dataset.columnChart = kind
  button.type = "button"
  button.style.cssText = "display:block;width:100%;max-width:8rem;min-width:2.75rem;padding:2px;border:none;background:transparent;color:var(--semiotic-table-accent,currentColor);cursor:pointer"
  button.setAttribute("aria-label", "View data table for " + title)
  button.setAttribute("aria-haspopup", "dialog")
  button.title = button.getAttribute("aria-label")!
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("viewBox", "0 0 96 28")
  svg.setAttribute("aria-hidden", "true")
  svg.style.cssText = "display:block;width:100%;height:28px"
  const line = kind === "line"
  let min = line ? Infinity : 0, max = -Infinity
  for (const { value } of points) {
    if (value === null) continue
    min = Math.min(min, value)
    max = Math.max(max, value)
  }
  const step = 94 / (points.length - Number(line))
  const path = doc.createElementNS(svg.namespaceURI, "path")
  path.setAttribute("fill", line ? "none" : "currentColor")
  if (line) { path.setAttribute("stroke", "currentColor"); path.setAttribute("stroke-width", "2") }
  if (line) path.setAttribute("stroke-linecap", "round")
  path.setAttribute("d", points.map(({ value }, i) => {
    if (value === null) return ""
    const x = 1 + step * i
    const h = min === max ? 13 : (value - min) / (max - min) * 26
    if (line) {
      const start = points[i - 1]?.value == null
      const isolated = start && points[i + 1]?.value == null
      return (start ? "M" : "L") + x + " " + (27 - h) + (isolated ? "h0" : "")
    }
    return "M" + x + " 27v-" + h + "h" + step * .85 + "v" + h + "Z"
  }).join(""))
  svg.append(path)
  button.replaceChildren(svg)
  if (!previous) host.append(button)
  button.onclick = () => {
    const dialog = doc.createElement("dialog")
    dialog.setAttribute("aria-label", title)
    dialog.style.cssText = "max-height:75vh;overflow:auto;color:var(--semiotic-table-text,CanvasText);background:var(--semiotic-table-background,Canvas)"
    const close = doc.createElement("button")
    close.type = "button"
    close.textContent = "Close"
    close.onclick = () => dialog.close()
    const table = doc.createElement("table")
    table.dataset.semioticTable = "detail"
    table.createCaption().textContent = title
    const header = table.createTHead().insertRow()
    for (const text of line ? ["Row", "Value"] : [kind === "frequency" ? "Category" : "Range", "Count"]) {
      const th = doc.createElement("th")
      th.scope = "col"
      th.textContent = text
      header.append(th)
    }
    const body = table.createTBody()
    for (const point of points) {
      const row = body.insertRow()
      row.insertCell().textContent = point.label
      row.insertCell().textContent = point.value === null ? "Missing" : String(point.value)
    }
    dialog.append(close, table)
    dialog.onclose = () => dialog.remove()
    host.append(dialog)
    dialog.showModal()
  }
}
