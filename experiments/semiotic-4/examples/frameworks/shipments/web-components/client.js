import { defineChartElement } from "@semiotic-experiment/dom-adapters/web-components"
import { mountSankey, mountStackedBar } from "@semiotic-experiment/chart-feeds/framework"
import { shipments } from "./shipments.mts"

defineChartElement("delivery-flow", mountSankey)
defineChartElement("branch-volumes", mountStackedBar)
const main = document.createElement("main")
main.innerHTML = `<header>
  <p>Branch deliveries · Books</p><h1>Where did the books go?</h1>
  <p>Which branch received more? Compare the two versions and trace the change back to a supplier.</p>
  <button id="correct"></button><output></output>
  <button id="toggle"></button><p role="alert" hidden>Charts unavailable. Retry to load both views.</p>
</header>`
document.body.append(main)
const correct = main.querySelector("#correct")
const toggle = main.querySelector("#toggle")
let corrected = false

function close(failed) {
  for (const panel of main.querySelectorAll("section")) panel.remove()
  toggle.textContent = failed ? "Retry views" : "Open views"
  main.querySelector("[role=alert]").hidden = !failed
}
function update() {
  correct.textContent = corrected ? "Undo correction" : "Apply correction"
  main.querySelector("output").textContent = corrected ? "Corrected" : "Original"
  const view = shipments(corrected)
  const flow = main.querySelector("delivery-flow")
  if (!flow) return
  flow.config = { request: view.flow }
  main.querySelector("branch-volumes").config = { request: view.bars }
}
function open() {
  main.querySelector("[role=alert]").hidden = true
  toggle.textContent = "Close views"
  main.insertAdjacentHTML("beforeend", `<section><h2>Routes</h2>
    <ul aria-label="Route key"></ul><delivery-flow data-semiotic-chart="sankey"></delivery-flow></section>
    <section><h2>Books by branch</h2><branch-volumes data-semiotic-chart="stacked-bar"></branch-volumes></section>`)
  for (const { id, color } of shipments(corrected).key) {
    const item = document.createElement("li")
    item.style.borderColor = color
    item.textContent = id
    main.querySelector("ul").append(item)
  }
  update()
}
correct.onclick = () => { corrected = !corrected; update() }
toggle.onclick = () => main.querySelector("section") ? close(false) : open()
main.addEventListener("chart-error", () => close(true))
open()
