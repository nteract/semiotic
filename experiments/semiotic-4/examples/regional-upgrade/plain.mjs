import { mountChart, staticFallback } from "@semiotic/static-host"
import { mountScatterplot } from "@semiotic/scatter-host"
import { linkReport, loadReport, reportFailure } from "./live.mjs"

const reports = JSON.parse(document.querySelector("#reports").textContent)
const live = id => document.querySelector("#" + id + " [data-static-live]")
const fallback = id => document.querySelector("#" + id + " [data-static-fallback]")
const button = document.querySelector("#correct")
const retry = document.querySelector("#retry")
const alert = document.querySelector("[role=alert]")
const selection = document.querySelector("#selection")
const options = { renderer: "svg", animation: false }
let shown = 0
let daily, regional, posted, unlink, attempt

function describeSelection({ selected }) {
  selection.textContent = button.disabled ? "" : selected
    ? "Selected region — " + selected.id : "Select a region to inspect it."
}

function preview() {
  button.disabled = true
  selection.textContent = ""
  for (const id of ["daily", "regional", "posted"]) {
    live(id).inert = true
    fallback(id).hidden = false
  }
}

function dispose() {
  attempt?.abort()
  unlink?.()
  for (const chart of [daily, regional, posted]) chart?.dispose()
  daily = regional = posted = unlink = undefined
}

function savePreview(id, frame) {
  const root = fallback(id)
  const image = root.querySelector("img")
  image.src = frame.image
  image.alt = frame.title
  root.querySelector("caption").textContent = frame.caption ?? frame.title
  root.querySelector("tbody").replaceChildren(...frame.rows.map(row => {
    const tr = document.createElement("tr")
    for (const value of row.cells ?? row) tr.insertCell().textContent = value
    return tr
  }))
}

async function present(index) {
  const trigger = document.activeElement
  function restoreFocus(target) {
    // WebKit can keep focus on a hidden button until another element takes it.
    if ((trigger === button || trigger === retry) &&
        (document.activeElement === document.body || document.activeElement === trigger)) target.focus()
  }
  preview()
  retry.hidden = alert.hidden = true
  attempt?.abort()
  attempt = new AbortController()
  const { signal } = attempt
  const snapshot = reports[index]
  const fail = error => {
    if (signal.aborted) return
    preview()
    dispose()
    alert.textContent = reportFailure(error)
    retry.hidden = alert.hidden = false
    restoreFocus(retry)
  }
  try {
    const next = await loadReport(snapshot, !!index, signal)
    if (signal.aborted) return
    unlink?.()
    unlink = undefined
    if (!daily) {
      daily = mountChart(live("daily"), next.daily, options)
      regional = mountChart(live("regional"), next.regional, { ...options, onChange: describeSelection })
      // A failed sibling can be retried while an earlier scatter mount is still loading.
      const container = document.createElement("div")
      live("posted").replaceChildren(container)
      const start = mountScatterplot(container, {
        ...next.posted.request, data: next.posted.data, idField: "id"
      }, { ...options, autoResize: true }).then(chart => {
        if (signal.aborted) chart.dispose()
        else posted = chart
      })
      await Promise.all([daily.ready, regional.ready, start])
    } else {
      await Promise.all([daily.update(next.daily), regional.update(next.regional)])
      if (signal.aborted) return
      const receipt = posted.setData(next.posted.data)
      if ("error" in receipt) throw Error(receipt.error)
    }
    if (signal.aborted) return
    const stop = await linkReport({ daily, regional, posted }, snapshot, fail)
    if (signal.aborted) return stop()
    unlink = stop
    const totals = staticFallback(snapshot.regional.fallback)
    savePreview("daily", staticFallback(snapshot.daily.fallback))
    savePreview("regional", totals)
    savePreview("posted", snapshot.posted.fallback)
    document.querySelector("#refund").textContent = snapshot.refund
    document.querySelector("a[download]").href = totals.image
    shown = index
    button.textContent = shown ? "Undo correction" : "Correct refund"
    button.disabled = false
    for (const id of ["daily", "regional", "posted"]) {
      fallback(id).hidden = true
      live(id).inert = false
    }
    describeSelection(regional.state())
    restoreFocus(button)
  } catch (error) { fail(error) }
}

button.onclick = () => present(1 - shown)
retry.onclick = () => present(shown)
window.addEventListener("pagehide", event => { if (!event.persisted) dispose() })
present(0)
