import frame from "./fallback.json" with { type: "json" }

export function mount(element, view = frame) {
  function update({ title, alt, image, columns, rows }) {
    const doc = element.ownerDocument,
      figure = doc.createElement("figure")
    const plot = doc.createElement("img")
    plot.src = image
    plot.alt = alt ?? title
    plot.style.maxWidth = "100%"
    const table = doc.createElement("table")
    table.createCaption().textContent = title
    const head = table.createTHead().insertRow()
    for (const name of columns) {
      const th = doc.createElement("th")
      th.scope = "col"
      th.textContent = name
      head.append(th)
    }
    const body = table.createTBody()
    for (const row of rows) {
      const tr = body.insertRow()
      for (const value of row) tr.insertCell().textContent = value
    }
    figure.append(plot, table)
    element.replaceChildren(figure)
  }
  update(view)
  return {
    update,
    dispose() {
      element.replaceChildren()
    }
  }
}
