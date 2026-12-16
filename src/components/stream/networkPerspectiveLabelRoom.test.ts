import { describe, expect, it } from "vitest"
import { nearestFree, placeLabelsOnPieces } from "./networkPerspectiveLabelRoom"
import { FLAT_NETWORK_PERSPECTIVE_FRAME as frame } from "./networkPerspective"
import type { NetworkLabel, NetworkRectNode } from "./networkTypes"

function piece(x: number, y: number, w: number, h: number): NetworkRectNode {
  return { type: "rect", x, y, w, h, pathD: `M${x} ${y}h${w}v${h}h${-w}Z`, style: { fill: "red" }, datum: {} }
}

const tile = piece(0, 0, 100, 20)
const label: NetworkLabel = { x: 10, y: 10, text: "12345", fontSize: 10, anchor: "start" }
const place = (owner = tile, ...walls: NetworkRectNode[]) =>
  placeLabelsOnPieces([label], [owner], [owner, ...walls], frame)

describe("projected label placement", () => {
  it("leaves a label that fits where it is", () => {
    expect(place()).toEqual([label])
  })

  it("fits centered names on a diamond without requiring the line gap at its edges", () => {
    const diamond = { ...tile, pathD: "M0 14L25 0L50 14L25 28Z" }
    const name = { x: 25, y: 14, text: "Jobs", baseline: "middle", fontSize: 12 }
    const fit = (text: string) =>
      placeLabelsOnPieces([{ ...name, text }], [diamond], [diamond], frame)
    expect(fit(name.text)).toEqual([name])
    expect(fit("Longer")).toEqual([])
  })

  it("drops a label longer or taller than its piece", () => {
    expect(place(piece(0, 0, 25, 20))).toEqual([])
    expect(place(piece(0, 5, 100, 10))).toEqual([])
  })

  it("slides a covered label to the nearest clear spot even for a thin wall", () => {
    expect(place(tile, piece(5, 8, 25, 8))[0].x).toBe(30)
    expect(place(tile, piece(13, 8, 0.25, 8))[0].x).toBe(13.25)
    expect(nearestFree(20, 0, 40, [[33, 39], [19, 29]])).toBe(19)
    expect(nearestFree(20, 0, 40, [[10, 22], [15, 28]])).toBe(28)
  })

  it("checks the whole text height, including short blockers away from the center", () => {
    expect(place(tile, piece(5, 12, 25, 8))[0].x).toBe(30)
    expect(place(tile, piece(5, 4, 25, 1))[0].x).toBe(30)
    expect(place(tile, piece(5, 17, 25, 3))[0]).toBe(label)
    const slope = { ...tile, pathD: "M0 0L40 20H0Z" }
    expect(place(tile, slope)[0].x).toBe(34)
  })

  it("ignores transparent hit targets but keeps opaque colors ending in zero", () => {
    for (const fill of ["#0000", "#12345600", "rgba(0,0,0,0)", "rgb(0 0 0 / 0%)"]) {
      expect(place(tile, { ...tile, style: { fill } })[0]).toBe(label)
    }
    expect(place(tile, { ...tile, style: { fill: "rgb(255,0,0)" } })).toEqual([])
  })

  it("ignores earlier pieces and leaves off-piece labels alone", () => {
    const back = piece(0, 0, 100, 20)
    expect(placeLabelsOnPieces([label], [tile], [back, tile], frame)).toEqual([label])
    expect(placeLabelsOnPieces([label], [undefined], [back], frame)).toEqual([label])
  })

  it("drops a covered label with nowhere clear to slide", () => {
    expect(place(tile, piece(0, 8, 90, 12))).toEqual([])
  })

  it("slides the lower priority label past the first with a two-pixel gap", () => {
    const parent = { ...tile, depth: 0 }
    const child = { ...tile, depth: 1, style: { opacity: 0 } }
    const placed = placeLabelsOnPieces([label, label], [child, parent], [parent, child], frame)
    expect(placed[1]).toBe(label)
    expect(placed[0].x).toBeCloseTo(40, 6)
  })

  it("keeps every label when a frame cannot be inverted", () => {
    const flat = { ...frame, matrix: [1, 0, 1, 0, 0, 0] as const }
    const tiny = piece(0, 0, 1, 1)
    expect(placeLabelsOnPieces([label], [tiny], [tiny], flat)).toEqual([label])
  })
})
