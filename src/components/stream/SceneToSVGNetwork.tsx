/**
 * Scene graph → SVG element converters for the network family.
 *
 * Split out of SceneToSVG.tsx (see scripts/file-size-policy.json) to keep
 * that module under the file-size ratchet ceiling. Re-exported from
 * SceneToSVG.tsx so existing imports are unaffected.
 */

import type * as React from "react"
import { Fragment } from "react"
import { arc as d3Arc } from "d3-shape"

import type {
  NetworkSceneNode,
  NetworkSceneEdge,
  NetworkLabel,
  NetworkSymbolNode,
  NetworkGlyphNode,
  NetworkLineEdge,
  NetworkCurvedEdge,
  NetworkRectIcon
} from "./networkTypes"
import { symbolPathString } from "./symbolPath"
import { isHatchFill, hatchPatternDef } from "../charts/shared/hatchFill"
import { ARC_NOOP, svgFill, svgPaintStyle, glyphNodeToSVG } from "./sceneToSVGShared"
import { withSceneMarkCursor } from "./sceneCursor"
import { shadeColor } from "./colorShade"

/** Side walls of a perspective piece, shaded from its fill, painted first. */
function perspectiveFacesToSVG(
  n: { style: NetworkSceneNode["style"]; faces?: ReadonlyArray<{ pathD: string; shade: number }> },
  fill: string | undefined,
  part = "slab-face"
): React.ReactNode {
  // Invisible pieces (hit targets) have no walls.
  const f = n.style.fill
  if (
    (n.style.opacity ?? 1) <= 0 ||
    (n.style.fillOpacity ?? 1) <= 0 ||
    (typeof f === "string" && /^\s*(none|transparent)\s*$|^rgba\(.*,\s*0(\.0+)?\s*\)$|^#[\da-f]{3}0$|^#[\da-f]{6}00$/i.test(f))
  ) {
    return null
  }
  return n.faces?.map((face, faceIndex) => (
    <path
      key={`face-${faceIndex}`}
      data-perspective-part={part}
      data-perspective-face={faceIndex}
      d={face.pathD}
      fill={typeof n.style.fill === "string" ? shadeColor(n.style.fill, face.shade) : fill}
      fillOpacity={n.style.fillOpacity}
      opacity={n.style.opacity}
    />
  ))
}

function rectIconToSVG(icon: NetworkRectIcon, opacity: number | undefined): React.ReactNode {
  const local = `translate(${icon.cx - icon.size / 2},${icon.cy - icon.size / 2}) scale(${icon.size / icon.viewBox})`
  return (
    <g
      data-mark-icon=""
      transform={icon.transform ? `matrix(${icon.transform.join(" ")}) ${local}` : local}
      fill={icon.color}
      fillRule={icon.fillRule}
      opacity={opacity}
    >
      {icon.paths.map((d, index) => <path key={index} d={d} />)}
    </g>
  )
}

export function networkSceneNodeToSVG(node: NetworkSceneNode, i: number): React.ReactNode {
  return withSceneMarkCursor(
    networkSceneNodeToSVGMark(node, i),
    node,
    `network-node-cursor-${i}`
  )
}

function networkSceneNodeToSVGMark(node: NetworkSceneNode, i: number): React.ReactNode {
  switch (node.type) {
    case "circle":
    case "rect":
    case "arc": {
      const n = node
      const key = `net-${n.type}-${i}`
      const hatchId = `${key}-hatch`
      const hatch = isHatchFill(n.style.fill) ? hatchPatternDef(n.style.fill, hatchId) : undefined
      const paint = {
        fill: hatch ? `url(#${hatchId})` : svgFill(n.style.fill),
        ...svgPaintStyle(n.style)
      }
      const token = n.type === "circle" && n._perspectiveToken
      let mark: React.ReactNode
      if (n.pathD) {
        mark = <path data-perspective-part={token ? "token-top" : "slab-top"} d={n.pathD} {...paint} />
      } else if (n.type === "circle") {
        mark = <circle cx={n.cx} cy={n.cy} r={n.r} {...paint} />
      } else if (n.type === "rect") {
        mark = <rect x={n.x} y={n.y} width={n.w} height={n.h} {...paint} />
      } else {
        // Canvas angles start at 3 o'clock; d3-shape starts at 12 o'clock.
        const d = d3Arc()
          .innerRadius(n.innerR)
          .outerRadius(n.outerR)
          .startAngle(n.startAngle + Math.PI / 2)
          .endAngle(n.endAngle + Math.PI / 2)(ARC_NOOP) || ""
        mark = <path d={d} transform={`translate(${n.cx},${n.cy})`} {...paint} />
      }
      return (
        <Fragment key={key}>
          {hatch && <defs>{hatch}</defs>}
          {n.pathD && perspectiveFacesToSVG(n, paint.fill, token ? "token-rim" : "slab-face")}
          {mark}
          {n.type === "rect" && n.icon && rectIconToSVG(n.icon, n.style.opacity)}
        </Fragment>
      )
    }
    case "symbol": {
      const n = node as NetworkSymbolNode
      const d = symbolPathString(n.symbolType, n.size, n.path)
      const transform = n.rotation
        ? `translate(${n.cx},${n.cy}) rotate(${(n.rotation * 180) / Math.PI})`
        : `translate(${n.cx},${n.cy})`
      const mark = (
        <path
          key={`net-symbol-${i}`}
          data-perspective-part={n._perspectiveToken ? "token-top" : undefined}
          d={d}
          transform={transform}
          fill={n.style.fill ? svgFill(n.style.fill) : "none"}
          {...svgPaintStyle(n.style)}
        />
      )
      // Perspective tokens carry screen-space side walls under the symbol.
      return n.faces?.length
        ? (
            <Fragment key={`net-symbol-${i}`}>
              {perspectiveFacesToSVG(n, n.style.fill ? svgFill(n.style.fill) : undefined, "token-rim")}
              {mark}
            </Fragment>
          )
        : mark
    }
    case "glyph": {
      const n = node as NetworkGlyphNode
      return glyphNodeToSVG(n, n.cx, n.cy, `net-glyph-${n.id ?? i}`)
    }
    default:
      return null
  }
}

export function networkSceneEdgeToSVG(edge: NetworkSceneEdge, i: number, idPrefix = "net"): React.ReactNode {
  return withSceneMarkCursor(
    networkSceneEdgeToSVGMark(edge, i, idPrefix),
    edge,
    `network-edge-cursor-${i}`
  )
}

function networkSceneEdgeToSVGMark(edge: NetworkSceneEdge, i: number, idPrefix: string): React.ReactNode {
  const style = edge.style
  const paintStyle = {
    "data-perspective-part": edge._perspectivePart, opacity: style.opacity,
    stroke: style.stroke || "#999", strokeOpacity: style.strokeOpacity,
    strokeWidth: style.strokeWidth ?? 1, strokeDasharray: style.strokeDasharray,
    strokeLinecap: style.strokeLinecap
  }
  switch (edge.type) {
    case "line": {
      const e = edge as NetworkLineEdge
      return (
        <line
          key={`net-edge-${i}`}
          x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2}
          {...paintStyle}
        />
      )
    }
    case "bezier":
    case "ribbon": {
      const e = edge
      const gradient = e.type === "bezier" && e.style.fill !== "none" ? e._gradient : undefined
      const paintId = gradient ? `${idPrefix}-lifecycle-${i}` : `net-${e.type}-${i}-hatch`
      const color = svgFill(e.style.fill, "#999")
      const paint = gradient ? (
        <linearGradient id={paintId} gradientUnits="userSpaceOnUse"
          x1={gradient.x0} x2={gradient.x1} y1={gradient.y0 ?? 0} y2={gradient.y1 ?? 0}>
          <stop offset="0" stopColor={color} stopOpacity={gradient.from} />
          <stop offset="1" stopColor={color} stopOpacity={gradient.to} />
        </linearGradient>
      ) : isHatchFill(e.style.fill) ? hatchPatternDef(e.style.fill, paintId) : undefined
      return (
        <Fragment key={`net-edge-${i}`}>
          {paint && <defs>{paint}</defs>}
          <path
            d={e.pathD}
            fill={paint ? `url(#${paintId})` : color}
            fillOpacity={e.style.fillOpacity ?? 0.5}
            {...paintStyle}
            stroke={e.style.stroke || "none"}
            strokeOpacity={(e.style.strokeOpacity ?? 1) * (e.type === "bezier" ? 0.5 : 0.3)}
            strokeWidth={e.style.strokeWidth}
          />
        </Fragment>
      )
    }
    case "curved": {
      const e = edge as NetworkCurvedEdge
      return (
        <path
          key={`net-edge-${i}`}
          d={e.pathD}
          fill={svgFill(e.style.fill, "none")}
          // Mirror the canvas renderer, which fills curved edges at
          // `fillOpacity ?? 0.1`; without this, SSR painted fills opaque.
          fillOpacity={e.style.fill && e.style.fill !== "none" ? e.style.fillOpacity ?? 0.1 : undefined}
          {...paintStyle}
        />
      )
    }
    default:
      return null
  }
}

export function networkLabelToSVG(label: NetworkLabel, i: number, anchor: NetworkLabel["anchor"] = "middle", baseline = "auto"): React.ReactNode {
  return (
    <text
      key={`net-label-${i}`}
      x={label.x} y={label.y}
      textAnchor={label.anchor || anchor}
      // Cast via React's `SVGAttributes["dominantBaseline"]` rather
      // than `any`. `NetworkLabel.baseline` is a free-form string
      // (consumers control it); React types this attribute as a strict
      // SVG-spec union. The cast is the boundary, not a type-safety
      // bypass — runtime accepts whatever the user supplied.
      dominantBaseline={(label.baseline || baseline) as React.SVGAttributes<SVGTextElement>["dominantBaseline"]}
      fontSize={label.fontSize || 11}
      fontWeight={label.fontWeight}
      fill={label.fill || "var(--semiotic-text, #333)"}
      stroke={label.stroke}
      strokeWidth={label.strokeWidth}
      paintOrder={label.paintOrder}
      transform={label.rotate
        ? `rotate(${Math.round((label.rotate * 180) / Math.PI * 100) / 100} ${label.x} ${label.y})`
        : undefined}
      style={{ pointerEvents: "none" }}
    >
      {label.text}
    </text>
  )
}
