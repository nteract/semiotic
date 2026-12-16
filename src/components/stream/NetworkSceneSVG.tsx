import * as React from "react"
import type { NetworkPipelineStore } from "./NetworkPipelineStore"
import type { StreamNetworkFrameProps } from "./networkTypes"
import {
  networkSceneNodeToSVG,
  networkSceneEdgeToSVG
} from "./SceneToSVGNetwork"
import { renderSceneElements } from "./renderBackend"
import { resolveStaleness } from "./stalenessBands"
import { NetworkViewGroup } from "./networkViewTransform"
import { useThemeSelector } from "../store/ThemeStore"
import type { SemioticTheme } from "../store/themeCore"

/** The retained network scene has one SVG paint path for hydration and live SVG. */
export function NetworkSceneMarks({
  store,
  renderMode,
  layer
}: {
  layer?: "edges" | "nodes"
  store: NetworkPipelineStore
  renderMode?: StreamNetworkFrameProps["renderMode"]
}) {
  const idPrefix = React.useId()
  const dataStateLooks = useThemeSelector((s: { theme: SemioticTheme }) => s.theme.dataStates)
  return (
    <>
      {layer !== "nodes" && store.perspective.underlay.map((edge, index) =>
        networkSceneEdgeToSVG(
          edge,
          index + store.sceneEdges.length + store.sceneNodes.length, idPrefix
        )
      )}
      {layer !== "nodes" && renderSceneElements(store.sceneEdges, renderMode, (edge, i) => networkSceneEdgeToSVG(edge, i, idPrefix), { dataStateLooks })}
      {layer !== "edges" && renderSceneElements(store.sceneNodes, renderMode, networkSceneNodeToSVG, { dataStateLooks })}
    </>
  )
}

export function NetworkSceneSVG({
  store,
  props,
  size,
  margin,
  width,
  height,
  layer
}: {
  layer?: "edges" | "nodes"
  store: NetworkPipelineStore
  props: StreamNetworkFrameProps
  size: [number, number]
  margin: { left: number; top: number }
  width: number
  height: number
}) {
  return (
    <svg
      data-network-scene={layer ?? ""}
      role="presentation"
      xmlns="http://www.w3.org/2000/svg"
      width={size[0]}
      height={size[1]}
      style={{ position: "absolute", inset: 0, pointerEvents: "none" }}
    >
      {props.description && <desc>{props.description}</desc>}
      <g
        transform={`translate(${margin.left},${margin.top})`}
        opacity={
          resolveStaleness(props.staleness, store.activity.elapsed()).alpha
        }
      >
        <NetworkViewGroup
          view={props.viewTransform}
          width={width}
          height={height}
        >
          <NetworkSceneMarks layer={layer} store={store} renderMode={props.renderMode} />
        </NetworkViewGroup>
      </g>
    </svg>
  )
}
