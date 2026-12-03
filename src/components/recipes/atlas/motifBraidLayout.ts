import { createElement, type ReactNode } from "react"
import { NetworkPerspectiveGround } from "../../stream/networkPerspectivePlacement"
import type { AtlasNode } from "./types"
import type {
  NetworkCustomLayout,
  NetworkLayoutContext
} from "../../stream/networkCustomLayout"
import type { GlyphDef } from "../../stream/glyphDef"
import { getMax } from "../../charts/shared/minMax"
import { mean } from "../recipeUtils"
import type {
  NetworkCurvedEdge,
  NetworkLabel,
  NetworkSceneNode
} from "../../stream/networkTypes"
import {
  roundedTransitPath,
  type TransitDiagramPoint as Point
} from "../transitDiagramGeometry"
import { packBraidLanes, taperedBraidPath } from "./motifBraidGeometry"
import type { MotifBraidProjection, TrajectoryGroup } from "./braid"

export interface MotifBraidStep {
  node: AtlasNode
  step: number
  prefixId: string
  partition?: string
}

export interface MotifBraidStepOptions {
  /** Style the scene glyph. Width and height declare a custom renderer's centered hit and fit bounds. */
  stepStyle?: (step: MotifBraidStep) => { fill?: string; accent?: string; glyph?: GlyphDef; size?: number; width?: number; height?: number }
  /** Format the visible state label. */
  stepLabel?: (step: MotifBraidStep) => string
  /** Draw SVG in local coordinates centered at (0, 0). */
  renderStep?: (step: MotifBraidStep & { width: number; height: number; fill: string; accent: string }) => ReactNode
}

export type MotifBraidLayoutConfig = MotifBraidStepOptions & {
  braid: MotifBraidProjection
}

const STEP_GLYPH: GlyphDef = {
  viewBox: [24, 24],
  parts: [
    {
      d: "M5,0 H19 Q24,0 24,5 V19 Q24,24 19,24 H5 Q0,24 0,19 V5 Q0,0 5,0 Z",
      stroke: "accent"
    }
  ]
}

type PrefixStep = {
  id: string
  state: string
  depth: number
  signatures: Set<string>
}

// Signatures already escape embedded separators during atlas preparation.
function pathPrefixes(signature: string): string[] {
  let prefix = ""
  return signature
    .split(">")
    .map((state, i) => (prefix = i ? `${prefix}>${state}` : state))
}

function prefixSteps(groups: readonly TrajectoryGroup[]): PrefixStep[] {
  const steps = new Map<string, PrefixStep>()
  for (const group of groups) {
    const ids = pathPrefixes(group.signature)
    group.nodePath.forEach((state, index) => {
      const id = ids[index]
      let step = steps.get(id)
      if (!step) {
        step = { id, state, depth: index + 1, signatures: new Set() }
        steps.set(id, step)
      }
      step.signatures.add(group.signature)
    })
  }
  return [...steps.values()]
}

const trafficAt = (group: TrajectoryGroup, step: number) =>
  group.stepEntityCounts?.[step] ?? group.entityCount

const restyleMark = ({ datum }: Pick<NetworkSceneNode, "datum">, selection?: NetworkLayoutContext["selection"]) => ({
  opacity:
    selection?.isActive &&
    !selection.predicate(datum!) &&
    !(datum?.fromNodeId != null && selection.predicate({ ...datum, nodeId: datum.fromNodeId }))
      ? 0.2
      : 1
})

/**
 * Depth-aligned prefix steps with one labeled square per vertex visit. Each
 * journey keeps its own lane through shared steps and splits only when its
 * prefix diverges. Width interpolates between the two supplied step counts.
 */
export const layoutBraidGeometry: NetworkCustomLayout<MotifBraidStepOptions & {
  braid: Pick<MotifBraidProjection, "atlas" | "groups" | "signatureOrder">
}> = (ctx) => {
  const braid = ctx.config.braid
  const plot = ctx.dimensions.plot
  const partitions = braid.atlas.spec.comparison?.partitions ?? [
    ...new Set(braid.groups.map((group) => group.partition))
  ]
  const groups = braid.groups.filter(
    (group) => partitions.includes(group.partition) && group.nodePath.length > 0
  )
  const sceneEdges: NetworkCurvedEdge[] = []
  const sceneNodes: NetworkSceneNode[] = []
  const labels: NetworkLabel[] = []
  if (groups.length === 0) return { sceneNodes, sceneEdges, labels }

  const signatures = new Set(groups.map((group) => group.signature))
  const signatureOrder = [
    ...braid.signatureOrder.filter((signature) => signatures.delete(signature)),
    ...signatures
  ]
  const rank = new Map(signatureOrder.map((signature, i) => [signature, i]))
  const ordered = [...groups].sort(
    (a, b) => rank.get(a.signature)! - rank.get(b.signature)!
  )
  const panelGroupsByIndex = partitions.map((partition) =>
    ordered.filter((group) => group.partition === partition)
  )
  const nodes = prefixSteps(ordered)
  const maxDepth = getMax(nodes.map((node) => node.depth))
  const peakCounts = groups.map((group) =>
    getMax(group.stepEntityCounts ?? [group.entityCount])
  )
  const maxCount = getMax(peakCounts)
  const strokeWidth = (count: number) =>
    count <= 0 ? 0 : Math.max(1, (10 * count) / maxCount)
  const peakWidth = new Map(
    groups.map((group, index) => [group.id, strokeWidth(peakCounts[index])])
  )
  const panelHeight = plot.height / partitions.length
  const { semantic } = ctx.theme
  const label = (
    x: number,
    y: number,
    text: string,
    style: Partial<NetworkLabel> = {}
  ) =>
    labels.push({
      x,
      y,
      text,
      fill: semantic.text ?? "#333",
      fontSize: 10,
      anchor: "middle",
      ...style
    })
  const provenance = {
    sourceRevision: braid.atlas.provenance.sourceRevision,
    analysisRevision: braid.atlas.analysisRevision,
    relationScopeId: "directed-admitted"
  }

  // Reserve the same square size in every comparison panel. This keeps the
  // step columns and lane topology comparable when traffic differs.
  const glyphSize = new Map(
    nodes.map((node) => {
      // Each lane contributes its peak width and a 3 px gap; the remaining
      // 5 px completes the 8 px enclosure without a gap after the last lane.
      const panelWidths = panelGroupsByIndex.map((panelGroups) =>
        panelGroups.reduce(
          (width, group) =>
            width +
            (node.signatures.has(group.signature)
              ? peakWidth.get(group.id)! + 3
              : 0),
          5
        )
      )
      return [node.id, getMax(panelWidths, 24)] as const
    })
  )
  const { stepStyle, stepLabel, renderStep } = ctx.config
  let maxWidth = getMax(glyphSize.values(), 24)
  let maxHeight = maxWidth
  const steps = new Map<string, {
    step: MotifBraidStep
    style: ReturnType<NonNullable<typeof stepStyle>>
    width: number
    height: number
    size: number
  }>()
  if (stepStyle || stepLabel || renderStep) {
    const authored = new Map(braid.atlas.source.nodes.map(node => [node.id, node]))
    const dimension = (value: number | undefined, fallback: number) =>
      value != null && Number.isFinite(value) && value > 0 ? value : fallback
    panelGroupsByIndex.forEach((panel, index) => {
      for (const node of nodes) {
        if (!panel.some(group => node.signatures.has(group.signature))) continue
        const step = { node: authored.get(node.state) ?? { id: node.state }, step: node.depth,
          prefixId: node.id, partition: partitions[index] }
        const style = stepStyle?.(step) ?? {}
        const size = dimension(style.size, glyphSize.get(node.id)!)
        const width = dimension(renderStep && style.width, size)
        const height = dimension(renderStep && style.height, size)
        maxWidth = Math.max(maxWidth, width)
        maxHeight = Math.max(maxHeight, height)
        steps.set(`${index}:${node.id}`, { step, style, size, width, height })
      }
    })
  }
  const overlays: ReactNode[] = []
  const inset = Math.min(renderStep ? plot.width / 2 : plot.width / 4, maxWidth / 2 + 16)
  const colWidth = (plot.width - inset * 2) / Math.max(maxDepth - 1, 1)
  const stepX = (depth: number) => plot.x + inset + (depth - 1) * colWidth
  const topInset = 48 + maxHeight / 2
  const bottomInset = 22 + maxHeight / 2
  const leafY = (panelTop: number, signature: string) =>
    panelTop +
    topInset +
    ((rank.get(signature)! + 0.5) *
      Math.max(0, panelHeight - topInset - bottomInset)) /
      signatureOrder.length

  const emitTrack = (
    points: Point[],
    group: TrajectoryGroup,
    id: string,
    fromStep: number,
    toStep: number
  ) => {
    const fromCount = trafficAt(group, fromStep)
    const toCount = trafficAt(group, toStep)
    const fromWidth = strokeWidth(fromCount)
    const toWidth = strokeWidth(toCount)
    if (fromWidth === 0 && toWidth === 0) return
    const tapered = fromWidth !== toWidth
    const color = ctx.resolveColor(group.signature)
    sceneEdges.push({
      type: "curved",
      id,
      pathD: tapered
        ? taperedBraidPath(points, fromWidth, toWidth)
        : roundedTransitPath(points, 8),
      style: {
        fill: tapered ? color : "none",
        fillOpacity: 1,
        stroke: tapered ? "none" : color,
        strokeWidth: tapered ? 0 : fromWidth
      },
      datum: {
        ...provenance,
        id,
        kind: "braid-track",
        nodeId: group.nodePath[toStep],
        fromNodeId: group.nodePath[fromStep],
        groupId: group.id,
        signature: group.signature,
        partition: group.partition,
        entityCount: group.entityCount,
        fromStep,
        toStep,
        fromCount,
        toCount,
        falseRoot: false
      },
      accessibleDatum: {
        journey: group.nodePath.join(" → "),
        partition: group.partition ?? "all",
        fromStep: fromStep + 1,
        toStep: toStep + 1,
        fromCount,
        toCount
      }
    })
  }

  partitions.forEach((partition, panelIndex) => {
    const panelTop = plot.y + panelIndex * panelHeight
    const panelGroups = panelGroupsByIndex[panelIndex]
    if (partition)
      label(plot.x + 8, panelTop + 14, partition, {
        fontSize: 12,
        fontWeight: 600,
        anchor: "start"
      })
    if (panelGroups.length === 0) return
    for (let depth = 1; depth <= maxDepth; depth++) {
      label(stepX(depth), panelTop + 34, `Step ${depth}`)
    }

    const ports = new Map<string, Map<string, Point & { offset: number }>>()
    for (const node of nodes) {
      const strands = panelGroups.filter((group) =>
        node.signatures.has(group.signature)
      )
      if (strands.length === 0) continue
      const x = stepX(node.depth)
      const ys = [...node.signatures].map((signature) =>
        leafY(panelTop, signature)
      )
      const y = mean(ys)
      const offsets = packBraidLanes(
        strands.map((group) => peakWidth.get(group.id)!)
      )
      ports.set(
        node.id,
        new Map(
          strands.map((group, i) => [
            group.id,
            { x, y: y + offsets[i], offset: offsets[i] }
          ])
        )
      )
      const custom = steps.get(`${panelIndex}:${node.id}`)
      const size = custom?.size ?? glyphSize.get(node.id)!
      const accessibleDatum = {
        state: node.state,
        step: node.depth,
        partition: partition ?? "all"
      }
      const id = `vertex:${partition ?? "all"}:${node.id}`
      const text = custom && stepLabel ? stepLabel(custom.step) : node.state
      const metadata = {
        id, depth: node.depth, label: `${text} (step ${node.depth})`,
        datum: { ...provenance, id, nodeId: node.state, kind: "braid-step", prefixId: node.id, ...accessibleDatum },
        accessibleDatum,
      }
      const fill = custom?.style.fill ?? semantic.surface ?? "#fff"
      const accent = custom?.style.accent ?? semantic.border ?? "#888"
      let height = size
      if (custom && renderStep) {
        const width = custom.width
        height = custom.height
        sceneNodes.push({ ...metadata, type: "rect", x: x - width / 2, y: y - height / 2,
          w: width, h: height, style: { fill: "transparent", stroke: "none" } })
        overlays.push(createElement("g", { key: id, transform: `translate(${x},${y})`,
          pointerEvents: "none", opacity: restyleMark(metadata, ctx.selection).opacity },
          renderStep({ ...custom.step, fill, accent, width, height })))
      } else {
        sceneNodes.push({ ...metadata, type: "glyph", cx: x, cy: y, size,
          glyph: custom?.style.glyph ?? STEP_GLYPH, accent, style: { fill } })
      }
      label(x, y + height / 2 + 12, text, { anchorPoint: [x, y] })
    }

    for (const group of panelGroups) {
      const path = pathPrefixes(group.signature)
      for (let step = 1; step < path.length; step++) {
        const from = ports.get(path[step - 1])!.get(group.id)!
        const to = ports.get(path[step])!.get(group.id)!
        const bendX = (from.x + to.x) / 2 - Math.sign(to.y - from.y) * to.offset
        const points =
          Math.abs(from.y - to.y) < 1e-8
            ? [from, to]
            : [from, { x: bendX, y: from.y }, { x: bendX, y: to.y }, to]
        emitTrack(
          points,
          group,
          `step:${partition ?? "all"}:${path[step]}:${group.id}`,
          step - 1,
          step
        )
      }
    }
  })
  return {
    sceneNodes,
    sceneEdges,
    labels,
    ...(overlays.length ? {
      overlays: createElement(NetworkPerspectiveGround, { z: "top" }, ...overlays),
      perspective: "manual" as const,
    } : { restyle: restyleMark, restyleEdge: restyleMark })
  }
}

export const motifBraidLayout: NetworkCustomLayout<MotifBraidLayoutConfig> = layoutBraidGeometry
