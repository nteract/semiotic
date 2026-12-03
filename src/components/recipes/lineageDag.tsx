import * as React from "react"
import type { ReactNode } from "react"
import type { NetworkCustomLayout } from "../stream/networkCustomLayout"
import type {
  NetworkSceneNode,
  NetworkRectNode,
  NetworkCircleNode,
  NetworkSceneEdge,
  NetworkCurvedEdge,
} from "../stream/networkTypes"
import type { Datum } from "../charts/shared/datumTypes"
import { clamp, nonNegativeFinite, readField } from "./recipeUtils"
import { roundedTransitPath } from "./transitDiagramGeometry"
import { truncateLegendLabel } from "../legendGeometry"
import { edgeArrow } from "./directedEdge"
import { NetworkPerspectiveBillboard, NetworkPerspectiveGround } from "../stream/networkPerspectivePlacement"
import type { NetworkPerspectiveBound } from "../stream/networkPerspective"
import { createLineageDagFit } from "./lineageDagFit"
import {
  lineageHullBounds,
  renderLineageHullBackgrounds,
  type LineageHullRect,
} from "./lineageDagHulls"

/**
 * Level of detail for a node glyph.
 * - `full`    container + icon + type label + truncated name + store-slot chips
 * - `compact` container + icon + truncated name
 * - `icon`    container + icon only
 * - `dot`     a single ~5px circle (minimap density)
 */
export type LineageLod = "full" | "compact" | "icon" | "dot"

export interface LineageStoreSlot {
  storeName: string
  slotIndex: number
}

export interface LineageDagConfig {
  /** Reserve layers 0 through count - 1; actual layer extents are always included. */
  layerCount?: number
  /** Reserve a centered row domain of size - 1; actual row extents are always included. */
  maxLayerSize?: number

  /** Target full-glyph width / height in px. Shrunk to fit the plot. @default 172 / 54 */
  nodeWidth?: number
  nodeHeight?: number
  /** Minimum gap reserved between glyphs when fitting. @default 26 / 18 */
  minGapX?: number
  minGapY?: number

  /** Force a level of detail; `"auto"` derives it from the fitted glyph size. @default "auto" */
  lod?: LineageLod | "auto"
  /** Route connectors through right-angle turns. @default "cubic" */
  edgeShape?: "cubic" | "orthogonal"
  /** Radius of orthogonal turns in plot pixels. @default 8 */
  edgeCornerRadius?: number
  /** Draw direction arrows on edges. @default true */
  showArrowheads?: boolean
  /** Place card content upright or print it on its projected slab. @default "upright" */
  chromePlacement?: "upright" | "ground"

  /**
   * Caller-supplied "reachable" set. When present, nodes/edges **outside**
   * it dim to `dimOpacity`. This is the controlled-dimming channel: the host
   * computes the set (e.g. downstream BFS of the hovered node) and re-renders.
   * Independent of, and composes with, `NetworkLayoutContext.selection`.
   */
  reachableIds?: Iterable<string> | null
  /** Currently-selected node id — drawn with the selection ring. Host-owned. */
  selectedId?: string | null
  /** Opacity for dimmed (out-of-reach / unselected) marks. @default 0.14 */
  dimOpacity?: number

  // ── field accessors on the node/edge datum ──────────────────────────────
  /** Logical layer coordinate (may be negative or fractional). @default "x" */
  layerAccessor?: string
  /** Logical row coordinate (need not be centered). @default "y" */
  rowAccessor?: string
  /** Node partition → fill family. @default "partition" */
  partitionAccessor?: string
  /** Node semantic → icon. @default "semantic" */
  semanticAccessor?: string
  /** Human label. @default "label" */
  labelAccessor?: string
  /** Store list — `string[]` or `{storeName,slotIndex}[]`. @default "stores" */
  storesAccessor?: string
  /** Optional backedge override; when absent, inferred from source layer >= target layer. @default "isBackEdge" */
  backEdgeAccessor?: string
  /** Edge type, drives edge color. @default "edgeType" */
  edgeTypeAccessor?: string
  /**
   * Draw a convex hull behind nodes sharing this datum field (for example,
   * `"subtopologyId"`). Omit to render no hull background.
   */
  hullGroupAccessor?: string

  // ── visuals ─────────────────────────────────────────────────────────────
  /** Fill per partition. Overridable; recipe ships dark-theme-friendly defaults. */
  partitionColors?: Partial<Record<string, string>>
  /**
   * Outline per partition. In `dot` LOD it rims each circle (no rim otherwise);
   * in the other LODs it replaces `borderColor`. The selection ring still wins.
   */
  partitionStrokeColors?: Partial<Record<string, string>>
  /** `dot`-LOD rim width in px, for a partition in `partitionStrokeColors`. @default 1 */
  dotStrokeWidth?: number
  /** Stroke per edge type. Set `back` to null to retain the type color on dashed back edges. */
  edgeColors?: Partial<Record<string, string | null>>
  /** Selection-ring stroke. @default var(--semiotic-focus, #ffcc33) */
  accentColor?: string
  /** Container border stroke. @default var(--semiotic-border, #555) */
  borderColor?: string
  /** Draw the store-slot chips in `full` LOD. @default true */
  showStoreChips?: boolean
  /** Chip fill. @default var(--semiotic-info, #6a8caf) */
  storeChipColor?: string
  /** Base edge opacity (non-dimmed). @default 0.5 */
  edgeOpacity?: number
  /** Forward-edge stroke width in px. @default 1.25 */
  edgeWidth?: number
  /** Back-edge stroke width in px. @default `edgeWidth`, else 1.5 */
  backEdgeWidth?: number
  /**
   * Opacity of an edge left undimmed while `reachableIds` or a shared selection
   * dims others (the highlighted path). @default `edgeOpacity`
   */
  highlightEdgeOpacity?: number
  /** Stroke width in px of such an edge. @default its unhighlighted width */
  highlightEdgeWidth?: number
  /** Hull fill/stroke color overrides keyed by stringified group value. */
  hullColors?: Partial<Record<string, string>>
  /** Space in px between node rectangles and their group hull. @default 16 */
  hullPadding?: number
  /** Rounded hull-corner radius in px. @default 12 */
  hullRadius?: number
  /** Hull fill opacity. @default 0.08 */
  hullFillOpacity?: number
  /** Hull stroke opacity. @default 0.4 */
  hullStrokeOpacity?: number
  /** Optional visible label for each hull group. */
  hullLabel?: (groupValue: string) => string

  /**
   * Render the per-node icon. Receives the resolved semantic/partition, the
   * pixel size to draw within, and a color hint. Return any SVG node. When
   * omitted a labelled fallback chip is drawn. Domain icon sets (for example
   * Kafka Streams processors) plug in here, keeping the recipe domain-agnostic.
   */
  renderIcon?: (info: {
    semantic: string
    partition: string
    size: number
    color: string
    node: Datum
  }) => ReactNode
  /** Small type label shown above the name in `full` LOD. @default the semantic. */
  typeLabel?: (info: { semantic: string; partition: string; node: Datum }) => string
}

const DEFAULT_PARTITION_COLORS: Record<string, string> = {
  "topic-source": "#1f7a8c",
  "topic-sink": "#b4451f",
  "topic-bridge": "#4b5a82",
  processor: "#34344a",
  unknown: "#5a5a6a",
}

const DEFAULT_EDGE_COLORS: Record<string, string> = {
  internal: "var(--semiotic-border, #6b6b7d)",
  "cross-subtopology": "var(--semiotic-info, #6a8caf)",
  "topic-bridge": "var(--semiotic-secondary, #8b78c4)",
  back: "var(--semiotic-danger, #e0556b)",
}

function normalizeStores(raw: unknown): LineageStoreSlot[] {
  if (!Array.isArray(raw)) return []
  return raw.map((s, i) =>
    typeof s === "string"
      ? { storeName: s, slotIndex: i }
      : { storeName: String((s as LineageStoreSlot).storeName ?? ""), slotIndex: (s as LineageStoreSlot).slotIndex ?? i }
  )
}

function hullOpacity(value: number | undefined, fallback: number): number {
  return Number.isFinite(value) ? clamp(value as number, 0, 1) : fallback
}

/**
 * `lineageDagLayout` — a reusable layout recipe for **pre-positioned layered
 * lineage / DAG graphs** with rich, composite node glyphs. Used here for the
 * Kafka Streams topology viewer, but domain-agnostic: it reads logical
 * `x` (layer) / `y` (row) coordinates the caller already computed and maps
 * them into the plot without running a force simulation, so output is deterministic.
 *
 * **Composite glyphs as one hit-testable unit.** Each node emits exactly one
 * `rect` (or `circle` in `dot` LOD) scene node — that single mark owns the
 * canvas hit area and carries the node datum/id. All glyph chrome (semantic
 * icon, type label, truncated name, per-store chips, selection ring) is drawn
 * in the returned `overlays` layer, which is `pointer-events: none`, so it
 * decorates without ever intercepting a hover. Hover/click therefore always
 * resolve to the underlying node as a unit.
 *
 * **Controlled dimming + selection, from outside.** `config.reachableIds`
 * (host-computed set) dims everything outside it; `config.selectedId` draws
 * the selection ring; both are owned by the host, never by the frame. The
 * shared `NetworkLayoutContext.selection` predicate (from `LinkedCharts`)
 * composes on top — a node dims if excluded by *either* cue.
 *
 * @example
 * ```tsx
 * import { NetworkCustomChart } from "semiotic/network"
 * import { lineageDagLayout } from "semiotic/recipes"
 *
 * <NetworkCustomChart
 *   nodes={dagNodes}   // each: { id, x: layer, y: row, partition, semantic, stores, label }
 *   edges={dagEdges}   // each: { source, target, edgeType, isBackEdge }
 *   layout={lineageDagLayout}
 *   layoutConfig={{ layerCount, maxLayerSize, reachableIds, selectedId }}
 * />
 * ```
 */
export const lineageDagLayout: NetworkCustomLayout<LineageDagConfig> = (ctx) => {
  const cfg = ctx.config || {}
  const plot = ctx.dimensions.plot

  const partAcc = cfg.partitionAccessor ?? "partition"
  const semAcc = cfg.semanticAccessor ?? "semantic"
  const labelAcc = cfg.labelAccessor ?? "label"
  const storesAcc = cfg.storesAccessor ?? "stores"
  const backAcc = cfg.backEdgeAccessor ?? "isBackEdge"
  const edgeTypeAcc = cfg.edgeTypeAccessor ?? "edgeType"

  const partColors = { ...DEFAULT_PARTITION_COLORS, ...cfg.partitionColors }
  const partStrokes = cfg.partitionStrokeColors ?? {}
  const dotStrokeWidth = cfg.dotStrokeWidth ?? 1
  const colors = ctx.isStatic ? ctx.theme.semantic : undefined
  const defaults = colors ? {
    internal: colors.border ?? "#6b6b7d",
    "cross-subtopology": colors.info ?? "#6a8caf",
    "topic-bridge": colors.secondary ?? "#8b78c4",
    back: colors.danger ?? "#e0556b",
  } : DEFAULT_EDGE_COLORS
  const edgeColors = { ...defaults, ...cfg.edgeColors }
  const accent = cfg.accentColor ?? (colors ? colors.focus ?? "#ffcc33" : "var(--semiotic-focus, #ffcc33)")
  const border = cfg.borderColor ?? (colors ? colors.border ?? "#555" : "var(--semiotic-border, #555)")
  const dimOpacity = cfg.dimOpacity ?? 0.14
  const edgeOpacity = cfg.edgeOpacity ?? 0.5
  const edgeWidth = cfg.edgeWidth ?? 1.25
  const backEdgeWidth = cfg.backEdgeWidth ?? cfg.edgeWidth ?? 1.5
  const showChips = cfg.showStoreChips !== false
  const chipColor = cfg.storeChipColor ?? (colors ? colors.info ?? "#6a8caf" : "var(--semiotic-info, #6a8caf)")
  const hullGroupAcc = cfg.hullGroupAccessor

  const fit = createLineageDagFit(ctx.nodes, plot, cfg)
  const { nodeWidth: w, nodeHeight: h, lod } = fit

  // ── Reach / selection state ─────────────────────────────────────────────
  const reachSet = cfg.reachableIds ? new Set(cfg.reachableIds) : null
  const selId = cfg.selectedId ?? null
  const sel = ctx.selection
  const highlighting = reachSet !== null || sel?.isActive === true

  const positions = new Map<string, { cx: number; cy: number }>()
  const dimById = new Map<string, boolean>()
  const sceneNodes: NetworkSceneNode[] = []
  const hullGroups: Map<string, LineageHullRect[]> | null =
    hullGroupAcc == null ? null : new Map()
  const glyphs: Array<{
    id: string
    cx: number
    cy: number
    partition: string
    semantic: string
    label: string
    stores: LineageStoreSlot[]
    opacity: number
    selected: boolean
    node: Datum
  }> = []

  for (const node of ctx.nodes) {
    const id = node.id
    const partition = String(readField(node, partAcc, "processor"))
    const semantic = String(readField(node, semAcc, "processor"))
    const label = String(readField(node, labelAcc, id))
    const stores = normalizeStores(readField(node, storesAcc, []))
    const rawDatum = (node.data ?? node) as Datum

    const { cx, cy } = fit.nodeBounds(node)
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) continue
    positions.set(id, { cx, cy })

    // Reach (host-owned set) is the dimming source when present; otherwise the
    // shared selection (from LinkedCharts) governs dimming. A selection match
    // always rescues from dim and draws the ring, so a linked selection
    // *highlights* a node across views rather than fighting the reach preview.
    const inReach = reachSet ? reachSet.has(id) : null
    const selMatch = sel?.isActive ? sel.predicate(rawDatum) : null
    const dimmed = inReach !== null ? !inReach : selMatch !== null ? !selMatch : false
    dimById.set(id, dimmed)
    // The selection ring is host-owned (`selectedId`) only — `ctx.selection`
    // is a dim/focus cue (it may carry a many-node reach set, which must not
    // ring every member).
    const selected = selId != null && id === selId
    // The selected node is the focus — never dim it out, even when a reach
    // preview would otherwise exclude it.
    const opacity = dimmed && !selected ? dimOpacity : 1
    const fill = Object.prototype.hasOwnProperty.call(partColors, partition)
      ? partColors[partition] : partColors.unknown
    const outline = Object.prototype.hasOwnProperty.call(partStrokes, partition)
      ? partStrokes[partition] : undefined

    if (lod === "dot") {
      const dot: NetworkCircleNode = {
        type: "circle",
        cx,
        cy,
        r: w / 2,
        style: {
          fill,
          opacity,
          stroke: selected ? accent : outline ?? "transparent",
          strokeWidth: selected ? 2 : outline ? dotStrokeWidth : 0,
        },
        datum: rawDatum,
        id,
        label,
      }
      sceneNodes.push(dot)
    } else {
      const rect: NetworkRectNode = {
        type: "rect",
        x: cx - w / 2,
        y: cy - h / 2,
        w,
        h,
        style: {
          fill,
          opacity,
          stroke: selected ? accent : outline ?? border,
          strokeWidth: selected ? 3 : 1,
        },
        datum: rawDatum,
        id,
        label,
      }
      sceneNodes.push(rect)
      glyphs.push({ id, cx, cy, partition, semantic, label, stores, opacity, selected, node: rawDatum })
    }

    if (hullGroups && hullGroupAcc != null) {
      const rawGroup = readField(node, hullGroupAcc, null)
      if (rawGroup != null) {
        const groupValue = String(rawGroup)
        const groupRects = hullGroups.get(groupValue) ?? []
        groupRects.push({ id, x: cx - w / 2, y: cy - h / 2, w, h })
        hullGroups.set(groupValue, groupRects)
      }
    }
  }

  // ── Edges ───────────────────────────────────────────────────────────────
  const sceneEdges: NetworkSceneEdge[] = []
  const arrows: ReactNode[] = []
  for (const edge of ctx.edges) {
    const sId = typeof edge.source === "string" ? edge.source : edge.source.id
    const tId = typeof edge.target === "string" ? edge.target : edge.target.id
    const s = positions.get(sId)
    const t = positions.get(tId)
    if (!s || !t) continue

    const isBack = Boolean(readField(edge, backAcc, null) ?? (s.cx >= t.cx))
    const edgeType = String(readField(edge, edgeTypeAcc, "internal"))
    const dimmed = dimById.get(sId) || dimById.get(tId)
    const lit = highlighting && !dimmed
    const opacity = dimmed
      ? Math.min(edgeOpacity, dimOpacity * 1.4)
      : lit ? cfg.highlightEdgeOpacity ?? edgeOpacity : edgeOpacity
    const strokeWidth = lit && cfg.highlightEdgeWidth != null
      ? cfg.highlightEdgeWidth
      : isBack ? backEdgeWidth : edgeWidth
    const typeColor = Object.hasOwn(edgeColors, edgeType) ? edgeColors[edgeType] : undefined
    const stroke = (isBack ? edgeColors.back : undefined) ?? typeColor ?? edgeColors.internal ?? defaults.internal

    let pathD: string
    let tip: { x: number; y: number }
    let tangent: { x: number; y: number }
    if (isBack) {
      // Prefer the interior side of the plot, keeping every control point in
      // bounds. When the endpoints span its full height, use the space between
      // their facing borders instead of sending a loop outside the viewport.
      const above = Math.min(s.cy, t.cy) - h / 2 - plot.y
      const below = plot.y + plot.height - Math.max(s.cy, t.cy) - h / 2
      const preferAbove = (s.cy + t.cy) / 2 > plot.y + plot.height / 2
      const side = preferAbove
        ? above > 8 ? -1 : below > 8 ? 1 : 0
        : below > 8 ? 1 : above > 8 ? -1 : 0
      const bow = Math.max(48, Math.abs(s.cx - t.cx) * 0.28) + h
      const bowY = side < 0
        ? Math.max(plot.y + 1, Math.min(s.cy, t.cy) - h / 2 - bow)
        : side > 0
          ? Math.min(plot.y + plot.height - 1, Math.max(s.cy, t.cy) + h / 2 + bow)
          : (s.cy + t.cy) / 2
      const self = sId === tId
      const offset = self ? w / 4 : 0
      const halfHeight = self && lod === "dot"
        ? Math.sqrt((h / 2) ** 2 - offset ** 2) : h / 2
      const sx = s.cx - offset
      const sy = s.cy + Math.sign(bowY - s.cy) * halfHeight
      tip = { x: t.cx + offset, y: t.cy + Math.sign(bowY - t.cy) * halfHeight }
      tangent = { x: tip.x, y: bowY }
      pathD = cfg.edgeShape === "orthogonal"
        ? roundedTransitPath([{ x: sx, y: sy }, { x: sx, y: bowY }, tangent, tip], cfg.edgeCornerRadius ?? 8)
        : `M${sx},${sy} C${sx},${bowY} ${tangent.x},${tangent.y} ${tip.x},${tip.y}`
    } else {
      const direction = Math.sign(t.cx - s.cx) || 1
      const sx = s.cx + direction * w / 2
      tip = { x: t.cx - direction * w / 2, y: t.cy }
      const mx = (sx + tip.x) / 2
      tangent = { x: mx, y: tip.y }
      pathD = cfg.edgeShape === "orthogonal"
        ? roundedTransitPath([{ x: sx, y: s.cy }, { x: mx, y: s.cy }, tangent, tip], cfg.edgeCornerRadius ?? 8)
        : `M${sx},${s.cy} C${mx},${s.cy} ${mx},${tip.y} ${tip.x},${tip.y}`
    }
    if (cfg.showArrowheads !== false) {
      arrows.push(edgeArrow(arrows.length, tip, tangent, stroke, Math.min(7, w / 4, h / 3), opacity))
    }

    const curved: NetworkCurvedEdge = {
      type: "curved",
      pathD,
      style: {
        stroke,
        strokeWidth,
        fill: "none",
        opacity,
        ...(isBack ? { strokeDasharray: "5 4", strokeLinecap: "round" as const } : {}),
      },
      datum: edge.data ?? edge,
    }
    sceneEdges.push(curved)
  }

  // ── Glyph chrome overlay (pointer-events:none; never steals a hit) ───────
  const Chrome = cfg.chromePlacement === "ground" ? NetworkPerspectiveGround : NetworkPerspectiveBillboard
  const overlays: ReactNode =
    glyphs.length === 0 && arrows.length === 0 ? null : (
      <g>
        {/* Under a `perspective`, arrowheads lie on the ground at edge height
            and node chrome stands upright over its projected node. */}
        {arrows.length > 0 && <NetworkPerspectiveGround z="top">{arrows}</NetworkPerspectiveGround>}
        {glyphs.length > 0 && (
          <g className="lineage-dag-glyphs">
            {glyphs.map((g) => (
              <Chrome key={g.id} x={g.cx} y={g.cy} z="top">
                {renderGlyph(g, {
                  w,
                  h,
                  lod,
                  colors,
                  partColors,
                  chipColor,
                  showChips,
                  renderIcon: cfg.renderIcon,
                  typeLabel: cfg.typeLabel,
                })}
              </Chrome>
            ))}
          </g>
        )}
      </g>
    )

  const backgrounds = hullGroups && hullGroups.size > 0
    ? renderLineageHullBackgrounds(hullGroups, {
        colors: cfg.hullColors,
        padding: cfg.hullPadding == null ? 16 : nonNegativeFinite(cfg.hullPadding),
        radius: cfg.hullRadius == null ? 12 : nonNegativeFinite(cfg.hullRadius),
        fillOpacity: hullOpacity(cfg.hullFillOpacity, 0.08),
        strokeOpacity: hullOpacity(cfg.hullStrokeOpacity, 0.4),
        label: cfg.hullLabel,
        resolveColor: ctx.resolveColor,
        dimById,
        selectedId: selId,
        dimOpacity,
      })
    : null

  // Decorations place themselves under a perspective (see above and the
  // hulls); upright cards, hull outlines and labels can reach past the marks.
  const perspectiveBounds: NetworkPerspectiveBound[] | undefined = ctx.perspective
    ? [
        ...glyphs.map((g): NetworkPerspectiveBound => cfg.chromePlacement === "ground"
          ? { x: g.cx - w / 2, y: g.cy - h / 2, width: w, height: h, z: "top" }
          : { x: g.cx, y: g.cy, extent: [w / 2, w / 2, h / 2, h / 2] }),
        ...(hullGroups ? lineageHullBounds(hullGroups, {
          padding: cfg.hullPadding == null ? 16 : nonNegativeFinite(cfg.hullPadding),
          label: cfg.hullLabel,
        }) : [])
      ]
    : undefined
  const result = backgrounds
    ? { sceneNodes, sceneEdges, backgrounds, overlays, perspective: "manual" as const }
    : { sceneNodes, sceneEdges, overlays, perspective: "manual" as const }
  return perspectiveBounds ? { ...result, perspectiveBounds } : result
}

// ── Overlay glyph renderer ─────────────────────────────────────────────────

interface GlyphRenderCtx {
  w: number
  h: number
  lod: LineageLod
  colors?: import("../stream/types").ThemeSemanticColors
  partColors: Record<string, string | undefined>
  chipColor: string
  showChips: boolean
  renderIcon?: LineageDagConfig["renderIcon"]
  typeLabel?: LineageDagConfig["typeLabel"]
}

function renderGlyph(
  g: {
    id: string
    cx: number
    cy: number
    partition: string
    semantic: string
    label: string
    stores: LineageStoreSlot[]
    opacity: number
    selected: boolean
    node: Datum
  },
  c: GlyphRenderCtx
): ReactNode {
  const { w, h, lod } = c
  // In icon LOD the glyph IS the node — let the icon fill the rect (a small
  // category-color-filled square). Otherwise reserve room for the label.
  const iconSize = lod === "icon" ? Math.min(w, h) : Math.min(h - 14, 26)
  const iconColor = (Object.prototype.hasOwnProperty.call(c.partColors, g.partition)
    ? c.partColors[g.partition] : c.partColors.unknown) ?? "#5a5a6a"
  const padX = 8
  const textX = lod === "icon" ? 0 : padX + iconSize + 8
  const textColor = c.colors ? c.colors.text ?? "#333" : "var(--semiotic-text, #f4f4f8)"
  const mutedColor = c.colors ? c.colors.textSecondary ?? "#666" : "var(--semiotic-text-secondary, #b9b9c8)"
  const nameSize = lod === "full" ? 12.5 : 11.5

  const icon =
    c.renderIcon != null
      ? c.renderIcon({ semantic: g.semantic, partition: g.partition, size: iconSize, color: iconColor, node: g.node })
      : defaultIcon(g.semantic, g.partition, iconSize, c.colors && textColor)

  const showType = lod === "full"
  const showName = lod !== "icon"
  const showChips = lod === "full" && c.showChips && g.stores.length > 0

  return (
    <g
      key={g.id}
      transform={`translate(${g.cx - w / 2}, ${g.cy - h / 2})`}
      opacity={g.opacity}
      style={{ pointerEvents: "none" }}
    >
      {/* icon slot, vertically centered */}
      <g transform={`translate(${lod === "icon" ? (w - iconSize) / 2 : padX}, ${(h - iconSize) / 2})`}>
        {icon}
      </g>

      {showName && (c.colors ? (
        <text x={textX} y={h / 2 + (showType ? 1 : 4)} fontSize={nameSize} fontWeight={600} fill={textColor}>
          <title>{g.label}</title>
          {truncateLegendLabel(g.label, Math.max(0, w - textX - 8), nameSize * 0.65)}
        </text>
      ) : (
        // foreignObject + CSS ellipsis so the label truncates to the real
        // available width (not a character count), with the full text in a
        // native title tooltip — matching the DOM reference's behavior.
        <foreignObject
          x={textX}
          y={showType ? h / 2 - 12 : h / 2 - 9}
          width={Math.max(8, w - textX - 8)}
          height={18}
          style={{ pointerEvents: "none" }}
        >
          <div
            title={g.label}
            style={{
              // The SVG overlay's pointer-events:none does not reliably cascade
              // to HTML inside a foreignObject — set it here too, or these label
              // divs would intercept hover/click before the canvas does.
              pointerEvents: "none",
              fontFamily: "var(--semiotic-font-family, inherit)",
              fontSize: lod === "full" ? 12.5 : 11.5,
              fontWeight: 600,
              color: textColor,
              lineHeight: "18px",
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {g.label}
          </div>
        </foreignObject>
      ))}

      {showType && (
        <text
          x={textX}
          y={h / 2 - 16 + (c.colors ? 3 : 0)}
          dominantBaseline={c.colors ? undefined : "middle"}
          fontSize={9.5}
          fontWeight={500}
          fill={mutedColor}
          style={{ textTransform: "uppercase", letterSpacing: "0.04em" }}
        >
          {(c.typeLabel
            ? c.typeLabel({ semantic: g.semantic, partition: g.partition, node: g.node })
            : g.partition.startsWith("topic")
              ? "topic"
              : g.semantic)}
        </text>
      )}

      {showChips &&
        g.stores.map((s, i) => {
          const chipW = 12
          const chipH = 5
          const gap = 3
          return (
            <rect
              key={s.storeName + i}
              x={textX + i * (chipW + gap)}
              y={h - 10}
              width={chipW}
              height={chipH}
              rx={1.5}
              fill={c.chipColor}
            >
              <title>{s.storeName}</title>
            </rect>
          )
        })}
    </g>
  )
}

/**
 * Minimal fallback icon when the caller supplies no `renderIcon`: a rounded
 * square in the partition color with a 1–2 letter semantic code.
 */
function defaultIcon(semantic: string, partition: string, size: number, staticText?: string): ReactNode {
  const code = partition.startsWith("topic")
    ? "T"
    : (
        {
          source: "SR",
          sink: "SK",
          filter: "FL",
          map: "MP",
          aggregate: "AG",
          reduce: "RD",
          "join-this": "JN",
          "join-other": "JN",
          merge: "MG",
          suppress: "SP",
          select: "SE",
          tostream: "TS",
        } as Record<string, string>
      )[semantic] ?? "PR"
  return (
    <g>
      <rect width={size} height={size} rx={4} fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.18)" />
      <text
        x={size / 2}
        y={size / 2 + 0.5 + (staticText ? size * 0.14 : 0)}
        textAnchor="middle"
        dominantBaseline={staticText ? undefined : "middle"}
        fontSize={size * 0.42}
        fontWeight={700}
        fill={staticText ?? "var(--semiotic-text, #fff)"}
      >
        {code}
      </text>
    </g>
  )
}
