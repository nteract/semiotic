import React, { useEffect, useRef, useState } from "react"
import {
  mountChord, mountFlowMap, mountNetwork, mountOrbit, mountProcess, mountSankey, mountTree
} from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
import "./network-motion.css"

const nodes = ["Mill", "Dock", "Press", "Shop"].map(id => ({ id }))
const lots = [
  ["Mill", "Press", 36, 0, 3], ["Dock", "Press", 16, 1, 4],
  ["Press", "Shop", 52, 5, 8], ["Shop", "Press", 8, 9, 11]
]
const transfers = changed => ({
  nodes,
  edges: lots.map(([source, target, value], i) => ({
    id: "Lot " + (i + 1), source, target, value: changed ? [12, 26, 38, 4][i] : value
  }))
})
const tree = changed => [
  { id: "Orders" }, ...(changed ? ["Dock", "Mill"] : ["Mill", "Dock"]).map(id => ({ id, parent: "Orders" })),
  { id: "Press", parent: "Mill" }, { id: "Shop", parent: "Dock" }
]
const flow = { speed: 38, spacing: 35, radius: 3.5, color: "#172f47" }
const transition = { durationMs: 850 }
const examples = {
  Sankey: {
    mount: mountSankey, data: transfers, update: true,
    settings: { nodeAlign: "justify", edgeColorBy: "gradient", nodeLabels: true, routing: {}, animation: { flow, transition } },
    note: "Follow the return from Shop to Press. Change volumes twice in quick succession to redirect a moving band."
  },
  "Process Sankey": {
    mount: mountProcess,
    data: () => ({ nodes, edges: transfers(false).edges.map((edge, i) => ({
      ...edge, startTime: lots[i][3], endTime: lots[i][4]
    })) }),
    settings: { orientation: "vertical", taper: .55, animation: { flow } },
    note: "Read time from top to bottom. Press sends all 52 units at time 5. Its stock stays empty until 8 units return at time 11."
  },
  Chord: {
    mount: mountChord, data: transfers, update: true,
    settings: { nodeLabels: true, animation: { flow, transition } },
    note: "Hover the ribbon between Press and Shop to compare both directions. The group arcs measure outgoing volume."
  },
  Tree: {
    mount: mountTree, data: tree, update: true,
    settings: { nodeLabels: true, edgeStyle: "curve", animation: { transition } },
    note: "Switch the order of Mill and Dock. Each curved branch follows its endpoints."
  },
  Orbit: {
    mount: mountOrbit, data: tree,
    settings: { nodeLabels: true, colorByDepth: true, rotation: { degreesPerSecond: 10 } },
    note: "Pause the rotation to inspect a branch. The rings and their labels turn with their parents."
  },
  Force: {
    mount: mountNetwork, data: transfers,
    settings: { nodeLabels: true, directed: true, draggable: true, simulation: { distance: 110, iterations: 120 } },
    note: "Drag a station to pin it, then restart the simulation. The other stations can move. Release pins to free them all."
  },
  "Pacific routes": {
    mount: mountFlowMap,
    data: () => [
      { id: "Tokyo to Seattle", from: [139.7, 35.7], to: [-122.3, 47.6], value: 24 },
      { id: "Honolulu to Tokyo", from: [-157.9, 21.3], to: [139.7, 35.7], value: 12 }
    ],
    settings: {
      geo: {
        view: { center: [180, 37], zoom: 2 }, zoomable: true, pointLabels: true,
        context: { points: [
          { id: "Tokyo", position: [139.7, 35.7] },
          { id: "Seattle", position: [-122.3, 47.6] },
          { id: "Honolulu", position: [-157.9, 21.3] }
        ] }
      },
      animation: { flow }
    },
    note: "Pan across the date line or zoom in. The trails follow each visible part of the shipping routes."
  }
}

export default function NetworkMotionExample() {
  const [kind, choose] = useState("Sankey")
  const [changed, switchData] = useState(false)
  const [paused, pause] = useState(false)
  const [error, report] = useState("")
  const [ready, enable] = useState(false)
  const element = useRef(null)
  const chart = useRef(null)
  const example = examples[kind]
  useEffect(() => {
    let closed = false
    const panel = document.createElement("div")
    element.current.replaceChildren(panel)
    switchData(false)
    pause(false)
    enable(false)
    report("")
    example.mount(panel, {
      title: kind, theme: "light", plot: { width: 540, height: 300 }, data: example.data(false), ...example.settings
    }).then(owner => {
      if (closed) return owner.dispose()
      chart.current = owner
      enable(true)
    }).catch(reason => { if (!closed) report(reason.message) })
    return () => {
      closed = true
      chart.current?.dispose()
      chart.current = null
    }
  }, [kind, example])
  function update() {
    switchData(!changed)
    chart.current.reset(example.data(!changed)).catch(reason => report(reason.message))
  }
  return <section className="network-motion" aria-label="Network motion">
    <div className="network-motion-tools">
      <label>Try a layout{" "}
        <select value={kind} onChange={event => choose(event.target.value)}>
          {Object.keys(examples).map(name => <option key={name}>{name}</option>)}
        </select>
      </label>
      {example.update && <button disabled={!ready} onClick={update}>
        {changed ? "Restore" : kind === "Tree" ? "Swap branches" : "Change volumes"}
      </button>}
      {example.settings.animation?.flow && <button disabled={!ready} onClick={() => {
        chart.current.animation.setReducedMotion(paused ? "system" : "reduce")
        pause(!paused)
      }}>{paused ? "Use system motion" : "Show still arrows"}</button>}
      {kind === "Force" && <>
        <button disabled={!ready} onClick={() => chart.current.simulation.restart()}>Restart</button>
        <button disabled={!ready} onClick={() => chart.current.unpin()}>Release pins</button>
      </>}
    </div>
    <p>{example.note}</p>
    {error && <p role="alert">{error}</p>}
    <div ref={element} />
  </section>
}
