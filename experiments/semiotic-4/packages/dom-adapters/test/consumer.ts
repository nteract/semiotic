// Compile the declarations a user imports. Optional request parameters must
// infer fields, including for data arriving separately from the request.
import { chartAction } from "../dist/svelte.js"
import { defineChartElement } from "../dist/web-components.js"
import { mountHistogram, mountProcess, mountTree } from "../../layout-feed/framework.mjs"

declare const node: HTMLElement
const histogram = chartAction(mountHistogram)
const tree = chartAction(mountTree)
tree(node, { request: { nodes: [{ id: "root" }] }, nodeLabel: item => item.label ?? item.id })
const TreeElement = defineChartElement("depot-tree", mountTree)
new TreeElement().config = { request: { nodes: [{ id: "root" }] }, nodeLabel: item => item.id.toUpperCase() }
histogram(node, {
  format: { x: value => "Bin " + value },
  request: { xField: "books", idField: "id" },
  data: [{ id: "a", books: 18 }],
  onChartChange: chart => chart?.push([{ id: "b", books: 27 }])
})
const Element = defineChartElement("bindery-chart", mountProcess)
const element = new Element()
element.config = { request: { nodes: [{ id: "A" }, { id: "B" }] } }
element.chart?.push({ edges: [{ id: "book", source: "A", target: "B", value: 2, startTime: 1, endTime: 2 }] })
// @ts-expect-error An edge without transfer times must be refused.
element.config = { request: { edges: [{ id: "book", source: "A", target: "B", value: 2 }] } }
// @ts-expect-error A made-up request field must not typecheck.
histogram(node, { request: { transferTimes: true } })
