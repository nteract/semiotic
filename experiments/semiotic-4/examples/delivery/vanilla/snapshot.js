import { mount } from "./scatter/chart.js"
import initial from "./scatter/delivery.json" with { type: "json" }
import revised from "./revised.json" with { type: "json" }

const section = document.querySelector("#snapshot")
const toggle = document.querySelector("#toggle")
const fallback = Array.from(section.children, (child) => child.cloneNode(true))
let url = initial.asset
let renderer
let chart

function start() {
  section.replaceChildren(...fallback.map((child) => child.cloneNode(true)))
  chart = mount(section, {
    artifactUrl: url, renderer,
    onChange: (state) => {
      document.querySelector("output").textContent = state.selected ?? "None"
    }
  })
}
start()
toggle.onclick = () => {
  if (chart) {
    chart.dispose()
    chart = undefined
    section.replaceChildren()
    toggle.textContent = "Mount"
  } else {
    start()
    toggle.textContent = "Unmount"
  }
}
document.querySelector("#renderer").onclick = () => {
  renderer = renderer === "svg" ? "canvas" : "svg"
  void chart?.update(url, renderer)
}
document.querySelector("#change").onclick = () => {
  url = url === initial.asset ? revised.asset : initial.asset
  void chart?.update(url, renderer)
}
document.querySelector("#missing").onclick = () => {
  url = "missing.json"
  void chart?.update(url, renderer)
}
