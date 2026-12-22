import { mountChart, staticFallback } from "@semiotic/static-host"
import { mountScatterplot } from "@semiotic/scatter-host"

const reports = await (await fetch("./reports.json")).json()
const first = reports[0]
const live = id => document.querySelector("#" + id + " [data-static-live]")
const fallback = id => document.querySelector("#" + id + " [data-static-fallback]")
const options = { renderer: "svg", animation: false }
const daily = mountChart(live("daily"), first.daily.request, { ...options, fallbackElement: fallback("daily") })
const regional = mountChart(live("regional"), first.regional.request, {
  ...options, fallbackElement: fallback("regional"),
  onChange({ selected }) {
    document.querySelector("#selection").textContent = selected
      ? "Selected region — " + selected.id : "Select a region to inspect it."
  }
})
const posted = await mountScatterplot(live("posted"), {
  ...first.posted.request, data: first.posted.data, idField: "id"
}, { ...options, autoResize: true })
fallback("posted").hidden = true
await Promise.all([daily.ready, regional.ready])

const button = document.querySelector("#correct")
let corrected = false
button.disabled = false
button.onclick = async () => {
  button.disabled = true
  const next = reports[Number(!corrected)]
  await Promise.all([daily.setRequest(next.daily.request), regional.setRequest(next.regional.request)])
  const receipt = posted.setData(next.posted.data)
  if ("error" in receipt) throw Error(receipt.error)
  document.querySelector("#refund").textContent = next.refund
  document.querySelector("a[download]").href = staticFallback(next.regional.fallback).image
  corrected = !corrected
  button.textContent = corrected ? "Undo correction" : "Correct refund"
  button.disabled = false
}

window.addEventListener("pagehide", event => {
  if (event.persisted) return
  for (const chart of [daily, regional, posted]) chart.dispose()
})
