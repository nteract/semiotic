import React from "react"
import { MarkChart, Mark, MarkShape as Shape, MarkLabel as Label, IconGrid, IconKey } from "@semiotic-experiment/scatter-react/presentation"
import { atMix, colors, describe, groups, marks, percent, port, rate } from "./ferry.js"

const ink = "#173547"
const paper = "#fffdf5"
const rect = (x, y, width, height) => ({ kind: "rect", x, y, width, height })
const point = (cx, cy) => ({ kind: "circle", cx, cy, r: 9 })
const segment = (x1, y1, x2, y2) => ({ kind: "line", x1, y1, x2, y2 })

const hull = { path: "M2 3h14l-3 5H4Z", width: 18, height: 10, strokeWidth: 1.1 }

function Manifest({ draw }) {
  const columns = 20, pitch = hull.width, rowHeight = hull.height, left = 103
  return <g>
    <Label x={6} y={21} fill={ink} fontWeight="750">3. Who sails where?</Label>
    <g color={ink} fontSize="15"><IconKey icon={hull} x={370} y={16} label="one trip" /></g>
    {groups.map((g, j) => {
      const y = j ? 162 : 66
      const rows = g.total / columns
      const color = colors[g.name]
      const split = g.cells[0].total / rows
      return <g key={g.name}>
        <Label x={6} y={y + 8} fill={color} fontWeight="750">{g.name}</Label>
        <Label x={6} y={y + 38} fill={ink} fontSize="15">{g.total} trips</Label>
        <path d={`M${left + split * pitch} ${y - 4}v${rows * rowHeight + 8}`} stroke={ink} strokeDasharray="2 3" />
        {g.cells.map((c, k) => {
          const start = left + (k ? split * pitch : 0)
          const count = c.total / rows
          const mark = marks.project(g.name + "-share" + k, rect(start, y, count * pitch, rows * rowHeight))
          return <g key={c.name}>
            <Label x={k ? left + columns * pitch : left} y={y - 14} align={k ? "end" : "start"}
              fill={ink} fontSize="15" fontWeight="650">{k ? "Port" : "Sea"} {percent(c.total, g.total)}%</Label>
            {draw(g, mark, { light: !k, text: describe(mark) + " · " + c.success + " on time" })}
            <IconGrid icon={hull} columns={count} total={c.total} filled={c.success}
              color={k ? paper : color} x={start} y={y} states={["on-time", "late"]} />
          </g>
        })}
      </g>
    })}
    <g color={ink} fontSize="15">
      <IconKey x={104} y={278} icon={hull} label="On time" />
      <IconKey x={263} y={278} icon={hull} label="Late" filled={false} />
    </g>
  </g>
}

function RatePanel({ view, draw, compact }) {
  const paired = view === "paired-bars"
  const late = view === "exception-bars"
  const title = paired ? "On time by route" : late ? "Late arrivals" : "On time overall"
  const height = compact ? 26 : 36
  const start = paired ? 66 : 43
  const step = compact ? 36 : 58
  const left = 83, range = paired ? 178 : 380
  const compare = paired ? groups[0].cells.map((c, k) => rate(c) - rate(groups[1].cells[k])) :
    [late ? groups[0].exceptions - groups[1].exceptions : rate(groups[0]) - rate(groups[1])]
  const leader = compare[0] > 0 ? groups[0] : groups[1]
  return <g>
    <Label x={6} y={18} fontWeight="750" fill={ink}>
      {compact ? (paired ? "2. " : "1. ") : ""}{title}
    </Label>
    {compare.every(v => v === compare[0]) && <Label x={468} y={18} align="end" fontSize="15" fontWeight="700" fill={colors[leader.name]}>
      {leader.name} +{Math.abs(compare[0])} {late ? "trips" : "pts"}{paired ? " on both" : ""}
    </Label>}
    {groups.map((g, j) => {
      const y = start + j * step, cy = y + height / 2
      const color = colors[g.name]
      return <g key={g.name}>
        <Shape diamond={g.name === "Tern"} color={color} shape={{ ...point(13, cy), r: 5 }} />
        <Label x={26} y={cy} fill={color} fontWeight="700">{g.name}</Label>
        {(paired ? g.cells : [g]).map((cell, k) => {
          const x = left + k * 202
          const width = range * (late ? cell.exceptions / 50 : cell.success / cell.total)
          const suffix = paired ? "-rate" + k : late ? "-late" : "-overall"
          return <g key={cell.name}>
            {paired && !j && <Label x={x + range / 2} y={47} align="middle" fill={ink} fontSize="16" fontWeight="600">{cell.name}</Label>}
            <path d={`M${x} ${cy}h${range}`} stroke="#d8e4df" strokeWidth="3" />
            {draw(g, marks.project(g.name + suffix, rect(x, y, width, height)))}
            <g pointerEvents="none">
              {Array.from({ length: late ? 6 : 11 }, (_, i) => {
                const offset = i * range / (late ? 5 : 10)
                return <path key={i} d={`M${x + offset} ${cy - 3}v6`} stroke={offset < width ? "#ffffff85" : "#90a7a8"} />
              })}
              <rect x={x + width - 62} y={y + 1} width="60" height={height - 2} fill={color} />
              <Label x={x + width - 6} y={cy} align="end" fill="white" fontWeight="700" fontSize={compact ? 16 : 18}>
                {late ? cell.exceptions : rate(cell) + "%"}
              </Label>
            </g>
          </g>
        })}
      </g>
    })}
    {!compact && [0, ...(paired ? [1] : [])].map(k => <g key={k}>
      <Label x={left + k * 202} y={start + 117} fill={ink} fontSize="15">0</Label>
      <Label x={left + k * 202 + range} y={start + 117} align="end" fill={ink} fontSize="15">{late ? "50 trips" : "100%"}</Label>
    </g>)}
  </g>
}

function Plot({ views, draw, share }) {
  if (views[0] === "mix-lines") return <Lines draw={draw} share={share} />
  const compact = views.length > 1
  return <g className="fry-rates">
    {views.map((view, i) => <g key={view} transform={`translate(0 ${[0, 118, 257][i]})`}>
      {i > 0 && <path d="M5 0H475" stroke="#bcd1cf" />}
      {view === "share-stacks" ? <Manifest draw={draw} /> : <RatePanel view={view} draw={draw} compact={compact} />}
    </g>)}
  </g>
}

const x = value => 58 + value * 3.64
const y = value => 278 - (value - 50) * 4.6

function Lines({ draw, share }) {
  return <g>
    <Label x={9} y={15} fill={ink} fontWeight="700">On time ↑</Label>
    <Label x={472} y={15} align="end" fill={ink}>Rings · same mix</Label>
    {[50, 60, 70, 80, 90, 100].map(value =>
      <path key={value} d={`M58 ${y(value)}H422`} stroke="#ced8d4" />)}
    <Label x={48} y={y(100)} align="end" fill={ink}>100%</Label>
    <path d={`M${x(share)} 40 V298`} stroke={ink} strokeDasharray="4 5" strokeWidth="2" />
    {groups.map((g, j) => {
      const px = x(port(g)), py = y(rate(g))
      const guide = marks.project(g.name + "-share1", segment(px, py, px, 301), "annotation")
      return <g key={g.name}>
        {draw(g, guide, { thin: true })}
        <Label x={px} y={314} fill={colors[g.name]} align="middle" fontWeight="700">{port(g)}%</Label>
        <Label x={px + (j ? 8 : -8)} y={py + (j ? 30 : -30)} fill={colors[g.name]} align={j ? "start" : "end"} className="fry-direct">
          {g.name} {rate(g)}%
        </Label>
      </g>
    })}
    {groups.map(g => {
      const [lo, hi] = g.cells.map(rate)
      return <g key={g.name}>
        {draw(g, { id: g.name + "-line", shape: segment(x(0), y(lo), x(100), y(hi)), role: "model" },
          { text: g.name + " · " + lo + "% at sea to " + hi + "% in port · fixed route rates" })}
        {[lo, hi].map((r, k) => <g key={k}>
          {draw(g, marks.project(g.name + "-rate" + k, point(x(k*100), y(r))))}
          <Label x={k ? 438 : 42} y={y(r)} align={k ? "start" : "end"} fill={colors[g.name]}>{r}%</Label>
        </g>)}
        {draw(g, marks.project(g.name + "-overall", point(x(port(g)), y(rate(g))), "annotation"))}
      </g>
    })}
    <g pointerEvents="none">
      {groups.map(g => <circle key={g.name} cx={x(share)} cy={y(atMix(g, share))} r="16"
        fill="none" stroke={ink} strokeWidth="2.5" />)}
    </g>
    <path d="M58 300H422" stroke={ink} />
    <Label x={58} y={343} fill={ink} align="middle">All sea</Label>
    <Label x={422} y={343} fill={ink} align="middle">All port</Label>
    <Label x={240} y={357} fill={ink} align="middle" fontWeight="700">Share in port →</Label>
  </g>
}

export default function FerryChart({ views, selected, pick, share }) {
  function draw(g, mark, { text = describe(mark), light, thin } = {}) {
    const chosen = selected === g.name
    const line = mark.shape.kind === "line"
    const color = light ? (g.name === "Gull" ? "#9fded3" : "#ffc0a6") : colors[g.name]
    const shape = { diamond: g.name === "Tern", shape: mark.shape }
    return <Mark key={mark.id} mark={mark} text={text} pointerAnchor={line} selected={chosen}
      onSelect={() => pick(chosen ? null : g.name)}>
      {linked => <>
        {line && <Shape {...shape} color="transparent" strokeWidth="17" />}
        {(chosen || linked) && <Shape {...shape} color={ink} stroke={ink} strokeWidth={line ? 9 : 6} />}
        <Shape {...shape} data-ink="" color={color} strokeWidth={thin ? 2.5 : line ? 5 : 2}
          strokeDasharray={thin ? "5 4" : undefined} {...(!line && { stroke: paper })} />
      </>}
    </Mark>
  }
  const lines = views[0] === "mix-lines"
  return <MarkChart className="fry-plot" mode={views.join() + share} width={480} height={lines ? 378 : views.length > 1 ? 562 : 215}
    title={lines ? "On-time rate by share of port trips" : "Ferry comparisons"}>
    <Plot views={views} draw={draw} share={share} />
  </MarkChart>
}
