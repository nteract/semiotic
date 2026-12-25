import React, { useEffect, useRef, useState } from "react"
import { feature } from "topojson-client"
import atlas from "world-atlas/countries-50m.json"
import { geoAreas, mountGeoFrame, mountGeoCustomChart, mountChoropleth, mountProportionalSymbolMap,
  mountFlowMap, mountDistanceCartogram, mountTileMap } from "../../../experiments/semiotic-4/packages/layout-feed/charts.mjs"
import "./geo-example.css"

const scores = { Sweden: 83, Finland: 91, Estonia: 73, Latvia: 86, Lithuania: 78, Poland: 80, Denmark: 76 }
const land = feature(atlas, atlas.objects.countries)
land.features = land.features.filter(f => Object.hasOwn(scores, f.properties.name) ||
  ["Germany", "Norway", "Russia", "Belarus"].includes(f.properties.name))
const coast = geoAreas(land)
const regions = coast.map(a => ({ ...a, value: scores[a.label] ?? null }))
const ports = [
  ["Stockholm", 18.07, 59.33, 760, 0],
  ["Mariehamn", 19.93, 60.10, 210, 5],
  ["Helsinki", 24.94, 60.17, 645, 17],
  ["Tallinn", 24.75, 59.44, 430, 15],
  ["Riga", 24.10, 56.95, 320, 18],
  ["Gdańsk", 18.65, 54.35, 180, 19],
  ["Klaipėda", 21.14, 55.71, 170, 21],
  ["Visby", 18.30, 57.64, 250, 4]
]
const boardings = ports.map(([id, lon, lat, value]) => ({ id, lon, lat, value }))
const sites = ports.map(([id, lon, lat, , value]) => ({ id, lon, lat, value }))
const crossings = [
  ["Stockholm", "Mariehamn", 115], ["Mariehamn", "Helsinki", 104], ["Stockholm", "Tallinn", 210],
  ["Tallinn", "Helsinki", 160], ["Stockholm", "Riga", 128], ["Stockholm", "Visby", 102],
  ["Visby", "Gdańsk", 80], ["Visby", "Klaipėda", 56], ["Riga", "Tallinn", 70]
].map(([from, to, value], i) => ({ id: "F" + (i + 1), from, to, value }))
const home = { center: [21.3, 57.65], zoom: 5.2 }
const globe = { center: home.center, zoom: 3 }
const plotSize = element => ({ width: Math.max(240, Math.round(element.clientWidth)), height: 408 })
const views = [
  ["GeoFrame", "Where does the traffic go?", "Circle area shows daily boardings. Wider arrows carry more passengers. Pick a port or route, then update the counts."],
  ["Regions", "Which services ran on time?", "Darker countries have a higher percentage of on-time trips. Gray countries have no report."],
  ["Symbols", "Where do passengers board?", "Circle area shows total daily boardings at each port. Select a port to carry its identity into the other views."],
  ["Flows", "Which routes are busiest?", "Arrow direction shows the destination. Line width is proportional to daily passenger count. The arcs join endpoints directly and may cross land."],
  ["Tiles", "Where do the tiles meet?", "Each square is an XYZ footprint. Zoom to see the tile addresses change while the port positions follow the same camera. No tile server is needed."],
  ["Travel time", "Which ports take longer to reach?", "Stockholm sits at the center. Each ring adds 5¼ hours. A port keeps its bearing while its distance from the center now shows hours of travel."],
  ["Custom", "How tall is a day’s traffic?", "Each stem starts at the port. Its height shows daily boardings on a fixed scale of 100 passengers per five pixels. The stem and its dot share one reading."]
]

function counts(extra) {
  const add = row => extra ? { ...row, value: row.value + 225 } : row
  return {
    points: boardings.map(r => r.id === "Stockholm" ? add(r) : r),
    lines: crossings.map(r => r.id === "F3" ? add(r) : r)
  }
}

function stems({ nodes, points, config }) {
  const values = new Map(points.map(p => [p.id, p.value]))
  return { nodes: nodes.flatMap(node => {
    if (node.shape !== "point") return [node]
    const { id, x, y } = node
    const top = y - values.get(id) * config.pixelsPerPassenger
    return [
      { id, shape: "path", points: [[x, y], [x, top]], stroke: 3 },
      { id, shape: "point", x, y: top, radius: 5 }
    ]
  }) }
}

function open(element, mode, view, extra, onChange) {
  const { points, lines } = counts(extra)
  const shared = { title: views[mode][1], description: views[mode][2], plot: plotSize(element) }
  const options = { onChange }
  const geo = { view, zoomable: true, pointLabels: true }
  switch (mode) {
    case 1: return mountChoropleth(element, { ...shared, geo, data: regions }, options)
    case 2: return mountProportionalSymbolMap(element, { ...shared, geo: { ...geo, context: { areas: coast } }, data: points }, options)
    case 3: return mountFlowMap(element, { ...shared, geo: { ...geo, context: { points: points.map(({ id, lon, lat }) => ({ id, lon, lat })), areas: coast } }, data: lines }, options)
    case 4: return mountTileMap(element, { ...shared, geo: { zoomable: true, pointLabels: true, context: { points } }, data: view }, options)
    case 5: return mountDistanceCartogram(element, { ...shared, geo: { pointLabels: true }, data: { origin: [18.07, 59.33], rows: sites } }, options)
    case 6: return mountGeoCustomChart(element, { ...shared, ...geo, data: { areas: coast, points },
      layout: stems, layoutConfig: { pixelsPerPassenger: 0.05 } }, options)
    default: return mountGeoFrame(element, { ...shared, ...geo, graticule: true, data: { areas: coast, points, lines } }, options)
  }
}

export default function GeoExample() {
  const host = useRef(null), map = useRef(null), view = useRef(home), pin = useRef(null)
  const [mode, setMode] = useState(0)
  const [current, setCurrent] = useState(null)
  const extra = useRef(false)
  const [arrival, setArrival] = useState(false)
  const [round, setRound] = useState(false)
  const [error, setError] = useState("")
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const element = document.createElement("div")
    host.current.append(element)
    let retired = false, observer, redraw, width = plotSize(element).width
    setReady(false)
    setRound(false)
    setError("")
    setCurrent(null)
    open(element, mode, view.current, extra.current, state => {
      if (retired) return
      if (state.selected) pin.current = state.selected.id
      else if (pin.current && map.current?.readingMarks().some(mark => mark.id === pin.current)) pin.current = null
      setCurrent(state.selected)
    }).then(handle => {
      if (retired) return handle.dispose()
      map.current = handle
      observer = new ResizeObserver(() => {
        cancelAnimationFrame(redraw)
        redraw = requestAnimationFrame(() => {
          const plot = plotSize(element)
          if (!retired && width !== plot.width) {
            width = plot.width
            handle.resize(plot)
          }
        })
      })
      observer.observe(element)
      handle.subscribeView(v => { view.current = v })
      if (pin.current) handle.select(pin.current)
      setReady(true)
    }).catch(e => { if (!retired) setError(e.message) })
    return () => {
      retired = true
      observer?.disconnect()
      cancelAnimationFrame(redraw)
      map.current?.dispose()
      map.current = null
      element.remove()
    }
  }, [mode])
  function next() {
    const { points, lines } = counts(!extra.current)
    map.current.push({ points: [points[0]], lines: [lines[2]] })
    extra.current = !extra.current
    setArrival(extra.current)
  }
  function turn() {
    map.current.setProjection(round ? "mercator" : "orthographic", round ? home : globe)
    setRound(!round)
  }
  return <section className="hb-geo" aria-label="Baltic ferry maps">
    <div className="hb-geo-head">
      <small>Ferries on the Baltic · Illustrative passenger counts and schedules</small>
      <h2>{views[mode][1]}</h2>
      <p>{views[mode][2]}</p>
    </div>
    <div className="hb-geo-tabs">
      {views.map(([label], i) => <button key={label} aria-pressed={mode === i} onClick={() => setMode(i)}>{label}</button>)}
    </div>
    {error && <p role="alert">{error}</p>}
    <div ref={host} className="hb-geo-host" aria-busy={!ready && !error} />
    <div className="hb-geo-tools">
      {mode !== 5 && <>
        <button disabled={!ready} onClick={() => map.current.zoomBy(1)} aria-label="Zoom in">+</button>
        <button disabled={!ready} onClick={() => map.current.zoomBy(-1)} aria-label="Zoom out">−</button>
        <button disabled={!ready} onClick={() => map.current.setView(round ? globe : home)}>Baltic view</button>
      </>}
      {!mode && <button disabled={!ready} onClick={turn}>{round ? "Show the flat map" : "Show the globe"}</button>}
      {!mode && <button disabled={!ready} onClick={next}>{arrival ? "Restore counts" : "Add 225 passengers"}</button>}
      {current && <button onClick={() => { pin.current = null; map.current.select(null) }}>Clear selection</button>}
    </div>
    <p role="status">{current ? "Selected · " + current.cells.join(" · ") : "Pick a mark or focus the map and use the arrows."}
      {arrival && mode !== 1 && mode !== 5 && " Stockholm now has 985 boardings, including 435 for Tallinn."}</p>
    <small>Geography from Natural Earth via world-atlas. Routes and measurements are fictional.</small>
  </section>
}
