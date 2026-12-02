export const maxUpdates = 16

export function vesselRows() {
  return [
    { id: "Heron", x: 8, y: 11 },
    { id: "Ibis", x: 17, y: 6 },
    { id: "Lark", x: 24, y: 13 },
    { id: "Merlin", x: 31, y: 9 },
    { id: "Swift", x: 38, y: 4 },
    { id: "Tern", x: 46, y: 12 }
  ]
}

export const vesselOptions = {
  version: 2,
  idType: "string",
  capacity: 6,
  plot: { width: 600, height: 246 },
  labels: {
    title: "Vessel positions",
    xLabel: "Distance from port (km)",
    yLabel: "Speed (knots)",
    seriesLabel: "Vessels"
  }
}

const arriving = ["Egret", "Auk", "Gull", "Kite", "Crane", "Plover"]
export function reading(rows, sequence) {
  if (sequence % 3 === 0) {
    return {
      op: "append",
      row: {
        id: arriving[sequence / 3 - 1],
        x: 40 + sequence,
        y: 3 + (sequence % 9)
      }
    }
  }
  const current =
    rows[
      Math.max(
        0,
        rows.findIndex((row) => row.id === "Lark")
      )
    ]
  return {
    op: "update",
    row: {
      id: current.id,
      x: Math.max(3, current.x - 2),
      y: 6 + ((sequence * 3) % 9)
    }
  }
}

export function harbor() {
  return {
    kind: "dag",
    budget: 20,
    nodes: [
      { id: "quay", label: "Quay", group: "Waterfront" },
      { id: "dock", label: "Dry dock", group: "Waterfront" },
      { id: "shed", label: "Cargo shed", group: "Handling" },
      { id: "depot", label: "Rail depot", group: "Inland" }
    ],
    edges: [
      { id: "inbound-1", source: "quay", target: "shed", value: 8 },
      { id: "inbound-2", source: "dock", target: "shed", value: 3 },
      { id: "outbound-1", source: "shed", target: "depot", value: 6 }
    ]
  }
}

export function consignment(index) {
  return {
    id: "cargo-" + index,
    source: index % 3 === 0 ? "dock" : index % 3 === 1 ? "quay" : "shed",
    target: index % 3 === 2 ? "depot" : "shed",
    value: 1 + ((index * 3) % 7)
  }
}

export const channels = [
  ["transition", "Track movement", "Follow a vessel to its new position."],
  ["highlight", "Highlight updates", "Mark arrivals and revised readings."],
  ["age", "Show observation age", "Give newer readings more emphasis."],
  ["stale", "Signal an idle feed", "Flag a wait between updates."],
  ["trail", "Keep a trail", "Trace earlier vessel positions."],
  ["flow", "Show route flow", "Send particles along freight routes."],
  ["texture", "Animate fill", "Animate cargo awaiting confirmation."],
  [
    "dataState",
    "Show data status",
    "Distinguish pending and projected observations."
  ],
  ["changes", "Compare updates", "Keep a cue for what changed."]
]
export const initialSpec = {
  transition: { durationMs: 650, enter: "grow", easing: "easeOut" },
  highlight: true,
  age: false,
  stale: { afterMs: 4000, graded: true },
  trail: { length: 6 },
  flow: {
    speed: 55,
    spacing: 38,
    radius: 2,
    byValue: "rate",
    colorBy: "source",
    colors: { Waterfront: "#167d75", Handling: "#a36035", Inland: "#75518a" }
  },
  texture: false,
  dataState: {
    Lark: "pending",
    Tern: "projected",
    "node:quay": "pending",
    "node:depot": "projected"
  },
  changes: true
}
