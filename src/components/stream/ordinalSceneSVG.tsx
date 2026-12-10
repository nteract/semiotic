import type * as React from "react"
import { Fragment } from "react"
import { isHatchFill, hatchPatternDef } from "../charts/shared/hatchFill"
import type {
  ConnectorSceneNode,
  OrdinalSceneNode
} from "./ordinalTypes"
import type { SceneRenderMode } from "./types"
import {
  renderSceneListWithBackend,
  type RenderedSceneEntry
} from "./renderBackend"
import { ordinalSceneNodeToSVG } from "./SceneToSVGOrdinal"
import { safeSvgId, svgFill } from "./sceneToSVGShared"
import { withSceneMarkCursor } from "./sceneCursor"
import { fillPatternSVGEngineOrLoad, wantsFillPattern } from "./fillPattern/runtime"
import { isDataStateLook, paintStyleOf, type DataStateLooks } from "./dataStateStyle"

type OrdinalSceneEntry = RenderedSceneEntry<OrdinalSceneNode>
type ConnectorEntry = OrdinalSceneEntry & { node: ConnectorSceneNode }

function isConnectorEntry(entry: OrdinalSceneEntry): entry is ConnectorEntry {
  return entry.node.type === "connector"
}

function connectorFill(
  entries: ConnectorEntry[],
  idPrefix: string | undefined,
  runIndex: number,
  groupIndex: number,
  looks: DataStateLooks | undefined
): React.ReactNode {
  if (entries.length < 2) return null
  const first = entries[0].node
  if (!first.style.fill || first.style.fill === "none") return null
  // The band is assembled here, outside the shared paint path, so its data
  // state is resolved here too.
  const bandStyle = paintStyleOf(first, "fill", looks) as ConnectorSceneNode["style"]
  const points = [
    `${first.x1},${first.y1}`,
    ...entries.map(({ node }) => `${node.x2},${node.y2}`)
  ].join(" ")
  const patternId = safeSvgId(
    `${idPrefix ? `${idPrefix}-` : ""}connector-${runIndex}-${groupIndex}-hatch`
  )
  const renderPolygon = (style: ConnectorSceneNode["style"]) => {
    const fill = style.fill
    if (!fill || fill === "none") return null
    const pattern = isHatchFill(fill) ? hatchPatternDef(fill, patternId) : null
    return (
      <Fragment key="polygon">
        {pattern && <defs>{pattern}</defs>}
        <polygon
          points={points}
          fill={pattern ? `url(#${patternId})` : svgFill(fill, "#999")}
          opacity={style.opacity}
          fillOpacity={style.fillOpacity ?? 0.3}
          data-semiotic-connector-fill={first.group || "_default"}
        />
      </Fragment>
    )
  }
  let polygon: React.ReactNode
  if (wantsFillPattern(bandStyle)) {
    // The fill is one polygon assembled from the group's segments. Until the
    // engine loads it is an outline; one too small to hold a cell stays solid.
    const engine = fillPatternSVGEngineOrLoad()
    const ring = [first.x1, first.y1]
    for (const { node } of entries) ring.push(node.x2, node.y2)
    polygon = engine
      ? engine.render({
          style: bandStyle,
          region: { kind: "polygon", rings: [ring] },
          key: `connector-pattern-${runIndex}-${groupIndex}`,
          owner: first,
          datum: first.datum,
          renderMark: renderPolygon
        }) ?? renderPolygon(bandStyle)
      : isDataStateLook(bandStyle) ? renderPolygon({ ...bandStyle, fillPattern: undefined }) : null
  } else {
    polygon = renderPolygon(bandStyle)
  }
  return withSceneMarkCursor(
    polygon,
    first,
    `ordinal-connector-fill-${runIndex}-${groupIndex}`
  )
}

/**
 * Reproduce the ordinal canvas connector renderer's grouped-polygon pass for
 * SVG/SSR. Backend-rendered marks split fallback runs exactly as they do in
 * `paintSceneWithBackend`; within each run connectors render before the other
 * built-in marks, grouped by key in first-seen order, with every segment stroke
 * retained after its optional fill.
 */
function groupFallbackConnectorRun(
  entries: OrdinalSceneEntry[],
  idPrefix: string | undefined,
  runIndex: number,
  looks: DataStateLooks | undefined
): void {
  const groups = new Map<string, ConnectorEntry[]>()
  for (const entry of entries) {
    if (!isConnectorEntry(entry)) continue
    const key = entry.node.group || "_default"
    const group = groups.get(key)
    if (group) group.push(entry)
    else groups.set(key, [entry])
  }
  if (groups.size === 0) return

  const connectorGroups = Array.from(groups.values()).map((group, groupIndex) => (
    <g key={`ordinal-connectors-${runIndex}-${groupIndex}`}>
      {connectorFill(group, idPrefix, runIndex, groupIndex, looks)}
      {group.map(entry => entry.element)}
    </g>
  ))
  const anchor = entries[0]
  const anchorElement = isConnectorEntry(anchor) ? null : anchor.element
  for (const group of groups.values()) {
    for (const entry of group) entry.element = null
  }
  anchor.element = (
    <Fragment key={`ordinal-connector-run-${runIndex}`}>
      {connectorGroups}
      {anchorElement}
    </Fragment>
  )
}

export function renderOrdinalSceneListWithBackend(args: {
  nodes: OrdinalSceneNode[]
  renderMode: SceneRenderMode<OrdinalSceneNode> | undefined
  idPrefix?: string
  /** The theme's `dataStates`, replacing default looks per state and mark type. */
  dataStateLooks?: DataStateLooks
}): OrdinalSceneEntry[] {
  const entries = renderSceneListWithBackend({
    nodes: args.nodes,
    renderMode: args.renderMode,
    fallback: (node, index) =>
      ordinalSceneNodeToSVG(node, index, args.idPrefix),
    dataStateLooks: args.dataStateLooks
  })

  let runIndex = 0
  for (let start = 0; start < entries.length;) {
    if (entries[start].renderedByBackend) {
      start++
      continue
    }
    let end = start + 1
    while (end < entries.length && !entries[end].renderedByBackend) end++
    groupFallbackConnectorRun(entries.slice(start, end), args.idPrefix, runIndex++, args.dataStateLooks)
    start = end
  }
  return entries
}
