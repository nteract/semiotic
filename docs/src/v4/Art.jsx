import React from "react"
import scene from "../../../experiments/semiotic-4/target/docs-assets/publishing-chord.json"

const strokes = {
  home: "m3 10 9-7 9 7v10h-6v-6H9v6H3Z",
  book: "M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1ZM12 6v14",
  chart: "M3 20h18M6 16v-5m5 5V5m5 11v-8",
  play: "m7 4 12 8-12 8Z",
  layers: "m3 8 9-5 9 5-9 5Zm0 5 9 5 9-5m-18 5 9 5 9-5",
  guide: "M5 3h12l3 3v15H5Zm4 6h7m-7 4h7m-7 4h4",
  code: "m8 7-5 5 5 5m8-10 5 5-5 5m-3-14-2 18",
  gallery: "M3 4h18v16H3Zm1 13 6-7 4 5 3-3 4 5",
  status: "M3 6h5v4H3Zm0 8h5v4H3Zm9-6h9m-9 8h9",
  compass: "M12 2a10 10 0 1 0 .01 0ZM16 8l-2.5 5.5L8 16l2.5-5.5Z",
  search: "M16 15.5l5 5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z",
  menu: "M3 6h18M3 12h18M3 18h18",
  close: "m5 5 14 14M19 5 5 19",
  globe: "M12 2a10 10 0 1 0 .01 0ZM2 12h20M12 2q-8 10 0 20 8-10 0-20Z",
  external: "M13 4h7v7m-1-6L9 15m1-10H4v15h15v-6",
  sun: "M12 7a5 5 0 1 0 .01 0ZM12 1v3m0 16v3M1 12h3m16 0h3M4 4l2 2m12 12 2 2M20 4l-2 2M6 18l-2 2",
  moon: "M19.5 16A9 9 0 0 1 8 4a9 9 0 1 0 11.5 12Z",
  info: "M12 2a10 10 0 1 0 .01 0ZM12 11v6m0-11v1",
  grid: "M3 3h7v7H3Zm11 0h7v7h-7ZM3 14h7v7H3Zm11 0h7v7h-7Z",
}
export function Icon({ name, size = 18 }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={strokes[name]} />
    </svg>
  )
}

const ink = ["#c3adfd", "#a4db9d", "#e49dba", "#f3cb6e", "#83bfc3", "#9485d2", "#f3a77f", "#a8b2ea"]
export function PublishingChord() {
  const color = new Map(scene.nodes.map((node, i) => [node.id, ink[i % ink.length]]))
  return (
    <svg className="publishing-chord" viewBox="64 -12 472 422" aria-hidden="true">
      <circle
        cx="300"
        cy="200"
        r="178"
        fill="none"
        stroke="#aaa3bb"
        opacity=".28"
        strokeDasharray="1 5"
      />
      {scene.edges.map((e) => (
        <path
          key={e.id}
          d={e.path}
          fill={color.get(e.source)}
          fillOpacity=".88"
          stroke="#28243a"
          strokeWidth="1.1"
        />
      ))}
      {scene.nodes.map((n) => {
        const dx = n.x - 300,
          dy = n.y - 200,
          scale = 186 / Math.hypot(dx, dy)
        return (
          <g key={n.id}>
            <path d={n.path} fill={color.get(n.id)} />
            <text
              x={300 + dx * scale}
              y={200 + dy * scale}
              dy=".32em"
              textAnchor={Math.abs(dx) < 24 ? "middle" : dx > 0 ? "start" : "end"}
              fill="#e9e4f3"
              fontSize="15"
            >
              {n.label}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export function FamilyGlyph({ id }) {
  const line = (d, color) => (
    <path
      d={d}
      fill="none"
      stroke={color || "currentColor"}
      strokeWidth="2.3"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  )
  let picture
  switch (id) {
    case "xy":
      picture = (
        <>
          {line("M3 42 13 32 22 35 33 17 41 24 53 10 65 14 76 5")}
          {line("M3 45 16 41 27 42 39 31 50 34 64 22 76 24", "#a69ad6")}
        </>
      )
      break
    case "categorical":
      picture = (
        <>
          {[18, 31, 22, 40, 28, 35].map((h, i) => (
            <rect
              key={i}
              x={3 + i * 12}
              y={46 - h}
              width="8"
              height={h}
              rx="1"
              fill={i % 2 ? "currentColor" : "#eab497"}
            />
          ))}
        </>
      )
      break
    case "network": {
      const p = [
        [7, 32],
        [18, 12],
        [34, 25],
        [46, 8],
        [51, 41],
        [71, 22],
      ]
      picture = (
        <>
          {line("M7 32 18 12 34 25 7 32m27-7L46 8l25 14-20 19-17-16 37-3")}
          {p.map(([x, y], i) => (
            <circle key={x} cx={x} cy={y} r={i === 2 ? 5.1 : 3.7} fill="currentColor" />
          ))}
        </>
      )
      break
    }
    case "geo":
      picture = (
        <>
          {[
            "20,12 32,8 38,18 29,26 18,23",
            "33,8 44,5 54,13 47,23 39,18",
            "29,27 39,19 46,24 43,37 35,43 29,37",
            "47,24 54,14 65,16 60,29 51,32 44,37",
            "9,18 18,13 17,24 25,28 18,34 10,29",
          ].map((d, i) => (
            <polygon
              key={d}
              points={d}
              fill="currentColor"
              opacity={0.4 + i * 0.13}
              stroke="#fff"
              strokeWidth="1"
            />
          ))}
        </>
      )
      break
    case "physics":
      picture = (
        <>
          {[
            [14, 39],
            [27, 39],
            [40, 39],
            [53, 39],
            [66, 39],
            [20, 28],
            [33, 28],
            [46, 28],
            [59, 28],
            [39, 17],
            [52, 17],
            [46, 6],
          ].map(([x, y], i) => (
            <circle
              key={i}
              cx={x}
              cy={y}
              r="5.8"
              fill="currentColor"
              opacity={0.45 + (i % 4) * 0.16}
            />
          ))}
        </>
      )
      break
    case "wordcloud":
      picture = (
        <g fill="currentColor" fontFamily="Georgia,serif">
          <text x="2" y="29" fontSize="24">
            Text
          </text>
          <text x="39" y="38" fontSize="15">
            form
          </text>
          <text x="47" y="16" fontSize="10">
            word
          </text>
        </g>
      )
      break
    default:
      picture = (
        <>
          {line("M2 40 15 38 21 41 31 30 41 34 51 22 63 27 76 12")}
          <text x="3" y="20" fontSize="19" fontWeight="600" fill="currentColor">
            42
          </text>
        </>
      )
  }
  return (
    <svg className="family-glyph" viewBox="0 0 80 50" aria-hidden="true">
      {picture}
    </svg>
  )
}
