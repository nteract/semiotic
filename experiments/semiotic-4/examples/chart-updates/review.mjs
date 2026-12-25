import { mountHistogram, mountHeatmap, mountWaterfall } from "../../packages/layout-feed/charts.mjs"
import { mountLine } from "../../packages/static-host/dist/index.js"
import { mountScatterplot } from "../../packages/browser/dist/index.js"

const assets = __CHART_WASM__
const compiled = new Map()
function wasm(name) {
  if (!compiled.has(name)) compiled.set(name, WebAssembly.compile(Uint8Array.from(atob(assets[name]), ch => ch.charCodeAt(0))))
  return compiled.get(name)
}
const plot = { width: 370, height: 190 }
const get = id => document.getElementById(id)
const readings = [2, 5, 4, -2, 5, 8, 1, -3, 2, 7, 5, -1]
function reading(i) {
  return {id: "R" + (i + 1), step: "Step " + (i + 1), time: i + Math.floor(i / 3), value: readings[i % readings.length], category: i % 2 ? "South" : "North"}
}
function xy(row) { return { id: row.id, x: row.time, y: row.value } }
let history = []
let live, fresh
let busy = false
async function mount(host, animation) {
  const kind = get("kind").value
  const options = { source: await wasm(kind === "histogram" || kind === "heatmap" ? "counts" : kind),
    animationSource: await wasm("animation"), animation }
  const base = { data: history, plot, capacity: 8 }
  if (["histogram", "heatmap", "waterfall"].includes(kind)) options.viewSource = await wasm("rects")
  if (kind === "histogram") return mountHistogram(host, {...base, x: get("bin").value === "time" ? { bins: 5, step: 3 } : { bins: 5 }, xField: get("bin").value,
    categoryField: "category", valueField: "value", aggregation: get("measure").value}, options)
  if (kind === "heatmap") return mountHeatmap(host, {...base, x: { bins: 6 }, y: { bins: 4 }, xField: "time",
    yField: "value", valueField: "value", aggregation: get("measure").value}, options)
  if (kind === "waterfall") return mountWaterfall(host, {...base, x: get("positions").value, initialValue: 12}, options)
  if (kind === "scatterplot") return mountScatterplot(host, {...base, data: history.map(row => ({...xy(row), category: row.category})),
    axes: {x:{label:"Minute"}, y:{label:"Reading"}}, points:{radius:5,colors:{North:"#216c75",South:"#aa521e"}}}, options)
  const line = mountLine(host, {...base, data:history.map(xy), axes:{x:{label:"Minute"}, y:{label:"Reading"}}}, options)
  try { await line.ready; return line } catch (error) { line.dispose(); throw error }
}
async function update(reset) {
  if (busy) return
  busy = true
  for (const el of document.querySelectorAll("select,button")) el.disabled = true
  const kind = get("kind").value
  get("bin-label").hidden = kind !== "histogram"
  get("measure-label").hidden = kind !== "histogram" && kind !== "heatmap"
  get("positions-label").hidden = kind !== "waterfall"
  try {
    if (reset) {
      live?.dispose()
      live = undefined
      history = Array.from({length: 5}, (_,i) => reading(i))
      live = await mount(get("live"))
    } else {
      const batch = Array.from({length:3}, (_,j) => reading(history.length+j))
      const input = kind === "line" ? batch.map(xy) : kind === "scatterplot" ? batch.map(row => ({...xy(row), category:row.category})) : batch
      const receipt = await live.push(input)
      if (receipt && "error" in receipt) throw Error(receipt.error)
      history.push(...batch)
    }
    fresh?.dispose()
    fresh = await mount(get("fresh"), false)
    get("status").textContent = history.length + " observations supplied · " + Math.min(history.length,8) + " retained in each chart."
  } catch(error) {
    get("status").textContent = "Chart error. " + error.message
    throw error
  } finally {
    for (const el of document.querySelectorAll("select,button")) el.disabled = false
    get("push").disabled = !live
    busy = false
  }
}
for (const el of document.querySelectorAll("select")) el.onchange = () => update(true)
get("push").onclick = () => update(false)
get("reset").onclick = () => update(true)
window.addEventListener("pagehide", () => { live?.dispose(); fresh?.dispose() }, {once:true})
const params = new URLSearchParams(location.search)
for (const [id, field] of [["kind","chart"], ["bin","bin"], ["positions","x"], ["measure","measure"]]) {
  const select = get(id)
  const value = params.get(field)
  if ([...select.options].some(option => option.value === value)) select.value = value
}
await update(true)
