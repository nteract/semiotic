import { expect, it } from "vitest"
import { buildPredicate } from "../../../src/components/store/SelectionStore"
import { createLinkedSelection } from "../../../experiments/semiotic-4/packages/stream-primitives/linked.mjs"
import { deliveryComparison } from "./deliveryComparison.js"
import { regionalOrders, regionalReadings, report } from "./regionalOrders.js"
import { reconcileOrders } from "./regionalEvidence.js"

function v3Filter(min, max, region, resolution = "intersect", client) {
  const clauses = new Map()
  clauses.set("brush", {
    clientId: "brush", type: "interval", fields: { day: { type: "interval", range: [min, max] } },
  })
  if (region) clauses.set("legend", {
    clientId: "legend", type: "point", fields: { region: { type: "point", values: new Set([region]) } },
  })
  return buildPredicate({ name: "orders", resolution, clauses }, client)
}

it("agrees with v3 for union, intersection and each control's crossfilter view of the source rows", () => {
  const links = createLinkedSelection("regions")
  for (const resolution of ["intersect", "union", "crossfilter"]) {
    for (let min = 1; min <= 5; min++) {
      for (let max = min; max <= 5; max++) {
        for (const region of ["North", "South", null]) {
          links.update({ resolution, clauses: {
            brush: { day: { min, max } },
            legend: region && { region: { values: [region] } },
          } })
          const state = links.state()
          for (const client of [undefined, "brush", "legend"]) {
            const actual = client ? state.predicateFor(client) : state.matches
            const expected = v3Filter(min, max, region, resolution, client)
            for (const corrected of [false, true]) {
              const rows = regionalOrders(corrected, true)
              expect(rows.filter(actual)).toEqual(rows.filter(expected))
            }
          }
        }
      }
    }
  }
})

it("agrees with v3 on Date rows, for an interval of dates and for chosen dates", () => {
  const links = createLinkedSelection("regions")
  const at = day => new Date(Date.UTC(2026, 2, day))
  const rows = [1, 2, 3, 4, 5].flatMap(day => [
    { id: day + "d", day: at(day) }, { id: day + "n", day: Number(at(day)) }, { id: day + "s", day: at(day).toISOString() },
  ]).concat({ id: "invalid", day: new Date(NaN) }, { id: "none", day: null })
  const v3 = (type, constraint) => buildPredicate({ name: "orders", resolution: "intersect", clauses: new Map([
    ["brush", { clientId: "brush", type, fields: { day: { type, ...constraint } } }],
  ]) })
  for (let min = 1; min <= 5; min++) for (let max = min; max <= 5; max++) {
    links.update({ clauses: { brush: { day: { min: at(min), max: at(max) } } } })
    expect(rows.filter(links.state().matches)).toEqual(
      rows.filter(v3("interval", { range: [Number(at(min)), Number(at(max))] })))
    const values = [at(min), Number(at(max))]
    links.update({ clauses: { brush: { day: { values } } } })
    expect(rows.filter(links.state().matches)).toEqual(rows.filter(v3("point", { values: new Set(values) })))
  }
})

it("replays the v3 intersection and reconciles the same signed orders in every dashboard interval", () => {
  const links = createLinkedSelection("regions")
  links.select({ scope: "regions", id: "North" })
  let revision = 0
  for (const corrected of [false, true]) {
    const orders = regionalOrders(corrected, true)
    for (let min = 1; min <= 5; min++) {
      for (let max = min; max <= 5; max++) {
        for (const region of ["North", "South", null]) {
          const expected = orders.filter(v3Filter(min, max, region))
          links.update({ resolution: "crossfilter", clauses: {
            dates: { day: { min, max } },
            regions: region && { region: { values: [region] } },
          } })
          const { trace, barRows, boxes, points, change, totals, dayCounts } = report(corrected, links.state(), ++revision, true)
          const dates = orders.filter(v3Filter(min, max, region, "crossfilter", "legend"))
          const regions = orders.filter(v3Filter(min, max, region, "crossfilter", "brush"))
          expect(totals.flatMap(group => group.sourceIds).sort()).toEqual(
            dates.filter(r => r.amount !== null).map(r => r.id).sort())
          expect(dayCounts).toEqual([1, 2, 3, 4, 5].map(day =>
            regions.filter(r => r.day === day && r.amount !== null).length))
          const { bar, line, members } = regionalReadings(barRows, points)
          expect(links.snapshot().id).toBe("North")
          expect(points.map(row => row.id)).toEqual(expected.map(row => row.id))
          expect(trace.revision).toBe(revision)
          expect(boxes.trace.revision).toBe(revision)
          if (!corrected) expect(change).toBeUndefined()
          else {
            const original = regionalOrders(false, true).filter(v3Filter(min, max, region))
            const margin = rows => {
              const amounts = side => rows.filter(r => r.region === side && r.amount != null).map(r => r.amount)
              if (!amounts("North").length || !amounts("South").length) return null
              return rows.reduce((gap, r) => gap + (r.region === "North" ? 1 : -1) * (r.amount ?? 0), 0)
            }
            expect(change.before.margin).toBe(margin(original))
            expect(change.after.margin).toBe(margin(expected))
            expect(change.after.revision).toBe(revision)
            if (margin(original) === null || margin(expected) === null) expect(change.status).toBe("unavailable")
            else {
              expect(change.status).toBe("answered")
              expect(change.shift).toBe(margin(expected) - margin(original))
              expect(change.residual).toBe(0)
              expect(change.changes.map(r => r.sourceId)).toEqual(change.shift ? ["Refund"] : [])
            }
          }
          const amounts = expected.filter(row => row.amount !== null)
          expect(trace.groups.flatMap(group => group.sourceIds).sort()).toEqual(amounts.map(row => row.id).sort())
          expect(Object.fromEntries(boxes.trace.groups.map(group => [group.category, group.count]))).toEqual(
            Object.fromEntries(trace.groups.map(group => [group.category, group.sourceIds.length]))
          )
          expect(bar.rows.map(row => row.category).sort()).toEqual([...new Set(amounts.map(row => row.region))].sort())
          const [first, second] = [...bar.rows].sort((a, b) => b.value - a.value)
          expect(bar.annotations).toEqual(second && first.value !== second.value
            ? [expect.objectContaining({ pointId: first.id, label: "Lead $" + (first.value - second.value),
              type: "label", placement: "fixed", noWrap: true })] : [])
          for (const row of bar.rows) {
            const regional = amounts.filter(order => order.region === row.id)
            expect(row.barTrace).toEqual({
              aggregate: "sum", revision, unit: "USD",
              inputs: regional.map(order => ({ sourceId: order.id, value: order.amount })),
            })
            expect(row.value).toBe(regional.reduce((sum, order) => sum + order.amount, 0))
            const daily = line.rows.filter(day => day.series === row.id)
            expect(daily).toHaveLength(new Set(regional.map(order => order.day)).size)
            for (const day of daily) {
              const orders = regional.filter(order => order.day === day.x)
              expect([...members.get(day.id)].sort()).toEqual(orders.map(order => order.id).sort())
              expect(day.y).toBe(orders.reduce((sum, order) => sum + order.amount, 0))
            }
          }
        }
      }
    }
  }
})

it("withholds the lead when any of the five displayed readings disagrees with the signed ledger", () => {
  const links = createLinkedSelection("regions")
  links.update({ clauses: { dates: { day: { min: 3, max: 3 } } } })
  const view = report(true, links.state(), 5, true)
  const { members, line } = regionalReadings(view.barRows, view.points)
  const cell = (markId, sourceIds, lower, upper) => ({ markId, sourceIds, count: sourceIds.length,
    dimensions: [{ lower: 3, upper: 4 }, { lower, upper }] })
  view.bins = { revision: 17, groups: [cell("small", ["Refund", "Retail"], 1, 3), cell("large", ["Delivery"], 5, null)] }
  const table = rows => ({ table: { rows }, coverage: { totalRows: rows.length } })
  const answers = {
    Regions: table(view.barRows.map(({ id, value, barTrace }, rowIndex) => ({
      id, rowIndex, cells: [id, value], plotted: true, details: { barTrace },
    }))),
    Orders: { ...table(view.points.map(({ id, items, day, region, magnitude }) => ({
      id, cells: [day, items], plotted: magnitude !== null, details: { category: region, size: magnitude },
    }))), evidence: { drawnRowCount: 3 } },
    Days: table(line.rows.map(({ id, series, x, y }) => ({ id, plotted: true, cells: [x, y], details: { category: series } }))),
    Cells: { ...table(view.bins.groups.map(({ markId, count }) => ({ id: markId, cells: ["", count] }))), source: { revision: 17 } },
    Boxes: table(view.boxes.trace.groups.map(({ median }) => ({ id: median.markId, cells: ["", median.value] }))),
  }
  const ids = {
    Regions: id => view.trace.groups.find(group => group.markId === id).sourceIds,
    Days: id => members.get(id),
    Orders: id => id === "Pending" ? undefined : [id],
    Cells: id => view.bins.groups.find(group => group.markId === id).sourceIds,
    Boxes: id => view.boxes.trace.groups.find(group => group.median.markId === id).median.sourceIds,
  }
  const read = (answers, index = ids) => reconcileOrders(view, { answers, members: (name, id) => index[name](id) })
  const current = read(answers)
  expect(current.omitted).toEqual(["Pending"])
  expect(current.groups.find(group => group.category === "South").days).toEqual([
    { day: 3, value: 13, inputs: [{ sourceId: "Refund", value: -7 }, { sourceId: "Retail", value: 20 }] },
  ])
  for (const [source, corrupt] of [
    ["Orders", a => { a.Orders.table.rows.find(row => row.id === "Refund").details.size = 5 }],
    ["Days", a => { a.Days.table.rows[0].cells[1]++ }],
    ["Regions", a => { a.Regions.table.rows[0].details.barTrace.revision-- }],
    ["Boxes", a => { a.Boxes.table.rows[0].cells[1]++ }],
    ["Cells", a => { a.Cells.source.revision-- }],
  ]) {
    const stale = structuredClone(answers)
    corrupt(stale)
    expect(() => read(stale)).toThrow(source)
    expect(() => read(answers, { ...ids, [source]: () => ["unrelated"] })).toThrow(source)
  }
})

it("keeps the lead and its source identifiable on the new ledger", () => {
  const { change, cases, plan } = deliveryComparison()
  expect(change.before.margin).toBe(6)
  expect(change.after.margin).toBe(-10)
  expect(change.shift).toBe(-16)
  expect(change.changes.map(c => c.sourceId)).toEqual(["B18"])
  expect(cases[1].change.after).toEqual(change.after)
  expect(cases[1].change.changes[0].sourceId).toBe("B12")
  expect(cases[2].slips).toEqual(cases[0].slips)
  expect(cases[2].change.after.leader).toBe("Grove")
  expect(plan.views).toEqual(["Stock totals", "Delivery log"])
  expect(plan.necessary.map(w => [w.view, w.question])).toEqual([["Stock totals", "leader"], ["Delivery log", "delivery"]])
})
