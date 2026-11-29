import { withAudienceNoteDescriptions } from "../charts/shared/annotationAudienceText"
import * as React from "react"
import { physicsSVGRootId } from "../stream/physics/PhysicsSettledSVGElement"
import { staticTitleText } from "./staticTitle"
import {
  PhysicsPipelineStore,
  type PhysicsQueuedSpawn
} from "../stream/physics/PhysicsPipelineStore"
import {
  renderPhysicsSettledSVG,
  type PhysicsSettledSVGOptions
} from "../stream/physics/PhysicsSettledSVG"
import { buildEvidence, type EvidenceSink } from "./renderEvidence"
import { themeToCSSVariables } from "../store/themeCSSVariables"
import { resolveTheme, themeMediaCSS } from "./themeResolver"
import { resolvePhysicsFramePipelineConfig } from "../stream/physics/physicsFramePipelineConfig"
import { reserveFrameChromeMargin } from "../stream/titleLayout"
import { clampLegendReservation, reserveLegendMargin } from "../legendLayout"
import type { LegendValue } from "../types/legendTypes"
import {
  renderStaticPhysicsChrome,
  type StaticPhysicsChromeProps
} from "./staticPhysicsChrome"
import type { StaticAnnotationRenderResult } from "./staticAnnotations"
import type { StreamPhysicsFrameProps } from "../stream/physics/StreamPhysicsTypes"
import { physicsThemeVariables } from "../stream/physics/PhysicsCanvasTheme"
import { ensureServerFillPatterns } from "./serverFillPattern"

export type StaticPhysicsFrameProps = Omit<
  PhysicsSettledSVGOptions,
  "title"
> & {
  physicsTheme?: StreamPhysicsFrameProps["theme"]
  frameBodyStyle?: StreamPhysicsFrameProps["bodyStyle"]
  eventDropMetadata?: import("../charts/physics/eventDropPhysics").EventDropProjectionMetadata
  config?: ConstructorParameters<typeof PhysicsPipelineStore>[0]
  initialSpawns?: PhysicsQueuedSpawn[]
  projectionRows?: PhysicsSettledSVGOptions["projectionRows"]
  size?: [number, number]
  theme?: Parameters<typeof resolveTheme>[0]
  _idPrefix?: string
} & StaticPhysicsChromeProps &
  Pick<StreamPhysicsFrameProps, "regionEffects" | "seed" | "initialSpawnPacing">

const DEFAULT_MARGIN = { top: 0, right: 0, bottom: 0, left: 0 }

export function renderPhysicsFrame(
  props: StaticPhysicsFrameProps,
  sink?: EvidenceSink
): string {
  ensureServerFillPatterns()
  const size = props.size ?? [props.width ?? 600, props.height ?? 400]
  const description = withAudienceNoteDescriptions(props.description, props.annotations, props.autoPlaceAnnotations)
  const theme = resolveTheme(props.theme)
  // Static chrome uses concrete paint attributes. Apply the frame palette to
  // its resolved theme as well as the root CSS variables, retaining typography
  // and the original auto-theme identity for scoped media rules.
  const chromeTheme = props.physicsTheme
    ? {
        ...theme,
        colors: {
          ...theme.colors,
          ...Object.fromEntries(
            Object.entries(props.physicsTheme).filter(
              ([key, value]) => key in theme.colors && value != null
            )
          )
        }
      }
    : theme
  const themeVariables =
    props.theme === undefined || theme.mode === "auto"
      ? {}
      : themeToCSSVariables(theme)
  const authoredBodyStyle = props.bodyStyle
  // Physics chrome overlays titles by design. Reserve only the legend's plot
  // box here; title placement remains owned by the physics-specific chrome.
  const hasTitle = false
  const legendPosition = props.legendPosition ?? "right"
  // The legend reservation below owns the top-legend floor, so its cap can
  // shrink it in compact frames.
  const margin = reserveFrameChromeMargin(
    { ...DEFAULT_MARGIN, ...props.margin },
    hasTitle
  )
  if (props.legend) {
    const baseline = { ...margin }
    reserveLegendMargin(margin, {
      legend: props.legend as LegendValue,
      position: legendPosition,
      size,
      hasTitle,
      legendLayout: props.legendLayout
    })
    clampLegendReservation(margin, baseline, size, legendPosition)
  }
  const plotSize: [number, number] = [
    Math.max(1, size[0] - margin.left - margin.right),
    Math.max(1, size[1] - margin.top - margin.bottom)
  ]
  let annotationRender: StaticAnnotationRenderResult | undefined
  const config = resolvePhysicsFramePipelineConfig({
    annotations: props.annotations,
    chartId: props.chartId,
    chartType: "StreamPhysicsFrame",
    config: props.config,
    onRegionObservation: () => {},
    regionEffects: props.regionEffects ?? [],
    seed: props.seed,
    size: plotSize
  })
  const store = new PhysicsPipelineStore(config)
  if (Array.isArray(props.initialSpawns) && props.initialSpawns.length > 0) {
    store.enqueue(props.initialSpawns, props.initialSpawnPacing)
  }
  const result = renderPhysicsSettledSVG(store, {
    ...props,
    dataStateLooks: theme.dataStates,
    description,
    title: staticTitleText(props.title) || undefined,
    width: size[0],
    height: size[1],
    background:
      props.background ??
      props.physicsTheme?.background ??
      theme.colors.background,
    bodyStyle: (body, context) => ({
      fill: props.physicsTheme?.primary ?? theme.colors.primary,
      stroke: props.physicsTheme?.text ?? theme.colors.text,
      strokeWidth: 1,
      opacity: 0.9,
      ...(typeof authoredBodyStyle === "function"
        ? authoredBodyStyle(body, context)
        : authoredBodyStyle),
      ...(typeof props.frameBodyStyle === "function"
        ? props.frameBodyStyle(body, {
            selected: false,
            simulationState: context.simulationState
          })
        : props.frameBodyStyle)
    }),
    style: {
      ...themeVariables,
      ...physicsThemeVariables(props.physicsTheme),
      fontFamily: theme.typography.fontFamily,
      ...props.style
    },
    // A spawn can be decorative or expand into several semantic bodies. Only
    // an explicit charge can state the ledger claim being checked.
    charge: props.charge,
    idPrefix: props.idPrefix ?? props._idPrefix ?? "physics",
    margin,
    renderChrome: (scene) => {
      const chrome = renderStaticPhysicsChrome(
        scene,
        props,
        size,
        margin,
        chromeTheme
      )
      annotationRender = chrome.annotationRender
      const mediaCSS = themeMediaCSS(
        theme,
        `#${physicsSVGRootId(props.idPrefix ?? props._idPrefix ?? "physics")}`
      )
      return (
        <>
          {mediaCSS && <style>{mediaCSS}</style>}
          {chrome.node}
        </>
      )
    }
  })
  if (sink) {
    sink.evidence = buildEvidence({
      frameType: "physics",
      width: size[0],
      height: size[1],
      marks: result.scene.sceneNodes,
      title: props.title,
      description,
      annotations: props.annotations,
      annotationRender,
      extraWarnings: [
        ...(result.scene.sceneNodes.length === 0
          ? ["PHYSICS_EMPTY_SCENE"]
          : []),
        ...result.scene.evidence.warnings
      ]
    })
    if (props.eventDropMetadata) {
      const metadata = props.eventDropMetadata
      Object.assign(sink.evidence, {
        watermarkValue: metadata.watermarkValue,
        openWindows: metadata.windowCount - metadata.closedWindowCount,
        closedWindows: metadata.closedWindowCount,
        lateCount: metadata.lateCount
      })
    }
  }
  return result.svg
}

// ── Public API ──────────────────────────────────────────────────────────
