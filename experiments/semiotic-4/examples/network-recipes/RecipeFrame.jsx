import React, { useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { mountNetwork } from "../../packages/layout-feed/charts.mjs"
import { useResponsiveSize } from "../../../../src/components/stream/useResponsiveSize"
import { networkFrameDefaultMargin } from "../../../../src/components/stream/frameDefaultMargins"
import { reserveTitleMargin } from "../../../../src/components/stream/titleLayout"
import { SVGChartTitle } from "../../../../src/components/stream/SVGChartTitle"
import { useThemeSelector } from "../../../../src/components/store/ThemeStore"
import { NetworkHtmlMarksLayer } from "../../../../src/components/stream/NetworkHtmlMarksLayer"
import { NetworkSVGOverlay } from "../../../../src/components/stream/NetworkSVGOverlay"
import { NetworkFrameHover } from "../../../../src/components/stream/NetworkFrameHover"
import { networkFrameAccessibility } from "../../../../src/components/stream/networkFrameAccessibility"
import { createNetworkHoverStore } from "../../../../src/components/stream/networkHoverStore"
import { svgPathBounds } from "../../../../src/components/geometry/svgPathBounds"
import { buildHoverData } from "../../../../src/components/stream/hoverUtils"
import { wrapWithCustomLayoutSelection } from "../../../../src/components/stream/customLayoutSelection"
import { networkSceneEdgeToSVG } from "../../../../src/components/stream/SceneToSVGNetwork"
import { withNetworkPerspective, useStableNetworkPerspective } from "../../../../src/components/stream/networkPerspectiveContext"
import { networkCameraSource } from "../../../../src/components/stream/networkCameraCommit"
import { drawRecipe, solve } from "./recipe.jsx"

function anchor(item) {
  if (item.type === "line") return { x: (item.x1 + item.x2) / 2, y: (item.y1 + item.y2) / 2 }
  if (item.pathD) {
    const box = svgPathBounds(item.pathD)
    if (box) return { x: box.x + box.w / 2, y: box.y + box.h / 2 }
  }
  return { x: item.cx ?? item.x + item.w / 2, y: item.cy ?? item.y + item.h / 2 }
}

function bindCamera(chart, view, left, top) {
  const camera = networkCameraSource(view)
  const update = () => {
    const { k = 1, x = 0, y = 0 } = camera?.getSnapshot() ?? view ?? {}
    chart.setView({ zoom: Math.log2(k), x: x + left, y: y + top })
  }
  update()
  return camera?.subscribe(update)
}

// Keep arbitrary React objects out of structured data. The scene only carries
// reading IDs, checked geometry and source membership. React owns its portals.
function Artwork({ chart, layout, drawing, props }) {
  const { scene, result, plot } = layout
  const project = art => withNetworkPerspective(art, scene.frame, result.perspective)
  const margin = { left: 0, top: 0, right: 0, bottom: 0 }
  return <>
    {createPortal(<svg {...plot} style={{ overflow: "visible" }} aria-hidden="true">
      {project(result.backgrounds)}
      {scene.underlay?.map((e, i) => networkSceneEdgeToSVG(e, i))}
      {drawing.under}
    </svg>, chart.layer("background"))}
    {createPortal(<NetworkSVGOverlay decorative {...plot} totalWidth={plot.width} totalHeight={plot.height}
      margin={margin} labels={scene.labels} sceneNodes={scene.sceneNodes} annotations={props.annotations}
      autoPlaceAnnotations={props.autoPlaceAnnotations} svgAnnotationRules={props.svgAnnotationRules}
      foregroundGraphics={<>{drawing.art}
        {project(wrapWithCustomLayoutSelection(result.overlays, props.layoutSelection ?? null))}
      </>} />, chart.layer())}
  </>
}

export default React.forwardRef(function RecipeFrame(props, ref) {
  const host = useRef(null), live = useRef(null), previous = useRef(null)
  const tableId = React.useId()
  const [chart, setChart] = useState(null)
  const [failure, setFailure] = useState(null)
  const [hover] = useState(createNetworkHoverStore)
  const theme = useThemeSelector(s => s.theme)
  const perspective = useStableNetworkPerspective(props.perspective)
  const margin = reserveTitleMargin({ ...networkFrameDefaultMargin("force"), ...props.margin }, props.title)
  const [responsiveRef, size] = useResponsiveSize(props.size, props.responsiveWidth, props.responsiveHeight)
  const [width, height] = size
  const w = Math.max(1, width - margin.left - margin.right)
  const h = Math.max(1, height - margin.top - margin.bottom)
  const { customNetworkLayout, layoutConfig, nodes, edges, nodeIDAccessor, sourceAccessor, targetAccessor,
    edgeIdAccessor, edgeIdentity, valueAccessor, colorScheme, layoutSelection, viewTransform, onLayoutError } = props
  const geometry = useMemo(() => ({ customNetworkLayout, layoutConfig, nodes, edges, nodeIDAccessor,
    sourceAccessor, targetAccessor, edgeIdAccessor, edgeIdentity, valueAccessor, colorScheme, perspective,
    onLayoutError }), [customNetworkLayout, layoutConfig, nodes, edges, nodeIDAccessor, sourceAccessor,
    targetAccessor, edgeIdAccessor, edgeIdentity, valueAccessor, colorScheme, perspective, onLayoutError])
  const base = useMemo(() => solve(geometry, theme, { width: w, height: h }), [geometry, theme, w, h])
  const layout = useMemo(() => !layoutSelection || base.result.restyle || base.result.restyleEdge ? base :
    solve({ ...geometry, layoutSelection }, theme, base.plot), [geometry, base, theme, layoutSelection])
  const drawing = useMemo(() => drawRecipe(layout, layoutSelection), [layout, layoutSelection])
  useImperativeHandle(ref, () => ({ getCustomLayout: () => layout.result, getLayoutFailure: () => null,
    getTopology: () => drawing.data, relayout: () => chart?.relayout() }), [chart, layout, drawing])
  useLayoutEffect(() => {
    live.current = { ...live.current, props, drawing, width, height }
    if (!chart) return
    const last = previous.current
    if (last.drawing !== drawing || last.width !== width || last.height !== height || last.result !== layout.result) {
      last.scene.marks = drawing.marks
      if (last.drawing.data !== drawing.data) chart.reset(drawing.data)
      else if (last.drawing !== drawing) chart.relayout()
      if (last.width !== width || last.height !== height) chart.resize({ width, height })
      if (last.result !== layout.result) networkCameraSource(viewTransform)?.layoutCommitted?.(layout.result, last.result ?? null)
      previous.current = { scene: last.scene, drawing, result: layout.result, width, height }
    }
  })
  useLayoutEffect(() => {
    let disposed = false, owner
    const element = host.current
    const { props, drawing, width, height } = live.current
    const { title, description, renderAs } = props
    let lastReading, lastInput
    const hitFor = (id, input) => {
      const row = live.current.drawing.records.get(id)
      if (!row) return null
      const { item, edge, datum } = row
      const point = edge && (input === "pointer" || input === "touch") && live.current.pointer
      const { x, y } = point || anchor(item)
      return buildHoverData(datum, x, y, { nodeOrEdge: edge ? "edge" : "node" })
    }
    const onChange = state => {
      const { props } = live.current
      if (props.enableHover === false) return
      const reading = state.hovered ?? state.focused
      const input = state.focused ? "keyboard" : state.hovered ? "pointer" : undefined
      // A reset can replace a datum under a stationary pointer. Refresh
      // the tooltip even if the visible reading and focus mode are unchanged.
      const hit = hitFor(reading?.id, input)
      hover.set(hit)
      if (lastInput === input && lastReading?.id === reading?.id &&
        (!reading || reading.cells.every((cell, i) => cell === lastReading.cells[i]))) return
      lastReading = reading
      lastInput = input
      props.customHoverBehavior?.(hit, state.focused ? { type: "focus", inputType: "keyboard" } : undefined)
    }
    const onActivate = (reading, inputType) => live.current.props.customClickBehavior?.(
      hitFor(reading?.id, inputType), { type: "activate", inputType }
    )
    // Initialization is asynchronous. Only the committed update above
    // advances the scene and its source together, after the handle exists.
    const scene = { marks: drawing.marks }
    mountNetwork(element, { title: typeof title === "string" && title.trim() ? title : description || "Network",
      description, data: drawing.data, plot: { width, height }, layout: () => scene },
    { embedded: true, tooltip: false, keyboardScope: networkCameraSource(props.viewTransform) ? "all" : "visible",
      renderer: renderAs === "svg" ? "svg" : "canvas", onChange, onActivate }).then(handle => {
      if (disposed) return handle.dispose()
      owner = handle
      previous.current = { scene, drawing, width, height }
      setChart(handle)
    }).catch(error => { if (!disposed) setFailure(error) })
    return () => { disposed = true; owner?.dispose() }
  }, [hover])
  useLayoutEffect(() => chart ? bindCamera(chart, viewTransform, margin.left, margin.top) : undefined, [chart, viewTransform, margin.left, margin.top])
  function locate(event) {
    const box = host.current.getBoundingClientRect()
    const { x, y, zoom } = chart?.view ?? { x: 0, y: 0, zoom: 0 }
    live.current.pointer = {
      x: ((event.clientX - box.left) * width / box.width - x) / 2 ** zoom,
      y: ((event.clientY - box.top) * height / box.height - y) / 2 ** zoom,
    }
  }
  function followEdge() {
    // After the native hit test, the observation only changes on entry or
    // exit. A V3 edge tooltip follows every pointer move along the route.
    const hit = hover.getSnapshot()
    if (props.enableHover === false || hit?.nodeOrEdge !== "edge" || !chart?.state().hovered) return
    const { x, y } = live.current.pointer
    if (hit.x === x && hit.y === y) return
    const next = { ...hit, x, y }
    hover.set(next)
    props.customHoverBehavior?.(next)
  }
  if (failure) throw failure
  return <div className={"stream-network-frame " + (props.className ?? "")}
    ref={responsiveRef} role="group" aria-label={props.description || props.title || "Network"}
    tabIndex={-1} onKeyDown={event => {
      // V3 also exposes the outer frame for programmatic keyboard focus.
      if (event.target !== event.currentTarget) return
      const plot = host.current.querySelector('[role="group"]')
      if (plot && !plot.dispatchEvent(new KeyboardEvent("keydown", event.nativeEvent))) event.preventDefault()
    }}
    data-recipe={customNetworkLayout.name || "anonymous"} data-recipe-marks={chart ? drawing.marks.length : undefined}
    style={{ width: props.responsiveWidth ? "100%" : width, height, position: "relative", maxWidth: "100%", scrollMarginTop: "var(--examples-sticky-offset, 0px)" }}>
    {networkFrameAccessibility(props, layout.scene, tableId)}
    <div ref={host} style={{ position: "absolute", inset: 0, width }}
      onPointerMoveCapture={locate} onPointerDownCapture={locate}
      onPointerMove={followEdge} onPointerDown={followEdge} />
    {chart && <Artwork chart={chart} props={props} drawing={drawing} layout={layout} />}
    {props.title && <svg width={width} height={margin.top} style={{ position: "absolute", top: 0, pointerEvents: "none" }}>
      <SVGChartTitle title={props.title} totalWidth={width} marginTop={margin.top} />
    </svg>}
    <NetworkHtmlMarksLayer {...layout.plot} margin={margin} selection={layoutSelection} marks={layout.scene.htmlMarks}
      viewport={props.viewport} htmlMarkCulling={props.htmlMarkCulling} viewTransform={viewTransform}
      onViewportChange={props.onViewportChange} />
    <NetworkFrameHover viewTransform={viewTransform} hoverStore={hover} kbFocusIndexRef={{ current: -1 }}
      focusedNavPointRef={{ current: null }} enableHover={props.enableHover !== false} tooltipContent={props.tooltipContent}
      margin={margin} size={size} adjustedWidth={w} adjustedHeight={h} />
  </div>
})
