export function inspectPlot() {
  const $ = (id) => document.getElementById(id)
  const tip = $("tip")
  function hide() {
    tip.hidden = true
  }
  function show(mark, x, y) {
    tip.textContent = mark.dataset.info
    tip.hidden = false
    const box = mark.getBoundingClientRect()
    x ??= (box.left + box.right) / 2
    y ??= (box.top + box.bottom) / 2
    tip.style.left =
      Math.max(4, Math.min(innerWidth - tip.offsetWidth - 4, x + 10)) + "px"
    tip.style.top =
      Math.max(4, Math.min(innerHeight - tip.offsetHeight - 4, y + 10)) + "px"
  }
  const plot = $("plot")
  plot.onpointermove = (event) => {
    const mark = event.target.closest(".mark")
    if (mark) show(mark, event.clientX, event.clientY)
    else hide()
  }
  plot.onfocusin = (e) => {
    const mark = e.target.closest(".mark")
    if (mark) show(mark)
  }
  plot.onpointerleave = plot.onfocusout = $("viewport").onscroll = hide
  window.addEventListener("resize", hide)
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") hide()
  })
  function applyZoom() {
    const mode = $("zoom").value
    const svg = plot.querySelector("svg")
    if (svg) svg.style.minWidth = mode === "native" ? "0" : ""
    plot.style.width =
      mode === "native"
        ? (plot.querySelector("svg")?.viewBox.baseVal.width ?? 600) + "px"
        : mode + "%"
    hide()
  }
  $("zoom").onchange = applyZoom
  return { plot, hide, applyZoom }
}
