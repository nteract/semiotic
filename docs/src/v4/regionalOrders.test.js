import { expect, it } from "vitest"
import { buildPredicate } from "../../../src/components/store/SelectionStore"
import { createLinkedSelection } from "../../../experiments/semiotic-4/packages/stream-primitives/linked.mjs"
import { regionalOrders, regionalReadings, report } from "./regionalOrders.js"

function v3Filter(min, max, region) {
  const clauses = new Map()
  clauses.set("brush", {
    clientId: "brush", type: "interval", fields: { day: { type: "interval", range: [min, max] } },
  })
  if (region) clauses.set("legend", {
    clientId: "legend", type: "point", fields: { region: { type: "point", values: new Set([region]) } },
  })
  return buildPredicate({ name: "orders", resolution: "intersect", clauses })
}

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
          links.update({ filters: { day: { min, max }, region: region && { values: [region] } } })
          const { trace, boxes, points } = report(corrected, links.state(), ++revision, true)
          const { bar, line, members } = regionalReadings(trace, points)
          expect(links.snapshot().id).toBe("North")
          expect(points.map(row => row.id)).toEqual(expected.map(row => row.id))
          expect(trace.revision).toBe(revision)
          expect(boxes.trace.revision).toBe(revision)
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
            expect([...members.get(row.id)].sort()).toEqual(regional.map(order => order.id).sort())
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
