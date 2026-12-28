import type { ReactNode } from "react"
import type { GeoProjection, GeoPath, GeoPermissibleObjects } from "d3-geo"
import type { LegendItem, LegendLayout, LegendValue } from "../types/legendTypes"
import type {
  Style,
  DecayConfig,
  PulseConfig,
  TransitionConfig,
  StalenessConfig,
  SceneDatum,
  PointSceneNode,
  GlyphSceneNode,
  ThemeSemanticColors,
  SceneAccessibilityMetadata,
  SceneRenderMode,
  FrameGraphicsProp
} from "./types"
import type { AnimateProp, ResolvedIntro } from "./pipelineTransitionUtils"
import type {
  AnnotationContext,
  HoverAnnotationConfig,
  HoverData
} from "../realtime/types"
import type { GeoParticleStyle } from "./GeoParticlePool"
import type { Datum } from "../charts/shared/datumTypes"
import type { AutoPlaceAnnotations } from "../recipes/annotationLayout"
import type { MarginType } from "../types/marginType"
import type { GeoCustomLayout } from "./geoCustomLayout"
import type { CustomLayoutSelection } from "./customLayoutSelection"
import type { CustomLayoutFailureDiagnostic } from "./customLayoutFailure"
import type { OnObservationCallback } from "../store/ObservationStore"
import type {
  SemanticClickBehavior,
  SemanticHoverBehavior
} from "../charts/shared/semanticInteractions"
import type { OnAnnotationActivateCallback } from "../charts/shared/annotationActivation"
import type { AccessibleTableProp } from "./accessibleTableTypes"

// ── Projection prop ──────────────────────────────────────────────────

export type ProjectionProp =
  | GeoProjection
  | ProjectionName
  | ProjectionConfig

export type ProjectionName =
  | "mercator"
  | "equalEarth"
  | "albersUsa"
  | "orthographic"
  | "naturalEarth"
  | "equirectangular"

export interface ProjectionConfig {
  type: ProjectionName
  rotate?: [number, number] | [number, number, number]
  center?: [number, number]
  parallels?: [number, number]
}

// ── Graticule ────────────────────────────────────────────────────────

export interface GraticuleConfig {
  step?: [number, number]
  stroke?: string
  strokeWidth?: number
  strokeDasharray?: string
  showLabels?: boolean
}

// ── Distance cartogram ───────────────────────────────────────────────

export interface DistanceCartogramConfig {
  center: string
  centerAccessor?: string | ((d: Datum) => string)
  costAccessor: string | ((d: Datum) => number)
  /** Interpolation from fitted geography (0) to the cost layout (1). Values are clamped to [0, 1]. */
  strength?: number
  lineMode?: "straight" | "fractional"
  /**
   * Layout encoding for cost-from-center:
   * - `"radial"` (default): polar cartogram — distance ∝ cost, bearing from geography
   * - `"strip"`: 1D Langren-style number line — x ∝ cost, y collapsed (sparkline)
   */
  layout?: "radial" | "strip"
}

// ── Scene nodes ──────────────────────────────────────────────────────

export interface GeoAreaSceneNode {
  type: "geoarea"
  /** Pre-computed SVG path string from d3.geoPath(projection)(feature) */
  pathData: string
  /** Centroid in screen coords (for tooltip/annotation positioning) */
  centroid: [number, number]
  /** Visible polygon used for keyboard targeting when panned beyond the plot. */
  focusPath?: string
  /** Bounding box in screen coords [[x0,y0],[x1,y1]] */
  bounds: [[number, number], [number, number]]
  /** Screen-space area in px² */
  screenArea: number
  style: Style
  datum: SceneDatum
  accessibleDatum?: SceneAccessibilityMetadata["accessibleDatum"]
  accessibility?: SceneAccessibilityMetadata["accessibility"]
  group?: string
  interactive?: boolean
  /** Lazily-cached Path2D parsed from pathData (avoids re-parsing on every hit test) */
  _cachedPath2D?: Path2D
  _decayOpacity?: number
  _pulseIntensity?: number
  _pulseColor?: string
}

export interface GeoLineSceneNode {
  type: "line"
  /** Another visible fragment of the preceding source route. */
  continuation?: boolean
  path: [number, number][]
  style: Style
  datum: SceneDatum
  accessibleDatum?: SceneAccessibilityMetadata["accessibleDatum"]
  accessibility?: SceneAccessibilityMetadata["accessibility"]
  group?: string
}

/** Union of all scene node types that GeoFrame produces. `GlyphSceneNode`
 *  joins for custom geo layouts — projected pictograms standing on the map. */
export type GeoSceneNode =
  | GeoAreaSceneNode
  | PointSceneNode
  | GlyphSceneNode
  | GeoLineSceneNode

// ── Scales ───────────────────────────────────────────────────────────

export interface GeoScales {
  projection: GeoProjection
  geoPath: GeoPath<void, GeoPermissibleObjects>
  projectedPoint: (lon: number, lat: number) => [number, number] | null
  invertedPoint: (px: number, py: number) => [number, number] | null
}

// ── Pipeline config ──────────────────────────────────────────────────

export interface GeoPipelineConfig {
  /** Grow overlay symbols with tiled map magnification. */
  tileSymbols?: boolean
  projection: ProjectionProp
  projectionExtent?: [[number, number], [number, number]]
  /**
   * Projection-fit padding as a finite fraction of the plot, not pixels.
   * Valid values are in `[0, 0.5)`; `0.1` insets automatic fitting 10% from
   * each edge. `null` and `undefined` use `0`; other values throw `RangeError`
   * at the config boundary. Ignored when `projectionExtent` is supplied.
   * @default 0
   */
  fitPadding?: number | null

  xAccessor?: string | ((d: Datum) => number)
  yAccessor?: string | ((d: Datum) => number)
  lineDataAccessor?: string | ((d: Datum) => Datum[])
  lineType?: "geo" | "line"
  /** Flow rendering style: "basic" (straight/great-circle), "offset" (bidirectional offset), "arc" (curved arcs) @default "basic" */
  flowStyle?: "basic" | "offset" | "arc"

  areaStyle?: Style | ((d: GeoJSON.Feature) => Style)
  pointStyle?: (d: Datum) => Style & { r?: number }
  lineStyle?: Style | ((d: Datum, group?: string) => Style)
  colorScheme?: string | string[] | Record<string, string>
  /** Theme-resolved semantic role colors — default fallback before hardcoded hex. See `ThemeSemanticColors` in ./types. */
  themeSemantic?: ThemeSemanticColors
  /** Theme sequential scheme name — fallback for ChoroplethMap when colorScheme is not set. */
  themeSequential?: string
  /** Theme diverging scheme name — available for geo consumers that need midpoint encodings. */
  themeDiverging?: string

  graticule?: boolean | GraticuleConfig

  // Cartogram
  projectionTransform?: DistanceCartogramConfig

  // Realtime encodings
  /** Maximum retained points and lines after the store enters streaming mode. @default 500 */
  windowSize?: number
  /** Logical clock used for Geo pulse and transition work. */
  clock?: import("./FrameRuntime").FrameClock
  /** Wall clock for data freshness; animation continues to use `clock`. */
  activityClock?: () => number
  decay?: DecayConfig
  pulse?: PulseConfig
  transition?: TransitionConfig
  /** Whether to animate elements on first render */
  introAnimation?: boolean | ResolvedIntro

  // Annotations
  annotations?: Datum[]
  autoPlaceAnnotations?: AutoPlaceAnnotations
  pointIdAccessor?: string | ((d: Datum) => string)
  /** ID accessor on line data — required for `removeLine` by id. */
  lineIdAccessor?: string | ((d: Datum) => string)

  // Custom layout
  customLayout?: GeoCustomLayout
  layoutConfig?: object
  layoutMargin?: MarginType
  layoutSelection?: CustomLayoutSelection | null
  /** Receives structured information if `customLayout` throws. */
  onLayoutError?: (diagnostic: CustomLayoutFailureDiagnostic) => void
  themeCategorical?: string[]
}

// ── Frame props ──────────────────────────────────────────────────────

export interface StreamGeoFrameProps<T = Datum> {
  // ── Projection ──
  projection: ProjectionProp
  projectionExtent?: [[number, number], [number, number]]
  /**
   * Projection-fit padding as a finite fraction of the plot, not pixels.
   * Valid values are in `[0, 0.5)`; `0.1` insets automatic fitting 10% from
   * each edge. `null` and `undefined` use `0`; other values throw `RangeError`
   * at the config boundary. Ignored when `projectionExtent` is supplied.
   * @default 0
   */
  fitPadding?: number | null

  // ── Data ──
  areas?: GeoJSON.Feature[]
  points?: T[]
  lines?: T[]

  // ── Custom layout ──
  /** Replace built-in area/line/point scene construction with a custom layout. */
  customLayout?: GeoCustomLayout
  /** User configuration threaded to `GeoLayoutContext.config`. */
  layoutConfig?: object
  /** Shared-selection projection supplied by `GeoCustomChart`. */
  layoutSelection?: CustomLayoutSelection | null
  /** Receives structured information if `customLayout` throws. The prior
   *  successful scene remains visible when one is available. */
  onLayoutError?: (diagnostic: CustomLayoutFailureDiagnostic) => void

  // ── Accessors ──
  xAccessor?: string | ((d: T) => number)
  yAccessor?: string | ((d: T) => number)
  lineDataAccessor?: string | ((d: T) => Datum[])
  pointIdAccessor?: string | ((d: T) => string)
  /** ID accessor on line data — required for ref `removeLine` by id. */
  lineIdAccessor?: string | ((d: T) => string)

  // ── Geo-specific ──
  lineType?: "geo" | "line"
  /** Flow rendering style: "basic" (straight/great-circle), "offset" (bidirectional offset), "arc" (curved arcs) @default "basic" */
  flowStyle?: "basic" | "offset" | "arc"
  graticule?: boolean | GraticuleConfig
  zoomable?: boolean
  zoomExtent?: [number, number]
  onZoom?: (state: { projection: GeoProjection; zoom: number }) => void
  /**
   * When true, drag gestures rotate the projection (globe spinning)
   * instead of panning. Defaults to true for orthographic projection.
   * Scroll-wheel zoom still works normally.
   */
  dragRotate?: boolean
  projectionTransform?: DistanceCartogramConfig

  // ── Particles ──
  /** Show animated particles flowing along line paths */
  showParticles?: boolean
  /** Particle appearance and behavior config */
  particleStyle?: GeoParticleStyle

  // ── Tiles ──
  /** Raster tile URL template or function. Enables tile basemap (Mercator only). */
  tileURL?: string | ((z: number, x: number, y: number, dpr: number) => string)
  /** Attribution text for tile provider (e.g., "© OpenStreetMap contributors") */
  tileAttribution?: string
  /** Max cached tiles @default 256 */
  tileCacheSize?: number

  // ── Layout ──
  size?: [number, number]
  width?: number
  height?: number
  responsiveWidth?: boolean
  responsiveHeight?: boolean
  margin?: { top?: number; right?: number; bottom?: number; left?: number }
  className?: string
  background?: string
  /** Maximum canvas backing-store DPR; large canvases also use the shared backing-store budget. */
  maxDevicePixelRatio?: number
  runtimeMode?: "bounded" | "streaming"
  /** Maximum retained points and lines after imperative streaming begins. @default 500 */
  windowSize?: number

  // ── Style ──
  /** Optional scene paint backend. Exact projected geometry remains interactive. */
  renderMode?: SceneRenderMode<GeoSceneNode>
  areaStyle?: Style | ((d: GeoJSON.Feature) => Style)
  pointStyle?: (d: Datum) => Style & { r?: number }
  lineStyle?: Style | ((d: Datum, group?: string) => Style)
  colorScheme?: string | string[] | Record<string, string>
  /**
   * Categorical color field. For ChoroplethMap reads from area `properties`
   * (or top-level fallback); for ProportionalSymbolMap reads from each point.
   * Server-side legend auto-build groups by this field when `showLegend` is
   * set and no explicit `legend` prop is provided. The function form accepts
   * either the point datum `T` or a GeoJSON Feature so choropleth callers can
   * write `(f) => f.properties.region` without a cast.
   */
  colorBy?: string | ((d: T | GeoJSON.Feature) => string)

  // ── Interaction ──
  enableHover?: boolean
  hoverAnnotation?: boolean | HoverAnnotationConfig
  tooltipContent?: (d: HoverData) => ReactNode
  /**
   * Allow chart-local tooltips to extend beyond the frame bounds.
   * Useful when a non-portal tooltip should overlap adjacent chart chrome.
   * @default false
   */
  allowTooltipOverflow?: boolean
  customClickBehavior?: SemanticClickBehavior<HoverData>
  customHoverBehavior?: SemanticHoverBehavior<HoverData>
  /** Structured interaction observations, including semantic focus/activate. */
  onObservation?: OnObservationCallback
  /** @internal HOC observation callback forwarded only to annotation widgets. */
  annotationObservationCallback?: OnObservationCallback
  /** Chart instance identifier included in observation events. */
  chartId?: string
  annotations?: Datum[]
  /** Observe activation of widget annotations without replacing widget behavior. */
  onAnnotationActivate?: OnAnnotationActivateCallback
  autoPlaceAnnotations?: AutoPlaceAnnotations
  /**
   * Custom SVG annotation renderer — same contract as XY/ordinal
   * `svgAnnotationRules`. Called before the built-in geo annotation rules;
   * return `null`/`undefined` to fall through. Geo pre-projects
   * `coordinates: [lon, lat]` to pixel `x`/`y` before this runs so a single
   * rule body works on canvas CSR and `renderChart` SSR.
   */
  svgAnnotationRules?: (
    annotation: Datum,
    index: number,
    context: AnnotationContext
  ) => ReactNode

  // ── Realtime encoding ──
  decay?: DecayConfig
  pulse?: PulseConfig
  transition?: TransitionConfig
  /** Declarative animation: `true` for defaults (300ms ease-out), or config object.
   *  When enabled, charts animate on first render (intro) and on data change.
   *  Set `{ intro: false }` to disable the intro animation. */
  animate?: AnimateProp
  staleness?: StalenessConfig

  // ── Frame runtime policy ───────────────────────────
  /** Optional rAF seam for deterministic host scheduling. */
  frameScheduler?: import("./useFrame").FrameScheduler
  /** Monotonic wall-clock seam for deterministic replay, tests, or evidence capture. */
  clock?: import("./FrameRuntime").FrameClock
  /** Injectable random source for frame-local stochastic work. */
  random?: import("./FrameRuntime").FrameRandom
  /** Serializable deterministic random seed. Ignored when `random` is supplied. */
  seed?: number
  /** Freeze logical animation time and cancel queued work while paused. */
  paused?: boolean
  /** Freeze logical animation time while the page is hidden. Defaults to true for Geo frames. */
  suspendWhenHidden?: boolean

  // ── Rendering ──
  /** SVG behind the canvas. Function form receives frame geometry + Geo scales. */
  backgroundGraphics?: FrameGraphicsProp<GeoScales>
  /** SVG above the canvas. Function form receives frame geometry + Geo scales. */
  foregroundGraphics?: FrameGraphicsProp<GeoScales>
  title?: string | ReactNode

  // ── Legend (passed from HOCs) ──
  legend?: LegendValue
  legendPosition?: "right" | "left" | "top" | "bottom"
  legendLayout?: LegendLayout
  legendHoverBehavior?: (item: LegendItem | null) => void
  legendClickBehavior?: (item: LegendItem) => void
  legendHighlightedCategory?: string | null
  legendIsolatedCategories?: Set<string>
  /** In push mode, read categories from the layer that owns the color. */
  legendCategorySource?: "points" | "lines"
  /** Accessor used to report the current legend category domain in push mode. */
  legendCategoryAccessor?: string | ((d: T) => string)
  /** Fires when the current legend category domain changes after scene rebuilds. */
  onCategoriesChange?: (categories: string[]) => void
  showAxes?: boolean

  // ── Accessibility ─────────────────────────────────
  /** Render a visually-hidden data table from the scene graph for screen readers */
  accessibleTable?: AccessibleTableProp
  /** Accessible description overriding the auto-generated aria-label on the chart container */
  description?: string
  /** Accessible summary rendered as a screen-reader-only note */
  summary?: string
}

export interface StreamGeoFrameHandle {
  push(datum: Datum): void
  pushMany(data: Datum[]): void
  /** Remove points by ID. Requires pointIdAccessor. */
  removePoint(id: string | string[]): Datum[]
  /** Append a single line/flow record. Coordinates pre-resolved per `lineDataAccessor`. */
  pushLine(line: Datum): void
  /** Append multiple line/flow records in one batch. */
  pushManyLines(lines: Datum[]): void
  /** Remove lines by ID. Requires `lineIdAccessor`. */
  removeLine(id: string | string[]): Datum[]
  /** Read the current line/flow set. */
  getLines(): Datum[]
  clear(): void
  getProjection(): GeoProjection | null
  getGeoPath(): GeoPath<void, GeoPermissibleObjects> | null
  /** Get cartogram layout info (center position, max cost, radius / strip length) */
  getCartogramLayout(): {
    cx: number
    cy: number
    maxCost: number
    availableRadius: number
    layout?: "radial" | "strip"
  } | null
  /** Get current zoom level (1 = default) */
  getZoom(): number
  /** Animate back to initial view */
  resetZoom(): void
  /** Get current data points */
  getData(): Datum[]
  /** The most recent custom layout result — host readback so pages that need
   *  the computed placement don't re-run the layout. Null before the first
   *  layout or when no custom layout is configured. A failed retry retains the
   *  prior good result; inspect `getLayoutFailure()` to distinguish recovery. */
  getCustomLayout(): import("./geoCustomLayout").GeoLayoutResult | null
  /** The most recent custom-layout failure, or null after a successful retry,
   *  clear, or explicit removal of `customLayout`. */
  getLayoutFailure(): CustomLayoutFailureDiagnostic | null
}
