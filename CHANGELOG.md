# Semiotic Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

<!-- added-provenance: v1; released-through: 3.13.3 -->

## [Unreleased]

### Fixed

- Chart and stream capability and variant discovery registrations are visible across the AI and core public entry bundles in the same realm. [source: #1477]

## [3.15.3] - 2026-12-17

### Added

- `edgePortGap` spaces link ends around node boundaries in `ForceDirectedGraph` and `OrbitDiagram`, including parallel links and self-loops. `spreadEdgePorts` in `semiotic/recipes` also supports rectangular cards. [source: #1855]
- `createBoundedRenderer` from `semiotic/server/node` now checks `maxLayoutWork` before running force, chord, histogram, violin and ridgeline layouts. The default budget is 1,000,000 units of estimated work. [source: #1647]
- `animate.intro.schedule` times each mark of an XY or ordinal chart's entrance with its own delay, duration and easing. `frontSchedule()` builds a schedule in which one eased front crosses the plot and each mark moves as the front reaches it. [source: consumer: a design system's motion rules for chart entrances, hover and state changes]
- `animate.travelDuration` sets a transition's duration from how far its marks move, as steps or a function of pixels, on XY and ordinal charts. `durationForTravel()` reads a step scale. [source: consumer: a design system's motion rules for chart entrances, hover and state changes]
- `animate.easing` accepts a function of progress, and `cubicBezier()` builds one from the control points of a CSS curve. [source: consumer: a design system's motion rules for chart entrances, hover and state changes]
- `onTransitionEnd` on `StreamXYFrame` and `StreamOrdinalFrame` reports when a transition lands or is interrupted. [source: consumer: a design system's motion rules for chart entrances, hover and state changes]
- XY and ordinal hovers are tagged `"first"` or `"continuing"` (`hoverRun` on the hover, `data-semiotic-hover-run` on the tooltip), so a tooltip can animate in once per run of hovers. [source: consumer: a design system's motion rules for chart entrances, hover and state changes]
- Set `hoverAnnotation.crosshair.render` to `"svg"` to style and animate the XY hover line and series dots with CSS. Pass a function to draw a custom layer. [source: consumer: a design system's motion rules for chart entrances, hover and state changes]
- `mixOklab()` mixes two colors in OKLab for hover and press states. [source: consumer: a design system's motion rules for chart entrances, hover and state changes]
- `ChartContainer` accepts `contentSwap` and `swapKey` so the old content can finish leaving before the new content arrives. [source: consumer: a design system's motion rules for chart entrances, hover and state changes]
- `NetworkPerspectiveGround` accepts a `mark` ID to place its children on the mark’s top face. Nearer marks hide the portions they cover. [source: consumer: a design system's isometric topology and organization views]
- `Treemap` accepts a `nodeIcon` callback. Each leaf with room for an 8px icon shows it above the label, including on projected faces and in static SVG. [source: consumer: a design system's isometric topology and organization views]
- `Treemap.paddingTop` accepts a callback with the container datum and depth. In perspective the label strip follows the viewer-facing edge. `StreamNetworkFrame` also accepts `paddingBottom`. [source: consumer: a design system's isometric topology and organization views]
- `perspective.fitMaxScale` lets `fit: "contain"` enlarge a small scene up to a specified scale. The default of 1 preserves natural size when the scene fits. [source: consumer: a design system's isometric topology and organization views]
- `shadeColor()` in `semiotic/utils` lets custom legend swatches match the shading on projected walls. [source: consumer: a design system's isometric topology and organization views]

### Changed

- Perspective labels on pieces move along the text direction to avoid collisions. Labels without room are hidden by default. Set `labels.fit` to `"overflow"` to keep them. [source: consumer: a design system's isometric topology and organization views]
- Projected networks paint particles with their edges so intervening nodes hide them in canvas and live SVG. [source: consumer: a design system's isometric topology and organization views]
- Particles follow multi-segment Bézier paths at a steadier speed using the distance traveled along each curve. [source: consumer: a design system's isometric topology and organization views]

### Fixed

- `validateProps` and MCP `renderChart` now flag missing, misspelled and mistyped props for `CalendarHeatmapRecipe` and `ParallelCoordinatesRecipe`. [source: #1489]
- XY and ordinal axis labels and grid lines follow their marks through animated scale changes. [source: #1857]
- Bounded lines and areas with different point counts now interpolate along the drawn curves when no point IDs are available. Animated GIFs interpolate between windows when callers request `transitionFrames`. [source: #1856]
- Tumbling and hopping windows count fractional timestamps using the same boundaries they report, including events exactly on a boundary. [source: #1863]
- Canvas gradients and opacity changes preserve CSS Color 4 colors such as `oklch()` and `color(srgb ...)`. [source: #1865]
- Supplying `frameProps.annotations` preserves chart-generated labels, forecasts, trend lines and gauge needles in React and static SVG. [source: #1866]
- Continuous XY charts warn in development when the x accessor returns categorical strings. The `LineChart` examples use numeric positions with formatted month labels. [source: #1867]
- Horizontal ordinal charts draw `y-threshold` lines at the correct value in the browser. Sankey and chord diagrams use the theme border color in both browser and static rendering. [source: #1868]
- The v3 Frame examples use current props and preserve series and stacks. The responsive and theming guides now match the available options. [source: #1869]
- Network charts reserve the topology pulse for additions to an existing graph and skip it on the first layout. [source: consumer: a design system's isometric topology and organization views]
- When a treemap child fills its parent, the label sits on the higher face. [source: consumer: a design system's isometric topology and organization views]
- Built-in network charts display caller-supplied `legend` groups after inferred `colorBy` groups. A `frameProps.legend` override replaces both in React and static rendering. [source: consumer: a design system's isometric topology and organization views]
- `renderChart` honors `nodeLabel` by default on Treemap and CirclePack and reserves the same parent label space as the React Treemap. [source: consumer: a design system's isometric topology and organization views]

### Performance

- Importing `smartTickFormat` from `semiotic/utils/core` no longer initializes evidence hashes or aesthetic profiles in Vite and esbuild bundles. [source: #1838]

### Security

- The development and consumer test environments use Vite 8.4.3. The Cloud Run wrapper now resolves `semver` 7.8.6. [source: #1838] [source: #1884]

## [3.15.2] - 2026-12-03

### Added

- `MotifBraidChart` accepts `stepStyle`, `stepLabel` and `renderStep` to customize journey marks and their hit areas. [source: #1780]
- Transit tracks can stop at station bounds with `trackEnds: "bounds"`. [source: #1779]
- Lineage diagrams support rounded orthogonal edges. [source: #1778]
- Dashed lineage back edges can keep their edge type’s color. [source: #1776]
- `TemporalHistogram` and `RealtimeHistogram` accept `binBoundaries` in place of `binSize`: the edges of bins that are not all one width, such as calendar months, a scale's nice ticks, or bins counted elsewhere. Each bin includes its start, and the last bin also includes its end. Rows outside the edges are left out. The time axis spans the edges unless `timeExtent` is set, and a `snap: "bin"` brush snaps to them, empty bins included. [source: maintainer]
- Static SVG exports accept `{ seriesParts: "paths" }` to write independently editable paths for x-split lines and areas. [source: #1790]
- Bar, stacked bar, and grouped bar style rules can target drawn category positions with `index` and `indexFromEnd`. [source: #1789]

### Fixed

- BumpChart legend swatches match their trajectories and endpoint labels when the first ranking differs from data order. [source: #1771]
- Custom-layout chart names and props are recognized by `validateProps`. [source: #1781]
- Static lineage cards export native SVG text and resolved theme colors. [source: #1777]
- Bump endpoint labels retain their own gutter beside a side legend. [source: #1775]
- Side legends draw a themed rule only for labeled groups. An explicit `showLegend: false` suppresses configured geo legends. [source: #1774] [source: #1773]
- Bottom axis titles use the available bottom margin. [source: #1772]
- Arrow keys on a `snap: "bin"` brush keep its x range on bin edges. Each step moves an end to the edge nearest the usual 5% step, and at least one bin.
- Pending and projected area gradients respect the state opacity and retain the series color in inherited stops. [source: #1787]
- Gradient bars draw state textures and outlines in the first stop color. An explicit `fill` in a style rule or `frameProps.pieceStyle` overrides that color. [source: #1788]
- A long first or last horizontal tick label stays inside the chart when the theme leaves `typography.tickSize` unset and sizes ticks through `--semiotic-tick-font-size`. The label is measured at the variable's 12px fallback, as the tick spacing already was. [source: maintainer]

## [3.15.1] - 2026-11-30

### Added

- Set `theme.tooltip.placement` to `"beside"` to keep hover tooltips clear of the mark when space permits. A wide tooltip can use the chart margins and visible space outside the frame. Geo charts clip at the frame unless `allowTooltipOverflow` is enabled. The default placement is `"contain"`. [source: maintainer]

### Changed

- Horizontal XY axes keep hand-picked `tickValues` when adjacent labels have room. Spacing uses estimated label widths, edge anchoring, and the space available beside the plot. A long first label can sit beside shorter clock labels. [source: maintainer]
- With `deltaStyle: "clock"`, `adaptiveTimeTicks` marks a new day at midnight with its date alone, such as `Nov 30`. [source: maintainer]

### Fixed

- `adaptiveTimeTicks` recognizes daily midnight ticks across daylight saving changes and on reversed axes. Bump charts, waterfall charts, and heatmaps pass their authored dates to contextual formatters. Realtime waterfall exports place ISO-date labels on the same time scale as their bars. [source: maintainer]
- `XYCustomChart` applies its `xFormat` and `yFormat` callbacks in React as well as in static exports. [source: maintainer]

## [3.15.0] - 2026-11-29

### Added

- `forecastExtents(data, options)` from `semiotic/xy` returns the ranges a `LineChart` forecast will draw, including future points and confidence bounds. A wrapper can size its axes before rendering. [source: #1756]
- `createBoundedRenderer()` from `semiotic/server/node` runs JSON chart requests in disposable workers with deadlines, cancellation, and configurable resource limits. Each successful call returns the SVG and evidence for the same scene. [source: #1647]
- The developer MCP profile can critique a chart against its data and intent with `critiqueChart`. [source: #1753]
- The developer MCP tool `convertVegaLite` converts Vega-Lite specs and reports unsupported encodings and conversion losses. [source: #1749]
- `ProcessSankey` can draw smooth inventory bands between events. [source: #1748]
- Themes can set `annotationCohesion` to `"layer"` or `"blended"` for live charts and static SVG. Chart and note overrides take precedence. [source: #1221]
- Notes can supply `audienceText.long` and `audienceText.short` for readers with different levels of familiarity. Accessible descriptions retain the full text when a chart shows a shorter label. [source: #1222]
- A `fillPattern` style key lays a mark's fill color down as a lattice of whole cells (squares, dots, symbols, or pictograms) instead of a solid. `"grid"` is a plain lattice of squares. No cell is cut by its mark's edge. It works in style rules and every per-mark style, on bars, areas, wedges, points, network nodes, map regions, and physics bodies, in live charts and static SVG. A `density` ramp thins coverage across a mark, `backgroundOpacity` fills the mark under its cells with a light tint of its own color, and a per-cell function can vary color or shape. [source: maintainer]
- An x-axis threshold style rule on `AreaChart` or `StackedAreaChart` splits each series at that x, so part of a series can take its own fill, pattern, and stroke. The split happens after stacking. [source: maintainer]
- Live charts load the fill-pattern engine on first use and draw patterned marks as outlines until it arrives, so charts without a pattern do not carry it. `preloadFillPatterns()` loads it ahead of the first paint. Static renders draw patterns immediately. [source: maintainer]
- `layoutCellGrid`, `fillRegionFromPath`, and `fillRegionFromSector` in `semiotic/recipes` lay whole cells into any rect, circle, or polygon for custom layouts. [source: maintainer]
- `strokeDasharray` applies to bar, area, wedge, point, symbol, and network node outlines in live charts and static SVG. [source: maintainer]
- A `dataState` style key (`"settled"`, `"pending"`, `"projected"`) marks data as final, still arriving, or estimated. Each mark type draws the state in its own color: by default filled marks are solid, a shaded grid that pulses, or a still shaded grid in a dashed outline; lines solid, faded, or dashed; points filled, faint, or lightly filled in a dashed outline. It works in style rules and every per-mark style, in live charts and static SVG. Other keys set by the rules win over what the state implies. [source: maintainer]
- A theme's `dataStates` replaces the look of any state on any mark type (fill, line, point), in live charts, static SVG and `renderChart`, so a design system can draw data states its own way. [source: maintainer]
- `dataStateLegend()` returns a legend group that explains the states, with swatches for filled marks, lines, or points, or your own through `swatches`. A legend group can set `interactive: false` to stay out of legend hover and isolation. [source: maintainer]
- A `"pulse"` fill pattern, an `opacity` ramp that shades cells across a mark, `motion` on any fill pattern (the cells pulse; `amount: 0` hands the clock to a `cell` function as `time`), `density.edge` (a whole row where a density ramp ends), and a per-axis `anchor` pair. Moving patterns draw at rest under reduced motion, while paused, in a hidden tab, and in static renders. [source: maintainer]
- An x-axis threshold style rule on `LineChart` splits each series at that x, so a line can be solid up to "now" and dashed after it. Hover, the legend, and the data table still treat the series as one. [source: maintainer]
- `TemporalHistogram` and `RealtimeHistogram` accept `xZones`: consecutive zones of the time axis that share the plot width by weight instead of span, each with its own bin size, tick labels, and separator. A zone with `focus` takes most of the width, and the axis, bars, and ticks ease together when it changes. Each bin reports its `zone` for style rules, and the bins as drawn are on `scales.xBins` for overlays. [source: maintainer]
- `TemporalHistogram` and `RealtimeHistogram` accept `aggregation="mean"`, a `binSize` ladder with `minBarWidth`, `barWidth`, `roundedTop`, `animate`, `brushExtent` / `onBrushEnd`, and `frameProps`. [source: maintainer]
- `animate.intro` takes a kind (`"auto"`, `"grow"`, `"scale"`, `"fade"`, `"reveal"`) or a config with `stagger`, `order`, `duration`, `delay`, and `replayKey`, on XY, ordinal, network, and realtime charts. `replayIntro()` on chart refs replays it. All five realtime charts accept `animate`. [source: maintainer]
- Threshold annotations accept `labelPosition: "end"`, `labelBackground: "tag"`, and `labelFontSize`, in live charts and server SVG. [source: maintainer]
- `SentenceFilter` accepts `appearance="pill"`, a per-value `dataState` tone that CSS variables can restyle, and a read-only `type: "value"` definition for computed values, with optional `onActivate`. [source: maintainer]
- `BigNumber` accepts `fraction="muted"`, a `meter` bar under the value (with an over-maximum cap, a fill per data state, and its own `color`), and `labelPosition="bottom"`, in the browser and in static renders. `--semiotic-bignumber-value-weight` sets the value's weight. `animate.intro` takes `"fade"` and a `delay`, so a row of tiles can fade in one after another. [source: maintainer]
- `LinearBrush` accepts `renderSelection` to draw content inside the selection. [source: maintainer]
- `Datum`, the default row type of the frame props and style rules, is exported from `semiotic` and the `xy`, `ordinal`, `network`, `geo`, `physics`, `realtime` and `utils` entries. Code that infers a type from `frameProps` or `styleRules` now emits declarations that name it through a public entry instead of an internal file. [source: maintainer]

### Changed

- An x-axis threshold style rule on an area series used to be evaluated once, against the series' first row, and style the whole series or none of it. It now splits the series at the threshold. The same now applies to `LineChart`.
- With `animate`, marks that had no entrance now fade in (box plots, violins, connectors, funnel trapezoids, glyphs, force, chord and orbit charts), funnel bars grow from the center, timeline ranges grow from their own start, and scatter symbols scale in and transition between updates. [source: maintainer]
- Animated ordinal and network charts load their motion code on first use and hold their first paint until it arrives, as XY charts already do. [source: maintainer]
- Random-order fill-pattern thinning is hashed by each cell's position on the plot, so neighbouring marks with the same lattice no longer thin identically. [source: maintainer]
- On a horizontal ordinal chart in static SVG, a `y-threshold` label near the right edge sits to the left of its line, as `x-threshold` labels do. [source: maintainer]

### Fixed

- Keyboard users can navigate scatterplot matrix cells and operate composite chart controls. [source: #1752]
- Network charts render and hit-test self-loops and parallel edges separately. [source: #1738]
- `LikertChart` and `DifferenceChart` update their aggregates and bands when new rows arrive through a ref. [source: #1750]
- Geographic routes keep their visible and interactive geometry aligned around the date line and the poles. [source: #1745]
- Long-lived canvases now evict old hatch patterns and CSS color lookups. A hatch with `stroke: "none"` paints only its background in both canvas and SVG. [source: #1463]
- X-axis style rules match `Date` x values, compared as epoch milliseconds. Static renders of area and stacked area charts evaluate axis rules, which they previously never matched. [source: maintainer]
- `PacketFlowChart` applies `styleRules` in static renders. [source: maintainer]
- A tooltip stays on the hovered mark when a controlled `data` array changes length under a still pointer, on XY and ordinal charts. It used to be dropped until the pointer moved. [source: maintainer]
- The object form of `enableHover` (`{ crosshair, snapToPoint, pointColor }`) reaches the frame on the realtime charts. It used to be reduced to `true`. [source: maintainer]
- Rounded XY bars are rounded in static SVG, and keep their `valueBands` on canvas. [source: maintainer]
- A patterned bar no longer paints solid for the first frames of a grow transition, a fading patterned mark's outline follows the fade, and a density ramp no longer shifts while its mark grows. [source: maintainer]
- The heatmap intro runs: cells fade in. [source: maintainer]
- An intro with `duration: 0` lands on the final state, with no frame of invalid sizes. [source: maintainer]
- Visible points on area, stacked area, and line charts now honor per-point style rules, stroke, and opacity in live charts and static SVG. Linked selections also dim area points with custom styles. [source: #1460]
- `ArtifactInspector` respects parent-controlled disclosure state and keeps
  records with duplicate IDs visible as the inspected contract changes.
  [source: #1537]
- Line and area multi-series tooltips snap the crosshair and rows to one
  observed x. Sparse series appear only where they have a rendered sample.
  Set `tooltip={{ mode: "multi", sampling: "interpolate" }}` to read values
  along the curves between samples. [source: #1720]

## [3.14.1] - 2026-11-19

### Added

- `ForecastConfig` options for the auto-mode boundary line at `trainEnd`:
  `boundaryColor`, `boundaryDasharray`, `boundaryLabel` (`false` keeps the line
  without a label) and `showBoundary: false` to omit it, and for its label,
  `boundaryLabelColor` and `boundaryLabelBackground` (an annotation
  `labelBackground`, such as `{ type: "box", fill }`). The defaults keep
  today's `#94a3b8` dashed line labeled "Train / Forecast" in the line's color
  on a halo, and the browser, `semiotic/server` and `semiotic/server/edge` draw
  it the same way.
  [source: consumer: themed LineChart wrapper whose dark and brand themes restyle every forecast overlay]
- The `anomaly` overlay sets `ANOMALY_FIELD` (`"__anomaly"`) to `true` on each
  row it draws a dot for, on `LineChart`, `AreaChart`, `Scatterplot` and
  `ConnectedScatterplot` in the browser and in `renderChart`, so a tooltip's
  hover datum and `allSeries[i].datum` say whether the point is a computed
  outlier. The dots and the mark share one rule.
  [source: consumer: custom multi tooltip that flags computed anomalies]
- `semiotic/xy` and `semiotic/line` export the row field names the overlays
  write: `FORECAST_SEGMENT_FIELD`, `ANOMALY_FIELD`, `RESOLVED_X_FIELD` and
  `RESOLVED_Y_FIELD`, and the `ForecastSegment` type.
  [source: consumer: custom multi tooltip that flags computed anomalies]
- A controlled XY brush: `brushExtent` on `StreamXYFrame`, `LineChart` and
  `StackedAreaChart` takes the shape `onBrush` reports (`{ x: [start, end] }`
  for an x brush), `null` clears it, and leaving it unset keeps today's
  uncontrolled brush. `onBrushEnd(extent, { source, atDomainStart, atDomainEnd })`
  fires once per pointer release, keyboard step or reset that changed the
  selection. `StackedAreaChart` gains `brush`, `onBrush` and `linkedBrush`, as
  on `LineChart`. `semiotic/xy` and `semiotic/line` export the `XYBrushExtent`,
  `XYBrushExtentInput` and `XYBrushEndMeta` types. The value-axis brush on
  `StreamOrdinalFrame` and `Histogram` takes the same `brushExtent`
  (`{ r: [min, max] }`, `null` clears it) and `onBrushEnd`, with `atDomainStart`
  / `atDomainEnd` on the value axis, and `semiotic/ordinal` exports the
  `OrdinalBrushExtent`, `OrdinalBrushExtentInput` and `OrdinalBrushEndMeta`
  types. Both brushes stay browser-only.
  [source: consumer: themed LineChart wrapper that commits a controlled time-range brush on release]

### Fixed

- A key the frame brush handles (arrows, Shift+arrows, Escape) no longer also
  moves the chart's keyboard focus and hover: on `LineChart`,
  `StackedAreaChart`, `Scatterplot` and other XY brushes, and on the
  value-axis brush of `Histogram` and the other ordinal charts, the brush
  keeps the key. Keys pressed on the chart itself still navigate it.
  [source: consumer: design-system LineChart and histogram wrappers with keyboard brushing]
- `showCategoryTicks: false` hides the category axis's ticks and labels in
  `renderChart` (`semiotic/server` and `semiotic/server/edge`) as it does in
  the browser, on every ordinal chart with a category axis. In the browser,
  `StackedBarChart`, `GroupedBarChart`, `DotPlot` and `LikertChart` now pass
  it to their frame too: they had shrunk the margin for it but still drew the
  labels. A vertical `FunnelChart` keeps labelling its steps on both paths.
  [source: consumer: design-system histogram wrapper rendered server-side for design files]

## [3.14.0] - 2026-11-18

### Added

- `WordCloud` and `prepareWordCloudLayout` in `semiotic/wordcloud`, with seeded
  placement, SVG-path and image masks, grouped hulls, linked selection, tooltips,
  and spatial keyboard navigation. React prepares layouts after fonts load;
  server and MCP rendering use a matching prepared layout. Layout results record
  placed words and reasons for omissions. [source: maintainer]
- `StreamNetworkFrame` supports `renderAs="svg"` and spatial keyboard navigation,
  sharing the retained network scene and interaction behavior with canvas.
  [source: maintainer]
- `useSelection` and `useLinkedHover` accept `enabled: false` to release their
  owned selection clause and pause updates. [source: maintainer]
- `validateProps` returns structured `issues` beside its `errors` strings: a stable
  code, the prop path, actual and expected types, a suggestion, and a `patch` when the
  repair is unambiguous. `validProps` lists accepted props once per result, and
  `diagnoseConfig` attaches the same structure to each `VALIDATION` diagnosis as
  `validation`. Unknown props resolve names from other libraries (`x` to `xAccessor`,
  `series` to `lineBy`). `ValidationIssue`, `ValidationIssueCode`, `ValidationPatch`,
  `ValidationReport`, and `DiagnosisValidationDetail` are exported from `semiotic/ai`
  and `semiotic/ai/core`. [source: maintainer]
- Public MCP `createChart` returns a PNG image, React code, and a reading guide in
  `content`, and `code`, `config`, `grounding`, and `attachments` in
  `structuredContent`, so hosts without app-widget support show the chart. Source rows
  are never returned, and the additions are dropped whole at the response limit.
  `MCP_CREATE_CHART_IMAGE` and `MCP_MAX_CREATE_CHART_IMAGE_MS` control the image.
  [source: maintainer]

### Changed

- `prepareChart` returns `jsx` only when `ok` is true and states each reason once;
  validation errors are no longer repeated as `VALIDATION:` lines.
- Large `data` arrays load in geometrically growing chunks when `chunkSize` is omitted:
  5,000 rows first, then each delivery quadruples the rows loaded, so total rebuild
  work is linear. An explicit `chunkSize` keeps fixed-size chunks.
- XY, ordinal, and geo charts build their point hit-test index on the first hit test
  after a scene change instead of on every rebuild.
- Each built-in network layout and XY plugin ships in its own published chunk. Bundled
  network charts load about 15–17 kB gzip less up front and scatter-family charts about
  9 kB less; whole facades loaded without bundling are 0.2–2.6% larger.
- Production builds minify each chunk once. Unbundled ESM files are about 0.3% larger;
  bundled applications are unchanged.
- The `semiotic/server/node` CommonJS file re-exports `semiotic/server` instead of
  duplicating it, and `ai/schema.json` is written one component per line (about 1 MB
  smaller, same content).
- A numeric bottom `margin` replaces the 80px floor that chart components keep under a
  bottom legend, in the browser and in `renderChart`. The legend's measured band (its
  rows, `legendDistance` and the bottom axis's tick labels) still applies, so a one-row
  legend under a time axis takes 54px with no empty space below it. Charts with an
  omitted or `"auto"` bottom margin, and `ProcessSankey`, keep the 80px floor.

### Fixed

- Linked selections release stale clauses when their name, fields, or enabled
  state changes, while cleanup from an older writer preserves its replacement.
  Hover and tooltip state clear when marks disappear or interaction is disabled.
- Chart descriptions and navigation report invalid numeric axes without
  inventing comparable values, and order line endpoints by the x accessor.
- `packedClusterMatrix` retains unlisted categories in partial row/column orders,
  treats non-finite sizes as the domain minimum, and fits glyphs to actual cell
  occupancy without changing relative sizes across cells. A final clearance
  check prevents residual overlaps after packing, including narrow plots and
  pointy symbols; fractional resize and size changes invalidate cached geometry.
  (#1403)
- Config exports preserve valid Dates through JSON, URLs, generated JSX, and
  selection state. Unsupported values now have explicit omission reports,
  fragment-bearing URLs decode correctly, and artifact integrity covers the
  Date metadata and omission report. (#1364)
- `ChartContainer` preserves pushed data and its DOM handle when summary actions
  toggle, scopes fullscreen and mobile styles to the owning container, restores
  notification focus after dismissal, and reports toolbar export failures with
  a retry action. `MobileChartContainer` also shares styles and isolates its
  details-sheet breakpoint from sibling containers. (#1461)
- Export `FrameGraphicsContext` and `FrameGraphicsProp` as types from the XY,
  ordinal, network, and geo entries so reusable overlay callbacks can use public
  imports. The physics entry exports its existing size-and-margin `FrameGraphicsProp`.
- `validateProps`, `diagnoseConfig`, and `semiotic-ai --doctor` no longer report real
  React props as unknown or mistyped: `linkedHover`, `selection`, `hoverRadius`,
  `linkedBrush`, id accessors, callback props, and ReactNode content given as a string.
- `BoxPlot` honors `outlierRadius` in React and `renderChart`; the prop was declared
  and ignored on both paths.
- A style function passed through `frameProps` (`pointStyle`, `lineStyle`, `areaStyle`,
  `summaryStyle`, `nodeStyle`, `edgeStyle`, Gauge `pieceStyle`) keeps selection,
  linked-hover, and legend dimming instead of disabling it.
- `RadarChart` applies `frameProps.connectorStyle` in React and `renderChart` instead
  of dropping it.
- `renderChart` honors props the React components already honored: ChordDiagram
  `sourceAccessor`/`targetAccessor` (renamed fields no longer render empty),
  `nodeIdAccessor`, `sortGroups`, and `nodeLabel`; top-level `stroke`, `strokeWidth`,
  and `opacity` on the four geo charts and FlowMap `pointRadius`; bar-family
  `baselinePadding`; BoxPlot `categoryPadding`; SwimlaneChart `rTickValues`;
  TreeDiagram `nodeSize`; and DifferenceChart `showPoints`/`pointRadius`.
- Scatterplot hit testing after an animated transition no longer uses an index built
  from pre-transition positions, and `DistanceCartogram` hit testing indexes the
  transformed positions.
- Keep the compact legend and caption readable in narrow chart containers by
  separating the caption baseline from the series labels.
- Keep XY and ordinal scene-store configuration separate from React's memoized
  props so clearing visual selection does not trigger an unnecessary custom-layout run.
- Preserve replacement network layouts started by legend-category callbacks during
  `clear()` or controlled-data removal; keep their pending state until geometry commits.
- Preserve once-seeded realtime rows and aggregate history through React Strict Mode
  effect replay, while cancelling queued frame ingestion on unmount.
- Skip sparse and nullish rows before invoking color accessors for scales and legends.
- Keep the modern lint/documentation toolchain while resolving the minimatch
  advisory; preserve TypeDoc glob discovery with the patched matcher.
- Keep pushed `SwarmPlot`, `QuadrantChart`, and `ProportionalSymbolMap` size
  encodings within `sizeRange`, including the first point and data pushed after
  `clear()`. Preserve sparse-row ingestion and clamp infinite sizes in React
  and static SVG across size-encoded charts (#1355).
- Honor `DonutChart innerRadius={0}` in canvas and server SVG output (#1673).
- Avoid React update loops when live physics charts repaint unchanged semantic
  navigation state; cover worker execution, snapshot restore, and keyboard focus
  without ignoring browser console errors (#1655).

### Docs

- The README opens with install and a complete, runnable line chart, and every Quick
  Example is a complete component.
- The landing and index pages no longer advertise removed exports or link to missing
  routes, and chart counts come from the surface manifest.
- Getting Started and landing-page line chart samples used month-name x values, which
  draw nothing; they now use numeric x. The `ChoroplethMap` JSDoc example joined on a
  key the bundled world features do not have.
- The docs first-load script drops from 168.9 to 122.6 kB gzip and has a budget.

### Tooling

- `report:ssr-comparison` compares exact releases or local package archives and
  records rendering evidence, normalized SVG changes, and artifact provenance.
- `npm run eval:ai:release` runs both eval suites against OpenAI and Anthropic with
  repeated trials and writes a per-release report. `--dry-run` prints request counts
  and a cost estimate without a network call.
- Task packets and the adoption baseline no longer go stale on unrelated commits;
  recorded evidence is still invalidated by any runtime or harness change.
  `ai/task-packets/` is the single committed copy, and the docs build publishes it at
  `/tasks/`.
- Pull-request CI builds production once and shares it across jobs, and the docs
  example suite runs in three shards.
- macOS visual baselines are removed. Linux baselines are the only visual contract,
  checked in CI or with the Docker commands.
- The cold-consumer baseline records single-file totals from two bundlers and gates
  them, so growth cannot hide behind a lazy boundary.
- `bench:scene-work`, `bench:spatial-index`, and `bench:frame-interval` measure scene
  rebuilds and browser frame intervals. The streaming benchmark registers the XY
  plugins and fails on an empty scene.
- The server prop inventory tests `hoverRadius` on `AreaChart` and `LineChart` (the
  static cursor hit target is twice the radius wide). The 293 other React-surface
  props the validator fix declared join its adoption inventory as unclassified debt.
- `prepublishOnly` runs `release:check`.

## [3.13.3] - 2026-10-29

### Added

- Compositional `routing: "terminals"` for applications drawing their own curves, and `routing: "bump"` with shared paint/metric geometry. Same-owner connections default to routing opt-out; per-edge `route` hints preserve trace identities without routing costs.
- Headless `useCompositionalInterfaces` navigation and opt-in `navParentId` owner/row keyboard groups with accessible table grouping.
- Fully pinned row optimization supports cyclic owner projections and compound graphs, with request-local geometry/route reuse. Semantic cycle validation remains enforced.
- Documented and tested nested rectangle hit priority, module-worker integration, and a 3.13.2 consumer fallback that computes fresh row anchors after routing failure.
- `RealtimeHistogram` and `TemporalHistogram` accept `aggregation="count"` to count
  events per bin instead of summing `valueAccessor`, so click or log streams
  without a numeric field still bin. The default stays `"sum"`.
- Stream schemas can declare `cardinality` (expected distinct values) and
  `additive` (whether summing across events is meaningful) on each field.
  `suggestStreamCharts` returns the `rankingIntents` it used and `warnings`
  for unknown keys, invalid kinds or hints, and duplicate fields. Kind aliases
  such as `"timestamp"` are mapped to `"date"`. `explainStreamCapabilityFit(schema, component)`
  explains why one chart was suggested, excluded, or filtered out.
- `Scatterplot` is registered as a stream capability, so the `correlation`
  intent has a streaming recommendation.

### Fixed

- Pie and donut charts use padding without reserving space for axes. Sankey,
  tree, and ProcessSankey charts use smaller side margins with labels fitted
  inside the plot; treemap layouts keep their compact cell padding. React,
  direct Stream Frames, and server rendering share the matching defaults.
- Chart error boundaries recover when data, props, or dimensions change after
  a rendering failure, preserving the intended chart size during recovery.
- Streaming replacements and retention preserve edited extents, pointer detail,
  and keyboard focus. Aggregation, waterfall carry-in, and freshness updates
  stay consistent as retained data changes.
- MCP stream schemas retain unknown keys for typo warnings. Heatmap legends
  tolerate sparse input, and server-rendered realtime histograms preserve
  count aggregation for rows without numeric values.
- Patched the Hono Node adapter and Seroval dependencies.
- Line charts preserve series whose names match JavaScript prototype keys and
  retain zero-value gaps through function accessors and copied rows.
- Annotations preserve zero coordinates and skip brackets whose positions
  cannot be resolved. Value domains can round to ticks from the final layout.
- Touch interactions retain inspected detail through compatibility mouse
  events, and chart marks retain their native accessible names.
- Stream chart suggestions read the schema more faithfully:
  - A `keyFields` column is now a category candidate, so a keyed table gets a
    bar per key instead of only BigNumber or GaugeChart. An explicit
    `role: "category"` wins even on a key.
  - Time charts split by the series role or, failing that, the primary
    category. A windowed series per brand gets one line per brand.
  - Without an intent, ranking weights intents from the schema. A measure over
    time leads with `RealtimeLineChart` instead of the histogram.
  - Charts that score zero for the ranking intents are dropped unless you pass
    `minScore: 0`.
- Charts that total a measure explain what they sum:
  - Append-stream bars, pies, and donuts rank lower while the measure's
    additivity is unknown, and are excluded for `additive: false`.
  - `RealtimeWaterfallChart` is demoted unless the measure is a declared or
    delta-named change.
  - `RealtimeHistogram` counts events unless the measure is additive, and now
    always includes the `binSize` it requires. It ranks for activity over
    time rather than value distribution, which `RealtimeHeatmap` covers.
- Throughput and retention now shape the suggested props:
  - Numeric throughput sizes `windowSize` and `binSize`, so 260 and 4,000
    rows/s no longer share a 200-row buffer.
  - At high throughput the line is suggested with windowed `aggregate`, and
    per-event swarms, waterfalls, and scatters are excluded.
  - Cumulative retention maps to `windowMode: "growing"`.
- Declared cardinality excludes pies and donuts above eight slices and warns
  about crowded lines, stacks, and swarms.
- A numeric-only stream scores the same whether or not it declares
  `shape: "aggregate"`. GaugeChart sets a 0–100 or 0–1 range only for
  percentage- or ratio-named measures, and says when the range is unknown.
- `TemporalHistogram` is no longer suggested for live streams because it has
  no push API; the exclusion reason points to `RealtimeHistogram`.
- Suggestion `reasons` list field bindings and adaptations such as windowed
  aggregation, and name the field-order choice when several categoricals
  compete.
- `inferIntent` recognizes "spiking" and "surge" phrasing.
- `suggestCharts`, `scoreChart`, and variant discovery weight intents from
  the data profile when no intent is given, the same way stream suggestions
  now do. A time axis ranks as a trend first, so a price series leads with
  `LineChart` instead of a stepped `AreaChart`. Aggregated categories rank as
  a ranking, ten or more rows per category rank as a distribution, and two
  plain measures rank as a correlation. Graph, hierarchy, and geographic
  data keep the previous mean of each chart's non-zero intent scores.
  `suggestCharts` also drops charts scoring 0 for the ranking intents unless
  `minScore: 0` is passed.
- Left- and right-side categorical legends stay inside the chart. Items that
  would pass the chart bottom wrap into columns, and long labels truncate with
  an ellipsis while keeping the full text as hover text and accessible name.
  When columns still cannot hold every item, the last slot reads "+N more"
  with the hidden names on hover. A measured side legend takes at most 30% of
  the chart width, never less than the existing 100px box, so a compact card
  keeps most of its plot. `legendLayout.maxWidth` now sets this cap for side
  legends. Empty-string categories are labelled "(empty)" instead of drawing
  a blank row. Interactive, static, and `renderChart` output share the same
  layout; the standalone `<Legend>` fits only when given the new `maxHeight`.
- Top and bottom legends stay inside the chart. A measured legend reserves at
  most 40% of the chart height; rows beyond that, or beyond the space a
  compact chart can give, collapse into a "+N more" slot whose hover text
  names the hidden categories. A single legend item wider than the plot is
  truncated with an ellipsis instead of overflowing sideways.
  `renderChart("ProcessSankey")` reserves the measured legend width as the
  React component does, so long legend labels no longer overlap the ribbons
  and time axis.
- `RealtimeLineChart` with `seriesAccessor` gives each series its own palette
  colour, honouring `CategoryColorProvider`, linked colours, and the theme.
  An explicit `stroke` still applies to every series. It also shows a series
  legend by default; pass `showLegend={false}` to hide it. Legend highlight
  and isolate dim the other series, `styleRules` see the series as
  `category`, and the default tooltip names the series. The same holds in
  `renderChart` and aggregate mode. Aggregate-mode tooltips also show window
  values when custom accessors are used. `RealtimeSwarmChart`'s default
  tooltip names the category.
- Streaming time axes fed epoch-millisecond numbers (for example
  `Date.now()`) show clock-time labels on calendar-aligned ticks instead of
  raw integers. Automatic time labels carry only the precision their ticks
  need, so sub-second windows stay distinct and whole-second ticks drop
  `.000`.
- XY and ordinal horizontal axis end labels that would overflow the chart's
  side margin, or run under a right-side legend, are nudged inside, in the
  browser and in static rendering.
- `RealtimeHistogram` tooltips label a bin's total "total" when it sums a
  field and "count" when it counts events; it previously said "count" for
  both.
- Ordinal value axes, horizontal or vertical, drop a tick whose label repeats
  the previous one, matching XY axes, in the browser and in static SVG. Grid
  lines follow the remaining ticks, so a coarse `valueFormat` no longer
  prints the same label several times.
- `DonutChart` and pie layouts no longer draw an inverted, flat-clipped ring
  when `innerRadius` exceeds the radius available in a short container. A
  hole that fits is kept exactly; one that does not falls back to a 12px ring
  (or a quarter of the radius on very small donuts). Tiny plots no longer
  produce a negative radius.
- `GaugeChart` sizes its arc so the centre readout (value, scale range, and
  `centerLabel`) stays inside the chart, below the title strip when there is
  a title. On half-circle and other shallow
  sweeps the value sits inside the arch instead of level with the arc's
  ends. Threshold scale labels count toward the fit, so short or narrow
  gauges keep them inside the chart. When the needle is shown, the value sits
  below the hub in the gap the needle never sweeps, so the needle no longer
  crosses it (on a full circle it can still meet the value near min and max).
  A responsive gauge (`responsiveWidth`/`responsiveHeight`) lays out at its
  measured size instead of the nominal width and height. Browser and static
  rendering share the same layout.
- Static `renderChart` for `PieChart` and `DonutChart` colours slices by the
  default `category` field and shows `DonutChart`'s default legend, matching
  the browser charts.
- Heatmap gradient legends take their domain and colours from the drawn
  cells in the browser, server rendering and hydration, and `renderChart`.
  An aggregated or auto-binned `Heatmap` legend shows counts or means rather
  than raw values, and a server-rendered `RealtimeHeatmap` legend no longer
  reads 0–1. `renderChart` draws the gradient legend for `Heatmap` and
  `RealtimeHeatmap` when `showLegend` is set. Server-rendered
  `RealtimeHeatmap` and direct `StreamXYFrame` heatmap cells draw the same
  1px surface-coloured separator as canvas.
- `RealtimeHeatmap` no longer re-renders on every streaming frame when no
  legend is shown. Turning on `showLegend` mid-stream shows the current colour
  domain at once, and the gradient legend uses the theme's sequential scheme
  when `colorScheme` is not set, matching the cells.

- Ordinal keyboard order follows the scene. Horizontal bars, stacked segments,
  and radar points move in category order, pie and donut wedges move by start
  angle, and funnel steps share one group so ArrowRight crosses them. Series
  groups follow first appearance rather than bar height.
- A single-category pie, donut, gauge, or chord arc is hoverable and clickable
  on canvas in every direction. A zero-length wedge still matches only its ray.
- Ungrouped network keyboard navigation starts on the first node, including after Escape. Exploded compositional parts appear once as children of their owners, and authored accessible `group` values take precedence over navigation metadata.
- Compositional scroll projection preserves the solve direction for bump curves and alignment metrics, including TB/BT layouts with explicit east/west anchors.

## [3.13.2]

### Added

- `ZoomableNetworkCustomChart` passes the commit's camera to `onLayoutCommit`
  as a third argument (`NetworkLayoutCommitCamera`). A `zoomTo` through it
  applies inside that commit, so the run's marks paint under it, and its
  `getZoom` reads the applied camera at once, which lets a host that swaps
  layouts restage its camera and measure the result in one call.

### Changed

- Among the network edges whose hit band holds the pointer, the nearest stroke
  takes the hover and click, with a tie going to the last painted, so a pointer
  between two close strands picks the one it is on; a filled band still owns its
  interior. Lines and paths rank distance outside their painted stroke;
  indexed picking skips duplicate curve candidates and prunes earlier paint
  orders after an on-stroke hit.
- A change to `minZoom`, `maxZoom` or `panBounds` re-clamps a camera move in
  flight to the new bounds, continuing a tween from its visible camera over its
  remaining time, including when only the visible camera is clamped, instead
  of cancelling it; `locked`, `zoomEnabled` and `pan`
  changes still cancel. Layout anchoring applies its move in the commit.

### Fixed

- Theme providers inherit nested overrides, discard overrides removed from the
  current prop, and avoid notifying chart consumers for equivalent inline
  themes. Partial tooltip and accessibility updates preserve their other fields,
  and nested automatic palettes follow system preferences before hydration.
  Automatic descendants also inherit live parent changes in chart colors and
  CSS, while changed props clear imperative overrides even when their resolved
  defaults are equal.
- Release artifact preparation works from renamed checkouts, preserves scoped
  package identities and lockfile dependency graphs, and cleans up failed
  attempts so the output directory can be retried without overwriting evidence.
- Selection dimming multiplies authored mark opacity once, preserving separate
  fill and stroke opacity across canvas and SVG. Chart-wide staleness dimming
  also applies to every mark, pulse overlay, and network particle. Animation
  transitions and geographic decay retain the same opacity after settling.
  Removed XY and ordinal marks preserve both paint channels throughout their
  exit fade, including lines and areas that previously vanished on the first tick.
- Tooltips reuse computed dimensions for placement, avoiding redundant viewport
  measurements during pointer updates while preserving resize and CSS-scale handling.

## [3.13.1]

### Added

- `EventDropChart` `sourceRail.side: "right"` places producer tiles on the
  right edge. The plot insets from the right, travel starts at those tiles,
  and the late gutter stays on the left.
- LiteLLM evaluation provider with configurable proxy URLs, model pricing
  discovery, reasoning-token cost estimates, and spend checks that reject
  partially priced model deployments. Run it with `npm run eval:ai:litellm`.

### Fixed

- Keyboard focus on a `TemporalHistogram` or `RealtimeHistogram` bin stays on
  that bin when the scene rebuilds, as it does on a data push or when a linked
  selection restyles the bars. A histogram that publishes `linkedHover` and
  consumes a `selection` lost focus on each arrow press, so its tooltip showed
  on every other press and focus never moved past the first bin.
- Render preparation and inspection return blocked reports for renderer errors.
  Render memoization preserves color-map insertion order, and error observers
  cannot leak synchronous exceptions or rejected promises into agent workflows.
- MCP widgets enforce SVG and CSS allowlists, including local-only mask
  references. Widget evidence identifies the final themed, sanitized SVG.
- Canvas `none` paint and accessible mark counts agree with the rendered marks.
  Stacked domains retain zero-sum samples, while heatmap ticks, brushes,
  crosshairs, and marginal bins follow the visible data extent.
- Atlas queries now scope evidence references to relevant graph relations and
  matching traces. Preparation rejects duplicate trace IDs and measure rows;
  derived section totals retain the most uncertain status regardless of row
  order and distinguish IDs containing delimiters.
- Evidence publication checks resolve claim references, including upstream
  observations and artifact transformations, and reject missing, ambiguous, or
  cyclic references. Model-authored support requires explicit human review.
- MCP cancellation now handles zero and empty-string request IDs without
  changing caller-visible IDs or confusing numeric and string identities.
  Every MCP scenario suite now rejects missing or stale executable artifacts.
- MCP startup validates profiles and options, supports equals-form arguments,
  and rejects configuration typos that previously exposed developer tools.
  All tool responses now share a configurable size ceiling before child IPC
  and transport serialization, including SDK-generated errors.
  Shutdown signal handling remains active between tool calls so idle child
  cleanup cannot swallow a concurrent termination signal.
- MCP tool execution runs in bounded child processes, so deadlines and
  cancellation stop synchronous rendering and native PNG work while the
  server remains responsive. HTTP and stdio share argument limits; stdio
  also caps each input line before JSON parsing. Chart creation reuses one
  render for its SVG, evidence, and widget instead of rendering repeatedly.
- MCP processes load the optional DOM runtime only for interactive widgets,
  avoiding repeated startup work on schema lookups, diagnostics, artifact
  audits, and static renders.
- MCP HTTP request quotas are isolated by client, refill continuously, and
  keep bounded accounting alongside the shared concurrency cap. Forwarded
  client addresses require explicit trusted-proxy configuration. Authorization
  rejects trailing credentials and uses constant-time token comparison.
- Unknown chart names matching JavaScript prototype properties no longer
  claim built-in accessibility capabilities.
- Categorical heatmap axes accept string `tickValues`. Each string is the
  column or row key and is drawn at that cell's center.
- A log axis keeps an explicit positive end when no positive sample remains,
  including an empty axis. The open end stays one decade away. `[1, 10]` is
  used only when neither end is fixed.
- A long heatmap axis no longer throws when it sorts its keys or formats a
  date axis. Extents and the sorted key list are copied in a loop.
- A candlestick log domain includes open and close, so a positive body stays
  visible when the wick low is not positive.
- An empty log axis with only a lower bound opens one decade above that bound.
  An explicit upper bound still opens one decade below it.
- A line with stroke `none` stays unstroked in SVG when a stroke gradient is
  set, matching canvas. The fill under that line still paints.
- Update the MCP SDK's transitive `ip-address` dependency to `10.7.4`, fixing
  CVE-2026-111997 and clearing the release security audit.
- Update transitive `body-parser`, `fast-uri`, `undici`, and `zod` so the
  preflight `npm audit` gate is clean.
- Align Vitest's coverage and UI packages with the test runner so release
  validation uses a supported dependency combination.

## [3.13.0]

### Network camera and semantic zoom

The opt-in `semiotic/network/zoom` camera keeps custom layouts in authored
coordinates while synchronizing canvas, SVG, HTML cards, hit testing and
keyboard focus. This release improves camera and pointer-update performance,
adds discrete LOD subscriptions, viewport insets, mark-id navigation, camera
anchoring across layout runs and retained-scene SVG export, and supports
ordinary-arrow panning as an explicit keyboard policy. Existing charts and
default arrow-key node navigation retain their behavior.

### Added

- `zoomOptions.keyboard: { arrowKeys: "pan" }` opts ordinary arrow keys into
  60-screen-pixel panning. Alt+arrows still pan and plus/minus still zoom.
  Boolean settings retain their behavior; `{ arrowKeys: "navigate" }` explicitly
  selects default node navigation. Editable content and browser shortcuts are
  unaffected.
- `exportNetworkViewSVG` from `semiotic/server`, `semiotic/server/node` and
  `semiotic/server/edge` exports a retained network scene with a fitted, identity
  or explicit camera. SVG backgrounds, marks and card overlays are preserved;
  HTML cards require SVG equivalents. Fit supports explicit decoration bounds
  and scales outside the interactive camera's limits.
- Custom network layouts can return `edgeHitTesting: false` to keep node
  interactions while skipping edge hover, clicks, and cursors.
- `useNetworkLODLevel(width, options)` from `semiotic/network/zoom` returns a
  discrete detail level without rerendering cards for unchanged levels during
  camera movement. It preserves hysteresis, settle-only promotion, and focused
  editor detail through `keepDetail`.
- `zoomOptions.insets` reserves screen-pixel plot strips covered by chrome such
  as an inspect panel. Fit, reveal, pan bounds and centered zoom (buttons,
  plus/minus keys, locked axes) use the remaining viewport; changing insets
  alone does not move the camera. The handle adds `centerOn(rectOrPoint,
  { k?, duration?, insets? })`, and `fitToContent` accepts `{ padding,
  minZoom, maxZoom, duration }`; `padding` may be set per side, and
  unspecified sides keep `fitPadding`.
- Mark-id camera navigation: `getMarkBounds(id)` reads an HTML mark's box, or
  else a scene node's, from the retained layout, alongside `centerOnMark`,
  `fitToMarks` and `revealMark`. `zoomOptions.anchor: { markId }` keeps that
  mark's center at the same screen position when the layout runs again,
  translating the camera once per layout commit. `NetworkZoomSource` adds
  `"center"` and `"anchor"`.
- `useNetworkZoom(selector, isEqual?)` rerenders only when the selected camera
  value changes.
- Compositional DAG interfaces from `semiotic/recipes/core`:
  `prepareCompositionalGraph` validates versioned nodes, parts, ports, edges
  and explicit transfers, where every connection keeps its own ID;
  `routeCompositionalGraph` solves authored positions in `route-only` mode or
  explicit order freedoms in bounded `optimize` mode and reports infeasible
  pins, missing anchors, unsupported compound routing and congestion through
  diagnostics; `compositionalDagLayout` renders the solved layout through
  `NetworkCustomChart`. `patchCompositionalGraph`, `traceCompositionalGraph`,
  `CompositionalLayoutController`, `createCompositionalWorkerEngine`,
  `installCompositionalWorker`, `projectCompositionalScroll` and
  `CompositionalMeasurementTransaction` cover mutation, tracing, asynchronous
  engines, scrolling and measurement; `CompositionalNavigator` from
  `semiotic/recipes/react` adds keyboard access to parts and ports. Solved
  layouts are deeply frozen without freezing the caller's graph, view or
  geometry objects. See `/custom-charts#compositional-dags`,
  `/examples/compositional-dag` and `/examples/pipeline-explorer`.
- Network edge identity: `frameProps={{ edgeIdentity: "id", edgeIdAccessor }}`
  keys edges by their own IDs instead of the source+target pair, so duplicate
  connections between the same owners stay distinct across bounded data,
  pushes, updates and static rendering. The frame ref adds
  `updateEdgeById(id, updater)` and single-ID `removeEdge(id)`. Clear retained
  push data before switching back to pair identity.
- EventDrop live mode: `live` enables incremental admission, camera follow,
  bounded body retirement and a historical ledger; `emitters` runs built-in
  fixed-step sources in sync or worker execution; `arrival: { mode: "travel" }`
  animates bodies from source tiles with `history: "present" | "travel"`;
  `sources`, `sourceRail`, `sourceAccessor`, `onSourceClick` and `windowChrome`
  describe and style sources and windows; `timeUnit` fixes pacing units;
  `onLedgerChange`, `onWatermarkChange` and `onClockTick` (throttled by
  `clockTickMs`) report admission, watermark and clock state; the handle adds
  `getLedger`, `getSourceStats`, `getWatermark`, `getClock`, `setTimeScale`,
  `snapshot` and `restore`. `semiotic/physics` exports `useEmitters`,
  `syntheticArrivals`, `createSyntheticEmitter` and the pure
  `EventDropLedger`. Live rows without a finite event time are skipped with a
  development warning, as replay already skipped them. See
  `/examples/emitter-playground`.
- `registerPhysicsLivePrograms()` from `semiotic/physics` enables
  `PhysicsPipelineStore` `emitters` and live `eventDrop` programs when you
  construct or restore a store yourself. EventDropChart and the physics worker
  register them automatically, so other physics charts no longer bundle the
  EventDrop live runtime: a `GaltonBoardChart`-only import drops from
  100.6 to 93.3 KiB gzip.
- FlowCircuitChart, DependencyForestChart and MotifBraidChart accept
  `tooltip`. FlowCircuitChart's flat view now shows the same module and pipe
  tooltips as its projected view; pass `tooltip={false}` to hide them.
- Physics frames show tooltips for semantic items drawn in SVG overlays: an
  element whose `data-semiotic-semantic-id` names an item gets pointer hover,
  observations and dismissal, rendered by `semanticItemTooltipContent` or a
  chart's `tooltip` callback.
- Escape dismisses a pointer tooltip in every frame family without moving the
  pointer (WCAG 1.4.13); the next pointer move shows it again.

### Changed

- Static SVG IDs carry a per-chart prefix, so the groups named for Figma layers
  read `<prefix>-data-area`, `<prefix>-axes` and so on. `chartId` sets the
  prefix; otherwise it derives from the rendered markup, so identical input
  renders byte-identical SVG while charts that differ in size, data, theme or
  any other rendered detail never share gradient, clip, pattern or title IDs
  when inlined in one document. Repeated identical charts share IDs unless
  they receive distinct `chartId` values. `renderDashboard` scopes its charts
  the same way.
- XY charts paint their background in an SVG layer beneath the grid and keep
  the mark canvas transparent, as ordinal charts do, so gridlines and axis
  baselines draw under data marks instead of over them. Browser PNG export
  composites those SVG background layers under the canvas. The first `rect`
  in an XY chart is now that full-frame backdrop, so select annotation shapes
  by their own classes.
- Zero-duration programmatic camera moves (`zoomTo(view, 0)`, `panBy`, and
  zero-duration fit, center, reset and anchoring) apply in a microtask instead
  of the next animation frame. A correction made from a React effect therefore
  paints in the same frame as the layout change, with newly visible cards
  mounted; moves chained in one task compose. Wheel, drag, pinch and keyboard
  input still apply once per animation frame.

### Fixed

- Physics `tooltip={false}` hides tooltips without stopping hover
  observations, linked hover or selection, as in every other family.
- Live physics stores report `settled` once handoffs, bounded producers and
  bodies finish, and an uncapped settle (including reduced motion) holds
  producers instead of advancing the live clock to the step limit.
- Live EventDrop changes to window size, units, origin or emitter source
  schedules start a new run instead of failing inside an effect.
- Physics worker mirrors keep host pushes, removals, pauses and restores
  through worker frames computed before the worker received them, including a
  worker restart; a removal during an in-flight tick no longer falls back to
  synchronous execution, and replacing a worker while a command is pending no
  longer disables worker execution for the chart.
- Compositional worker engines reject pending requests on a Worker `error`
  or port `messageerror`, and the worker reports a result it cannot post.
  Acceptance rejects unknown statuses and terminals attached to another
  node's display box. Large graphs no longer overflow the argument limit while
  bounding, and indexed terminal lookups halve route-only solves of 800
  owners and 4,000 edges.
- Charts commit the overlay state a canvas repaint sets (axes, annotations,
  interactive graphics, network HTML marks and overlays) in the same animation
  frame, so a data or config update no longer shows new marks against the
  previous frame's axes, annotations or cards. Network data and layout
  rebuilds skip the 30 Hz overlay throttle, which still applies to animation
  and transition frames. A fresh client mount paints its canvas and overlay
  before the browser displays its first frame instead of one animation frame
  later.
- Physics chart resizes and encoding changes preserve arrival state: visible
  bodies stay visible, queued arrivals keep their deadlines and order, and
  removed bodies stay removed. This fixes late arrivals disappearing from the
  watermark lesson during responsive relayouts.
- Tooltips commit their placement before paint, including size changes that
  ResizeObserver reports after browser layout, while preserving flipping,
  boundary clamping, transitions and resize behavior.
- Static network exports apply default label colors without mutating retained
  labels, supporting frozen scenes and reuse across themes.
- Static network rendering preserves custom scenes and SVG decorations supplied
  without raw topology, including saved layouts used for export.
- Network content bounds include pointed and rotated symbol paths, preventing
  automatic fit from clipping triangles, stars and custom symbols.
- Network tooltip and keyboard-focus updates subscribe independently of the
  retained frame. Custom edge indexes preserve exact Canvas hits, node priority
  and paint order while pruning overlapping cubic links with conservative
  sub-curve bounds. Color-only restyles reuse the index; geometry, stroke and
  fill changes refresh it. Keyboard announcements now honor authored
  `accessibility.tableFields`, matching accessible data tables.
- Network path hits reject distant candidates using cached conservative
  bounds before exact Canvas tests. Custom layouts prepare a spatial index at
  scene commit, preserving first-hover responsiveness, stroke tolerance under zoom,
  filled bands, sharp joins, and changes to retained geometry or styles.
- Uncontrolled network camera updates apply HTML/SVG transforms and repaint
  canvas synchronously without rerendering the chart. Culling updates mounted
  cards only when membership changes; viewport reports, focused tooltips and
  annotation widgets stay current during motion. Existing projected-size and
  LOD hooks retain live sizes. Invisible semantic edge targets skip Canvas paint
  while remaining interactive.
- Network zoom gestures preserve node and edge clicks and touch taps while
  drag-to-pan is enabled. Pointer capture now stays on the original target;
  clicks following a drag remain suppressed.
- Tooltip content that paints its own surface inside a component (a
  styled-components tooltip, for example) shows one box. Semiotic reads
  `data-semiotic-tooltip-chrome` on the rendered root element, through any
  wrapper components, in addition to the element a renderer returns, so neither
  the renderer nor its wrappers need `markTooltipChrome`. Content that renders
  nothing, such as a wrapper component returning `null`, shows no box. This
  covers every frame tooltip (XY, ordinal, network, geo, physics, and
  ScatterplotMatrix) and `TooltipRoot` without an explicit `chrome`; an explicit
  chart `chrome` config still wins.
- A tooltip whose chrome is dropped after rendering is placed from its
  re-measured box, and that first placement jumps instead of easing from the
  chrome-sized position.

### Security

- MCP HTTP mode now rejects browser origins unless explicitly listed in
  `MCP_ALLOWED_ORIGINS` and validates Host against the bind hostname by default.
  These checks also cover preflight, health, and challenge requests. Configure
  `MCP_ALLOWED_HOSTS` for hosted services and tunnels; binding to all interfaces
  does not disable Host validation. Native clients without Origin and the
  default stdio transport continue to work. CORS no longer grants wildcard access.
  A `host:443` or `host:80` entry also matches a Host header without a port,
  which HTTPS clients send, and a `localhost` bind accepts `127.0.0.1` and
  `::1`. The hosted smoke test now requires a 403, without a CORS grant, for an
  unlisted browser Origin.
- The bundled MCP server builds against `@modelcontextprotocol/sdk` 1.32.0
  (from 1.31.0), taking the SDK's October 2026 security releases. Semiotic does
  not use the affected task store, bearer-auth or client transports, and its
  own row, cell and nesting limits already bound tool input.

## [3.12.1] - 2026-10-05

### Added

- `getNetworkPerspectiveSize(perspective, groundSize, bounds?)` measures a scale-1
  projected plot, including thickness, declared chrome and fit padding. Available
  from the narrow `semiotic/network/perspective/core` entry.
- Lineage DAG `showArrowheads: false` suppresses recipe terminators. Lineage and
  transit recipes accept `chromePlacement: "upright" | "ground"`; transit accepts
  `stationBounds(info)` for custom station extents.
- `perspective.tokenRim: "flat"` simplifies a circular token to a rim and top path.
  SVG parts expose `data-perspective-part` roles and face indices for postprocessors.
  SVG path whitespace and comma formatting are not a public contract.
- `perspective` on MotifBraidChart, DependencyForestChart and FlowCircuitChart,
  including static SVG and evidence. Flow Circuit uses the same fixed apparatus
  and tape readings in a network frame; `networkFrameProps` configures that view.
- `semioticVite()` from `semiotic/vite` removes unused Semiotic worker assets on
  Vite 7 while preserving external URLs for used workers. Keep standard worker
  filenames when customizing Vite asset naming. Vite 8 already avoids the orphans.

### Fixed

- Ground placement retains full affine coefficients, eliminating distance-dependent
  drift between projected marks, hulls, card content and arrowheads. Static SVG
  precision retains at least eight decimals for transform coefficients and angles.
- Perspective fitting includes upright lineage card chrome and custom transit
  station bounds, even with zero fit padding.
- Flow Circuit preserves `bodyId` annotation anchors when switching between flat
  and projected views, in React and static SVG. Explicit `pointId` anchors retain precedence.
  Live network widgets also accept `pointId`, preserving their node placement and activation.
- `getNetworkPerspectiveSize` requires the default `fit: "contain"` for projected
  views and throws `RangeError` for `fit: "none"`, whose origin-based placement can
  clip a canvas sized only from the projected bounds. Flat sizing is unchanged.
- Placement components share React type identity across package entry points in
  ESM and CommonJS. Narrow helper imports no longer traverse the chart family.
- Library minification removes misplaced PURE annotations while retaining valid
  factory annotations, eliminating downstream Rollup invalid-annotation warnings.
- Transit layout ties use locale-independent ID order for repeatable SVG output.
- Extruded perspective walls paint in the same order on every CPU architecture.
  Mirror-image flanks of a token tie in depth, and libm roundoff (which differs
  between arm64 and x64) no longer decides which of them is emitted first.
- Example routes include readable content in initial HTML, outside noscript,
  before the client application loads.

### SVG golden compatibility

- Projection precision, fit bounds, part attributes, token-rim options, transit
  tie ordering and extruded-wall tie ordering can change SVG goldens. Review
  geometry when updating pinned versions.
- Historical clarification: 3.11 (#1508, e917cf68) introduced lineage arrowheads
  in static SVG (3.10.3 SSR had none) and direction-aware attachment for leftward
  lineage edges. Transit round track caps were present when the recipe shipped
  in 3.9.2. Motif label `pointer-events="none"` shipped with the 3.11 network
  pipeline work (b47604758); these details were missing from earlier notes.

## [3.12.0] - 2026-09-30

### Added

- XY and ordinal frames take `interactiveGraphics` (through `frameProps` on any
  HOC): focusable SVG controls drawn in plot coordinates, in a labelled
  `role="group"` layer outside the chart's `role="img"` overlay, so sliders stay
  exposed to assistive technology. The function form receives
  `{ size, margin, scales, pointerToPlot }`; `interactiveGraphicsLabel` names the
  group. Client-only.
- `DirectManipulationMarkers` (`semiotic/controls`): ordered draggable handles,
  such as a baseline and a max, each a slider bounded by its neighbors.
  Coincident handles resolve by drag direction, so neither can trap the other.
  `pointerToLocalPoint` maps a pointer into an SVG element's coordinate space.
- `DirectManipulationControl` takes `pointToValue` (the pointer already in the
  handle's coordinate space, so `(point) => scales.y.invert(point.y)` replaces
  hand-rolled screen-matrix math), `stepOrigin`, and `ariaRoleDescription`, and
  handles PageUp/PageDown.
- `diagnoseConfig` / `--doctor` warn with `ANNOTATION_UNKNOWN_FIELD` when an
  annotation key looks like a misspelled field (`fil` → `fill`); keys naming a
  data field or accessor are coordinates and are never flagged.
- `perspective` on the core network charts (ForceDirectedGraph, SankeyDiagram,
  ProcessSankey, ChordDiagram, TreeDiagram, Treemap, CirclePack, OrbitDiagram,
  NetworkCustomChart, and StreamNetworkFrame) draws the finished layout in a
  parallel projection: `"isometric"` (true 30°), `"pixel"` (2:1),
  `"dimetric"`, `"military"`, or `"cabinet"`. Every piece has `thickness`
  (6 layout px by default; `0` draws flat pieces): circles and symbols become
  tokens lying on the ground at their pixel size with a shaded rim; rects,
  chord arcs, and circle-pack circles become slabs with side walls; Treemap and
  CirclePack levels stack on their parents; edges and bands ride one thickness
  above their surface and cast a soft shadow (`edgeShadow`). `marks:
  "billboard"` keeps upright point marks. Standing marks paint back to front.
  Layout coordinates
  do not change, and hover, tooltips, keyboard focus, annotations, the
  accessible table, the zoom camera, component SSR, and `renderToStaticSVG`
  follow the projected marks.
- The object form adds `elevation` (a field, constant, or callback, with drop
  lines and ground shadows), `marks: "extrude"` prisms for leaf rects,
  `ground.grid` and `ground.plate`, `regions` (labelled plates under node ids
  that seat their members; plates and regions default to the piece thickness), orthogonal ground routing (`edges.route`),
  ground-aligned labels, pictogram `glyph`s, and an animated `transition`.
  Grid, plates, regions, routing, and extrusion load on demand in browsers;
  `preloadNetworkPerspectiveExtras()` loads them before hydration.
- `semiotic/network/perspective/core`: `isometricGlyphs` (box, server, database,
  cylinder, tile, cloud, pin), builders (`isoBox`, `isoStack`, `isoCylinder`,
  `isoTile`, `isoCloud`, `isoPin`), and an accessible `PerspectiveToggle`.
- `semiotic/network` exports `resolveNetworkPerspective`,
  `createNetworkPerspectiveFrame`, `projectNetworkScene`, and
  `useNetworkPerspective()` (the fitted projection for custom-layout overlays).
  Custom layouts read `ctx.perspective` and can set `perspective: "ground"` on
  their result to lay `backgrounds`/`overlays` on the projected ground, or
  place individual decorations with `NetworkPerspectiveGround` (flat geometry,
  optionally at piece height) and `NetworkPerspectiveBillboard` (upright
  content that follows its anchor, or lies flat at pixel size with
  `onGround`). Layouts list decorations that reach past their marks in
  `perspectiveBounds` so the projection's fit keeps them in the plot. A
  development warning fires when a projected layout leaves decorations in
  plot space. All built-in network recipes place their hulls,
  arrowheads, node cards, headers and badges this way; `mermaidDagLayout`
  emits solid shaped pieces and real edges under a perspective.
- `diagnoseConfig` warns when a ProcessSankey (a time axis) is projected and
  when a network chart is given the geo-only `projection` prop.
- Threshold (`y-threshold`, `x-threshold`), `band`, and `x-band` annotations
  accept `labelColor` for the label text, which otherwise uses the annotation
  `color`. With `labelBackground: { type: "box", fill }` it draws a
  light-on-dark label chip on a colored line, in the browser and in
  `renderChart` SVG.
- `RealtimeHistogram` and `TemporalHistogram` accept `valueBands`
  (`[{ upTo?, fill }]`, where `fill` is a color or `HatchFill`) to split each
  unstacked bar's fill at value edges, e.g. solid up to 5, hatched up to 10, a
  warning hatch above. Each bar stays one mark with its bin datum, so hover,
  selection, `hoverHighlight`, tooltips, and `getSourceRows` are unchanged.
  Stacked (`categoryAccessor`) bins ignore it.
- The tooltip wrapper (`.stream-frame-tooltip`) reports its placement as
  `data-placement` (`"pending"`, then `"placed"`) and `data-flip-x` /
  `data-flip-y`. A CSS `transition` on `left`/`top` now eases only same-side
  moves: the first placement and each flip set an inline `transition: none`,
  so the tooltip no longer glides in from the pointer or swings across it.
- `validateProps`, `diagnoseConfig`, and `npx semiotic-ai --doctor` report
  axis config keys that no renderer reads, in `frameProps.axes` and the
  histograms' top-level `axes`, with a "Did you mean" suggestion (for
  example `tickCont` → `tickCount`, the alias of `ticks`). The check stays out
  of the chart bundles, like the rest of prop validation.
- `GradientConfig` accepts `extent: "domain"` for area fills, which anchors
  the stops to the y-domain instead of each area's own top-to-baseline span.

### Changed

- `DirectManipulationControl` fires `onChangeStart`/`onChangeEnd` (and the
  matching observations) for each keyboard change, not only for pointer drags,
  so a consumer that commits on release also hears keyboard users. It no longer
  sets `aria-roledescription="visualization control"` by default, so screen
  readers announce the standard "slider" role.
- **Importing one chart no longer ships its neighbors.** Published chunks merge
  many modules, and module-scope side effects (`displayName` assignments, top-level
  plugin/layout registration, un-annotated `forwardRef`/`memo`/`createContext`/`lazy`
  calls, a prototype mixin on the pipeline stores) forced consumer bundlers to keep
  every chart that shared a chunk. Components are now pure initializers
  (`withDisplayName(forwardRef(...), "Name")`, so DevTools names survive
  minification), charts register their plugins when they render, and the build
  drops esbuild's side-effect-only cross-chunk imports when their targets are
  inert. Initial-load gzip for one named import in a Vite (Rolldown) app, before →
  after: `semiotic/ai` `suggestCharts` 227 → 40 KiB, `MotifBraidChart` 164 → 101,
  `GaltonBoardChart` 145 → 85, `SankeyDiagram` 159 → 125, `Scatterplot` 150 → 123,
  `RealtimeLineChart` 130 → 114, `BarChart` 116 → 100, `ChoroplethMap` 112 → 103,
  `LineChart` 120 → 117. esbuild consumers see similar reductions.
- XY transition interpolation (`animate`/`transition`) loads on demand. An
  animated chart holds its first paint until the engine arrives, which is
  invisible because the intro starts from a blank frame; `renderChart`, SSR, and
  the animated GIF renderer are unchanged.
- A bare `<StreamNetworkFrame chartType="force" />` (no chart component and no
  `registerBuiltInNetworkLayouts()` call) now restores its built-in layout on the
  client from a split chunk instead of rendering an empty scene. Server rendering
  still requires the explicit registration and warns without it.
- The README cold-consumer table bundles each named import with code splitting
  through Rolldown (Vite's bundler, resolved from the `vite` devDependency) and
  reports **initial load** and **on demand** gzip separately
  (`benchmarks/setup/cold-consumer-imports.json` schema 2). The previous table
  inlined lazily loaded code into every row. `npm run size` adds
  `check:treeshake-isolation`, which fails when a representative named import
  retains an unrelated chart, and the new `semiotic/no-module-side-effects`
  custom lint keeps library module scope inert
  (`npm run lint:custom:adopt-rule` records a new rule's baseline cursor).

- `HatchFill` and `createHatchPattern` draw the same hatch on canvas and in
  SVG. Positive angles turn clockwise from horizontal on both, so `angle: 45`
  draws `\` and `-45` draws `/` (SVG used to draw them mirrored), and
  `spacing` is the perpendicular gap between lines at every angle. Canvas
  hatches at ±45° used to sit `spacing ÷ √2` apart, so they now read about 1.4×
  sparser; divide `spacing` by 1.41 to keep the old density. Canvas also
  honors `lineOpacity`, bakes the tile at device resolution, and tiles
  without seams at any angle. Bar-funnel dropoff hatches use one pattern on
  both backends. The recipe kit's SVG `hatchFill` helper keeps its own
  convention (angle measured from vertical, matching `legendSwatches`).

### Fixed

- Update the development dependency lockfile to patched `brace-expansion`,
  `fast-uri`, and `markdown-it` releases, clearing the release security audit.
- The "Skip to data table" link and the collapsed "View data summary" trigger
  are visible while keyboard-focused (they stayed clipped to 1px, hiding the
  focus indicator).
- Component SSR with `animate` serialized the first frame of the intro
  animation: Scatterplot and BubbleChart points at `r="0"`, zero-height
  WaterfallChart and BarChart bars, zero-sweep PieChart slices, and SankeyDiagram,
  Treemap, and CirclePack with no marks at all. The server render and the
  hydration pass that must match it now paint the final state; client-only mounts
  still animate their intro.
- `renderToStaticSVG`/`renderChart` paint `frameProps.background`, as the live
  chart does; an undefined top-level `background` no longer erases it.
- Static ForceDirectedGraph `colorBy` colors follow category order, matching the
  live chart and the static legend, instead of hashing categories into a
  different palette.
- Filled `curved` network edges honor `fillOpacity` in SVG output (default
  0.1, as on canvas); they previously rendered opaque in SSR.
- AreaChart `semanticGradient` fills anchor their stops to the y-domain, the
  same span the semantic line bands use. When the data maximum sat below the
  domain maximum (for example `yExtent: [0, 100]` with data topping out at
  60), the fill stretched its stops over the area's own extent and changed
  color at different values than the line. Below the lowest stop, the fill
  and the line both keep that stop's color.
- `StreamGeoFrame` sizes its interaction canvas on mount, so a map that is
  never hovered no longer keeps the native 300×150 canvas box. XY and geo
  canvases take their CSS size from the frame at commit, so a chart mounted
  `paused` or in a hidden tab lays out at its real size before its first
  paint.
- A top legend in a compact frame keeps its capped reservation in the
  browser. The frame used to raise the top margin back to the 34px
  top-legend floor after the chart had capped it, collapsing the plot to 1px
  where `renderChart` kept it. The physics static renderer had the same
  floor.
- `renderChart("ProcessSankey")` caps its legend reservation to the frame
  like the browser chart. A compact frame no longer computes a negative plot
  height, which drew the grid upward from the axis and a zero-thickness
  ribbon. Animated GIF frames keep a plot of at least 1px.
- Static SVG no longer writes CSS variables that standalone renderers can't
  resolve: a `var()` box-background `fill` or `stroke` becomes its literal
  fallback, and `enclose` / `rect-enclose` default to the theme's secondary
  text color. In the browser, a `var()` box-background paint goes through
  `style` (like the halo), with its fallback kept as the attribute.
- `renderChart` `band` and `x-band` annotations without `fill` or `color`
  default to the theme primary for the fill and the label, like the browser
  chart, instead of the annotation text color. `layer: "under"` bands follow
  suit.
- AreaChart and the chart specs no longer describe the semantic line as
  ignoring stop opacity; each band takes its stop's color and opacity.

## [3.11.2] - 2026-09-28

### Added

- `band` and `x-band` annotations accept `layer: "under"` on XY charts
  (including RealtimeHistogram and TemporalHistogram): the fill paints beneath
  the data marks, on the canvas and in static SVG, so bars and areas inside the
  range keep their color, and the label stays above the marks. Bands without
  `layer` draw above the data as before, as do bands on ordinal, geo, and
  network charts, which ignore `layer`.
- `histogramBinSelectionDatum(timeField)` in `semiotic/realtime` and
  `semiotic/utils` returns a histogram bin as the chart's own selection
  matching sees it, so `useSelection().predicate` matches it for any selected
  time inside `[binStart, binEnd)`. Code outside the chart, such as a tooltip
  on the matched bin, can find the bins a linked selection highlights.
- `CircularBrush` and `SentenceFilter` accept `onObservation` (plus
  `chartId`/`chartType`, and `controlId`/`controlType` on CircularBrush) and
  emit the `semiotic/controls` `control-start`, `control-change`, and
  `control-end` observations. CircularBrush reports `[start, end]` for pointer
  drags and keyboard changes; SentenceFilter reports its `number` and `range`
  filters, with the filter key as `controlId`.
- `CircularBrush` supports Home/End (first and last step of the cycle) and
  PageUp/PageDown (`largeStep`), shows a focus ring for keyboard focus, and
  focuses the handle you grab.

### Fixed

- `thresholdBandsForReserve` and `reserveAnnotationBands` classify reserve
  margins from one table, so a mark's style rule and the band behind it agree
  (an 8% margin read "Tight" on the bar and "Watch" on the band). The classes
  follow `ReserveLevels` as documented: tight `< tight`, watch
  `[tight, watch)`, moderate `[watch, comfortable)` (new, info color,
  `moderateFill`), comfortable `≥ comfortable`. The table is exported as
  `reserveClasses(levels)` and `classifyReserve(value, levels)` from
  `semiotic/recipes`, and `reserveAnnotationBands` takes an optional
  `extent` for its outer bounds.
- `reserveSeries` reports `netLoadMw` as demand minus wind and solar instead
  of repeating demand; `gridEventAnnotations` no longer stamps a fixed
  `confidence: 0.85` on authored events (pass `confidence` to set one), and
  `GridEventWindow.ttlHint` documents its actual `"P14D"` default.
- `CircularBrush` works for fractional cycles. Pointer values snap to `step`
  instead of whole units, so a phase brush (`period: 1`) no longer snaps both
  handles to 0, and `period: 24, step: 0.5` brushes half-hours. Without
  `step`, a period that isn't an integer of 2 or more steps by `period / 100`
  (integer periods keep 1 and 7). `aria-valuemax` is the last step before the
  wrap (`period - step`), and nudges no longer accumulate float noise.
- BigNumber's `"duration"` format carries rounded remainders into the next
  unit (`1m`, not `60s`; `1h`, not `59m 60s`; `1d`, not `23h 60m`), and a
  delta that rounds to zero reads `0` / `0%` with neutral sentiment instead of
  `+0%` or `−0` in a success or danger color.
- `smartTickFormat`, the default axis tick format, moves a value that rounds
  to 1000 of one suffix to the next (`1M`, not `1000K`).
- Default tooltips show the time of intraday `Date` values (midnight values
  still show the date alone), and the default tooltip value drops
  floating-point noise (`0.3`, not `0.30000000000000004`).
- BumpChart labels `Date` periods without an `xFormat` in UTC, at the
  periods' alignment (`2024`, `Mar 2024`, `Mar 11`), instead of the
  machine's locale date, so the browser, renderChart, and the tooltip agree
  in every time zone.
- RealtimeHistogram and TemporalHistogram's default tooltip labels a bin's
  range with the chart's `tickFormatTime`, or as a UTC date and time for
  epoch-millisecond bins (`"Mar 28 10:41–10:42"`), instead of raw
  milliseconds. Smaller bounds, such as tick counters, stay numbers.
- RealtimeHistogram and TemporalHistogram hide an axis that `showTimeAxis` /
  `showValueAxis` turn off when `axes` lists only the other one, for example
  `axes={[{ orient: "bottom", tickValues }]}` with `showValueAxis={false}`,
  in the browser and static SVG. Explicit `axes` entries still win.
- BumpChart estimates endpoint-label widths per glyph (narrow, wide, capital,
  and wide-script classes at bold sans-serif widths) instead of a flat 0.65em
  per character, so labels that fit are no longer truncated and labeled
  margins stay close to the text. Estimates stay at or above the drawn width
  for Arial, Helvetica, and SF; pin the margin for much wider faces such as
  Verdana.
- GaugeChart string and number `centerContent` shrinks to fit inside the arc
  when it is too wide for the readout's full size (for example `"140 / 200"`),
  instead of spilling over the arc. Short values keep their size; the browser
  and static SVG agree.
- `wordTrailsLayout` sizes words by area (`maxFontSize · √(weight /
  maxWeight)`), so a word twice as frequent covers twice the area; before,
  weights 100 and 200 drew at 11px and 42px. `minFontSize` is now a
  legibility floor, and words raised to it are listed in the result's new
  `sizeFloored`. A word that finds no free spot is left out and listed in
  `unplaced` instead of being drawn over another word. Word boxes are measured
  with bold metrics and keep capitals' widths, rotated words collide by their
  rotated bounds, placement is cached by content, and the layout supplies
  `restyle`, so selection and color/opacity-only changes don't re-run the
  collision search, which now uses a spatial grid.

## [3.11.1] - 2026-09-28

### Added

- RealtimeHistogram and TemporalHistogram stacked segments carry `categories`:
  every non-zero `{ category, value }` in the bin, bottom to top, shared by the
  bin's segments. The default histogram tooltip adds a `category count` row.
- `getSourceRows(datumOrHover)` in `semiotic/realtime` and `semiotic/utils`
  returns the authored rows behind a histogram bin, stacked segment, or
  `categories` entry. The `HistogramBinDatum` type describes the bin datum.
- `createDagreFit(nodes, edges, plot, config?)` and
  `createFlextreeFit(nodes, plot, config?)` in `semiotic/recipes` return the
  exact fit `dagreLayout` / `flextreeLayout` apply (`scale`, `dx`, `dy`,
  `bounds`, `project`, `invert`, `nodeBounds`), so minimaps and overlays can
  align with the fitted graph without copying recipe defaults.
  `semiotic/network/zoom` exports `projectNetworkPoint` and
  `invertNetworkRect` for applying the zoom camera.
- `adaptiveTimeTicks` accepts opt-in `includeYear` and `includeDate`
  (`"always"` default, `"auto"`, `"never"`), `referenceTime`, and
  `deltaStyle: "clock"` to shorten axis labels. Defaults and value-only
  (tooltip) labels are unchanged.
- Top-level `showAxes` on LineChart, AreaChart, StackedAreaChart,
  DifferenceChart, Scatterplot, BubbleChart, Heatmap, QuadrantChart,
  MultiAxisLineChart, WaterfallChart, CandlestickChart, ConnectedScatterplot,
  and MinimapChart (its detail chart). It follows the chart mode by default;
  an explicit value wins, matching `responsiveRules` win over it, and
  `frameProps.showAxes` still wins over both. Margins are kept. Chart schemas
  and `validateProps` accept it.
- GaugeChart `centerLabel`: a serializable caption drawn beneath the center
  value as native SVG text.
- RealtimeHistogram and TemporalHistogram support `tooltip="multi"` and
  `{ mode: "multi", content? }`: hovering anywhere in a column (above a short
  stack or between bars included) lists every stacked category in that bin,
  with its range and total. Keyboard focus gets the same rows.
- `LinearBrush` in `semiotic/controls`: an accessible one-dimensional range
  brush for any track. It is controlled (`value`) or uncontrolled
  (`defaultValue`); `onChange` fires on every change and `onChangeEnd` once
  per release or keyboard step, with `atDomainStart`/`atDomainEnd` flags. Map
  it with `domain` or the chart's own `scale`, overlay a chart's plot with
  `inset`, and customize it with `maskStyle`, selection and handle styles,
  `renderHandle`, a move handle, double-click reset, `minSpan`, `snap`, and
  extent and domain labels (two lines with a `\n`). It is a group of three
  sliders with arrow, Shift, Page Up/Down, Home/End, and Escape keys, emits
  control observations, and follows the ThemeProvider colors without a store.
- MinimapChart overview brush options: `minimap.brushStyle` (`fill`,
  `fillOpacity`, `stroke`, `strokeWidth`, `activeStroke`, `mask`),
  `minimap.handles` (with an optional move handle), `minimap.renderHandle`,
  `minimap.showExtentLabels` with `minimap.extentLabelFormat` (defaults to
  `xFormat`), `minimap.resetOnDoubleClick`, `minimap.minSpan`, and
  `minimap.brushLabel`. `onBrushEnd(extent, meta)` fires once per changed
  release, keyboard step, or reset. MinimapChart accepts `onObservation`
  (`brush`/`brush-end`, plus `control-start`/`control-end` for gestures) and
  `chartId`. `renderChart` draws the mask, handles, and labels.

### Changed

- Multi-series hover (`tooltip="multi"` and `{ mode: "multi" }`) snaps to the
  first or last sample in x-extent padding instead of showing nothing, on every
  chart that uses it (LineChart, AreaChart, StackedAreaChart, DifferenceChart,
  MultiAxisLineChart, MinimapChart, BumpChart, XYCustomChart, and
  RealtimeLineChart). The crosshair and series dots sit on the edge sample, and
  `xValue`/`xPx` report it; the tooltip still follows the cursor.
- Brush selections take the theme's `colors.selection`, falling back to
  `colors.primary`, instead of a fixed steelblue: XY and ordinal frame brushes,
  ScatterplotMatrix, MinimapChart, and `renderChart` MinimapChart output. In
  the browser they follow the `--semiotic-selection-color` and
  `--semiotic-primary` variables that ThemeProvider sets, so theme changes
  restyle them in place. Without a theme they use the light theme's
  `#00a2ce`.

- MinimapChart's overview brush is a LinearBrush, so the minimap no longer
  loads d3-brush. It is keyboard-accessible (start, range, and end sliders)
  and themed. Unlike the d3 brush, the ends cannot cross (they stop 1px, or
  `minSpan`, apart), there are no Alt/Space/Meta modifier gestures, a touch
  drag across the brush axis pans the page, edges have 24px targets, a new
  selection starts after 3px of movement, and `onBrush` no longer repeats the
  final extent on release. The d3 `.brush-group` / `.overlay` / `.selection`
  SVG is replaced by HTML parts marked `data-semiotic-brush-part`; update
  CSS or tests that target the d3 classes. Static output insets the
  selection by half its stroke to match the browser's border.
- MinimapChart re-reads the overview's scales after size, margin, and
  y-extent changes, not only data changes, so the brush maps through the
  current layout after a resize.

### Fixed

- Horizontal XY axes call index-aware formatters such as `adaptiveTimeTicks`
  with the ticks actually rendered, after overlapping labels are thinned, and
  judge duplicate labels on those rendered labels. Date changes are no longer
  hidden by thinning, rendered ticks are no longer dropped as look-alike
  duplicates, and `includeMax` labels compare with the tick before them. A
  formatter that reads `index` now sees rendered indices. Static rendering
  matches.
- `adaptiveTimeTicks` hour-granularity labels show the tick's minutes
  (`"14:30"`) instead of always `":00"`.
- BumpChart passes the rendered ticks to `xFormat` as authored dates, so
  `adaptiveTimeTicks` shortens its labels there too.
- BumpChart resolves `showAxes` through `mode` and `responsiveRules` in the
  browser, matching `renderChart`, so compact modes hide its axes.
- GaugeChart string and number `centerContent` render as native SVG text in
  the browser and in static SVG, instead of an HTML overlay and
  `foreignObject`. Fragments of SVG elements also stay native.
- `renderChart` GaugeChart takes its compact readout and scale-label defaults
  from the resolved mode, including `responsiveRules`, as the browser does.
- Static and pre-hydration SVG areas multiply `fillOpacity` (default 0.7) by
  `opacity`, as the canvas does. This fixes BumpChart `highlightTop` neutral
  trajectories and ribbon/line opacity (drawn fully opaque in SSR), bounds
  bands, and the AreaChart/StackedAreaChart `opacity` prop. SSR areas that set
  only `opacity` now render lighter, matching the canvas.
- BumpChart honors a named `colorScheme` together with `highlightTop`, instead
  of deferring to the theme palette.
- `renderChart` BumpChart normalizes `highlightTop`, `neutralColor`, and
  `color` the same way as the browser (numeric strings count) and draws the
  default rank grid.
- Static SVG violins fall back to `opacity` for their fill opacity, as the
  canvas does.
- BumpChart reserves endpoint-label room from the label text on each labeled
  side (capped at 38% of the width; today's margins are the floor), so long
  names no longer run off the chart. Start labels clear the rank ticks, and
  over-long labels truncate with "…" and keep the full name in `<title>`.
  Partial margins merge over these defaults in the browser and in
  `renderChart` alike, `frameProps.margin` counts as explicit, and a side
  legend shares its side with the labels instead of overlapping them.
- `renderChart` LineChart `directLabel` no longer grows margin sides the
  caller pinned, matching the browser.
- Custom multi-series tooltip content near the last sample receives every
  series instead of one datum.
- Keyboard focus in multi-series mode carries `allSeries` and `xValue` like
  pointer hover.
- LineChart `gapStrategy="break"` no longer writes `_gapSegment` onto datums
  passed to tooltips, `onClick`, and observations. Series from a function
  `lineBy` stay separate across gaps, `fillArea` series lists keep their fill,
  style rules see the authored series, and multi-series rows show the series
  name instead of an internal segment key.
- Multi-series rows for an ungrouped series have an empty `group` instead of
  `_default`, so RealtimeLineChart labels its row with the value accessor.
- Declarative and multi-series tooltip content, click observations, and
  tap-to-lock linked hover keep a histogram bin's source rows instead of
  losing them to a copied datum.
- Realtime and physics chart specs no longer claim multi-series tooltip
  support for charts that fall back to one datum (RealtimeSwarmChart,
  RealtimeWaterfallChart, RealtimeHeatmap, and physics charts). In
  development, `{ mode: "multi", content }` on such a chart warns once.
- RealtimeHistogram and TemporalHistogram bins match a linked point selection
  on any time inside `[binStart, binEnd)`, not only a time a source row carries
  exactly, so a time picked on a linked line chart highlights its bin.
- Mobile `tapToSelect` on an aggregate mark publishes its source rows' field
  values, as linked hover does.
- MinimapChart keeps a brush drag going when the chart re-renders during it,
  as with a controlled `brushExtent` or an inline `onBrush` that sets parent
  state. Every move after the first, and the release, used to be lost.
  ScatterplotMatrix cell brushes read their callback the same way.
- MinimapChart `minimap.brushDirection: "y"` sets the detail chart's y domain
  instead of its x domain, reports ascending extents, and draws a controlled
  y extent in the overview (it was drawn with negative height, so invisible).
  `renderChart` applies the brushed range to the same axis.

## [3.11.0] - 2026-09-27

### Added

- Exported `hasTooltipContent` beside the tooltip chrome helpers across public
  chart entry points, so wrappers can apply the same empty-content rules.
- `rollup` accepts multiple grouping fields and an explicit `outputField`.

### Fixed

#### Data, scales, and statistical overlays

- Aggregation preserves typed grouping keys and Vega-Lite series dimensions,
  excludes missing/invalid numeric measures, and returns `null` when a group has
  no numeric observations. Vega-Lite and Flint share count/mean/sum/min/max
  semantics and choose collision-free output accessors; unsupported aggregates
  are reported, and strict Vega-Lite imports refuse them. Histogram imports and
  round trips retain source observations, grouping, and bin counts. (#1382, #1385)
- `bin` validates counts and domains, excludes nonfinite/nonnumeric values, and
  assigns decimal boundaries consistently. Results include numeric `x0`/`x1`
  bounds and distinct labels for small and negative intervals. (#1495)
- Dataset summaries infer types from the whole column and disclose missing and
  excluded values. Numeric profiles parse decimals without coercing booleans,
  Dates, padded identifiers, or base-prefixed literals; ISO date extents use UTC.
  (#1496)
- Ordinal domains match the per-category net aggregates drawn by bars and funnels.
  Normalized stacks retain negative segments; timelines retain both endpoints
  after eviction or mutation. Dynamic columns preserve zero widths, reject invalid
  weights, fit gaps inside the plot, and align ticks to column centers. Grouped
  bars retain individual observations and omit nonfinite measures. (#1310)
- XY and realtime time accessors resolve numbers, Dates, and strings consistently
  across bounded data, pushes, configuration changes, and static rendering.
  Date-only strings and inferred calendar ticks use UTC; changing scale type
  refreshes axes even when domain endpoints are unchanged. Realtime callback
  types accept all three input forms. (#1295)
- Trends and forecasts retain precision for timestamps and small values.
  Polynomial forecasts evaluate fitted coefficients correctly; ordinal trends
  follow displayed category order and centers in both orientations. Equivalent
  configs retain overlays, while data changes refresh them. Auto forecasts honor
  LOESS bandwidth and fit separate series/envelopes. Auto-forecast props require
  bounded data; push-mode statistical annotations use retained frame data. (#1363)
- Crossfilter intersects every other chart's active filter. Interval selections
  exclude missing/coercible nonnumeric values; point selections match Dates by
  timestamp while preserving other value types. (#1360)
- Annotation freshness uses the latest finite timestamp in unsorted data, accepts
  week/fractional fixed-length TTLs, and rejects invalid or unsupported calendar
  durations. Quality-check labels and coordinates agree in UTC; invalid times are
  reported as unplaced. (#1483)

#### Layout, resizing, and interaction

- Resizing rebuilds XY transition targets and pixel-dependent bar, waterfall,
  candlestick, and range geometry. Retained data survives temporarily invalid
  sizes; log/time scales, reversed streaming, and inverted Y stay resolved.
  Canvas backing-store and density-cap changes repaint all frame families, and
  ordinal canvases avoid repeated reallocations at fractional pixel ratios.
  Small plots remain positive; empty time scales use a deterministic epoch-day
  domain across SVG, evidence, and hydration. (#1319, #1426, #1532)
- TreeDiagram, Treemap, CirclePack, and OrbitDiagram retain repeated names/IDs
  without collisions through value sorting and resize. TreeDiagram, Treemap,
  and CirclePack sum finite nonnegative own/descendant values; missing and zero
  values no longer gain phantom area, and all-zero packs remain finite. Custom
  children accessors, palettes, labels, and server layout/ID settings agree.
  Hierarchies take bounded root objects, not edge push mode. (#1322)
- GoFish path bounds account for SVG curves, arcs, relative coordinates, and
  transforms. Mixed marks resolve pointer hits in paint order while ordinary
  treemaps retain smallest-cell selection. Bump ribbons repair folded boundaries
  and expose the correct datum throughout their filled area. (#1509)
- Dagre and Flextree fit negative coordinates, variable sizes, and routed
  waypoints inside the plot; `fit: "none"` preserves authored pixels. Composed
  layouts retain wrapper geometry when absent from raw data. Omitted dimensions
  use browser/server defaults, while authored invalid sizes remain rejected.
  Labels and tooltips receive original data, including records with a `data`
  field. Dagre edges retain arrows, clipped endpoints, and full semantic labels.
  (#1503, #1508)
- Lineage domains use actual layer/row extents, including negative and sparse
  positions. Inferred backedges, cycles, and self-loops stay within the plot.
  Lineage now draws direction arrowheads in canvas and static SVG (3.10.3 SSR
  had none); leftward edges attach to the corresponding side of each node.
  Edge dashes/caps agree across canvas and SVG. (#1508, e917cf68)
- Interval sampling validates steps/domains and retains fractional endpoints
  without drift. Timeline bars fit short lanes; bullet charts compact skipped
  rows and disclose truncation; waffle charts disclose omitted categories and
  invalid grids, including empty inputs. Boba layouts validate dimensions, bound
  allocations, and disclose drawn counts without changing source quantities.
  (#1505, #1392)
- Isometric landmarks stay in their geographic cells unless `centerId` moves one;
  center selection and diversity scoring are deterministic. FlowCircuit scales
  fractional flows, gauges, and sub-second history to their actual ranges, with
  finite geometry for zero/single-sample tapes. (#1506, #1543)
- Axis label assessments refresh after web fonts load and release listeners when
  disabled or unmounted. (#1541)

#### Networks and workers

- Sankey widths use original linear values and omit nonpositive flows. Circular
  routes remain complete through transitions and hydration; vertical layouts fit
  the correct extent. Cyclic layouts use bounded, flow-weighted feedback ordering
  with stable choices under input permutation, retaining parallel flows and
  self-links while avoiding circuit enumeration and repeated graph scans.
  (#1298, #1334, #1335)
- ProcessSankey crossing optimization uses a temporal index and local swap deltas.
  Styling, equivalent props, and resizing reuse layout analysis; pending workers
  retain the latest scene, and superseded work is cancelled. ProcessSankey and
  force workers retain transport/startup failures until reset, validate response
  geometry, and fall back to synchronous layout. Normal cancellation is retryable.
  Worker transport loads on demand. (#1325, #1333)
- ProcessSankey distinguishes numeric strings from dates, parses ISO times in UTC,
  generates automatic ticks, and passes numbers or Dates to `timeFormat` according
  to the domain. Tooltips retain time of day and labels; static margins match the
  browser. Reversed/malformed domains produce diagnostics. (#1331, part of #1330)
- Network ingestion preserves custom accessors and raw edge payloads, normalizes
  IDs/values, and infers missing endpoints alongside supplied nodes. Metadata-only
  updates preserve accumulated values; array mutations commit one layout. Worker
  results cannot overwrite newer topology or repopulate cleared charts. Edge
  removal dismisses tooltips, and keyboard focus follows layout changes.
  (#1324, #1328)
- Chord layouts honor value accessors, aggregate parallel/reverse contributors
  into one ribbon with their tooltip/table data, clear stale zero geometry, and
  bound padding. Custom callbacks keep their representative datum. Force layouts
  share weighting and warm starts across sync/worker execution and refresh
  collisions after size changes; static labels honor visibility defaults.
  (#1296, #1297)
- Net Ensemble uses iterative component analysis for deep/cyclic graphs, counts
  terminal components correctly, and caches topology while refreshing records,
  colors, and selection. Census glyph IDs survive resizing and overflow grids
  keep components in bounds. Axis-fixed force uses spatial collision sweeps,
  rejects invalid fixed values with incident edges, and preserves raw callback
  data. Transit traversal and dependency matrices avoid repeated scans while
  retaining parallel edges, self-loops, and accessible labels.
  (#1398, #1502, #1400, #1512)
- Atlas required-path and reverse-ancestry queries reject cyclic, missing,
  inherited, or malformed dominator chains instead of hanging or making partial
  ancestry claims. (#1540)

#### Accessibility and tooltips

- Keyboard navigation reaches distribution marks, candlesticks, funnels, and
  geographic lines with pointer-equivalent data; focus geometry follows resize.
  Scene-backed summaries/tables retain original categories, values, grouped rows,
  statistics, and contributing edges without counting decoration as data. Eleven
  XY/radar wrappers preserve authored descriptions, summaries, and table settings.
  (#1294, #1301, #1302, #1353)
- Accessible tables retain focus through paging, announce progress, and restore
  their opener on close. Skip links and summary controls remain available through
  SSR/hydration; expanded rows and statistics are deferred and cached. Live regions
  announce keyboard focus without announcing pointer hover, including the default
  ObservationReadout. Physics hover coordinates/tooltips respect margins.
  (#1521, #1544)
- `markTooltipChrome` accepts renderer callbacks and preserves ownership through
  normalization and BumpChart adapters, preventing duplicate tooltip surfaces.
  Empty results (including booleans, whitespace, arrays, and fragments) suppress
  tooltips. Gauge tooltips include the current reading.
- IntentMark, chart-toolbar, and docs copy actions announce success/failure,
  report clipboard errors, and ignore stale completions. (#1534)

#### Physics, exports, and AI transport

- Default physics settling drains scheduled arrivals before using its settling
  budget; explicit step limits remain total limits. Sparse arrivals skip idle
  periods, and dense/paced simulations reduce collision and observation work while
  preserving arrival timing and event order. Contacts keep fast bodies on the
  correct side of thin barriers, dense piles resolve overlaps, and UnitPile walls
  retain their advertised packing width. (#1299, #1300)
- Process region factories preserve per-body attribute callbacks, protect their
  primitive identity, and deliver worker observations without duplicating step
  events. Static SVG preserves geometry without running live callbacks. (#1510)
- Embedded artifact packets escape XML terminators while preserving valid SVG
  and exact JSON round trips. Portable capability bindings retain omitted host
  variants, honor explicitly empty policy, and snapshot metadata. (#1494, #1539)
- Production minification preserves NaN comparisons, getter side effects, and
  coercion order in ESM, CommonJS, Node, and edge artifacts. (Part of #1305)
- MCP HTTP uploads have bounded body/header deadlines and a separate admission
  pool. Partial uploads no longer occupy execution slots; excess, oversized, and
  timed-out uploads receive errors, and rejected unread bodies close. (#1375)

### Changed

- Shared geographic/legend rendering and low-level helpers reduce duplication
  and entry-graph cost within existing bundle budgets. ProcessSankey suggestion
  metadata no longer retains network renderers. Refreshed packed-consumer figures.
- Hydration guidance covers all five frame families, controlled realtime SSR,
  push-mode snapshots, SVG layering, and pre-hydration differences.
- Browser CI exercises production bundles. Related-surface regressions cover
  bounded/pushed data, real hover through resize/zoom/pan and dismissal, keyboard
  and table access, workers, and browser/Node/edge ESM/CommonJS static rendering.
  Physics confinement tests run in an exclusive worker group to avoid CPU
  contention. Existing test-quality, file-size, and bundle budgets are unchanged.

## [3.10.4] - 2026-09-22

### Fixed
- Consumer bundles preserve inline worker URLs and dynamic-import hints, and
  avoid leaking `__filename` into ESM chunks.
- Optional Matter and Rapier physics peers use literal dynamic imports that
  consumer bundlers can resolve. Rapier initialization awaits its WASM runtime;
  missing peers retain installation guidance.
- AI diagnosis and validation reject null data and report empty static data
  consistently. Push-mode exceptions apply only when data is omitted.
- Generated wire schemas preserve authored nested property constraints,
  including array item requirements.
- Registry extraction supports nested `Object.assign` expressions.

### Changed
- Shared chart definitions generate AI and server registrations for XY, ordinal,
  network, physics, and realtime charts, with common diagnosis logic across AI
  transports.
- A packed-consumer compatibility gate exercises webpack, Rspack, and Vite,
  checking browser rendering, workers, SSR evidence, and optional physics peers.
- Refreshed generated chart configurations and release metadata.

## [3.10.3] - 2026-09-19

### Fixed
- `LinkedCharts` no longer overrides child `colorScheme` arrays, named schemes,
  or category maps with generated registration-order colors. Explicit
  `CategoryColorProvider` mappings still win, including partial mappings in
  push mode. The same precedence applies to realtime chart `colors` maps.
  Unified legend swatches use the resolved chart colors; conflicting per-chart
  palettes retain individual legends.
- Network push charts rebuild their color scale from discovered categories,
  preserving child palettes beneath partial provider mappings and honoring
  object-map category keys regardless of insertion order.
- The `bin` data transform excludes values outside custom domains, including
  values just above the upper bound and nonmatching values for zero-width domains.
- Physics arrival scheduling, chart builders, projections, and sediment range
  calculations avoid JavaScript argument limits on large datasets.

### Changed
- Mermaid graph layering uses a linear queue traversal and assigns rows directly
  in insertion order, avoiding repeated queue shifts and redundant sorting.
- Crucible body sizing computes the amount extent once per batch instead of
  rescanning every component and product for each body.
- Galton range calculation and EventDrop window summaries avoid redundant scans
  and intermediate allocations.
- Development tooling pins Vitest, its coverage provider, and its UI to the same
  version so coverage runs do not use an unsupported mixed-version setup.
- Release preparation refreshes versioned surfaces before task packets and
  synchronizes the public AI reference after updating bundle figures.

## [3.10.2] - 2026-09-18

### Added
- **Stream suggestion for ordinal and value charts** — `suggestStreamCharts`
  now registers BarChart, GroupedBarChart, StackedBarChart, PieChart,
  DonutChart, BigNumber, and GaugeChart. A keyed `{ brand, revenue }` schema
  and a single-row aggregate both return charts instead of an empty list.
- **`StreamSchema.shape` and `keyFields`** — first-class changelog semantics
  (`append` / `keyed` / `aggregate`) plus a `key` field role distinct from
  `category`.
- **Audience, stretch, and exclusions on stream suggestion** —
  `suggestStreamCharts` takes `audience`, returns
  `{ suggestions, excluded, stretchSuggestions }`, and
  `explainStreamCapabilityFit` is the diagnostic alias.
- **`suggestStreamDashboard`** and `AudienceProfile.dashboard` layout policy
  (cell budget, lead families, density, window preference).
- **`applyChangelog`** maps insert/upsert/update/retract batches onto a
  realtime handle. **T-digest percentiles** and **HyperLogLog distinct
  counts** are opt-in on `WindowAccumulator`.
- **Staleness source state** — `StalenessConfig.state` / `settling` so a
  stopped or failed source reads Stopped/Failed, not Stale.
- **Controlled-data SSR** for RealtimeLineChart, RealtimeHeatmap,
  RealtimeHistogram, RealtimeSwarmChart, and RealtimeWaterfallChart.
- **`RealtimeLineChart.seriesAccessor`**, top-level `pulse` / `decay` /
  `staleness` on Scatterplot (and Bubble/ConnectedScatterplot), and a
  canvas `linkedHover` worked example.
- **Registered intent `phrases`** and composed-intent
  `communicativeActForIntent` resolution.

### Changed
- LineChart direct labels share measured placement across browser, SSR, and
  static rendering, with accessible fallback content and layout evidence.
- Keyed path transitions use `pointIdAccessor` to preserve point identity
  and intro clipping during updates.
- Event-time reordering and fixed-window retention use priority queues;
  session events update their existing statistics and sketches directly.
  T-digest compression is batched by pending observations, and HyperLogLog
  maintains its estimator incrementally for constant-time distinct readouts.
- Accessibility auditing uses generated chart-name and text-prop metadata.
  Unused validation catalogs can be removed from AI and chart imports.
- **`suggestStreamCharts` return type** — now
  `{ suggestions, excluded, stretchSuggestions }` instead of an array.
  Migration: `const { suggestions } = suggestStreamCharts(...)`.
- **`StreamChartCapability.importPath`** is a free string so wrappers can
  declare their own library.
- **Throughput** accepts a rows-per-second number as well as the
  low/medium/high bands.
- **`capacity` / `capacityMode`** alias `windowSize` / `windowMode` so
  "window" can mean the aggregation window.
- **`semiotic/ai/core` re-exports** audience types, stream capability
  types, and `RealtimeFrameHandle` is also exported from `semiotic/xy`.

### Fixed
- RealtimeLineChart aggregate handles expose new rows immediately after
  `push`, `pushMany`, `flush`, and `clear`, including within React batches.
- Large event-time releases and t-digest merges avoid JavaScript argument
  limits that previously caused stack-overflow errors.
- Realtime server rendering preserves fixed domains, heatmap aggregation,
  aggregate envelopes, mark styles, category colors, and retention aliases.
  The category-color correction also applies to TemporalHistogram.
- RealtimeLineChart aggregates each `seriesAccessor` group independently in
  both React and server renders, including bands and per-series retention.
- Stream inference excludes timestamps and incompatible field kinds from
  measures. Dashboard stretch panels honor the requested intents, allow-list,
  and budget, and include unused candidates.
- Changelog coalescing preserves last-event order, and upserts restore keys
  evicted earlier in the same bounded-buffer batch.
- T-digest quantiles interpolate between centroid centers, correcting biased
  medians for small windows.
- Server bundles register scene builders without loading canvas painters;
  browser frames still load their painters when needed. Production bundles
  preserve tree-shaking annotations, and chart descriptions share a small
  intent registry without importing the full inference catalog.

## [3.10.1]

### Added
- **Network Atlas recipes** — Motif Braid (including async recipe APIs and
  tapered traffic), Dependency X-Ray, and Flow Circuit, with interactive
  examples, an acceptance lab, and performance coverage.

### Changed
- **Less repeated mount and resize work** — network custom layouts reuse
  cached results when inputs are unchanged. Initial hydration waits for
  post-ingestion state, worker layouts avoid duplicate solves, and palette
  and font updates only repaint where possible.
- **Atlas integration** — readers share chart themes and observers, with
  tighter schemas, ranking tests, and canvas acceptance checks.

### Fixed
- **Network accessibility** — keyboard node activation and live announcements
  use the correct network hover data.
- **Documentation and release tooling** — example preview integrity checks,
  API snapshot parameter-name extraction, and npm publication waiting.

## [3.10.0] - 2026-09-10

### Added
- **`styleRules` family completion** — `WaterfallChart`, `MultiAxisLineChart`,
  `FlowMap`, `ProcessFlowChart`, `MinimapChart`, `CandlestickChart`,
  `DifferenceChart`, and `ScatterplotMatrix` now honor declarative style rules
  on both the React HOC and `renderChart` paths. Multi-axis thresholds read the
  original series y; FlowMap rules restyle edges; ProcessFlow rules restyle
  bodies; candlestick `fill` recolors the body (or range wick); difference
  rules restyle A/B fills; SPLOM rules restyle scatter cells.
- **Long-form evidence-led examples** — grocery-receipt, jobs-report, reservoir
  guide, plane-day, and persuasion stories ship with pinned sources, clean
  consumer kits, and route measurements.
- **Realtime histogram and annotation polish** — temporal/realtime histograms
  gain responsive sizing, axis visibility, downward Y inversion, and linked
  hover/brush. Threshold annotations share circle end caps, and GaugeChart
  center readouts are portable SVG in static output.

### Changed
- **Physics charts share source updates and fixed axes** — replay, EventDrop
  timing, and HOC-owned source rows rebuild bodies, colliders, and chrome
  together instead of stretching a stale canvas.
- **Frame handles, evidence hashes, and artifact contracts tightened** —
  typed realtime handles, deterministic envelope hashing, and publication
  gates stay aligned across library, CLI, and MCP.
- **Renderer hot paths** — packing, LOESS, rollup, ordinal scene builders,
  hover hit-test caching, and edge geometry share less per-frame work.
- **Dependency hygiene** — Hono 4.13.7 (XSS fix), Sharp 0.35.4, esbuild
  0.28.2, Vite React plugin 6.1.1, and GitHub Actions artifact upload/download
  v7/v8. Transitive browserslist, fast-uri, fflate, and qs patches land too.

### Fixed
- **Geo overlay accessible names** — `GeoSVGOverlay` no longer titles maps
  "XY Chart". Authored `description` now flows into overlay `<desc>` on XY,
  ordinal, network, and geo frames, matching canvas `aria-label` and static
  SVG chrome. Live overlay and GIF `<title>`/`<desc>` ids are instance-local
  so two charts on one page no longer collide on `semiotic-title`.
- **Bubble, stacked, and grouped brushes** — `BubbleChart` now wires the
  unused xy brush through `useXYBrush` like Scatterplot. `StackedBarChart`
  and `GroupedBarChart` expose the same value-axis brush as `BarChart`.
- **Radial `valueFormat`** — `RadarChart`, `FunnelChart`, `PieChart`, and
  `DonutChart` apply `valueFormat` to default tooltips (and radar/funnel
  value-axis ticks) instead of ignoring it.
- **Candlestick hatch and MultiAxis named schemes** — candle `styleRules`
  hatch fills and stroke widths reach SVG and canvas; `frameProps.pointStyle`
  still wins over rules. MultiAxis named and `{ label: color }` schemes
  color SSR strokes the same way as the live chart.
- **FlowMap edge width is NaN-safe** — client and `renderChart` share one
  width mapper; non-finite values collapse to the minimum stroke instead of
  emitting `stroke-width="NaN"`.
- **ProcessFlow `styleRules` CSR/SSR mismatch** — static rendering already
  applied rules; the live HOC now does too.
- **Provenance, brush, and histogram margins** — stacked-area sort alignment,
  brush windows, and histogram axis chrome stay consistent across client and
  static SVG.

## [3.9.2] - 2026-08-31

### Added
- **`semiotic/line` one-chart boundary** — `LineChart` can now be imported from
  a dedicated micro entry that excludes the rest of the XY catalog and direct
  Stream Frames. The boundary has a dedicated static-graph budget, generated
  first-party and packed cold-consumer measurements, package/API snapshots,
  agent guidance, and mixed-facade smoke coverage proving
  `semiotic/themes/react` and `semiotic/line` share the CommonJS provider
  runtime. Current measurements live in the generated README tables rather
  than this changelog entry so release notes cannot drift from built artifacts.
- **`ChartAccessContract@1`** — a stable inventory of authored title,
  description, summary, exact-value table state, keyboard/focus support,
  navigation composition, reduced-motion behavior, forced-colors behavior,
  realtime status, SSR evidence capability, generated description, navigation
  tree, and Chartability audit output.
- **First-wave access baselines** — representative contracts are exposed for
  `LineChart`, `BarChart`, and `RealtimeLineChart`. Navigation is explicitly
  composed through `ChartContainer`; realtime status supports a bounded history
  of five records plus a non-visible accessible description suitable for screen
  readers or agents. Chrome is recorded as the authoritative human/browser-agent
  baseline.
- **`semiotic/access` public entrypoint** — stable ESM/CJS/types exports expose
  the contract factory, types, schema version, and first-wave baseline contracts.
  After the semantic hierarchy/choropleth navigation tranche, the access tooling
  graph measures **35.4 KiB gzip** with a narrow 36 KiB budget.
- **`ChartEvidenceEnvelope@1`** — portable provenance ledger composing data
  profile, deterministic input/transform hashes, render evidence, Chart Access
  Contract, reader grounding, communicative act, claims, modality observations,
  audits, limits, and privacy scope. Strict round-trip parsing rejects malformed
  or version-incompatible envelopes.
- **Evidence publication gate** — deterministic checks fail on missing render
  evidence, empty/mismatched render parity, disabled required tables, blocking
  accessibility findings, unsupported claims, and unresolved structured/vision
  conflicts. Seeded fixtures prove healthy charts pass while empty, inaccessible,
  and conflicted fixtures fail.
- **Dependency-free evidence hashing** — SHA-256 over key-sorted JSON works in
  browser, edge, Node, and RSC-compatible contexts without adding a crypto
  dependency or retaining source rows by default.
- **MCP evidence fragments** — `createChart`, `explainChart`, `improveChart`,
  and `auditChart` now return compatible envelope or fragment sections alongside
  existing diagnostics, grounding, render, accessibility, and repair payloads.
- **`semiotic/evidence` public entrypoint** — stable exports for envelope
  construction/parsing, stable hashing, publication gates, and associated types.
  The evidence tooling graph measures **49.8 KiB gzip** with a 50 KiB budget;
  it stays off production chart-family graphs.
- **Controlled dense-browser baseline** — seven fresh Chromium contexts now
  measure visible Scatterplot paint and pointer-to-quadtree-hit-to-visible-
  highlight latency at 10k and 50k points, explicit and automatic 50k Heatmap
  aggregation, a same-runner point-batching control, retained LineChart updates,
  and the emitted force worker. Structural checks require visible pixels, changed
  interaction-canvas fingerprints, and the exact deterministic hover datum.
- **Schema-visible built-in recipe pilots** — `ParallelCoordinatesRecipe` and
  `CalendarHeatmapRecipe` are now portable, JSON-safe catalog entries rather
  than agent-invisible layout helpers. They participate in `suggestCharts`,
  expose Draft 2020-12 schemas through CLI/MCP discovery, render through the
  generic React `ChartRecipe` host and server/MCP registries, and ship with
  accessible-text requirements, docs/examples, schema-instance tests, and
  non-empty scene evidence. The raw layouts remain available from
  `semiotic/recipes` for React-only callbacks and bespoke frame control. The
  measured packed-consumer cost is +7.8 KiB gzip for `semiotic/ai` and +5.8 KiB
  for chart-free discovery through `semiotic/ai/core`; the first-party AI graph
  is 538.6 KiB against a documented 540 KiB ceiling after the completed recipe
  and semantic-navigation tranches.
- **Composite `renderChart()` implementations** — `MinimapChart`,
  `ScatterplotMatrix`, and `ChainReactionChart` now produce standalone,
  evidence-backed SVG through `semiotic/server` and MCP instead of relying on
  an undocumented React-HOC-only path. Minimap preserves detail + overview and
  a controlled brush window; SPLOM preserves every scatter cell, diagonal
  distribution, field label, and legend; ChainReaction renders the authored
  current-time task/dependency projection and blocker reach while deliberately
  omitting arbitrary in-flight replay balls. Pixel parity and review sheets
  cover Chromium, Firefox, and WebKit on macOS and pinned Linux.

### Changed
- **Contribution templates ask for release-gate evidence** — bug reports now
  capture the affected API/import, renderer, runtime/toolchain, minimal data and
  props, and doctor output when relevant. Feature and pull-request templates
  distinguish chart/rendering evidence from AI/schema/MCP evidence and provide
  an explicit not-applicable path.
- **Built-in recipe layouts load with the recipe renderer** — the browser AI
  entry still registers portable manifests for discovery, while
  `ParallelCoordinatesRecipe` and `CalendarHeatmapRecipe` layout implementations
  are registered only when `ChartRecipe` renders. Suggestion and description
  consumers no longer retain unused rendering code, restoring multi-subpath
  bundle runway without weakening its budget.
- **`LineChart` guidance and executable contracts now prefer `semiotic/line`**
  when it is a route's only XY chart; `semiotic/xy` remains the family entry for
  mixed XY catalogs. Chart Clinic, AI examples, Context7, Getting Started,
  Migration docs, and the packed smoke probe were aligned. Moving LineChart into
  the primary client identity graph costs the shared graph a few KB but prevents
  split ThemeProvider, category-color, selection-store, and LinkedCharts context
  instances.
- **Additive public entries are compatibility-safe** — API compatibility now
  generates previous-release snapshots using that release's own export inventory
  and explicitly recognizes newly added stable entry points instead of expecting
  their declarations in an older published tarball.
- **Example overview language is mechanism-first** — all 61 example descriptions
  now lead with what the reader manipulates or compares while preserving each
  delivery format: dashboards, scrollytelling, maps, simulators, ISOTYPE,
  physics instruments, linked views, and interactive essays.
- **Chart HOCs load only their XY mark plugins** — scene builders and canvas
  painters now resolve through a registry instead of one eager family map.
  High-level HOCs register their own line/area/point/bar/heatmap/waterfall/etc.
  plugins, while direct `StreamXYFrame` usage lazily restores missing built-ins
  on first client paint and reports actionable SSR diagnostics.
- **Network layouts and force workers are demand-loaded** — Sankey, force,
  chord, hierarchy, and orbit register explicitly instead of sharing an eager
  layout index. The force worker client is imported only when the worker policy
  selects it, keeping unrelated network charts off that graph.
- **Optional overlay code stays off default chart paths** — marginal graphics
  and their binning dependency load only for HOCs/configurations that request
  them; SSR detection and annotation-status filtering no longer import the
  larger scene-serializer or AI graphs.
- **ChartDefinition now produces a real downstream artifact** — the seven
  pilot definitions generate their canonical AI-schema registry entries, with
  equality coverage preventing the pilot and `ai/schema.json` from drifting.
- **Behavior-safe same-style point batching** — contiguous opaque canvas points
  with identical fill/stroke/radius share bounded paths of at most 2,048 points.
  Pulses, patterns, translucent marks, and other overlap-sensitive points retain
  per-mark compositing. The controlled 50k browser comparison does not establish
  a net paint win over its near-opaque unbatched control, so this is no longer
  described as a proven speedup.
- **AI diagnostics provide concrete repairs** — validation diagnoses now
  suggest how to remove unknown props, add required props, or correct component
  names. `BigNumber` reports a dedicated error when chart-only
  `accessibleTable` is supplied and directs authors to `label`, `description`,
  and `summary`.
- **True push mode is scored as an omit-`data` contract** — first-try AI evals
  distinguish push proposals from `data={[]}`, materialize pushed rows only for
  validation/render evidence, and can compare the packaged chart skill against
  `llms.txt` under matching fixtures and budgets.
- **Bundle and contributor gates measure the shipped product** — the MCP binary
  is production-minified by default, bundle budgets use chunk-aware consumer
  graphs instead of tiny re-export facades, documentation examples use family
  subpath imports, and CONTRIBUTING now documents focused/fast/release check
  tiers plus the complete new-chart checklist.
- **Access and evidence claims fail closed from generated capabilities** — a
  compact map generated from all 59 chart specs now drives SSR, realtime, table,
  legend, and mark-navigation declarations. The runtime navigation dispatcher is
  authoritative for structured navigation; BigNumber, composites, live-only
  charts, passive legends, and unknown custom components expose explicit
  not-applicable, delegated, not-enabled, or unsupported states instead of
  universal built-in claims. Composite navigation remains delegated while the
  three new server implementations now report supported SSR from the same
  generated registry. Render evidence cannot promote an unsupported component.
- **Complex charts now expose overview-first navigation semantics** — hierarchy
  trees distinguish direct children, total descendants, leaves, and leaf-value
  rollups at every authored parent while retaining zero/negative values and
  selectable parent nodes. Choropleths announce numeric coverage, range,
  average, and total before grouping ranked regions into equal-width high,
  middle, and low thirds of the observed range plus a missing-value branch.
  `useNavigationSync` normalizes GeoJSON properties and
  synchronizes any semantic node carrying a datum, and the access contract
  continues to derive support from the runtime dispatcher. The documentation
  route has browser-level ARIA-tree, keyboard-focus, and axe coverage for both
  representative readings.
- **Bundle guidance is generated and outcome-labeled** — README, the AI
  reference, and Getting Started share generated production artifact rows. The
  packed cold-consumer baseline records that `semiotic/line` and `semiotic/xy`
  converge on the same raw LineChart graph, so `/line` is documented as a narrow
  API/direct-artifact boundary rather than an application-bundle saving. New
  per-chart entries require both a 10 KiB and 7% packed-consumer win.
- **Linked-hover evidence burns down by deterministic cohort** — Bubble, Bump,
  Candlestick, Connected Scatterplot, Difference, Heatmap, Multi-Axis Line, and
  Quadrant charts share one coordinated fixture; Chord, Circle Pack, Force,
  Orbit, Process Sankey, Sankey, Tree, and Treemap share another. Both assert
  every target's canvas redraw. A third family fixture proves the same contract
  for Choropleth, Distance Cartogram, Flow Map, and Proportional Symbol Map,
  using correctly wound local GeoJSON and padded projected points rather than
  external geography. A fourth closes the remaining static ordinal forms with
  Likert and Swimlane over a caller-visible shared field. A fifth cohort proves
  all six realtime-family forms: five live HOCs omit `data`, populate through
  public refs, and confirm materialized buffers through `getData()`, while the
  intentionally bounded `TemporalHistogram` uses its required `data` prop.
  Two final physics cohorts cover CollisionSwarm, EventDrop, Galton, UnitPile,
  Crucible, Gauntlet, PacketFlow, and ProcessFlow according to their actual
  reading contracts: public simulation settlement, authored terminal events,
  authored routes, or materialized data. Physics HOCs now expose a composed
  `onSimulationStateChange` callback so consumers and tests can observe the
  lifecycle without replacing chart-owned behavior. Selected states are
  captured in Chromium, Firefox, and WebKit on macOS and pinned Linux. The
  explicit linked-hover burn-down is now closed at 54 of 54 capable charts.
- **`styleRules` is now a cross-family authoring contract** — all 16 ordinal
  HOCs, static and realtime Heatmap, all six realtime forms, and Tree, Treemap,
  CirclePack, and Orbit now expose schema-visible declarative rules with matching
  React and `renderChart()` behavior. Aggregate cells and bins resolve against
  displayed values and retain fields such as `count`, `sum`, `agg`, and `range`;
  box, violin, and ridgeline summaries expose their rendered statistics and use
  the median for fieldless thresholds. Pie/Donut use absolute wedge magnitude,
  Likert uses displayed signed percentage, and Gauge documents its synthetic
  zone-segment context. Existing per-mark style functions and top-level primitive
  props retain final precedence over declarative rules.
- **Push handles retain authored row types** — `RealtimeFrameHandle<TDatum,
  TReadDatum = TDatum>` now carries its datum through `push`, `pushMany`,
  `replace`, `remove`, `update`, and `getData`, and is exported from the root
  and realtime entries. The five live realtime HOCs expose typed-ref overloads
  while preserving unparameterized 3.x refs. `RealtimeLineChartHandle` is also
  generic; aggregate mode explicitly separates source rows from
  `AggregatedRealtimeDatum` readback rather than pretending the transform
  returns the authored input shape.

### Fixed
- **Publish dry runs can complete nested artifact checks** — release helpers
  that require a real tarball now override npm's inherited dry-run setting for
  their internal `npm pack` calls. API compatibility, machine and cold-consumer
  baselines, d3 packaging evidence, immutable release artifacts, and package
  smoke installs no longer receive a successful filename without a written
  archive during `npm publish --dry-run`.
- **CommonJS recipe consumers can share d3 v7's geographic dependency** — the
  declared `d3-geo` floor now matches the `geoBounds` and `geoContains` APIs
  actually used, allowing a consumer-owned 3.1.0 resolution instead of a nested
  ESM copy. Packed-consumer coverage now verifies the `require` condition and
  touches every non-geographic recipe export before loading the lazy dot-grid
  implementation.
- **Constant-value heatmaps remain visible across renderers** — static,
  realtime, canvas, and server heatmaps resolve collapsed sequential domains
  at the palette midpoint instead of mapping every occupied cell to the
  near-white minimum. Coordinated readiness tests and all six browser/platform
  linked-hover sheets now prove the streaming cells contain visible ink.
- **Repeated unnamed physics charts expose unique summary landmarks** —
  accessible data-table regions fall back to their instance-local table ID,
  preventing duplicate landmark names in coordinated dashboards while keeping
  authored titles and descriptions as the preferred label.
- **Ridgeline visual baselines match the repaired SSR style contract** — all
  six browser/platform parity sheets now record the fill-linked outline shared
  by server SVG and client canvas rather than the stale black server outline.
- **Linked-selection intersections preserve row identity through aggregates** —
  intersected clauses must now be satisfied by the same represented source row;
  separate rows in one bin or cell can no longer manufacture a combination that
  did not exist. Union and crossfilter retain their independent-clause behavior.
- **Access contracts no longer overclaim keyboard navigation or reject built-in
  recipes** — mark navigation is resolved from the authoritative structured-
  navigation builder, while both schema-visible recipes now carry generated
  access and SSR records. Recipe evidence can pass publication gates, and
  realtime, gauge, and unsupported ordinal/physics surfaces report honestly.
- **Recipe and physics surfaces agree across renderers** — server/MCP recipe
  defaults now match the React/schema 600×400 contract and primary margins;
  lowercase words ending in `id` (such as `paid`, `valid`, and `hybrid`) remain
  eligible data roles; and `PhysicsCustomChart` plus `ChainReactionChart` now
  forward the shared `onSimulationStateChange` callback they advertise.
- **Node server rendering exits cleanly** — shared static renderers now import
  React's condition-aware server entry so Node selects its Node renderer while
  browser/edge builds retain their compatible implementation. One-shot export
  and documentation processes no longer remain alive on React's browser
  renderer `MessagePort` after their work finishes.
- **Linux visual-test arguments are shell-safe** — the bootstrapper now quotes
  every forwarded Playwright argument, so multi-chart grep expressions and
  other shell-significant values reach the container unchanged instead of
  becoming host-shell pipelines.
- **Difference and Candlestick linked selection now changes their marks** —
  Difference wraps its synthesized area, line, and point styles with the active
  selection predicate; Candlestick applies selection-aware candle styling in
  both retained canvas and SVG/static output. Focused HOC and scene-builder
  tests cover the repaired paths.
- **Likert linked-hover keeps public fields** — aggregated Likert rows now
  retain string-based category/level/count accessors (or raw score accessors)
  alongside their private layout fields in React and server paths. Explicit
  cross-chart selection can use the caller's authored field names instead of
  depending on undocumented `__likert*` keys.
- **Realtime selection survives chart-owned aggregation** — histogram bins and
  streaming heatmap cells retain non-enumerable references to the raw rows they
  represent only when a selection-aware style requires them; ordinary borders,
  colors, and style rules stay on the allocation-free aggregate path. Selection
  predicates match a derived mark when any represented row satisfies the
  complete clause, while the bookkeeping stays out of tooltips, accessible
  tables, and serialization. `RealtimeLineChart` now also applies its published
  `selection` contract to the rendered line style instead of subscribing without
  a visible repaint.
- **Composite dashboard charts keep accessible names instance-local** — static
  Minimap, ScatterplotMatrix, and ChainReaction renderers derive title and
  description IDs from `renderDashboard`'s sanitized panel prefix, preventing
  duplicate `aria-labelledby` targets when a dashboard repeats a chart type.
- **Crucible linked selection reads the authored material** — generated
  Crucible bodies keep chart metadata around the caller's row, so the shared
  physics selection bridge now unwraps `sourceDatum` before evaluating named
  selection-store predicates. Cross-chart fields such as `cohort` therefore
  dim and highlight terminal Crucible marks like the other physics HOCs.
- **Docs routes recover from interrupted lazy-module loads** — failed Vite
  preloads now trigger one guarded refresh, and repeated failures show a usable
  reload action instead of leaving examples or other documentation routes on a
  blank page in Safari.
- **Automatic network legends now match in static rendering** —
  `renderChart()` and direct network SSR flatten hierarchy data when deriving
  legend categories, so Tree, Treemap, CirclePack, and Orbit output reserves
  and renders the same categorical legend as the browser. Force, Sankey, and
  Chord static charts now follow the same `colorBy` auto-legend default.
- **Network legend interactions now affect rendered marks** — highlight and
  isolate state is composed into node and connected-edge styling for chord,
  hierarchy, force, Sankey, and ProcessSankey charts instead of changing only
  the legend swatches. Push-mode network frames now report their live node
  category domain, so a `ChordDiagram` legend can appear and stay synchronized
  after ref-based pushes; empty domains no longer produce an `"undefined"`
  legend item.
- **Realtime nullish category colors stay aligned** — controlled
  `RealtimeHistogram` and `RealtimeSwarmChart` data now uses the same category
  coercion as push mode, preserving literal `"null"` and `"undefined"` stack
  keys across rendered marks and legends without weakening network legend
  filtering.
- **Waterfall selection and edge geometry** — static Waterfall bars now consume
  linked selections through their area style, and automatic x domains reserve
  half a step around the first/last centered bars so the final total is not
  clipped. Categorical axes contain only real steps, while explicit partial or
  complete x-extents remain authoritative. The shared scene/domain path also
  covers `RealtimeWaterfallChart`.
- **Waterfall categorical updates stay stable** — categorical step indexes are
  retained across immutable `update()` calls and `pointIdAccessor` paths
  instead of being reassigned as objects change identity.
- **Radar formatting and series identity** — `categoryFormat` reaches radial
  ticks, functional `seriesAccessor` values drive color correctly, and a
  one-series chart closes its connector polygon instead of rendering isolated
  points.
- **Static/client parity for newly registered charts** — MultiAxis per-series
  axis formatters and colors, DistanceCartogram sparkline/strip chrome,
  Heatmap aggregation, Radar geometry, and Waterfall marks now agree across
  browser HOCs and server rendering.
- **Marginal graphics paint immediately and survive toggles** — Scatterplot and
  BubbleChart provide the marginal painter for SSR/hydration, while retained
  marginal values stay synchronized when graphics are enabled, disabled, or
  recomputed after mount.
- **Custom layouts recover consistently across families** — XY, ordinal,
  network, and geo pipelines now share the same guarded layout attempt,
  diagnostic, `onLayoutError`, and last-good-scene preservation contract. A
  failed callback cannot erase a previously valid scene or leave overlays and
  restyle state out of sync.
- **Tree-shaken network layouts still register reliably** — layout plugins use
  explicit registration rather than side-effect-only imports, preventing blank
  Sankey, force, chord, hierarchy, or orbit output under
  `"sideEffects": false` builds.
- **Evidence normalization and privacy match public chart inputs** — hierarchy
  envelopes read `data`; Choropleth reads `areas`; proportional, flow, and
  distance maps normalize their real point/flow/line props. Redacted profiles
  retain field names and aggregates but remove raw rows, samples, categorical
  `topValues`, and `distinctValues`; deterministic hashes still bind the private
  source.
- **Typed legacy-test consolidation** — meaningful Annotation and Legend JSX
  cases now live in their TSX suites and the duplicate files are gone. The merge
  exposed and fixed the public annotation connector type so runtime-supported
  `end="none"` is also valid TypeScript.
- **Machine baselines require the emitted product** — the setup baseline rejects
  a Vite-only documentation shell and requires the prerendered route manifest;
  its failure text points to the owning production website build.

## [3.9.1] - 2026-08-19

### Fixed

- **Utils ESM barrel no longer produces a webpack warning** — `semiotic/utils`
  now exports `resolveResponsiveDimension` only from its React-free core entry
  and explicitly forwards the remaining React helpers. Consumers retain the
  complete public API without conflicting star exports.

## [3.9.0] - 2026-08-16

### Added

- **Renderer-independent cursor styling** — retained mark styles now accept a typed `cursor` value. For example, `StreamNetworkFrame` node icons can use `nodeStyle={(node) => ({ cursor: node.url ? "pointer" : "default" })}`; the same contract applies to XY, ordinal, network, geographic, and physics marks across canvas, SVG, and static rendering. Realtime chart HOCs also expose a top-level cursor default, inherited by the static `TemporalHistogram` sibling. Cursor styling is presentation only and composes with the existing click, observation, and keyboard interaction APIs.
- **Bounded event-time streaming** — `RealtimeLineChart` can reorder out-of-order input with `eventTime`, reduce high-rate streams into retained windows with `aggregate`, and expose a chart-specific `RealtimeLineChartHandle.flush()` for explicit end-of-stream boundaries. Live policy/accessor changes drain the prior tail; structural aggregate changes replay controlled data or begin a documented new push-only epoch.
- **Observation and tooltip composition APIs** — `ObservationReadout`, `observedDatum`, `TooltipRoot`, tooltip chrome helpers, and the multi-line / multi-point tooltip builders make coordinated readouts and application-owned tooltip shells first-class public surfaces.
- **Reusable data, interaction, theme, and responsive helpers** — `balanceSnapshotsToFlows`, `networkEdgeHitTarget`, `themeToCSSVariables`, `resolveResponsiveDimension`, `useResponsiveSize`, and the public physics canvas paint context cover recurring application-level work without requiring internal imports.
- **Evidence-led documentation examples** — new long-form examples include The Last Scarcity, Hellhole Changed Addresses, The Parataxis Machine, and How a Hit Travels, with checked data projections and browser contracts. Repository agent guidance was split into compact always-on instructions and on-demand references, and the shared blog-authoring workflow is now reusable.

### Changed

- **Unified chart evaluation** — `evaluateChart` now composes data-contract, representation/deception, accessibility, and optional render-evidence checks into ranked findings and notifications, with `semiotic-ai --evaluate` and an MCP `evaluateChart` tool.
- **Side legends reserve their focus-ring edge clearance** — left/right legend auto-margins now include a measured 3px outer gutter, keeping swatches and keyboard focus rings inside the SVG in CSR and SSR. `legendLayout.edgeGutter` is the explicit override; `0` restores flush legacy placement. `frameProps.legendLayout` is now a typed, nested AI/schema contract across chart families.
- **BigNumber's value-component boundary is explicit in the chart registry** — generated AI descriptions now distinguish it from chart HOCs and direct agents away from unsupported `title` / `accessibleTable` props toward `label`, `description`, and `summary`.
- **CommonJS recipes keep geo dependencies lazy** — the CJS `recipes` facade no longer eagerly loads `d3-geo`; geographic dot-grid exports load their dedicated bundle on demand, and the built/package smoke path now guards the non-geo import graph.

- **Typed chart accessors preserve caller datum inference** — generic string and function accessors now retain concrete datum fields through high-level and realtime chart APIs while remaining compatible with the erased Stream Frame boundary. Named callbacks and misspelled-field failures have compile-time regression coverage.
- **Realtime charts use the shared chart contract** — controlled data and push mode are both generically typed; title, description, summary, accessible tables, legends, legend interaction, loading/empty chrome, selection, linked hover, and observation metadata now flow consistently through all five realtime wrappers.
- **Continuous and compound chart semantics are complete** — ChoroplethMap has an interactive gradient legend in client and static output, GaugeChart participates in loading/empty and selection behavior, and ScatterplotMatrix / MinimapChart expose one chart-level accessible table instead of duplicating one per internal frame.
- **ProcessSankey layout quality and example stability improved** — boundary-fan centering, pool highlighting, ledger assertions, ordering heuristics, deterministic documentation layouts, and history-river integration coverage were tightened.
- **Physics layouts now reflow as one system** — `responsiveWidth` / `responsiveHeight` measure the HOC-owned container and rebuild bodies, colliders, projections, chrome, and semantic geometry together. This applies to the stock Physics charts, Crucible, and ChainReaction instead of stretching a child canvas over stale coordinates; direct `StreamPhysicsFrame` bounds also follow the measured frame.
- **Package entry graphs preserve runtime identity with less duplication** — ESM and CommonJS consumers share canonical client contexts across family subpaths, pure `themes/core`, `recipes/core`, and `utils/core` imports remain React-free, and mixed facades retain explicit client boundaries without fragmenting providers.
- **d3 stays externalized as ordinary runtime dependencies** — packed webpack builds favored consumer-owned d3 resolution in three of four representative chart families, and a real Next 16 webpack route was 22.8 KiB gzip smaller than a fully bundled package variant. The 1.0 KiB Sankey-only bundled win does not justify larger common XY/ordinal/geo paths or a custom peer contract. A checked artifact/source/dependency policy plus reproducible `benchmarks/setup/d3-packaging.json` evidence now guards the decision.

### Fixed

- **Heatmap color-scale plumbing** — `Heatmap` now routes `colorScheme="custom"` and `customColorScale(value)` into the shared heatcell scene graph instead of falling back to Blues in CSR and SSR. It also preserves `frameProps.colorScheme` precedence and the theme's sequential scheme in SSR. `RealtimeHeatmap` now honors its documented named sequential schemes, theme fallback, and custom value-to-color functions. String fills returned by `frameProps.areaStyle` also override individual bounded Heatmap cells in both render paths.
- **`customColorScale` must be callable** — the `Heatmap` and `RealtimeHeatmap` chart specs declared `customColorScale` as `["object", "function"]`, so a non-callable object scale passed validation, was silently dropped by the server path, and threw on the client when the scene builder invoked it. The spec now declares `"function"` (matching the TypeScript type, which never allowed anything else), so `validateProps` / `--doctor` report it up front, and both client paths degrade to the named scheme instead of throwing. d3 scales such as `scaleSequential` are callable and unaffected.
- **Client, direct-SSR, and static-renderer parity** — OrbitDiagram now renders deterministically on the server; grouped XY inputs, custom layouts, geo flow configuration, zero-valued network edges, theme scales, radial backgrounds, empty-scene graphics, solid-plus-graphics background ordering, and nested SVG gauge overlays follow the same contract in every renderer.
- **Swimlane tracks honor rounded ends** — `trackFill` backgrounds now share `roundedTop` geometry with their lane pieces, including functional radii, in canvas and static SVG output instead of showing square track ends behind rounded value bars.
- **Interaction geometry matches visible marks** — canvas and quadtree hit testing agree for large points, glyphs, symbols, areas, lines, network marks, and geographic marks; BumpChart respects device pixel ratio; XY hover radius reaches every wrapper; gradient legends provide visible, roving keyboard focus; and stale cursor state is cleared when a mark is no longer hit.
- **Authored frame styling remains authoritative** — physics chart HOCs now compose `frameProps.bodyStyle` over their generated defaults instead of silently replacing it, including cursor values; DistanceCartogram foreground rings and the north indicator also use the correct plot-relative coordinates with nonzero margins.
- **Physics settled rendering matches the live chart** — static Physics HOCs use the same mode-specific margins as their client siblings, include chart-owned chrome and projections, settle paced runs deterministically, and inject theme tokens only when a server theme is explicit. Crucible terminal snapshots now have effectively pixel-identical SSR/CSR geometry and color across all three browser engines.
- **Prototype-shaped identifiers are ordinary data** — ProcessSankey layout, packing, ordering, and cache records; Crucible components, products, relations, and metrics; and realtime palette/registry state now safely accept keys such as `__proto__`, `constructor`, and `toString` without mutation, omission, or inherited-value collisions.
- **Streaming resources terminate and invalidate correctly** — superseded force-layout work can stop without rejecting another chart's request, tile cache identities include provider / URL / device pixel ratio and recover from failed loads, progressive ingestion normalizes invalid chunk options, staleness uses the injected frame clock, and CSS color observers are installed only while subscribers exist.
- **Theme and canvas color behavior is stable** — dynamic theme preset lookup remains a supported string-keyed API, Heatmap canvas colors resolve CSS variables with readable label contrast, CSS cache invalidation no longer leaks global observers, and explicit zero stroke widths are preserved.
- **Release artifacts and CI are fail-closed** — package-surface generation is deterministic across dev/prod builds, internal/test declarations are pruned, mixed React facades carry the correct client boundary, API compatibility is checked against the previous tag, TypeDoc and docs-asset warnings are enforced, browser/machine baselines are release gates, benchmarks compare on one runner, and npm / Cloud Run / MCP Registry publication now verify the same exact version and package integrity in order.
- **Package and repository housekeeping** — aligned Size Limit plugins, updated the MCP SDK and audited transitive graph, removed stale generated archives/pages from the tracked root, and added guards for release-version, README, package-surface, and deployment metadata drift.

## [3.8.9] - 2026-08-04

### Added

- **Zoom-aware canvas resolution** — all Stream Frames now repaint when browser zoom, OS display scale, or display migration changes `devicePixelRatio`, even when CSS layout dimensions stay fixed. The new `maxDevicePixelRatio` chart/frame prop overrides the default desktop (3×) and coarse-pointer/small-screen (2×) backing-store caps for consumers that prefer high-zoom crispness over paint and memory cost. DPR / cap changes are **resolution-only** invalidations: retained geometry is re-rasterized without a full scene rebuild.
- **Per-axis extent modes for XY charts** — `frameProps.axes[i].extent` accepts `"nice" | "exact"` and overrides chart-level `axisExtent` for one axis. Tick generation, grid positions, y-domain padding, client SVG, and static SSR output resolve the same per-axis mode. Use chart-level `"exact"` (or an exact bottom axis) for a pinned time window, then `{ orient: "left", extent: "nice" }` so magnitude ticks stay rounded.
- **IANA adaptive time ticks** — `adaptiveTimeTicks(granularity, { timeZone })` accepts `"UTC"`, `"local"`, or any IANA id (e.g. `"America/Los_Angeles"`). Labels and calendar-boundary detection use that zone via `Intl`. Legacy `utc: false` still maps to local; `timeZone` wins when both are set. Default remains UTC for deterministic SSR.
- **First-class multi tooltip config** — `tooltip={{ mode: "multi", content? }}` enables multi-series hover and optionally supplies a custom renderer that receives unwrapped data with `allSeries` / `xValue` re-attached. Equivalent to `tooltip="multi"` when `content` is omitted; no separate `frameProps.tooltipMode` needed.

## [3.8.8] - 2026-08-04

### Added

- **ProcessSankey is a full temporal process chart, not a thin Sankey wrapper.**
  Layout is modular (mass simulation, packing/reuse, bonded multi-slot groups,
  crossing-min / inside-out / combined ordering, hug placement with post-scale
  geometry refine, quality metrics, and optional module Web Worker offload).
  Ribbons support feeder runway (`ribbonMinRun`, including `"auto"`), system
  in/out lifecycle cutouts, style-rules hatch fills, density-budgeted labels
  (`showLabels="auto"`), selection/linkedHover with `selectionDatum` raw/scene
  modes, and a push API via `useProcessSankeyPush`. Pure quality helpers
  (`diagnoseProcessSankeyLayout` / `Props` / `explainProcessSankeyLayout`) feed
  `diagnoseConfig`. SSR and CSR share `buildProcessSankeyScenes`.
  **`inventoryAtTime`** folds a ProcessSankey edge ledger into node stock at a
  given time (opening-stock lift for source-like nodes). **`toProcessSankeyTime`**
  is the shared domain/accessor/tooltip time coercion.
- **History-river docs examples.** `/examples/germany-still-becoming` and
  `/examples/united-states-drawn-together` tell vertical, time-down stock-and-flow
  stories on ProcessSankey (shared `ProcessRiverExampleLayout`, checked-in
  compact data projections, sync layout for deterministic docs paint). Integration
  and visual baselines cover hug placement and SSR/CSR parity.
- **A causal-process Sankey example.** `/examples/good-earth-lying-flat` uses a
  six-stage, vertical ProcessSankey to trace how modern security strategies can
  become risk, involution, precaution, and withdrawal. Carbon theming, claim
  lenses, confidence-aware ribbons, and incoming/outgoing `HatchFill` node
  junctions keep the interpretive argument explicit and inspectable.
- **Local adaptive time ticks** — `adaptiveTimeTicks(granularity, { utc: false })`
  formats labels and detects calendar boundaries in the runtime's local timezone.
  UTC remains the default so server-rendered charts stay deterministic.

### Changed

- **Network entry graph budgets** rise with ProcessSankey layout/worker surface
  (`semiotic` / `network` / `ai` gzip graphs). Capability, API-surface, llms,
  JSDoc (≥2 examples), and visual-baseline gates know ProcessSankey push and
  linked-hover burn-down status.
- **Dependabot bumps** for React Router 7.18.x alignment, Playwright, size-limit,
  Vite React plugin, testing-library, and setup-node 7.

### Fixed

- **Docs river examples** use the shared `process-river__*` shell classes and
  `layoutExecution="sync"` so Playwright source-route tests paint and stay free
  of worker/module-URL races in Vite. History-river demos share
  `HISTORY_RIVER_PROCESS_SANKEY` defaults, `ProcessRiverStageReader`, and
  scroll-linked stage selection; code snippets note that production apps should
  prefer `layoutExecution="auto"`.
- **ProcessSankey release hygiene**: dead helpers and unused types cleaned,
  showLabels schema enum is string-only (`"auto"`), file-size splits for
  ordering/packing, CI-friendly ordering budget, and refreshed visual snapshots
  for hug + process-sankey SSR/CSR sheets. Shared `toProcessSankeyTime` /
  `readChartAccessor`, pure `inventoryAtTime` ledger helper, and
  `ModuleWorkerSession` (force + ProcessSankey layout workers).
- **Stage-bound ProcessSankey nodes** can opt into `nodeSizing="max"`, holding
  their peak causal mass across an authored extent so same-stage handoffs no
  longer make a node visually smaller than an attached incoming or outgoing
  ribbon.
- **Custom multi-series tooltip context** — custom tooltip functions used with
  multi mode (`frameProps.tooltipMode: "multi"` or an equivalent multi hover path)
  retain hover-root `allSeries` and `xValue` metadata after the raw datum is
  unwrapped, matching the data available to the built-in multi tooltip.

## [3.8.7] - 2026-07-27

### Changed

- **A high-touch evaluation example makes the prove track inspectable.**
  `/examples/the-benchmark-is-a-chart-too` turns the completed 516-request
  GPT-5.6 compatibility baseline and its 603-request repeated follow-up into an
  evidence-first reading room. It separates answerable questions from correct
  abstentions, preserves the first-attempt failure matrix and cost/latency
  context, documents the scorer audit, and shows where the revised grounding
  payload and generation contracts held across repeated trials. Targeted result
  scoring now reports only submitted fixtures while retaining the available
  corpus size and distinguishes missing submissions from pending or otherwise
  unscored rows.
- **The HRA/WPP typology pilot now runs on the real kidney ASCT+B v1.6
  digital object.** A pinned generator produces a checked-in, workshop-ready
  artifact for the observed direct children of kidney, with ontology IDs kept
  as semantic keys, provisional cell-type review signals kept separate from
  measured counts, and a public `/interoperability/hra-wpp` walkthrough. The
  actual data exposed the pilot's first failure case: distinct ontology concepts
  share labels, while mixing parent and descendant rows turns hierarchy into a
  misleading rank. A focused regression test pins both corrections. A public
  workshop bundle now adds the exact kidney fixture, a 30-minute review
  protocol, response schema/template, explicit extension-vs-context decision
  rubric, and written co-sign template.
- **MCP `3.8.6` distribution is verified end to end.** The official
  `io.github.nteract/semiotic` Registry entry marks `3.8.6` latest, and stable
  Cloud Run revision `semiotic-mcp-server-00071-2rw` now serves the exact
  release with commit/build identity. The production smoke passes health,
  initialize, public tools, resources/build-info, render evidence, and schema
  retrieval. Its initialize assertion is now channel-aware: stable requires
  `semiotic` plus the exact package version, while nightly retains the
  commit-qualified `semiotic-nightly` contract.
- **MCP Registry publication now follows every release instead of one pinned
  version.** The reusable publisher derives the exact version from the checked-out
  package manifest, runs only after npm publication, and remains manually
  dispatchable for backfills. The local Registry gate now rejects a reintroduced
  literal version or a release workflow that stops calling the publisher. A
  source-controlled distribution inventory records canonical paths, stale
  secondary cards, and the distinction between Registry publication and
  assistant-vendor acceptance; the broken Smithery link and stale Glama badge
  are no longer promoted in the README.
- **SSR/RSC and accessibility positioning now matches the shipped surface.**
  README, SSR, and migration guidance consistently show non-streaming chart HOCs
  imported directly by a Next.js Server Component through Semiotic's client
  boundary; an app-owned wrapper is reserved for hooks, callbacks, browser
  state, or push-driven streaming. Accessibility language now states the EAA
  date and the infrastructure Semiotic supplies without claiming that a chart
  library certifies application-level legal compliance.
- **Physics charts now consume and produce linked hover.** The eight standard
  physics HOCs already resolved named selection stores over `body.datum`; their
  `StreamPhysicsFrame.onBodyHover` path now publishes the source datum through
  the shared hover store and clears it on leave. Authored wrapper bodies such as
  Gauntlet cores are unwrapped through `sourceDatum`, and frame-level hover
  callbacks still compose with the shared producer. Those eight charts now
  advertise `supportsLinkedHover: true`; `ChainReactionChart`, whose
  `selectedTaskIDs` is chart-specific, remains false. The capability gate
  recognizes the physics selection bridge so metadata cannot outrun behavior.
- **Accessibility audits now report the shipped texture surface accurately.**
  `perceivable.color-alone` and `flexible.textures-adjustable` recognize
  serializable `HatchFill` descriptors authored through `styleRules`, without
  treating one rule as proof every category has a redundant cue. The remaining
  warning is precise: texture assignment is not yet automatic, theme-aware, or
  exposed as a reader-controlled toggle.
- **`PhysicsPileChart` → `UnitPileChart`, `PhysicalFlowChart` → `PacketFlowChart`.**
  Both leaked the substrate into the user-facing name — nothing else in Semiotic
  is `SVGLineChart` — and "Physical" told a reader nothing about the reading
  protocol. The new names carry it: values *unitize* into countable bodies, and
  discrete *packets* travel authored routes. `PacketFlowChart` also gives the four
  flow names a rule: Packet = discrete items on routes, Process = stages with
  capacity, `FlowMap` = geographic, `SankeyDiagram` = static proportional.
  **The old names stay exported indefinitely** as deprecated aliases (same shape
  as the existing `GuantletChart` alias), and the pre-3.9.0 docs routes
  `/charts/physics-pile-chart` and `/charts/physical-flow-chart` still resolve.
  Registries (schema, validation, capabilities, MCP, server configs) carry only
  the canonical name, so `suggestCharts` can't recommend one chart under two
  names. `PhysicsChartNames.test.ts` pins all of this.

  Two names I did **not** change, correcting my own earlier claim:
  `ProcessFlowChart` — "Process" names the domain being visualized, not the
  substrate, exactly like `FunnelChart`; and `PhysicsCustomChart` — the four
  custom-layout escape hatches are named by frame family (XY / Ordinal / Network
  / Geo / Physics), which is the correct axis.

### Fixed

- **Static SVG output now preserves chart-level primitive styling.** Server
  configs apply `stroke`, `strokeWidth`, and `opacity` with the same precedence
  as their browser chart HOCs across hierarchy, network, ordinal, XY, and value
  charts instead of silently falling back to built-in outlines. Heatmap cell
  borders and heat-cell opacity now reach SVG output as well. Focused
  SSR-to-browser fixtures cover treemap and chord primitives, Likert styling,
  and heatmap borders across Chromium, Firefox, and WebKit.
- **Horizontal legends no longer overlap axis ticks or titles.** Browser and
  static renderers now reserve a shared axis-chrome gutter before placing top
  or bottom categorical and gradient legends, including XY, ordinal, heatmap,
  minimap, and realtime histogram paths. `legendLayout.axisGutter` exposes an
  exact override; setting it to `0` preserves plot-edge placement when that is
  intentional.
- **Value components no longer appear to inherit chart-HOC props in agent
  guidance.** The common-prop section now states its boundary before the chart
  catalog, and the generated BigNumber behavior contract tells agents to
  validate against the value-component schema and remove `title`,
  `accessibleTable`, and other inherited chart-HOC props. The first-try fixture
  revision records this guidance change without rewriting the published 7/9
  `gauge-static` follow-up result.
- **Targeted evaluation summaries no longer label every unscored row as a
  missing submission.** Reports now expose `unscored` separately from
  `missingSubmissions`, so a queued or pending response remains visible without
  implying that its model output was omitted.
- **Runtime reduced-motion changes no longer fast-forward physics simulations.**
  Entering the settled path clears the animation clock in both synchronous and
  worker modes; a preference change that arrives during worker work is replayed
  afterward. Returning to animation therefore starts with a zero delta instead
  of applying all wall-clock time elapsed while reduced motion was active.
- **`ChainReactionChart` task tiles no longer overlap.** Tasks sharing a lane
  *and* a dependency depth were nudged apart by `min(18, taskHeight * 0.3)` while
  staying full height, so a 58px tile shifted 17px overlapped its neighbour by
  41px — unreadable in any real plan, where several lanes carry 2–3 tasks at the
  same depth. The stack is now sized from the tile height: tiles shrink to fit
  their level band (floor 22px) and step by that height plus a gap, so they never
  collide and never drift into the neighbouring depth.
- **`ChainReactionChart` lane labels no longer collide with the chart title.**
  They were pinned at `y=23`, the same band the frame draws the title in. They
  now derive from the topmost task, so they sit just above the first row of tiles
  regardless of size.
- **Physics: `prefers-reduced-motion` now reaches the settled end state.** A
  settle only admitted the spawns already due at `t=0` and never advanced
  simulated time, so a reduced-motion reader of a paced physics chart saw one
  body while the projection overlay reported the full count (measured:
  `GaltonBoardChart` with 60 rows rendered 1 ball), and elapsed-time event tapes
  — `GauntletChart`'s gates, `ChainReactionChart`'s dependencies — never fired
  at all, leaving the settled projection reporting the *authored start* rather
  than the outcome. `PhysicsPipelineStore` settles now advance `elapsedSeconds`
  per step and re-check due spawns inside the loop, so `initialSpawnPacing`,
  per-datum `spawnAt`, and time-driven event tapes all complete. Both settle
  entry points share one loop (`physicsPipelineSettle.ts`) so they cannot drift
  apart again. `StreamPhysicsFrame` additionally re-settles while the store
  reports pending work (bounded), because reduced motion never schedules a
  second frame and event-tape charts spawn bodies from `onTick`.
- **Physics chrome and projections now track the theme.** Ten physics modules
  (plus `MobileChartContainer`, `SentenceFilter`, `IntentMark`) referenced CSS
  variables the library never emits — `--semiotic-accent`, `-negative`,
  `-positive`, `-background`, `-text-primary`, `-text-muted`, `-muted`,
  `-highlight`, `-fg` — a shadow vocabulary for real roles (`primary`, `danger`,
  `success`, `bg`, `text`, `text-secondary`, `selection-color`). Their fallback
  hex always won, so the settled projection — the layer the docs designate as
  *the chart* — was the one layer that ignored `ThemeProvider` and dark mode.
  All now point at real roles, keeping their previous hex as the fallback so
  untouched (unthemed) rendering is unchanged. A new vocabulary test diffs every
  referenced `--semiotic-*` name against what `themeToCSS` emits, with an
  allowlist for genuinely consumer-set knobs, so the class can't return. The last
  holdout, `--semiotic-on-primary` in `MobileStandardControls`, now reads
  `--semiotic-bg` — the contrasting surface for text on a primary-filled pill,
  which inverts correctly in dark themes instead of pinning white against a light
  primary. No phantom tokens remain.

### Added

- **One-surface Stage C conference demo.** The local
  `/intelligence/conference-demo` route now composes the October talk's full
  “question to a chart you can defend” path: ranked suggestions, deterministic
  refusal, declared production scale, governed audience, captured-model variant,
  the KStreams custom-chart escape, pinned server-render evidence, live reader
  grounding, and JSX handoff. Interactions record a fresh typed conversation arc
  that can be downloaded for rehearsal review. The committed recovery is now a
  normalized 13-event Playwright rehearsal arc rather than a hand-authored
  substitute. The talk-demo browser contract preloads the custom-chart chunk
  under throttling, takes the browser fully offline, and then exercises every
  beat with external requests and sockets blocked.
- **Conference recovery recording package.** A reproducible Playwright capture
  produces an MP4, candidate/variant/handoff keyframes, the live typed arc, and
  a manifest with byte counts and SHA-256 digests. The conference page exposes
  the checked-in fallback, and a focused asset test authenticates all four
  files plus the required refusal, audience, evidence, grounding, and export
  events.
- **Prove-track evaluation substrate.** `evals/first-try` now carries 22
  generation prompts across static and push modes plus three guard cases, with
  first-attempt and post-repair scoring against validation, diagnostics, and
  `renderChartWithEvidence`. `evals/grounding` carries 10 rendered charts, 50
  answerable/unanswerable questions, PNG and `buildReaderGrounding` artifacts,
  and a three-condition 150-trial expansion. Both suites have provider-result
  schemas, pinned run metadata, raw/summary output, and local regeneration and
  integrity checks. A spend-capped, resumable OpenAI Responses runner now reads
  credentials from the environment or macOS Keychain, disables provider
  storage, records hashes instead of raw outputs, estimates locked-rate cost,
  and backs off across TPM/HTTP retry signals. The first complete live run
  issued 516 requests across `gpt-5.6-sol`, `gpt-5.6-terra`, and
  `gpt-5.6-luna` for $2.2792. First-try scores were 21/22, 17/22, and 17/22.
  Grounding's combined PNG-plus-payload condition beat PNG alone for Sol
  (45/50 versus 43/50) and tied it for Terra (45/50) and Luna (44/50), but did
  not improve answerable-question accuracy. A paired manual audit hardened the
  provider-neutral scorer before publication: explicit passive abstentions are
  recognized, answerable abstentions cannot pass by repeating an expected
  label, numeric matches use token boundaries, and reports carry a scoring
  revision. The published evidence therefore supports an abstention benefit
  for Sol, not the stronger expected claim that the payload closes an
  answerable chart-reading gap.
- **Typed refusal and render-proof conversation events.**
  `proposal-refused` records the deterministic gate, reason codes, and repair
  alternatives; `render-evidence` records mark count, emptiness, and render
  warning codes separately from the weaker fact that a render was attempted. The
  event vocabulary moved into a focused type module while the existing store,
  sinks, replay, and import path remain backward compatible. The Variant
  Discovery docs now install and clean up a real hand-written
  `registerVariantDiscovery` proposer over committed bimodal data, explicitly
  distinguishing `source: "model"` provenance from a live model call.
- **Experimental VACP 0.1.0 interoperability bridge.**
  `unstable_createSemioticVACPBridge` at the neutral
  `semiotic/experimental/vacp` subpath exposes Semiotic chart grounding as a
  dependency-free, structurally typed VACP capability/state/action surface:
  stable graph references, scoped full-or-delta state, complete column
  discovery with bounded summaries, validated point/interval selection,
  unambiguous navigation, and explicitly registered custom actions.
  `unstable_SemioticVACPBridge` binds that facade to live `LinkedCharts`
  selection and observation stores without rendering UI. The React binding
  installs only after a client commit; the explicit installer refuses a server
  process global and any foreign page global, then removes only the bridge it
  installed.
- **Adopter-ready IDID v0.1 portability kit.** The three library-neutral JSON
  Schemas and six canonical worked fixtures ship at documented
  `semiotic/spec/v0.1/*` resource paths, with Draft 2020-12 and dependency-free
  validation coverage. The spec guide now documents the
  paper/runtime annotation union, exact stretch-pick admission rule, npm
  CJS/ESM imports, and a core-vs-extension typology crosswalk. The standalone
  Vega-Lite binding preserves capability/audience metadata and annotation
  provenance through its strict attach/read round trip while ordinary
  Vega-Lite renderers safely ignore the namespaced `usermeta.idid` block.
- **Safe activation of transported capability policy.**
  `unstable_bindPortableCapability` validates a carried descriptor, resolves it
  against an explicitly supplied host capability, and overlays its rubric,
  intent scores, variants, caveats, and mobile contract while retaining the
  host's executable `fits`, `buildProps`, numeric, scale, and quality gates.
  Structured refusal diagnostics cover invalid, unresolved, and mismatched
  descriptors. The Vega-Lite portability demo now routes both carried
  capability policy and audience metadata through `suggestCharts`.
- **`ChainReactionChart` is now a registered chart.** It shipped exported from
  `semiotic/physics` with zero registry presence — no chart spec, capability
  descriptor, `semiotic/ai` export, MCP registry entry, docs page, nav entry, or
  CLAUDE.md mention — so it silently skipped schema validation, `suggestCharts`,
  MCP, and the docs-coverage gate. All of those now exist, plus an SSR test
  asserting the HOC path derives the *settled* task state (a blocked prerequisite
  leaves its dependents unarmed) with no simulation. Its `serverChartConfigs`
  exclusion is documented: the settled reading is an authored overlay over zero
  bodies, so a body-counting config would report an empty scene.
- **`/examples/chain-reaction` — "The Release Machine".** The page existed but was
  routed nowhere, so it never shipped. It now does: two coordinate systems over
  one authored dependency graph — an `intervalLanesLayout` swimlane answering
  *when and who*, then `ChainReactionChart` re-plotting the same rows by
  dependency depth so a blocker's downstream reach becomes the reading. Its
  centerpiece swimlane was ~20 lines of hand-rolled SVG (hardcoded palette, 7px
  labels, a magic `/17` day scale, `index % 3` fake sub-track packing); that is
  now the shipped recipe, so bars are real hit-tested marks with keyboard nav,
  tooltips, a data table, and correct interval packing. Landed through all five
  example registries plus the nav.
- **Registry-independent chart-registration gate.** `check:surface-parity` now
  walks entry-point chart exports from the filesystem and requires each to be in
  `CHART_SPECS` or explicitly allowlisted. Every other check in that script
  derives its expectations *from* the registry, so a chart absent from the
  registry was invisible to all of them. This is the check that would have caught
  `ChainReactionChart` on day one.
- **Terminal-state contract for event-tape physics charts.** A tape-driven chart's
  end state must be computable from authored inputs with no simulation, because
  that pure result is what reduced motion, SSR, snapshot export, and
  `describeChart` receive. `CrucibleChart` and `ChainReactionChart` already
  satisfied it; `GauntletChart` did not. New
  **`resolveGauntletTerminalStates`** / `resolveGauntletTerminalState`
  (`semiotic/physics`) fold the authored tape, mirroring the live tick's effect
  order — with a regression test asserting the pure result equals a real
  simulated run. That test also surfaced and now documents a real property of the
  metaphor: with `crashDetection` armed (the default), physics is a *second*
  outcome source no pure fold can predict, so the pure result is "what the plan
  earns on paper". Pass `crashDetection={false}` for a fully authored reading.
- **Physics stage-geography kit** (`semiotic/physics` + `semiotic/recipes`).
  `physicsStageGeography` names the **charge → apparatus → destinations**
  structure every physics chart had been re-inventing locally (Gauntlet
  `startX`/`socketX`/`graveyardX`, Crucible `chamber`/`mouth`/`outlets`; Galton
  bins and Pile tubes independently wrote the *same* lane formula). Companions:
  `physicsStageColliders`, `physicsChargePoint`, `physicsDestination`,
  `describePhysicsStageGeography`. Authoring vocabulary for new charts and
  `PhysicsCustomChart` layouts — shipped charts keep their layouts, and tests pin
  the builder to their exact lane math so anything built on it lands in the same
  visual family.
- **Physics family contracts filled in.** `seed` on `GauntletChart` (the only
  physics HOC missing it); `rerunMS` on `EventDropChart`, `PhysicsPileChart`,
  `ProcessFlowChart`, and `PhysicalFlowChart` (it was on 4 of 8); plus standard
  `selection` inputs across all eight registered physics HOCs. `selection`
  accepts either a `{ name }` store config or a resolved
  `{ isActive, predicate }` body predicate; the store's datum predicate is
  lifted over `body.datum`, so chrome bodies (walls, pegs, tubes) never match a
  data selection. The `linkedHover` prop is retained as groundwork, but the
  capability remains false until body hover is wired to its producer callback.
  `GaltonBoardChart` and
  `PhysicsPileChart` also declare capability `variants` (observed vs mechanical;
  projected vs units-only) — no physics chart had any.
- **Settled ledger (`semiotic/experimental`).** `buildPhysicsSettledEvidence`
  now reports `queuedCount`, `sedimentedCount`, and a `warnings` array, plus an
  optional `ledger` when the caller declares its `charge` (the total bodies the
  chart claims entered). Every physics chart shares one deep structure — a
  charge enters, an apparatus routes it, destinations hold it at rest — so they
  all owe the same invariant: every charged body is accounted for in exactly one
  place. `PHYSICS_QUEUE_UNDRAINED` and `PHYSICS_LEDGER_MISMATCH` surface a
  violation, and the SSR renderer declares `initialSpawns.length` as its charge
  so `renderChartWithEvidence` reports both warnings for physics charts.

## [3.8.6] - 2026-07-23

### Added

- **`BumpChart`** (`semiotic/xy`). A ranking chart: each x-column ranks its
  series by `yAccessor`, and rank becomes vertical position. Set `ribbon` to
  encode the original magnitude as a true perpendicular-offset ribbon width
  (following the d3.svg.ribbon approach) instead of a fixed-width line — both
  modes share the same sampled centerline, so `animate` tweens only the width
  during a line↔ribbon toggle. `highlightTop` colors just the N best series by
  mean rank and greys the rest via `neutralColor`. Exports `BumpChart` and the
  pure `rankBumpData` helper plus its types. Ships with SSR, AI schema/metadata
  and MCP-registry registration, and a docs page.
- **`AreaChart` `semanticLine`.** A new prop (default `true`) paints hard,
  value-banded color segments along an area's top stroke wherever the value
  crosses a `semanticGradient` threshold — the stroke counterpart to the
  semantic fill. A shared segment-splitter guarantees canvas and SVG render
  identical bands.
- **`legendLayout.sideGutter`.** Reserves space between a side (left/right)
  legend and the plot-adjacent axis chrome (ticks, titles), applied
  consistently across the client and SSR renderers. `MultiAxisLineChart`
  auto-sets a 70px dual-axis default; override via `frameProps.legendLayout`.
- **`legendDistance`.** Controls the gap between the plot and its legend, with
  dynamic content-measured side-legend width and margin estimation.
- **Unified gradient config + exported types.** `gradientFill`, `lineGradient`,
  and `semanticGradient` now all accept a single
  `{ stops: [{ offset, color?, opacity? }] }` shape (legacy shorthands still
  work); `GradientConfig`, `GradientStop`, and `SemanticGradientInput` are
  exported from `semiotic` and `semiotic/xy`.
- **Data Viz for Dummies II–VI.** Five new scrollytelling example pages
  expanding coverage across advanced XY, ordinal, network, geo, and physics
  patterns.

### Changed

- **Default legend distance reduced from 12px to 10px** across the client and
  SSR paths, tightening automatic side/top margin reservations and the
  legend-tight diagnostic threshold.
- **Legend placement no longer clamps to a minimum on-canvas offset.** Numeric
  margins are now authoritative for legend position (matching SSR), so a
  numeric `margin` smaller than the legend needs can push it partly off-canvas.
  Rely on auto-margins (omit `margin`) or size the margin to the legend.
- **`DistanceCartogram` fractional `lineMode`** now repositions flow-line
  endpoints and interpolates intermediate vertices by arc length; previously
  fractional lines were left un-repositioned.
- **Legend creation/interaction logic split** into a dedicated hook module,
  re-exported from the shared hooks entry (no import changes).
- **Removed the internal `semanticGradientToColorStops` export** (the
  `SemanticGradientStop` type alias is retained).

### Fixed

- **`renderChart` / SSR:** `frameProps` overrides now take precedence over mode
  defaults, so e.g. `frameProps={{ showAxes: false }}` is honored in server
  rendering.
- **Geo `DistanceCartogram`:** corrected radial interpolation so geography is no
  longer pushed out of the plot at partial `strength`, and clamped `strength`
  to `[0, 1]` with a NaN guard.
- **Physics kernel:** a body resting only against a side wall (or a sideways
  sleeping neighbor) no longer falsely counts as supported/sleeping, so it
  keeps settling.
- **SSR/static legend parity:** aligned static and client legend positioning,
  including gradient legend label alignment; resize remaps now rescale semantic
  area stroke color bands.

## [3.8.5] - 2026-07-22

### Added

- **`CrucibleChart`.** A new physics-backed HOC (`semiotic/physics`) where
  bounded peer components undergo authored `phases` and `events`, form
  declared `products`, and settle into reason-labelled `outlets` with source
  lineage — the ledger/projection is authoritative, motion never infers
  classification, timing, membership, loss, or routing.
  `buildCrucibleProductEvents(...)` is pure authoring sugar for
  `combine → contribute* → complete-product`. The ref handle's `replay()`
  atomically restarts the deterministic tape mid-run; `reset()`
  restores-and-pauses. Ships with SSR support, AI/schema registration
  (`CrucibleChart.capability.ts`), and full test coverage.
- **Word Trails recipe.** `wordTrailsLayout` (`semiotic/recipes`) is a
  quantitatively anchored word-cloud layout: column = category, segment =
  ordered vertical position, weight = font size, with overlap-free stable
  placement. `wordTrailsProgressiveReveal(...)` fades future/past segments
  without reflow for scrollytelling-style reveals.
- **Net Ensemble recipe.** `netEnsembleLayout` (`semiotic/recipes`) lays out
  ensembles of disconnected/trivially-connected DAGs as small multiples in
  motif bands — splitting into weakly-connected components, classifying each
  by directedness (single sink vs. branching), and grouping order-isomorphic
  motifs via Weisfeiler–Leman fingerprinting. `analyzeNetEnsemble(nodes,
  edges)` is the pure headless census with no rendering. Demo at
  `/recipes/net-ensemble`.
- **DistanceCartogram strip layout.** A new `cartogramLayout: "radial" |
  "strip"` prop adds a Langren-style 1D cost-axis layout (origin left, cost
  right), used automatically in `mode="sparkline"` and available in any mode.
- **ForceDirectedGraph node/edge stroke separation.** `nodeStroke`/
  `nodeStrokeWidth` (node-only outline) and `edgeColor`/`edgeWidth`/
  `edgeOpacity` (edge-only stroke) let a caller style nodes and edges
  independently; the generic `stroke`/`strokeWidth`/`opacity` props continue
  to style all marks uniformly. Precedence per property: specific > generic >
  built-in default.
- **`RenderEvidence` exposes the resolved margin and plot rectangle.**
  `renderChartWithEvidence` now returns `margin: {top,right,bottom,left}` and
  `plot: {x,y,width,height}` — the actual geometry Semiotic used *after*
  auto-reservation (e.g. a legend), matching exactly where the SVG's
  `data-area` group is translated. A caller hand-drawing an SSR overlay no
  longer has to guess or conservatively bail when it can't reconstruct the
  plot rectangle from its input margin alone.
- **Chart-aware numeric data audit.** `semiotic/ai`, `semiotic/ai/core`,
  `semiotic/utils`, and `semiotic/utils/core` now export `auditData`,
  `formatDataAudit`, `profileNumericFields`, and `toDataAuditNotifications`.
  Serializable `numericContracts` on chart
  capabilities detect non-finite/non-numeric values, zero-span or single-row
  domains, invalid log inputs, negative size geometry, unsafe normalized or
  part-to-whole totals, and scale-dominating outliers with bounded row evidence.
  `diagnoseConfig` inherits the checks, schema-driven docs playgrounds show a
  live Data Truth Lens, and `ChartContainer dataAudit` can surface findings in
  its existing accessible notification bell.
- **Data Viz for Dummies example.** A scrollytelling example organizes seven
  chart families by a two-way taxonomy (data structure vs. analytical task)
  through a fictional basketball season.

### Changed

- **Frame-batched network ingestion.** Sequential `StreamNetworkFrame.push()`
  calls now share one layout pass per animation frame instead of recomputing the
  whole layout for every edge. `pushMany()` absorbs pending single-push layout
  work into its synchronous batch; reads/mutations flush first, and `clear()`
  cancels uncommitted layout work so imperative semantics stay deterministic.

### Fixed

- **`renderChart` honors custom `svgAnnotationRules` server-side.** A chart's
  `svgAnnotationRules` (top-level or `frameProps`) now runs during static/SSR
  rendering the same way it does on the client — custom annotation shapes
  (endpoint bulbs, hover guides, bespoke glyphs) no longer silently vanish from
  `renderChart`/`renderChartWithEvidence` output. Passed through for XY,
  ordinal, network, and geo static render paths alike.
- **SSR annotation context now infers `frameType` from scales/projection,
  matching the client overlay.** A non-ordinal static render (geo, bare
  network) no longer advertises a default vertical ordinal `projection`,
  which could make a custom `svgAnnotationRules` rule branching on frame type
  resolve incorrectly server-side.
- **`frameProps` escape-hatch overrides for `showAxes`/`showLegend`/
  `showLabels`/`showGrid`/`xLabel`/`yLabel`/`categoryLabel`/`valueLabel` no
  longer silently dropped in `renderChart`.** The static common-prop builder
  used to reassert each of these from the mode-resolved default *after*
  spreading `frameProps`, clobbering an explicit override the live HOC
  otherwise honors (frameProps spreads last there). A chart passing
  `frameProps={{ showAxes: false }}` (or any of the above) server-side now
  renders identically to the live component instead of always showing the
  mode's default axis/label chrome.
- **Ordinal `x-threshold` annotation now renders in SSR.** On a horizontal
  ordinal chart (bar, swimlane, etc.) the value axis IS the x axis, but the
  static renderer never populated an XY-style `scales.x` for ordinal frames,
  so `x-threshold` always silently dropped — while the client (`OrdinalSVGOverlay`)
  already resolved it correctly against the r-scale. `x-threshold` now mirrors
  the same orientation-aware resolution `y-threshold` already had.
- **`profileNumericFields` no longer misclassifies dirty-numeric strings.**
  Whitespace-only strings (`"  "`) now count as missing rather than
  non-numeric, and an explicit `"NaN"`/`"Infinity"`/`"-Infinity"` string now
  counts as a non-finite hazard rather than being lumped in with unparseable
  garbage — distinguished from garbage (which also parses to `NaN`) by the
  literal token, not the parsed value.
- **`PhysicsSettledSVG`'s `renderBodySVG` now receives the resolved
  `idPrefix`.** A custom body renderer emitting its own `<defs>` (a
  `<filter>`, a gradient) can namespace those ids — SVG ids are
  document-global, so without this, two settled-physics SVGs embedded in one
  document could collide and mis-apply each other's filter.
  `CrucibleChart`'s settled-product glow filter now uses it.

## [3.8.4] - 2026-07-19

### Added

- **Sequence diagram kit.** `semiotic/recipes` now exports `layoutSequence`
  (linear spines, span-arc packing, shared-edge partition) alongside
  `layoutChipStrip`, `packSpanLevels`, `scaleArcBand`, `spanArcPath`, and
  `partitionSharedEdges` for hand-built sequence and span layouts.
- **Grid observatory recipe + example.** A new "The Grid Is the Real AI
  Infrastructure" example ships with a reusable `gridObservatory` recipe module
  (fuel-stack series, reserve-margin snapshots, threshold bands, and event
  annotations) exported from `semiotic/recipes`.
- **Report-style example.** The Semiotic Standard example gained a
  report-oriented "Plate C" layout demonstrating inline, context, and table
  chart deployments, and the Analyst Adventure example gained a secret-warp
  room and expanded Forecast Vault interaction.
- **Recipe chrome helpers.** `recipeChrome` adds `hullFromBoxes` (and the
  `HullBox` type) for convex-hull enclosures around grouped marks.

### Changed

- **Physics pipeline refactor.** Overflow eviction and quiescence tracking were
  extracted into dedicated modules. Settling now recognizes sustained
  quiescence as `atRest` in addition to full sleep, so simulations settle and
  rerun reliably even when a straggler or tethered body never formally sleeps
  (GaltonBoard with many balls, GauntletChart force-held properties). Gauntlet
  chrome now gates to a compact layout and pop bursts scale with body size.
- **Network scene-rebuild stability.** `StreamNetworkFrame` uses a shared
  `rebuildSceneNow` path that avoids duplicate scene builds during hydration,
  keeps post-layout/ingest scene state current, and syncs hover/particle color
  caches from the authoritative scene fills.
- **Leaner entry graphs.** Brush overlays for MinimapChart and
  ScatterplotMatrix (and the ordinal/XY brush overlays) are now lazy-loaded,
  and a chunk-aware bundle-size gate guards the reduction.
- **SVG serializer split.** Ordinal scene-node SVG rendering moved into
  `SceneToSVGOrdinal` with shared helpers in `sceneToSVGShared`, keeping SSR
  alignment intact under the file-size limits.
- **Small-mode histograms.** Histogram sparkline category padding now defaults
  to 0 for readability at small sizes.
- **Schema/capability metadata.** ProcessSankey, PieChart, and related
  capability and validation metadata were refreshed so suggestions and prop
  validation reflect the current API.

### Fixed

- **SSR/CSR render parity.** `renderChart` and static SVG output now match the
  browser for mixed line+area fills, semantic gradients, line bands, pie/donut
  start angles, swimlane value extents and hatch fills, treemap `colorBy` and
  parent labels, range-mode candlesticks, streamgraph (`baseline="wiggle"`)
  stacked areas, hierarchy and network styling, open-ended band annotations,
  and the LineChart series features (`forecast`, `anomaly`, `directLabel`,
  `gapStrategy`, `showPoints`), Sankey `styleRules`, and top-level
  `autoPlaceAnnotations`. Regressions are guarded by dedicated parity tests.
- **Annotation editorial visibility.** Retracted and superseded annotations are
  now hidden consistently across the client and server render paths.
- **Imperative ref stability.** The shared imperative handle and ordinal
  `replace` support were stabilized across re-renders.

## [3.8.3] - 2026-07-17

### Added

- **Narrative examples.** Added Earthquakes and Europa Languages examples,
  including deterministic data fixtures and example-gallery previews.

### Changed

- **Browser/server rendering alignment.** Browser, static SVG, and MCP render
  paths now share chart-mode defaults, line and geo styling, legend layout,
  temporal histogram configuration, and specialized network, geo, gauge, and
  custom-chart rendering behavior.
- **SSR parity coverage.** Replaced the redundant SSR/CSR screenshot matrix
  with semantic markup and targeted geometry assertions, while retaining the
  dedicated cross-browser visual suite.

### Fixed

- **Docs example route smoke test.** The route contract now targets the
  `ExamplePageLayout` title specifically, and the Earthquakes dashboard uses a
  nested heading level instead of duplicating the page's H1.

## [3.8.2] - 2026-07-16

### Fixed

- **MCP accessibility contract.** Chart schemas, validation, repair guidance,
  accessibility audits, and `getChartSchema` now consistently expose the
  direct `title`, `description`, `summary`, and `accessibleTable` props.
  `improveChart` returns suggested accessibility prose separately with its
  canonical location, while `auditChart` no longer credits unsupported text.
- **Public `getChartSchema` output.** The hosted five-tool profile now declares
  and returns structured results for component lists, component schemas, and
  unknown-component errors, including direct and `ChartContainer` accessibility
  guidance.

## [3.8.1] - 2026-07-15

### Fixed

- **Stateless MCP HTTP rendering.** A normally completed request body no longer
  cancels render work; hosted `createChart` rendering is verified to return
  `status: "render-proven"` with SVG and render evidence.

### Changed

- **MCP HTTP health endpoint.** `GET /health` is the supported health and
  deployment-identity endpoint; the unnecessary `/healthz` alias was removed.
- **Hosted release channels.** Nightly continues to validate `main`; stable
  deployments remain separately release-pinned to the published npm package.

## [3.8.0] - 2026-07-11

### Added

- **`StreamPhysicsFrame` and physics process runtime.** A deterministic,
  streaming physics frame for data stories where motion is the mechanism:
  sampling, lateness, queues, routing, collision, threshold crossing, and
  accumulation. It includes resident worker execution; running/paused/settled
  lifecycle; chart-derived colliders, regions, portals, absorption, forces,
  annotations, selection, observations, semantic interaction, and an imperative
  control surface; optional Matter and Rapier adapters; capacity queues, finite
  service-resource pools, service-level and dependency-gate controllers,
  journey ledgers, reference envelopes, and trace comparison; accessible
  settled projections and tables; deterministic SVG/evidence output and
  server-stepped animated GIF frames; plus EventDrop, Galton board, gauntlet,
  pile, collision, physical-flow, process-flow, and custom physics HOCs.
- **ChartContainer notifications.** New `notifications` prop surfaces
  chart-level notices that have no single mark to anchor to (a data-pitfalls
  or accessibility-audit finding about the whole chart, an unplaceable
  data-quality result) and custom user-authored notes. They collapse into a
  single severity-colored toolbar **bell with a count badge** — the bell
  adopts the icon and color of the most severe visible notice — and clicking
  it opens a **popover** with the dismissible cards, so a notice arriving or
  being dismissed never reflows the chart body. Each `ChartNotification` is
  `{ id?, level?, title?, message, source?, dismissible? }`; levels (`info` |
  `success` | `warning` | `error` | `neutral`) resolve through the theme's
  semantic role CSS variables, a screen-reader-only `aria-live="polite"`
  region announces the current count + most-severe level so notices arriving
  while streaming are still voiced with the popover collapsed, and dismissal
  is tracked internally by `id` with an `onNotificationDismiss` callback for
  host stores/telemetry. Semantic class hooks:
  `semiotic-chart-notifications` (wrapper), `-toggle` (bell), `-badge`,
  `-popover`, and `semiotic-chart-notification` + `--{level}` /
  `-source`/`-title`/`-message`/`-dismiss` (cards). Types exported from
  `semiotic` and `semiotic/ai`; demonstrated on the Chart Container feature
  page and the Chart Clinic example.

- **Worker-based force layout.** ForceDirectedGraph gains `layoutExecution`
  (`"auto"` default | `"worker"` | `"sync"`), `layoutLoadingContent`, and
  `onLayoutStateChange`; in `auto` mode, layouts whose estimated cost
  (`iterations × (nodes + edges)`) exceeds a threshold settle in a short-lived
  module Web Worker and fall back to the synchronous path when workers are
  unavailable. New `forceLayoutAsync()` (Promise sibling of the `forceLayout`
  recipe, identical deterministic output) and `useForceLayout()` (React wrapper;
  SSR and first hydration stay synchronous for markup parity, and settled
  positions are memoized by graph identity + options so remounts don't re-enter
  a loading state). Ships a packaged `forceLayoutWorker.js` asset — CSP
  deployments need `worker-src 'self'`.
- **`x-band` annotation.** Full-height vertical shaded region (`x0`, `x1`,
  `fill`, `fillOpacity`, `label`) for marking eras/phases, rendered by both the
  canvas annotation rules and static SSR output; annotations with a missing
  bound are skipped in both.
- **`intervalLanesLayout` `minBarWidth`** (default 2): zero- and short-duration
  intervals stay visible and hoverable on long domains.
- **Custom-layout readback: `ref.current.getCustomLayout()`.** All four custom
  chart HOCs (XY/Ordinal/Network/Geo) expose the most recent `layout(ctx)`
  result on their ref, beside `getData()`/`getScales()` — hosts that need the
  computed placement (stats readouts, inspectors, validation) no longer re-run
  the layout function themselves. `null` before the first layout or on
  built-in chart types.
- **`unwrapDatum` also unwraps `.datum` nesting** (some interaction payloads
  nest the raw object there rather than under `.data`), and is now documented
  as the single unwrap path for both `onObservation` and
  `frameProps.tooltipContent` values.

### Changed

- **Force layout model overhauled** (degree-aware charge, degree-normalized link
  strength, radius-aware collision, weaker centering; the `forceLayout` recipe is
  now backed by d3-force). Layouts settle to better-spread positions, but the
  same seed produces *different* geometry than earlier 3.x betas — regenerate
  position-pinned snapshots. `forceStrength` documentation was corrected to its
  actual link-attraction semantics, and its response curve changed with the new
  model, so hand-tuned values may need revisiting.
- **`intervalLanesLayout` packs in rendered-pixel space**, so the `minBarWidth`
  floor and inclusive `end + unit` extension can no longer overlap a same-track
  neighbor (previously visible as darker doubled fills when one interval ended
  the same unit the next began).
- **DataPitfalls and GoFish adapters remain experimental.** The DataPitfalls
  bridge is exposed from `semiotic/experimental` as
  `unstable_toDataPitfallsChain` / `unstable_buildDataPitfallsBridge`, with
  return-path helpers for DataPitfalls PR #35 reports:
  `unstable_toDataPitfallsNotifications` for chart-level findings and
  `unstable_toDataPitfallsAnnotations` for host-anchored Semiotic v3
  annotations. The GoFish DisplayList adapter remains `unstable_fromGofishIR`
  on the same endpoint. Neither adapter is part of the stable API surface yet.
- **Force layout worker session.** `runForceLayoutWorker` reuses a long-lived
  `ForceLayoutWorkerSession` (request IDs, no spawn/terminate per layout),
  matching the physics worker lifecycle. Abort cancels the pending request
  without killing the shared worker.
- **Growing-window default cap.** `windowMode: "growing"` now defaults
  `maxCapacity` to **100_000** (was 1_000_000). Dev builds log a one-time
  warning when the buffer first crosses 50_000 points.
- **`world-atlas` is an optional peer.** Built-in reference geographies still
  work when the package is installed; consumers who never call
  `resolveReferenceGeography` no longer take it as a hard dependency.
  (Still a devDependency for tests/docs.)
- **Library build target** raised from `es2015` to **`es2020`**.
- **CI:** full gate suite runs once on Node 22; other engines run a smoke
  matrix (install, dist, vitest, typecheck).
- **size-limit** budgets added for `physics`, `server`, `ai`, `recipes`,
  `utils`, and `value` entry points.
- **Stream frames memoized:** `StreamXYFrame`, `StreamOrdinalFrame`,
  `StreamNetworkFrame`, `StreamGeoFrame`, and `StreamPhysicsFrame` are
  `React.memo`-wrapped so parent re-renders with stable props skip the
  frame body.
- **Interaction canvas idle skip** on XY and Geo (one clear when hover ends).
- **Shared `frameThemeColors`** module for version-cached theme/background
  resolution (StreamXYFrame uses it; other frames can adopt the same helper).
- **`RingBuffer.resize`** uses `slice` for shrink (avoids O(n²) `shift` loops
  when a growing window hits its cap).
- **`pipelineIdentityOps`** shared helpers for id-keyed remove/update paths.
- **Shared `paintCanvasBackground`** helper used by XY / Ordinal / Network / Geo
  frames (CSS-var-safe fill, transparent + backgroundGraphics opt-outs).
- **Network dirty-canvas path:** full clear/redraw only when data, transition,
  particles, encodings, or continuous animation need it — annotation-only rAF
  retries no longer thrash the data canvas.
- **Root entry diet:** physics HOCs (`GaltonBoardChart`, `GauntletChart`,
  `PhysicsPileChart`, etc.) are **no longer exported from `semiotic`**. Import
  from `semiotic/physics` (or `semiotic/ai` for tooling). Measured full
  package entry ~233 KB gz (was ~296 KB gz).
- **XY decay/pulse** share a version-cached datum→index map
  (`buildDatumIndexMap`) so continuous frames do not rebuild the map twice.
- **Geo dirty-canvas path:** hover-only repaints skip the data canvas and
  only update the interaction layer.
- **Shared `paintNeeds` helpers** (`needsDataCanvasPaint` /
  `needsInteractionCanvasPaint`) used by Network/Geo/XY paint gates.
- **Test typecheck is clean:** baseline emptied (**~228 → 0** known errors).
  Cleared keyboardNav (82), ordinalSceneBuilders (45), recipes, heatmap,
  hydration suites, networkColoring, and the remaining debt files.

### Deprecated

- **`GuantletChart`** typo alias of `GauntletChart` — use `GauntletChart`.
  Removal planned for the next major.

### Docs

- `CONTRIBUTING.md` / `DEVELOPMENT.md` updated for the tsup + Vite toolchain
  (removed stale Rollup/Parcel/`src/processing` guidance).

## [3.7.5] - 2026-06-24

### Fixed

- **ForceDirectedGraph edge width now honors a weight field.** A string `edgeWidth`
  accessor (e.g. `edgeWidth="weight"`) read the property off the `RealtimeEdge`
  wrapper instead of the underlying edge data, so every edge silently fell back to
  width 1. Field and function `edgeWidth` accessors now resolve against the raw edge
  (mirroring node styling), and the `semiotic/server` `renderChart` path gained the
  same `edgeWidth`/`edgeColor`/`edgeOpacity` handling for SSR parity.
- **Crowded bar-chart category labels no longer overlap.** Ordinal category axes
  (BarChart and siblings) now thin their tick labels to an evenly-spaced subset when
  too many bins crowd the axis — the classic temporal-histogram case. Charts with few
  enough categories to fit are unchanged.
- **Custom-layout overlays no longer drift on the first responsive resize.** XY custom
  layouts (`XYCustomChart`, GoFish recipes) skipped the layout re-run on a
  dimension-only change and took `computeScene`'s fast coordinate-remap path, which
  rescales canvas scene nodes but never regenerates the SVG overlays — so glyph chrome
  (e.g. the GoFish flower petals) stayed at the pre-measurement width and sat offset
  from their scene nodes until any other change forced a rebuild. Custom layouts now
  always re-run on a size change, keeping overlays and scene nodes aligned.

### Changed

- **BarChart suggestion caveat for temporal categories.** When a BarChart's category
  axis holds time-bin labels (month/weekday names, `YYYY-MM`, `Q3`, `Week 12`, or a
  temporal field name), `suggestCharts` now surfaces a caveat pointing toward a
  time-aware treatment (real dates + LineChart/AreaChart, or a temporal histogram for
  streaming counts).

## [3.7.4] - 2026-06-15

### Added

- **Lineage DAG recipe helpers.** `semiotic/recipes` now exports lineage DAG helpers for
  data-flow and KStreams-style network layouts, with tests covering stable topology layout.
- **KStreams docs demo.** The docs add a KStreams recipe page and example data,
  plus expanded custom network chart guidance for selection-aware layouts.

### Fixed

- **Network custom layout selection metadata.** Network custom layouts now preserve selection
  metadata through pipeline layout and render paths, with regression coverage for selection
  actions and `NetworkCustomChart` behavior.

### Changed

- Refreshed developer/dependency tooling, including Prettier, TypeScript ESLint, Rollup, and Sharp.

## [3.7.3] - 2026-06-13

### Added

- **OpenAI Apps domain verification for hosted MCP.** HTTP mode now serves the raw
  `OPENAI_APPS_CHALLENGE_TOKEN` from `/.well-known/openai-apps-challenge`, allowing
  ChatGPT Apps domain verification against Cloud Run and other HTTPS-hosted MCP origins without
  committing the token.
- **Cloud Run verification playbook.** `deploy/cloud-run` documents the Challenge Base URL shape,
  token environment variable, and `curl` check for ChatGPT Apps verification, and the wrapper now
  tracks the `semiotic@^3.7.3` release line.

### Tests

- Added MCP HTTP regression coverage for the OpenAI Apps challenge route while confirming the
  unauthenticated OAuth protected-resource probe continues to return 404.

## [3.7.2] - 2026-06-12

### Added

- **Stateless MCP HTTP mode for hosted connectors.** `semiotic-mcp --http` now creates an
  ephemeral MCP server + Streamable HTTP transport per request, returns JSON responses instead of
  holding long-lived SSE streams open, and exposes `/mcp`, `/healthz`, and `/health` endpoints. This
  makes the read-only MCP tool surface suitable for autoscaling serverless hosts such as Cloud Run.
- **Cloud Run deployment wrapper.** `deploy/cloud-run` packages a minimal public MCP deployment that
  runs the published `semiotic-mcp` binary, documents unauthenticated read-only deployment, health
  endpoints, host allowlisting, and ChatGPT/Claude connector setup, and includes hosted-app privacy
  and terms pages for app review.

### Changed

- **MCP HTTP hardening.** HTTP mode normalizes the `Host` header for optional
  `MCP_ALLOWED_HOSTS` DNS-rebinding protection, returns clean 404s for non-MCP paths including
  `.well-known/*` probes, makes request teardown idempotent, and closes each per-request transport
  promptly to avoid serverless keep-alive leaks.
- **Docs dark-mode polish.** The visible `AccessibleNavTree` selected row now resolves through
  `--semiotic-surface`, `--semiotic-grid`, and `--semiotic-bg`, with `--semiotic-text` applied to
  visible rows. The Accessibility / Structured Navigation bidirectional BarChart now mirrors the
  docs theme by switching between `carbon` and `carbon-dark`.
- **Annotation blog demo reliability.** The "Annotations That Get Contested, and Heard" chart now
  uses numeric XY coordinates with month tick formatting, so editorial-status callouts render on the
  visible line while the prose and navigation tree keep human-readable month labels.
- **Cloud Run wrapper release line.** The Cloud Run package now depends on `semiotic@^3.7.2` so the
  hosted wrapper resolves the 3.7.2 MCP server after the npm package is published.

### Fixed

- Fixed a light selected-row fallback in the accessible navigation tree when the docs site was in
  dark mode but no `--semiotic-surface` token was present.
- Fixed the bidirectional sync demo's BarChart rendering as a light Carbon island inside dark docs.
- Fixed missing visual annotations in the contested-annotations blog demo caused by string month
  values being used as XY coordinates.

## [3.7.1] - 2026-06-11

### Added

- **Render evidence.** `renderChartWithEvidence()` (`semiotic/server`) returns the SVG plus a
  machine-readable `RenderEvidence` object computed from the rendered scene graph — mark counts by
  scene type, resolved axis domains, an `empty` flag, category/node/edge counts, annotation count,
  and the accessible name — so agent repair loops and CI assertions can verify a chart actually drew
  data marks without pixel inspection. The MCP `renderChart` tool now returns the same evidence block
  alongside its SVG/PNG output.
- **Misleading-design diagnostics.** `diagnoseConfig()` gains a deception-check pack: inverted
  extents (`INVERTED_AXIS`), unlabeled dual-axis series (`DUAL_AXIS_UNLABELED`), trend windows
  cropped to a favorable slice (`CHERRY_PICKED_WINDOW`), negative values in part-to-whole encodings
  (`PART_TO_WHOLE_NEGATIVE` — an error for pie/donut/funnel), non-interpolating `curve="basis"`
  smoothing (`NON_PASSING_CURVE`), slope-distorting aspect ratios (`EXTREME_ASPECT_RATIO`), and
  over-sliced pies (`PIE_TOO_MANY_SLICES`). These patterns mislead human readers and — per the
  chart-deception literature — vision-language models the same way.
- **Theme contrast conformance gate.** Every shipped theme preset is now tested against WCAG-derived
  floors (4.5:1 for text/tooltip/annotation roles, 3:1 for the focus indicator), with sub-3:1 mark
  colors pinned in an exact-match known-exceptions ledger so palette regressions fail and
  improvements must shrink the ledger. The axe integration scan re-enables the `color-contrast`
  rule on the strength of the gate.
- **Scorecard top-1 agreement.** The capability quality scorecard now reports strict
  `top1AgreementRate` beside the lenient top-3 rate (current canonical set: 93% top-1 / 100% top-3),
  ranks the top-3 over *distinct components* rather than variants of one chart, and gains fixtures
  for the previously unexercised Heatmap, GaugeChart, FlowMap, and DistanceCartogram descriptors.
- **ChatGPT Apps widget (experimental).** The MCP server gains `renderInteractiveChart`, which
  renders a static-data chart through the same server render path as `renderChart` and returns a
  `text/html;profile=mcp-app` widget (`ui://semiotic/chart-widget.html`) with fit/zoom, data,
  hover, and render-evidence controls for ChatGPT developer-mode connectors over
  `semiotic-mcp --http`. A deployment playbook lives in the repo as `CHATGPT_APPS_DEPLOYMENT.md`,
  and an MCP protocol test suite covers the tool and widget resource end to end.
- **Docs prerender route artifacts.** The docs build now emits one prerendered HTML file per
  route with sanitized, route-specific machine-readable content in each page's `<noscript>`
  fallback, plus a `docs/build/llms-routes.json` route index for agent readers; the docs route
  check verifies the output.

### Changed

- **Theme legibility fixes (WCAG AA).** `pastels` `textSecondary`/`focus`/`annotation`, `bi-tool`
  `textSecondary`, and the `tufte-dark`/`journalist`/`playful` `annotation` colors were deepened to
  clear the contrast floors; the empty-state / BigNumber-empty / data-table-caption fallback color
  moved from `#999` (2.8:1) to `#666`, matching the default theme's `textSecondary`.
- **Capability descriptor judgment fixes.** `DifferenceChart` no longer takes full `compare-series`
  marks when it would silently drop series beyond its native two; flat `BarChart` yields on crossed
  two-categorical matrices (Grouped/Stacked/Heatmap show the matrix) and on raw-observation data;
  `ChoroplethMap` requires at least two area features (a one-region choropleth has nothing to
  compare).
- `contrastRatio()` now parses 3-digit hex shorthand (`#333`), making the default themes measurable.

### Tests

- Colocated tests for the `NetworkCustomChart` and `OrdinalCustomChart` escape hatches (the
  XY variant was already covered).

## [3.7.0] - 2026-06-07

### Added

- **Accessibility audit, descriptions, and structured reader navigation.** `auditAccessibility()` /
  `formatAccessibilityAudit()` grade chart configs against Chartability-style heuristics, while
  `describeChart()`, `buildNavigationTree()`, `AccessibleNavTree`, and `useNavigationSync()` provide
  layered chart descriptions, WAI-ARIA tree navigation, bidirectional tree/canvas focus sync, and
  annotation-anchor focus for non-visual readers.
- **IDID reader-grounding and receivability primitives.** `describeChart()` can emit an optional L4
  communicative-act sentence from a chart capability, `buildReaderGrounding()` combines description,
  intent, and structure into one agent-readable payload, `AudienceProfile.receptionModality` lets
  `suggestCharts()` penalize charts a non-visual audience cannot receive, and
  `accessibilityCaveats()` feeds audit warnings into recommendation caveats.
- **Conversation-arc telemetry.** `enableConversationArc()`, `disableConversationArc()`,
  `getConversationArcStore()`, `useConversationArc()`, and `summarizeArc()` expose a bounded,
  opt-in event stream for suggestion, interrogation, navigation, export, and annotation-status
  events, with zero overhead while disabled. `registerConversationArcSink()`,
  `createLocalStorageConversationArcSink()`, `createIndexedDBConversationArcSink()`,
  `createWebhookConversationArcSink()`, `loadConversationArc()`, and `replayConversationArc()` add
  opt-in durable capture and replay hydration without duplicating sink or analytics events.
- **Variant-discovery API and MCP tool.** `proposeVariant()` emits registered variants,
  conservative heuristic transforms, and same-intent cross-family alternatives;
  `evaluateVariantProposal()` scores fit, novelty, risk, rubric deltas, and audience bias; and
  MCP now exposes `proposeChartVariants` for agent-driven variant exploration.
- **Chart repair workflow primitive.** `repairChartConfig()` and the MCP `repairChartConfig` tool
  use capability fit and chart suggestions to critique a proposed chart choice and return safer
  alternatives for agent retry loops.
- **`semiotic/value` and `BigNumber`.** A focal-value KPI component now ships as a lightweight value
  entry point, with formatting, threshold, comparison/target, staleness, push-buffer, and slot APIs
  for embedding trend or chart context.
- **First-class annotation design assistance for 3.7.0.** `autoPlaceAnnotations` now composes collision-aware placement, curved connector routing, density budgets, progressive disclosure, responsive shedding, redundant association cues, cohesion modes, audience-aware amount, and defensive annotations. Per-annotation `emphasis` establishes hierarchy, while provenance confidence supplies a default reading order when hierarchy is not explicit.
- **Annotation provenance and editorial lifecycle.** `AnnotationProvenance` and `AnnotationLifecycle` carry actor, evidence, confidence, stable identity, freshness, editorial status, and supersession metadata. `applyAnnotationLifecycle`, `applyAnnotationStatus`, and `filterAnnotationsByStatus` keep visual treatment, descriptions, and structured navigation aligned on the current annotation set.
- **Stable semantic annotation anchors.** `anchor: "semantic"` / `lifecycle.anchor: "semantic"` now re-resolves annotations through `provenance.stableId` after data refresh, using point scene nodes or matching data rows before falling back to the recorded coordinate when the target is gone.
- **Annotation reception surfaces.** `describeChart` leads with author-marked features, `buildNavigationTree` adds an Annotations branch, and the accessibility audit checks color-only note-to-target association.
- **Annotation connector diagnostics.** `diagnoseConfig()` now warns about far notes without a
  connector and very long connectors, keeping placement guidance aligned with the annotation design
  assistant.
- **Annotation design guidance docs.** The first-class Annotations docs section now includes Overview, Design Guidance, Advanced Annotations, and Provenance & Lifecycle pages with live examples.
- **Linked-hover series mode.** `linkedHover={{ mode: "series" }}` now resolves each chart's
  series-identity field automatically, with `seriesField` available as an override for cross-chart
  series highlighting.
- **Capability-driven visual baseline gate.** `check:visual-baseline-capabilities` derives SSR and
  linked-hover visual coverage requirements from `chartSpecs.ts`, verifies the current Playwright
  evidence, and keeps the remaining SSR/CSR parity and linked-hover interaction snapshots in
  one-way burn-down maps. It is wired into CI, `release:check`, and `prepublishOnly`.
- **Shareable, restorable docs playgrounds.** Every `/playground/*` page now
  serializes its knob + dataset state into the URL (`?sc=…&ds=…`) and restores it
  on load, with "Copy link" and "Copy config (JSON)" affordances. The round-trip
  dogfoods the library's own `toConfig` / `toURL` / `fromURL` / `fromConfig` /
  `copyConfig` so a playground configuration becomes a portable, inspectable
  `ChartConfig` artifact; non-serializable composite playgrounds degrade
  gracefully (no toolbar, no URL writes).
- **Faithful "Copy" in docs live examples.** The code a docs `LiveExample` copies to the clipboard
  now serializes the real props the chart rendered with, instead of the trimmed/elided display stub —
  so copied example code reproduces the example rather than referencing undefined or shortened values.
  Display stays readable; copy is runnable. The pure code-generation moved to a React-free
  `codegen` module.
- **Generated, complete `llms.txt`.** `docs:llms` (`scripts/generate-llms-txt.mjs`) regenerates the
  root `llms.txt` retrieval index with the full chart catalog derived from `chartSpecs` (grouped by
  family, every charted component), each entry tagged with its communicative act
  (`resolveCommunicativeAct`) so an agent reader gets what a chart is *for*, not just what it shows.
  Replaces the previously hand-maintained (and stale) index; kept fresh by the `check:llms` gate in CI
  and `release:check`, and regenerated during `website:build`.
- **Docs: per-chart "At a glance" grounding panel.** A reusable `ChartGrounding` component renders,
  live for each chart, the communicative act it performs (`buildReaderGrounding`), a layered L1–L3
  description (`describeChart`), the chart type's reader caveats, and an accessibility badge
  (`auditAccessibility` — hovering the badge lists the specific findings; clicking opens the full
  audit) — the reader/agent grounding for the chart, computed from the shipped intelligence APIs so it
  can't drift. Now on all 39 static chart pages (props centralized in a reviewed fixtures map;
  realtime/push-only charts are exempt), and enforced by `check:docs-coverage`.
- **Docs: "Reshape to unlock" generative suggestions.** The `/choose` picker now goes beyond charts the
  data already fits: from a flat table's field profile it proposes the *transform* that unlocks
  Semiotic's distinctive charts — pivot two columns into a **Sankey**, stamp an event log with time for
  a **ProcessSankey**, nest categories into a **Treemap**, etc. — each with the reshape and why that
  chart is worth it. Surfaces the flow/temporal/hierarchy/geo charts that a fit-only recommender can
  never reach. Driven by a pure `suggestReshapes(profile)` heuristic.
- **Docs: "Choose a Chart" front door.** A new top-level `/choose` page profiles a dataset and ranks
  the catalog by fit and communicative act (live `suggestCharts`), showing each recommendation's score,
  reasons, and caveats with links to the chart pages. An audience selector demonstrates how the ranking
  shifts per reader — with the biasing familiarity/targets and their rationale shown — and surfaces
  governed stretch picks. Users can arrive with data and intent instead of a component name.
- **Docs: a11y hooks & theming serialization.** The Accessibility docs now cover the preference hooks
  `useReducedMotion` / `useHighContrast` and the `useNavigationSync` tree↔canvas sync hook; the Theming
  docs now cover `resolveThemePreset`, `themeToCSS`, `themeToTokens`, and building custom theme objects.
  Custom Charts cross-links the related Cookbook recipes.
- **Docs: AI authoring & tooling pages.** The Intelligence docs section gains four pages closing the
  previously-undocumented AI surface: **CLI & MCP** (every `npx semiotic-ai` flag and every
  `npx semiotic-mcp` tool, with agent setup), **Variant Discovery & Repair** (`proposeVariant`,
  `evaluateVariantProposal`, `registerVariantDiscovery`, `repairChartConfig`), **Capability Authoring**
  (the `ChartCapability` descriptor, `registerChartCapability`, `registerIntent`, and the intent
  taxonomy), and **Audience Profiles** (the `AudienceProfile` shape, suggestion bias, stretch picks,
  reception modality, and governance).
- **Playground control-drift gate.** `check:docs-playground-controls` checks each playground's
  `select` knobs against `chartSpecs.ts`: a knob bound to an enum-typed prop can no longer offer an
  option the chart doesn't accept. It only gates enum-typed props (and treats `mapProps`-transformed
  pages as informational), so an enum member renamed in the API now fails the build instead of
  leaving a dead knob. Wired into CI, `release:check`, and `prepublishOnly`.
- **Prop-table drift gate.** `check:docs-prop-tables` resolves each chart's prop surface from
  `chartSpecs.ts` (`ownProps` over resolved `PROP_BAGS`) and AST-checks every chart page's
  documented prop names against it, failing if a statically-required prop is undocumented. It keeps
  the hand-authored tables (and their curation) verifiable against the canonical registry rather than
  replacing them; `--verbose` reports props documented but absent from `chartSpecs` as a follow-up
  backlog. Wired into CI, `release:check`, and `prepublishOnly`.
- **Docs coverage gate + per-page quality bar.** `check:docs-coverage` derives the required
  chart-page set from `chartSpecs.ts` and verifies every chart page renders the standard contract
  (`ComponentMeta`, a prop table, and an interactive example), with one-way burn-down maps for the
  three charts documented elsewhere. Wired into CI, `release:check`, and `prepublishOnly`. The
  previously-inconsistent `ConnectedScatterplot`, `DifferenceChart`, `LikertChart`, `OrbitDiagram`,
  `BigNumber`, and `ProcessSankey` pages were backfilled to meet the bar.
- **Expanded SSR/CSR visual parity matrix.** Shared Playwright fixtures now cover the high-risk
  SSR paths for `DifferenceChart`, `Heatmap`, `QuadrantChart`, geo maps, and statistical ordinal
  charts, plus frame background/foreground graphics, a dark-theme SSR case, annotation callouts,
  progressive disclosure, lifecycle/status styling, geo annotations, and a network widget
  annotation browser fixture. The `supportsSSR` burn-down drops from 29 to 17 entries.

### Changed

- **Default tick/axis font size raised from 10px to 12px** across every shipped theme, the runtime
  light/dark/high-contrast defaults, and the SVG-overlay CSS-var fallbacks, so axis text clears
  Chartability's 9pt/12px legibility floor out of the box. `auditAccessibility`'s
  `perceivable.small-text` heuristic now reports `pass` on the defaults instead of warning, and the
  `ChartGrounding` docs badge leads with the verdict ("Passes a11y · N advisories") with the specific
  findings surfaced on hover. Override per chart via `theme.typography.tickSize` or the
  `--semiotic-tick-font-size` CSS variable.
- Annotation note-type semantics are centralized so layout, density, diagnostics, and accessibility checks agree on what counts as a note and which notes draw connectors.
- Static SVG annotation rendering now uses the shared note renderer for labels and callouts, including `callout-circle` and `callout-rect`.
- React hooks linting now enforces `react-hooks/rules-of-hooks`, with exhaustive-deps staged as a
  warning while legacy dependency sites are burned down.
- `check:capabilities` now rejects `serverChartConfigs.ts` entries that are absent from
  `chartSpecs.ts`, with an explicit server-only exception for `Sparkline`.

### Fixed

- Hook-order regressions across loading/empty/data transitions were fixed across the HOC catalog,
  including the remaining Minimap validation early-return path, so charts no longer trip React's
  "Rendered more hooks than during the previous render" failure when async data arrives.
- **Animated network charts (OrbitDiagram and other hierarchy layouts) no longer crash the tab when
  given unmemoized function props.** The hierarchy-ingest effect in `StreamNetworkFrame` no longer
  re-runs on pipeline-config identity changes — so a parent passing fresh inline-arrow callbacks
  (`nodeStyle`, `revolution`, …) on each render no longer re-ingests data and fires a `setState` per
  render, which previously compounded with the continuous animation frame loop until React's
  max-update-depth guard tripped and the page ran out of memory. Config/style changes are still
  applied (via the dedicated `updateConfig` effect), and data/dimension changes still re-ingest.
- `callout-circle` and `callout-rect` are now handled by the default annotation rules instead of being documented but silently skipped.
- Label and callout rules now pass connector disable, opacity, and stroke-dasharray metadata through to the annotation renderer, allowing lifecycle and editorial status treatments to render as documented.
- Value-anchored annotations now have explicit regression coverage for sort, filter, and rescale
  reflow so labels stay bound to their data values rather than incidental array positions.
- Progressive disclosure now reveals deferred annotations in geo frames and correctly hides/reveals network HTML widget annotations.
- Colored statistical overlays are no longer misclassified as color-only annotation-to-target correspondence failures.
- Variant discovery now mirrors `suggestCharts` for non-visual audiences: `evaluateVariantProposal`
  audits a proposal's props and folds the receivability penalty into its fit, so
  `proposeChartVariants` no longer ranks variants that can't be received via the declared modality.
- The "horizontal ranked view" variant heuristic is restricted to categorical charts that actually
  expose `orientation` + `sort` (`BarChart`, `GroupedBarChart`, `StackedBarChart`, `DotPlot`),
  preventing unsupported prop leakage onto Pie/Donut/Gauge/Likert/Swimlane.
- The MCP `proposeChartVariants` tool strips the non-serializable `buildProps` function from each
  proposal in `structuredContent`, keeping the JSON output transport-safe while preserving the
  computed `props`.

## [3.6.0] - 2026-05-31

### Added

- **`semiotic/ai` subpath — the AI-facing API surface as a first-class entry point.** 211 KB gzip; the heuristic engine works without any LLM call, but every primitive returns LLM-friendly structured context so a model can ride on top. The entry covers four families of capability:
  - **Recommendation.** `suggestCharts(data, options?)` returns ranked chart suggestions for a profiled dataset and optional intent; each suggestion carries a runnable `props` object, an intent-score breakdown, the chart's rubric (familiarity / accuracy / precision), human-readable `reasons[]`, and `caveats[]`. `suggestDashboard` returns a multi-panel composite covering distinct analytical intents (with `intentsMissing` for honesty about what the data can't show). `suggestStretchCharts` returns the literacy-growth surface — charts the audience is unfamiliar with but the data actually supports. `scoreChart` and `explainCapabilityFit` give single-chart introspection. `useChartSuggestions` is the React hook wrapping the same engine for live UI.
  - **Profiling.** `profileData(data)` returns a `ChartDataProfile` with candidate fields per role (x / y / size / category / series / time), distinct counts, monotonicity, structure detection (hierarchy / network / geo). `diffProfile` reports schema changes between two profiles. `inferIntent` is a zero-dependency regex classifier that maps natural-language phrases (`"why is X different?"`, `"compare these"`, `"trend over time"`) to one of 13 built-in intents.
  - **Audience calibration.** `AudienceProfile` is a serializable per-organization config — `familiarity` (chart → 1-5 number map) and `targets` (chart → `{direction: "increase" | "decrease", weight, reason}`) — that biases recommendations toward what a specific audience already knows AND toward charts the organization is trying to grow into. Three built-in personas (`executivePersona`, `analystPersona`, `dataScientistPersona`) ship as starting points; bias is meaningful (target weight 2 = ±2.0 on a 5-point composite score) and visible (the audience's verbatim rationale string lands on `reasons[]` so the policy is auditable in the UI).
  - **Capability descriptors per chart.** Every chart now ships a `<ChartName>.capability.ts` next to its TSX, declaring `family`, `rubric`, `fits(profile) → reason | null`, `intentScores`, optional `variants`, `caveats`, and `buildProps`. The registry is runtime-extensible via `registerChartCapability` / `unregisterChartCapability` so consumers can add their own charts to the recommendation pool without forking the engine.
  - 13 built-in intents in `intents.ts`: `trend`, `compare-series`, `compare-categories`, `rank`, `part-to-whole`, `distribution`, `correlation`, `flow`, `hierarchy`, `geo`, `outlier-detection`, `composition-over-time`, `change-detection`. Each carries a descriptor with synonyms, alias phrases, and a default scorer; `registerIntent` extends the taxonomy at runtime.
- **`useChartInterrogation` and `useChartFocus` hooks (`semiotic/ai`)** — the headless conversational primitives. `useChartInterrogation` gives consumers a `{ ask, history, summary, annotations, loading, error, reset }` surface; the consumer brings their own LLM via `onQuery`, and the hook supplies it with the profiled summary, the suggestion list, and the current focus datum as structured context. Returned annotations route directly to the chart's standard `annotations` prop so the AI's response can render as callouts, threshold lines, and bands, not just text. `useChartFocus` subscribes to the chart's observation store and returns the current point-of-focus (`{ datum, x, y, source }`), with configurable event-type filtering for sticky-focus UIs.
- **`semiotic-mcp` server** — Model Context Protocol server (`npx semiotic-mcp`) exposing `renderChart`, `interrogateChart`, `suggestCharts`, and `diagnoseConfig` as MCP tools so agents inside Claude Code, Cursor, Windsurf, and other MCP-aware environments can drive Semiotic directly. The interrogation tool returns the same statistical summary and AI-facing instructions the hook produces; the suggestion tool returns ranked structured content with runnable props.
- **`semiotic-ai` CLI extensions** — `--doctor` validates a `{component, props, data}` JSON spec against `validateProps` + `diagnoseConfig`; `--schema` emits the chart-schema JSON; `--compact` and `--examples` produce LLM-prompt-sized context. Pair with the MCP server for agent workflows that need both schema and validation in one place.
- **Three case-study blog posts** — `/blog/charts-that-know-what-theyre-for` (the recommendation engine and audience layer), `/blog/anchored-conversations` (point-anchored AI conversation via `useChartFocus` + `useChartInterrogation`), and `/blog/live-conversational-dashboard` (the streaming + interrogation + annotation composition). The three together describe the product surface 3.6.0 makes possible.

### Changed

- **AreaChart is now a single-series chart.** Multi-series area overlays are an occlusion nightmare; the capability rejects the multi-series intent scores it previously claimed and `buildProps` subselects to the leading series (largest cumulative y) when the input has 2+ groups, surfacing a `caveats[]` line so the reader knows they're looking at one slice. Gradient (`gradientFill: true`, `areaOpacity: 0.55`) is the baseline default. `trend` score is 5 for clean single-series and 3 when subselected. `LineChart.trend` yields to AreaChart on single-series (4 vs AreaChart's 5) but still wins on multi-series (5 vs AreaChart's 3) because LineChart shows the whole dataset.
- **DifferenceChart accepts 2+ series via top-2 subselection.** Previously rejected anything other than `seriesCount === 2`; now picks the two series with the highest cumulative y from the input and emits a `caveats[]` line when subselecting from 3+ series. Same ordered-x guard the other time-series capabilities apply (`xProvenance === "scatter" && !monotonicX` is rejected) so the chart no longer shows up for scatter-shaped data with two categorical groups.
- **Scatterplot and ConnectedScatterplot prefer the canonical 2-numeric form when a sequence axis is present.** With a strong-x (time or named) AND 2+ other numerics in the dataset, both charts plot the two numerics against each other (revenue × profit) instead of recapitulating a line chart on the sequence axis. ConnectedScatterplot threads the sequence as `orderAccessor` so the path encodes temporal progression. ConnectedScatterplot's `correlation` intent scores 5 when canonical (vs 4 otherwise), and Scatterplot's `correlation` steps back to 4 when canonical is available so ConnectedScatterplot wins the tiebreak — both charts fit, but the one with the temporal annotation is strictly more informative.
- **`X_FIELD_HINT` recognizes calendar-segment field names.** The profiler's x-axis name regex now matches `quarter`, `qtr`, `fiscal`, and `week` in addition to the existing `year` / `month` / `day` / `date` / `time` / `timestamp`. Without this, data shaped as `{quarter, revenue, region}` fell into scatter-fallback provenance and series detection never fired — `lineBy` / `areaBy` were silently dropped and multi-series time-series charts zigzagged across regions.

## [3.5.4] - 2026-05-21

### Added

- **`band` prop on `LineChart` and `AreaChart` (and `StreamXYFrame`)** — asymmetric min/max envelope drawn under the lines/areas, driven by independent `y0Accessor` / `y1Accessor`. Distinct from the existing `boundsAccessor` (symmetric ±offset) and from `AreaChart.y0Accessor` (which replaces the area baseline). Pass a single `BandConfig` or an array of them for percentile fans (e.g. p25/p75 stacked on top of p10/p90). Per-series by default — one ribbon per `lineBy` / `colorBy` group, colored from the parent line at 0.2 fillOpacity. Pass `perSeries: false` for an aggregate min/max envelope across all series. Non-interactive by default (hovers pass through to the line on top); set `interactive: true` if the band should participate in hit testing. Band y0/y1 values feed `yExtent` auto-derivation so a tall envelope can never clip, with explicit `yExtent` still winning.
  - **Tooltip enrichment now covers every interaction surface**: the hovered datum carries `band: { y0, y1 }` (first band) and `bands: [...]` (all bands) on the pointer hover path, each `allSeries[i].datum` in multi-mode, and the keyboard-navigation datum — one shared `enrichDatumWithBand` helper drives all three. Bounds-sourced ribbons stay decorative and are excluded from the contract.
  - **Default tooltip surfaces band values automatically**: configure `band` without supplying a custom `tooltip` function and the default tooltip gains one row pair per band (low + high). String accessors become labels; function accessors fall back to `low` / `high`. Custom tooltips still read `datum.band` / `datum.bands` directly. Live demo at `/charts/line-chart#band`.
- **`tickAnchor: "edges"` on `frameProps.axes[i]`** — flips the leftmost tick's `text-anchor` to `start` and the rightmost to `end` on horizontal axes (and `dominant-baseline` to `hanging` / `auto` on vertical axes) so edge tick labels can't overflow the plot area. Default `"middle"` keeps existing behavior. Pairs naturally with `axisExtent: "exact"`: exact pins the domain to the literal data min/max, edges keeps the labels readable at those bounds. Edge detection is pixel-based, not array-index-based, so inverted y scales (the default `[height, 0]`) and reversed x scales (streaming `arrowOfTime: "left"`) anchor the right edges. Closes a common wrapper-library workaround that previously routed through `xFormat` returning ReactNodes with `translateX` math.
- **`--semiotic-tick-font-size` and `--semiotic-axis-label-font-size` CSS variables** — emitted from the canonical theme typography fields (`tickSize`, `labelSize`) alongside the existing `--semiotic-tick-font-family` and `--semiotic-title-font-size`. Both `themeToCSS` (raw string serialization) and `ThemeProvider` (inline style) write them; `themeToTokens` exports them as DTCG `dimension` tokens. SVG axes consume the variables via `style={{ fontSize: "var(--semiotic-tick-font-size, 10px)" }}` so a CSS-var override on any ancestor (`<div style={{ "--semiotic-tick-font-size": "14px" }}>`) flows down without consumers needing `!important`. Landmark ticks bump by `calc(... + 1px)` so the +1 size stays relative to the var.
- **`data-orient` attributes and per-axis class names on axis groups** — each axis now renders as its own `<g class="semiotic-axis semiotic-axis-{bottom|left|right|top}" data-orient="…">` inside the `.stream-axes` wrapper. Consumers can target one axis at a time from external CSS without affecting the others: `[data-orient='left'] text { font-size: 14px }` works. Tick text carries `class="semiotic-axis-tick"`, axis labels `class="semiotic-axis-label"`, and chart titles `class="semiotic-chart-title"` for class-based targeting too.
- **`loadingContent` prop on all HOCs** — sibling to `emptyContent`. When `loading` is true and `loadingContent` is set, it renders in place of the default shimmer-bar skeleton (wrapped in the same sized container so the chart slot stays reserved). Pass `false` to suppress the loading UI entirely (the early-return becomes null and a consumer's outer loading state takes over). Threaded through `useChartSetup`, `useNetworkChartSetup`, and `useCustomChartSetup`; all 47 HOCs accept it via `BaseChartProps`.

### Fixed

- **`website:build` parcel resolution for the Atom feed link** — `docs/public/index.html` previously declared `<link rel="alternate" href="/blog/feed.xml">` with an absolute path so prerendered nested routes (e.g. `/charts/line-chart/`) wouldn't resolve it as `/charts/line-chart/blog/feed.xml`. Parcel's HTML packager couldn't resolve the absolute path during build, so the website build failed. Moved the link injection into `scripts/prerender.mjs` alongside the existing `/llms.txt` alternate injection — same strip-and-inject pattern, same absolute-URL semantics, and Parcel no longer sees the unresolvable reference in source HTML.

### Changed

- **`boundsAccessor` and `band` now share one rendering primitive.** Both public envelope APIs normalize to a single `resolvedRibbons: ResolvedRibbon[]` array at the PipelineStore layer, then flow through `xySceneBuilders/ribbonScene.ts` — one scene builder, one y-extent expansion pass, one style cascade. `boundsScene.ts` and `bandScene.ts` are deleted; the public prop surfaces stay distinct (asymmetric pairs read better as `band` than as a `boundsAccessor` union return type) but the implementation is no longer duplicated. The bounds ribbon also now correctly skips datums with null/NaN `y` (previously the coerced `+null === 0` could silently render a ribbon around the implicit-zero "value" of a missing row). The `kind: "bounds" | "band"` discriminator on each ribbon lets the hover handler restrict `datum.band` / `datum.bands` enrichment to band-sourced envelopes — bounds stays decorative-only, matching its prior contract.

## [3.5.3] - 2026-05-18

### Added

- **`DifferenceChart` (XY)** — two-series A/B comparison chart that fills the area between two series with a color that switches at each crossover (`seriesAColor` where A > B, `seriesBColor` where B > A). Crossover x-values are linearly interpolated so adjacent segments meet at zero-width vertices (no jagged seams). Both series can be drawn as overlay lines on top of the fill via `showLines` (default `true`). Renders through `chartType: "mixed"` with the segment groups in `areaGroups` — single frame, single set of scales, perfect geometric alignment between fill and overlay. Push API supported (HOC owns internal raw-data state; push triggers segment recomputation). Classic uses: temperature anomaly, forecast vs. actual, budget variance, any A/B comparison where the direction of the difference is the message. Live demos + Quick Start streaming toggle at `/charts/difference-chart`. New SSR config + validation map entry + chartSpecs entry → schema regenerated.
- **`axisExtent` prop on all XY and ordinal HOCs** — `"nice"` (default, current behavior) uses d3-scale's rounded tick generator; `"exact"` pins the first and last tick to the literal data min/max with equidistant intermediate ticks. Applies to XY x/y axes and the ordinal value (r) axis only; no-op on network/geo/hierarchy. In exact mode the pipeline ALSO skips `extentPadding` so the domain reflects the literal data bounds, not a padded version — explicit `tickValues`, `xExtent`/`yExtent`/`rExtent` still win over both modes. Three demos at `/features/axes#axis-extent` (temporal LineChart, Scatterplot, SwarmPlot). Centralized `equidistantTicks` + `ticksForMode` helpers in `src/components/charts/shared/axisExtent.ts`.
- **`roundedTop` on SwimlaneChart** — pixel radius rounds the outermost ends of each lane (left+right for horizontal, top+bottom for vertical). Middle segments stay square so adjacent pieces butt against each other; single-segment lanes round all four corners. Implemented via a new `cornerRadii?: { tl, tr, br, bl }` field on `RectSceneNode` and shared shape utilities in `src/components/stream/renderers/cornerRadii.ts` (canvas and SVG renderers share the geometry; each owns its drawing language). Live demo at `/charts/swimlane-chart#rounded-corners`.
- **`buildHistogramTooltip` helper** — histogram-specific default tooltip for `RealtimeHistogram`, sibling to `buildWaterfallTooltip` / `buildHeatmapTooltip`. Surfaces `range: <binStart>–<binEnd>`, `count: <total>`, and `category: <category>` instead of the canonical `x:`/`y:` shape, which produced empty strings on aggregated bin datums. Falls back to the canonical shape when a non-binned datum sneaks through.
- **`tickValues` on XY axes (`frameProps.axes[i].tickValues`)** — explicit per-axis tick positions, mirroring the ordinal frame's `rTickValues`. Previously the field appeared in the docs and the docs LiveExample but was silently ignored by `SVGOverlay`'s tick computation; now it bypasses both d3's "nice" generator and `axisExtent: "exact"` and wins over `includeMax`. Pixel-distance filtering still drops overlapping labels. Accepts `Array<number | Date | string>`. String entries select categorical heatmap columns or rows. Pinning regression test in `SVGOverlay.tickValues.test.tsx`.
- **ProcessSankey `systemInTimeAccessor` / `systemOutTimeAccessor` and `showLabels`** — optional per-edge lifecycle timestamps let a source band show mass waiting before the edge departs and a target band show mass retained after the edge arrives. The band outline now extends to those lifecycle bounds and paints per-edge gradient stubs; `showLabels={false}` suppresses dense band labels without dropping the legend. The docs page adds a helpdesk-ticket example plus the Process Sankey vs. classic Sankey recipe.
- **Docs blog** — `/blog` now has article and index routes, a distinct no-sidebar shell, Atom feed generation, social-card generation, route prerender metadata, and seven launch entries covering release notes, chart explainers, and case studies.

### Fixed

- **Area canvas renderer respects CSS-variable fills** — `areaCanvasRenderer.ts` now resolves `style.fill` through the existing `resolveCanvasFill` helper (same primitive bars use), so `var(--…)` references resolve from the canvas DOM ancestor. Previously the fill path skipped this resolution while the stroke path included it — passing a CSS variable as the area fill produced no visible color (canvas silently rejects unresolved CSS vars) and the gradient path fell back to the sentinel blue regardless of the requested color. Affects any chart that emits area-type scene nodes with `var(--…)` fills.
- **DifferenceChart accessor coercion** — `xAccessor` / `seriesAAccessor` / `seriesBAccessor` outputs now flow through a `toNumber` coercer that handles `Date` (→ `getTime()` ms) and numeric strings (`"5"` → `5`) before the `Number.isFinite` filter. Previously, time-series data (Date objects in `xAccessor`) and CSV-style numeric strings were silently dropped at the segment-algorithm guard, producing an empty chart.
- **DifferenceChart crossover detection across non-finite rows** — the segment algorithm now tracks the last VALID point (not `sorted[i - 1]`) for crossover comparison, so a NaN gap between two valid rows no longer suppresses the segment break that should sit between them.
- **DifferenceChart `remove()` / `update()` synchronous return values** — both methods compute results from a `useRef`-backed live buffer and return them synchronously at call time. The earlier pattern built results inside the `setState` updater, which could return empty arrays under React 18+ concurrent batching if the updater was deferred or replayed.
- **DifferenceChart bounded push buffer** — new top-level `windowSize` prop caps the raw-row buffer with FIFO eviction. Long-running streams no longer accumulate unbounded rows that the segment algorithm has to re-sort and re-segment on every render. The previous `frameProps.windowSize` recommendation in the docs had no effect (the underlying frame receives static data from this chart, not streaming inputs), so the docs streaming example and Quick Start were updated to use the new prop.
- **ProcessSankey hover and tooltip regressions** — decorative gradient stubs opt out of hit testing, filled bezier-body hits now return finite pointer coordinates for ProcessSankey's custom datum shape, and the default tooltip no longer turns short numeric domains (day/month indices) into 1970 dates.
- **ProcessSankey SSR parity for lifecycle stubs** — `renderChart("ProcessSankey", …)` now threads `systemInTimeAccessor` and `systemOutTimeAccessor` into the shared scene builder, so static SVG output uses the same lifecycle band bounds as the client HOC.
- **Blog metadata correctness** — blog entry dates are formatted at UTC midnight so US timezones do not display the previous day, and the Atom feed link is absolute so prerendered nested routes do not point at `/charts/blog/feed.xml`.

### Changed

- **`extentPadding` skipped in `axisExtent="exact"` mode** — both `PipelineStore` and `OrdinalPipelineStore` now treat `extentPadding` as 0 when `config.axisExtent === "exact"`, so the scale domain pins to the literal data min/max and the first/last ticks read as the actual bounds. Trade-off documented: glyphs at the extremes can sit at the plot edge in exact mode. Default `"nice"` keeps the existing padded domain.
- **Per-corner radius geometry centralized** — `hasAnyCornerRadius` and corner-clamping logic extracted from `barCanvasRenderer.ts` and `SceneToSVG.tsx` to a shared `cornerRadii.ts` module. Each renderer keeps its own path-tracing primitives (`arcTo` vs SVG `A`); the geometry agrees by construction.
- **Capability matrix regenerated and release-gated** — `ai/capabilities.json` and `docs/capabilities.md` now index all 45 chart schemas, including `DifferenceChart`; `QuadrantChart` is marked `supportsSSR: true` to match its `renderChart` registration; `check:capabilities` is wired into CI, `release:check`, and `prepublishOnly`.
- **Blog registry drift is release-gated** — new `check:blog-entries` keeps `docs/src/blog/entries.js` and `entries-meta.js` in sync, and runs during `website:build`, CI, `release:check`, and `prepublishOnly`.
- **Server-rendered QuadrantChart officially supported** — the SSR config emits quadrant fills, centerlines, and labels via `svgPreRenderers`, which also powers the QuadrantChart blog OG card.

## [3.5.2] - 2026-05-10

### Added

- **`useSeriesFeatures` hook** — `forecast` + `anomaly` props are now first-class on AreaChart, Scatterplot, and ConnectedScatterplot (previously LineChart-only). Each consumer collapses from ~85 LOC of synthetic-key + lazy-load + state-management boilerplate to ~10 lines via the shared hook. `series-features`, `forecast`, and `anomaly` capability tags surface through `chartSpecs.ts` / `ai/capabilities.json` for agent discovery.
- **`useEncodingDomain` hook** — generic `[min, max]` tracker over bounded data + push-mode values, extracted from BubbleChart's `sizeBy` logic. Scatterplot's `sizeBy` now picks up correctly-scaled radii in push mode (previously a latent bug that returned the raw `sizeBy` value as the pixel radius). String-field accessors hitting numeric-string values (`"5"`, `"12"`) coerce cleanly instead of leaking strings into downstream math.
- **`useStreamStatus` hook** — user-facing observer for push-API charts. Wraps a ref, intercepts `push`/`pushMany`, and exposes a reactive `status` enum (`"idle"` | `"active"` | `"stale"`) plus `lastPushTime`. Surfaced via `semiotic/utils` and `semiotic/realtime`. Wrap-once symbol guard prevents StrictMode double-wrap.
- **`useXYLineStyle` hook (Phase 2 step 5 of the HOC/Frame audit)** — the line-side analogue of `useXYPointStyle`. LineChart, MultiAxisLineChart, and MinimapChart (both main + overview lines) all collapse to a single hook call covering the five-step recipe: base stroke width → color resolution → optional group-aware fill → `mergeShapeStyle` primitives overlay → `wrapStyleWithSelection`. A `resolveStroke(d, group?)` override absorbs MultiAxisLineChart's per-series colorMap; unset selection-hook / primitives args keep MinimapChart's main + overview paths intact (no-ops on the wraps preserve referential identity). LineChart's forecast/anomaly segment-aware wrap stays HOC-side as a post-pass over the hook's output — the lazy-load + state-management contract has no counterpart in the other two consumers. Net ~65 LOC removed across the three HOCs. 15 unit tests pin the recipe.
- **Bundle-size truth source** — `scripts/sync-bundle-sizes.mjs` reads `package.json#exports`, gzips each `*.module.min.js`, and upserts marker-block sections in README.md, CLAUDE.md, and `ai/system-prompt.md` (the synced `.cursorrules` / `.windsurfrules` / `.github/copilot-instructions.md` / `.clinerules` / `docs/public/llms-full.txt` follow from CLAUDE.md). `check:bundle-sizes` is wired into `release:check`, `prepublishOnly`, and the CI workflow alongside the other doc-correctness gates, so dependency bumps that nudge a bundle past its rounded KB boundary now fail CI when the docs haven't been regenerated. Drops the stale `// 200 KB gzip` hero comment in the README — the autogenerated table is the only source of truth.
- **`radialGeometry` helpers** — `sweepToAngles`, `valueToAngle`, `computeArcBoundingBox` extracted from GaugeChart into a shared module, exposed via `semiotic/utils`. Custom radial-chart authors (`XYCustomChart`, bespoke layouts) no longer have to re-derive the gauge sweep math.
- **ProcessSankey temporal validators** — `validateProcessSankey` and `formatProcessSankeyIssue` exported from `semiotic` and `semiotic/network`. External code (data pipelines, AI agents, server-side validators) can pre-check graphs against the same value-conservation + endpoint-resolution rules the chart enforces.
- **`regression` prop on Scatterplot, BubbleChart, ConnectedScatterplot, BarChart, DotPlot** — sugar over the trend annotation. Accepts `true` | method string (`"linear"` | `"polynomial"` | `"loess"`) | full `RegressionConfig`. Ordinal charts treat categories as integer indices and project the regression line through the band scale (with linear interpolation between band centers for LOESS fractional indices).
- **FlowMap push API** — joined the realtime-capable HOC family. The frame gained a `geo-lines` variant on `useFrameImperativeHandle` plus `pushLine` / `pushManyLines` / `removeLine` / `getLines` / `lineIdAccessor` on `GeoPipelineStore`. `supportsPush: true` in capabilities; docs streaming demo flipped from `setState(flows)` to `ref.current.push(flow)`.
- **Capability matrix at `ai/capabilities.json`** — 44 charts indexed across 5 categories with `renderModes` / `supportsPush` / `supportsSSR` / `supportsLegend` / `supportsSelection` / `supportsLinkedHover` / `colorModel` / `layoutMode` / `specialFeatures` fields. Generated alongside `docs/capabilities.md` by `npm run docs:capabilities`; locked against `chartSpecs.ts` by `check:capabilities`. `suggestCharts({ capabilities })` accepts push/linkedHover/ssr/selection/legend constraints and surfaces a `filteredOut` list with reasons. New `/features/capabilities` website page renders an interactive filterable matrix.

### Changed

- **ProcessSankey particles unified with SankeyDiagram** — particles now ride the canvas + `ParticlePool` path. The HOC writes pre-computed cubic bezier control points onto each ribbon spec; `NetworkPipelineStore`'s particle-pool gate broadened from `chartType === "sankey"` to also accept `customNetworkLayout`. SVG particle overlay deleted (~80 LOC, including the `<circle>`-per-particle allocation per frame). Prop surface aligned: `showParticles` + `particleStyle` (same `ParticleStyle` shape as SankeyDiagram). Individual `particleRadius` / `particleDuration` / `particleDensity` / `particleMaxPerEdge` props removed. Particles inherit source-band colors via `nodeColorMap` binding through invisible color-binding scene nodes.
- **Ribbon geometry unified** — new `src/components/geometry/ribbonGeometry.ts` is the single source of truth for the M-C-L-C-Z ribbon path emission. SankeyDiagram passes `cp1X = xi(curvature)`, `cp2X = xi(1-curvature)` (d3-sankey S-curve); ProcessSankey passes `cp1X = cp2X = cx` (lane-aware single-point bend). Both buildScenes.ts (SSR) and the HOCs (CSR) call the same helper.
- **`algorithm.js` → `algorithm.ts`** — last JS file in the chart source tree migrated to TypeScript with all types inlined as the canonical source (`algorithm.d.ts` deleted). 7 import sites updated to drop the `.js` extension; test file converted with type-annotated fixtures.
- **`getSize` clamps to `sizeRange`** — normalized position is now clamped to `[0, 1]` before mapping into the size range, so a pushed point whose `sizeBy` value falls outside the running domain (most common in push-mode initial state) renders at the boundary radius instead of producing an arbitrarily large pixel value.
- **Push-mode bezier carry-through** — `NetworkPipelineStore.ingestBounded` now copies pre-computed `bezier` from raw edges onto internal `RealtimeEdge` records, validated against the `BezierCache` shape (object + `circular: boolean` + 4-point or non-empty-segments + finite `halfWidth`). Malformed shapes are silently dropped instead of crashing the particle pipeline.
- **Edge value preservation** — bounded ingestion now uses `Number.isFinite(numValue) ? numValue : 1` instead of `Number(v) || 1`, so a legitimate `value: 0` edge survives end-to-end (e.g. suppressed-flow markers in particle pipelines).
- **Particle CSS variable resolution** — `networkParticleRenderer` runs all colors through `resolveCSSColor` so `particleStyle.color="var(--semiotic-primary)"` and theme-token-returning `edgeColorFn` results paint correctly (canvas's `fillStyle` silently rejects CSS custom properties otherwise).
- **Particle color resolution moved out of the renderer** — functional `particleStyle.color` is now invoked in `getParticleColor` with a `resolveEdgeEndpoint`-resolved `RealtimeNode`. Custom-layout charts (ProcessSankey) where `edge.source` is a string id now correctly invoke the user's color function instead of falling back to a hardcoded default.
- **Keyboard nav skips invisible scene nodes** — `extractNetworkNavPoints` skips `r <= 0` circles and `w <= 0 || h <= 0` rects (matching the canvas renderer's own skip gates). Keyboard focus on ProcessSankey now lands on a real band/ribbon instead of an off-canvas color-binding placeholder.
- **Bundle counts** — `semiotic/ai` covers 40 HOCs (XY + ordinal + network + realtime); `semiotic/recipes` added to the table; full schema covers 44 charts.
- **Documentation refreshed** — README, `CLAUDE.md`, `ai/system-prompt.md`, and the synced `.cursorrules` / `.windsurfrules` / `.github/copilot-instructions.md` / `.clinerules` / `docs/public/llms-full.txt` all carry current bundle sizes, chart counts, and entry-point inventory.
- **Bundle-size docs corrected** — earlier in this release cycle the README/CLAUDE.md/ai/system-prompt.md bundle table briefly carried inflated numbers because `npm run dist` (no `--production`) writes non-minified output to `dist/*.module.min.js`. The published artifacts come from `npm run dist:prod`, which terser-minifies. Both `scripts/sync-bundle-sizes.mjs` and `size-limit` read `dist/*.module.min.js` directly, so a local `dist` build silently substituted unminified bytes into the docs. The corrected numbers (xy 81 KB gz, ordinal 66 KB, network 62 KB, etc.) now reflect actual published artifacts. The bundle-size check tolerates ±3 KB build-machine variance so local↔CI minor differences don't fail without real growth.

### Fixed

- Fixed ProcessSankey particles not flowing when `showParticles` was toggled on (root cause: `customNetworkLayout` charts skipped `finalizeLayout`, so pre-computed bezier never reached `store.edges`).
- Fixed ProcessSankey particles rendering as light grey instead of inheriting source-node category color.
- Fixed `Number.isFinite` coercion in `useEncodingDomain` so the running domain is always numeric.

## [3.5.1] - 2026-05-05

### Added

- Added explicit extent examples and tests covering chart-level `xExtent`/`yExtent` pass-through.

### Fixed

- Fixed `yExtent` handling so explicit user bounds continue to control the rendered domain instead of being overridden by envelope-derived extents.
- Fixed realtime heatmap tooltip metadata so bin-center values are available and `agg="sum"` tooltips report summed values.

## [3.5.0] - 2026-05-02

### Added

- **`tooltip="multi"` hover-anywhere tooltips for LineChart, AreaChart, and StackedAreaChart** — opt-in mode that surfaces a multi-series tooltip anywhere inside the rendered x span, not only within `hoverRadius` of an explicit data point. This uses the shared `StreamXYFrame` multi-tooltip path, so multi hovers are cursor-anchored within the data range. Interpolation remains generous between sparse path samples but is range-bounded so explicit `xExtent` padding does not clamp to first/last values. Stacked areas report per-series band height instead of cumulative stack top, and synthetic no-hit hovers carry data-space `xValue`/`xAccessor` data for linked crosshair and observations. SSR is unchanged because tooltips are gated on pointer-driven `hoverPoint`.
- **`useHydrationLifecycle` hook** — extracts the post-hydration paint pattern that was previously duplicated as a 12-line `useEffect` across all four Stream Frames (`StreamXYFrame`, `StreamOrdinalFrame`, `StreamNetworkFrame`, `StreamGeoFrame`). Each frame now has a 7-line `useHydrationLifecycle({ ... })` call. Three things happen on every commit-after-hydration: cancel the intro animation if we just rehydrated from SSR, mark the scene dirty, paint synchronously via `renderFnRef.current()`. Frame-specific cleanup (XY/Ordinal clearing the streaming adapter, Geo clearing tile cache) is supplied via the `cleanup` option. Adding hydration support to a hypothetical fifth frame is now a single hook call instead of a copy-paste-and-modify exercise.
- **`HYDRATION.md` integration recipe** — `src/components/stream/HYDRATION.md` codifies the six-step pattern for adding hydration support to a new Stream Frame: import hooks, gate SSR branch on `isServerEnvironment || (!hydrated && wasHydratingFromSSR)`, attach `responsiveRef` on the SVG branch, wire `useHydrationLifecycle`, implement `cancelIntroAnimation()` on the store, mark the bundle `clientOnly: true`. Codifying this in source (not just memory) means the next contributor doesn't have to reverse-engineer the pattern from four examples — Phase 3.5's geo backfill happened because I miscounted frame families and missed Stream Geo from Phase 3 scope; doc-as-code prevents the same kind of miss.
- **SSR-vs-CSR pixel-level Playwright gate** — `integration-tests/ssr-parity.spec.ts` + the new `ssr-parity-examples/` fixture snapshot both server-rendered SVG (via `renderChart`) and client-rendered canvas for the same chart matrix (LineChart, BarChart, PieChart, SankeyDiagram, Treemap). The SSR side renders into a `page.setContent` payload — no fixture file needed — while the CSR side renders through the live HOC components. 30 darwin baselines committed (5 charts × 2 sides × 3 browsers). Both sides baseline independently rather than direct pixel-comparing each other (SVG and canvas rendering pipelines differ in subtle ways and won't match byte-for-byte), so any drift in either pipeline lands as a snapshot diff for a maintainer to review.
- **SSR-vs-CSR structural parity test** — `src/components/server/ssr-csr-parity.test.tsx` exercises the two SSR code paths (`renderChart` from `semiotic/server` and the in-frame SSR branch via `renderToString(<Component />)`) for the same chart matrix. Asserts both paths emit the dominant data-mark primitive with counts within a 3× ratio. Catches the regression class where one pipeline silently emits zero or wildly different data marks than the other — manual-placeholder users would otherwise see a different rendering than auto-hydrating users without anyone noticing until a real consumer hit it. Surfaces an expected divergence (`renderChart` is bare data marks, the in-frame path includes SVGOverlay chrome) which the assertions are tuned to permit.

- **Interaction-state visual snapshots — 4 new states across XY + LinkedCharts** — Closes the bulk of the P1 "Interaction-State Visual Snapshots" item. Added pixel-stable Playwright snapshots for four user-driven states the existing structural tests didn't pin visually:
  - **`hoverHighlight` dim** (LineChart multi-series with `hoverHighlight: true`): pointer over series A, series B should dim. Fixture in `xy-examples/index.js` + test in `xy-frame.spec.ts` "Interaction states" describe.
  - **Brush selection rect** (Scatterplot with `linkedBrush`): drag from (0.2w, 0.2h) to (0.8w, 0.8h), capture the resulting brush rect + selection-dim state.
  - **Legend isolate** (LineChart multi-series with `legendInteraction: "isolate"`): click `.legend-item:first` for series A, capture series B dim.
  - **Linked-hover cross-highlight** (existing `linked-hover` fixture in `coordinated-examples/index.js`): pointer over the scatter half of the LinkedCharts dashboard, capture the matching-category bars staying lit while non-matching dim. Test in `brush-selection.spec.ts` "Visual snapshots" describe.

  All four use the same `page.mouse.move`/`page.mouse.down|up`/`locator.click` + `waitForRafs(page, 4)` settling pattern as the existing `xy-scatter-hover-state` snapshot. `maxDiffPixels: 200` because pointer-driven states have more anti-aliased motion edges than default-state renders. 12 darwin baselines committed (4 interactions × 3 browsers); ran clean twice consecutively for pixel-stability. Remaining gap recorded in OUTSTANDING_WORK: click-locked crosshair (2-step click-to-lock + click-to-unlock interaction) — lower-priority follow-up since the linked-hover snapshot already covers most of the regression surface.
- **HOC-level visual snapshots — animated-HOC backfill closes the 43/43 coverage matrix** — Added pixel-stable default-theme Playwright snapshots for the 5 HOCs whose canvases were intentionally never visually stable: 4 realtime charts (`RealtimeHistogram`, `RealtimeSwarmChart`, `RealtimeWaterfallChart`, `RealtimeHeatmap`) and `OrbitDiagram`. The technique that made it work: rather than freezing rAF or pinning a frame count (the approach the prior OUTSTANDING_WORK note pre-emptively flagged), simply pass static `data` arrays + omit the continuous-animation props (`decay`/`pulse`/`transition`/`staleness` for realtime, `animated: false` for Orbit). Without those props, the canvas stabilizes after initial paint and ordinary `waitForChartReady` (default `stable: true`) succeeds — no rAF instrumentation needed. Fixtures live alongside the streaming-mode siblings in `realtime-examples/index.js` (with `seedHistData` / `seedWaterfallData` / `seedSwarmData` / `seedHeatmapData` constants) and `network-examples/index.js`. Tests are scoped to a "HOC default coverage (static)" describe in each spec so the streaming-mode tests stay separate. 15 darwin baselines committed (5 charts × 3 browsers); ran clean twice in a row to confirm pixel-stability. After this pass, **every HOC in `chartSpecs.ts` (43/43) has a default-theme visual snapshot**, closing the P1 HOC-Level Visual Snapshots item. Remaining infrastructure work — bootstrap Linux baselines from the CI `playwright-snapshots` artifact — stays open as a one-time CI/user dance.
- **HOC-level visual snapshots — static-mode coverage complete (ordinal + geo backfill)** — Added default-theme Playwright snapshots for the 4 remaining static-mode HOCs that didn't have any: `DotPlot` and `RidgelinePlot` in `ordinal-frame.spec.ts` (fixtures land in `ordinal-examples/index.js`), `FlowMap` and `DistanceCartogram` in `geo-charts.spec.ts` (fixtures in `geo-examples/index.js`). Each follows the XY-family pattern from the prior pass — single "HOC default coverage" describe per spec, looping the testIds through a shared `toHaveScreenshot` body. 12 darwin baselines committed (4 charts × 3 browsers). FlowMap fixture pins 5-node + 5-edge synthetic flow data with a `simpleAreas` background; DistanceCartogram pins a 5-node hub+spokes layout with `cost` accessor for the cartogram distortion. After this pass every static-mode HOC in the registry has at least one default-theme visual snapshot. 99/99 ordinal + geo Playwright tests pass on darwin (was 87 before; +12); vitest 3574/3574 unchanged.
- **HOC-level visual snapshots — XY family fully covered + suite-wide color-drift re-baseline** — Added default-theme Playwright snapshots for the 6 XY HOCs that didn't have any: `StackedAreaChart`, `ConnectedScatterplot`, `QuadrantChart`, `MultiAxisLineChart`, `ScatterplotMatrix`, `MinimapChart`. Each gets a fixture entry in `integration-tests/xy-examples/index.js` (deterministic small data, `colors` palette where categorical) + a `toHaveScreenshot` test in `xy-frame.spec.ts`'s new "HOC default coverage" describe. 18 darwin baselines committed (6 charts × 3 browsers). The Linux baselines auto-generate on the next CI push via the existing smoke-fallback workflow (`HAVE_LINUX` check in `.github/workflows/node.js.yml`); commit them from the `playwright-snapshots` artifact to flip the regression gate on for Linux runners.

  Same pass re-baselined ~50 pre-existing snapshots that had drifted by ~0.02% pixel diff — sub-perceptual color shift introduced by the 2026-04-28 d3-scale-chromatic → `colorPalettes.ts` swap (linear RGB interpolation between 9-11 stops vs d3's basis-spline 256-stop LUTs; ΔE < 1 across every gradient as documented in the helper, but enough to cross `maxDiffPixels: 100` on charts with anti-aliased edges over 50k+ pixels). Affected: `xy-range-plot`, `ord-gauge-180/240/needle`, `histogram-stroke-{light,dark,scoped}`, `funnel-{light,dark}`, `tree-{light,dark}`, `choropleth-{light,dark}` under primitive-theme-matrix, `waterfall-{light,dark}`, `heatmap-{tufte,bi-tool}`, `likert-{light,dark}` under status-scale-theme-matrix. Many of these previously had chromium-darwin only — firefox-darwin and webkit-darwin baselines now committed alongside, extending the regression gate to all three darwin browsers for those tests.

  Remaining HOC visual coverage gaps (recorded in OUTSTANDING_WORK P1): `RealtimeHistogram`/`RealtimeSwarmChart`/`RealtimeWaterfallChart`/`RealtimeHeatmap` (continuous animation — needs rAF freeze), `DotPlot`/`RidgelinePlot`/`OrbitDiagram`/`FlowMap`/`DistanceCartogram`. These ship as follow-on PRs since each requires its own fixture page entry.

  Total: 732/732 Playwright tests pass on darwin after re-baseline; vitest 3574/3574 unchanged.
- **Realtime HOCs auto-fit `windowSize` to bounded data — closes the Consumer Workaround Audit P0 item** — new `resolveRealtimeWindowSize(windowSizeProp, data)` helper at `src/components/charts/realtime/resolveWindowSize.ts` is wired into all 5 realtime HOCs (`RealtimeLineChart`, `RealtimeHistogram`, `RealtimeSwarmChart`, `RealtimeWaterfallChart`, `RealtimeHeatmap`) where the prior `windowSize = 200` destructure default lived. Resolution rule: explicit user `windowSize` always wins (a 10-point window over a 100-point archive is a legitimate "show the last 10" view); otherwise auto-fit to `Math.max(data?.length ?? 0, 200)`. Closes the historical `windowSize={data.length}` workaround that consumers had to write to keep static `data` arrays larger than 200 points from silently truncating against the sliding-window cap during bulk ingest. Our own `docs/src/pages/theming/SemanticColorsPage.js` had the workaround on the histogram example — removed in the same diff. Streaming-only consumers see no change (the 200 floor preserves the prior default when `data` is absent or empty); push API behavior is identical (the buffer can still grow via `windowMode="growing"` or be consumed via `ref.current.push()` regardless of the resolved size). 7 round-trip tests cover the resolution rules including the explicit-zero edge case. The helper is intentionally not exported from any public sub-path — it's an HOC-internal seam, not a consumer API. Closes the Consumer Workaround Audit P0 next-work bullet ("Audit realtime chart usage for `windowSize={data.length}` or other bounded-mode workarounds; consider first-class bounded mode on realtime HOCs where static-data use is common").
- **OUTSTANDING_WORK P0 cleared (second sweep)** — TypeScript Surface Cleanup, Consumer Workaround Audit, and `validationMap` Composition all closed; P0 is empty again. The validationMap entry was a self-marked "skip if Chart Spec Registry ships" — registry shipped, file is generated, item retires automatically. Re-open P0 only when a new release-confidence or doc-correctness gap surfaces.
- **TypeScript `any` cleanup pass (321 → 274; -47, ~15%) — closes the long-running OUTSTANDING_WORK item** — final sweep across the highest-leverage hotspots called out in the original entry, then the item retires:
  - **`colorUtils.ts`** — `getColor(dataPoint: any, …, colorScale?: (v: any) => string)` and `getSize(dataPoint: any, …)` re-typed with `Datum` and `(v: string) => string`. The internal `dataPoint[colorBy]` access (which is genuinely `unknown`-shaped because Datum is loose) now stringifies once at the seam, matching what d3 ordinal scales do internally and threading `string[]` cleanly through `scaleOrdinal<string, string>` without the prior `as (v: any) => string` casts on the return type.
  - **`SceneToSVG.tsx`** — replaced 3 unsafe arc-noop casts with a typed `ARC_NOOP: DefaultArcObject` constant; replaced the `dominantBaseline` cast-to-`any` with a cast to React's typed `SVGAttributes["dominantBaseline"]` union (the cast stays — it's the boundary between our free-form `NetworkLabel.baseline` string and React's strict SVG-spec union — but it's no longer a type-safety bypass).
  - **`hierarchyLayoutPlugin.ts`** — typed every `root: any` parameter as `HierarchyNode<Datum>`, every `d: any` position-setter parameter as the layout-specific `HierarchyPointNode<Datum>` / `HierarchyRectangularNode<Datum>` / `HierarchyCircularNode<Datum>` (matching d3's per-layout node-type contract), and the descendant `nodeMap` from `Map<any, RealtimeNode>` to `Map<HierarchyNode<Datum>, RealtimeNode>`. The 3 layout-specific subtype casts at the dispatch site are the genuine boundary — `layoutType` discriminant carries the type information, but TS can't see it without an explicit cast — and they're typed-cast not `any`-cast.
  - **`orbitLayoutPlugin.ts`** — same treatment for the orbit-specific layout (`buildOrbitLayout(root: Datum)`, `buildTree(parentDatum: Datum)`, `pieGen.value((kid) => …)`); typed the `__orbitState` cache via the existing `unknown` field on `NetworkPipelineConfig`; replaced the revolution-style callback's `(n: any) => number` with a structural `DepthLike` shape (`{ depth?: number }`) that names exactly what the function reads; dropped a forgotten null SceneDatum cast (`SceneDatum` is already `Datum | null`).
  - **`chordLayoutPlugin.ts`** — the per-node `arcData` and per-edge `chordData` extension fields are now declared as typed `unknown`-bag fields on `RealtimeNode` / `RealtimeEdge` (the same pattern `__hierarchyNode` / `__radius` use), so callsites narrow at the read site instead of untyped arcData access. The `arc.centroid()` argument now constructs an explicit `DefaultArcObject` from the `ChordGroup` rather than casting; the one remaining cross-type cast (`Chord` → `ribbonGenerator`'s expected `Ribbon` parameter, where d3's configured-radius generator never reads the missing `radius` field) is now a typed `as unknown as Parameters<typeof ribbonGenerator>[0]` boundary cast with a comment instead of an unsafe any cast.
  - **`XYBrushOverlay.tsx`** + **`OrdinalBrushOverlay.tsx`** — typed the d3-brush ref as `BrushBehavior<unknown>`, the brush event callbacks as `D3BrushEvent<unknown>`, and the brush-group selection as `Selection<SVGGElement, …>` so all 12 unsafe brush casts on `g.call(brushFn)` / `g.call(brushFn.move, …)` resolve cleanly through d3-brush's typed call signatures. Brushes are now fully typed at the d3 boundary — no `any` remains in either overlay.

  This closes the OUTSTANDING_WORK "TypeScript Surface Cleanup" P0 item per the rationale called out in earlier passes: the remaining ~274 anys cluster in places where the cost-benefit doesn't pencil — vendored sankey-plus type stubs (16, intentional), `renderToStaticSVG.tsx` SSR boilerplate (27, hits many type seams across the server bundle), `fromVegaLite.ts` (11, dynamic Vega-Lite spec shape), `canvasMock.ts` (10, test utility deliberately loose), plus many small per-component sites that would each save 1–3 lines for non-trivial structural work. The principle stays: prefer modeling real shapes over mechanical replacement, and accept boundary casts that are legibly named (`as DefaultArcObject`, `as HierarchyPointNode<Datum>`) over unsafe any casts. New `any` in PRs is now opportunistic-flag territory, not a tracked backlog item.
- **Drop four d3 micro-deps via inlined replacements** — audited every d3-* dependency in `package.json` and removed the four where the dependency was clearly bigger than the surface we used:
  - **`d3-scale-chromatic`** → `src/components/charts/shared/colorPalettes.ts`. We use 3 categorical schemes (`schemeCategory10`, `schemeTableau10`, `schemeSet3`) and 19 sequential/diverging interpolators (`interpolate{Blues,Reds,Greens,Oranges,Purples,Greys,Viridis,Plasma,Inferno,Magma,Cividis,Turbo,RdBu,PiYG,PRGn,BrBG,RdYlBu,RdYlGn,Spectral}`). Categorical schemes are byte-identical hex arrays from the original ColorBrewer/Tableau/Vega palettes. Interpolators sample the canonical palette at 9–11 stops (vs d3's 256-stop precomputed LUTs) and use linear RGB interpolation rather than d3's Catmull-Rom basis splines — the ΔE across the gradient is sub-perceptual (< 1) for every palette, and binned legend output (the dominant consumer pattern) is identical at typical N=5–9. Output format matches d3's effective `Rgb#toString()` shape (`#rrggbb` for opaque colors), caught in transit by an SSR snapshot test that asserted on the hex form. **~76KB unpacked saved.**
  - **`d3-tile`** → inlined ~30 lines of slippy-tile math at the top of `GeoTileRenderer.ts`. The `tile()` chained-setter API was over-abstracted for a single call site; the math itself is just "given a viewport size + Mercator scale + translate, which tile triples cover it and what's the per-tile pixel offset." `tileWrap` is a one-line antimeridian wrap. **~20KB unpacked saved.**
  - **`d3-format`** → `src/components/charts/shared/numberFormat.ts`. Implements the chart-axis-relevant subset of d3's spec syntax: `[,][.precision][~][type]` with types `f`, `%`, `e`, `d`, `s`, `r`, `g`, plus the unparseable-spec fallback to `Intl.NumberFormat`. 19 round-trip tests lock in parity with d3 for the format strings semiotic emits internally and the realistic spec subset consumers pass via `xFormat`/`yFormat`/`valueFormat`. Dropped fill/align/sign/symbol/width and the binary/octal/hex/code-point/comma-rounded types — none of those appear in chart axis labels. **~42KB unpacked saved.**
  - **`d3-time-format`** → `src/components/charts/shared/timeFormat.ts`. strftime token parser backed by `Intl.DateTimeFormat` pinned to `en-US` for `%b`/`%B`/`%a`/`%A` (matches d3-time-format's default-locale behavior — `timeFormatDefaultLocale` is opt-in over there too — and keeps tick labels stable across CI runners, browser system locales, and SSR snapshot baselines). Handles `%Y`/`%y`/`%m`/`%d`/`%e`/`%H`/`%I`/`%M`/`%S`/`%L`/`%p`/`%b`/`%B`/`%a`/`%A`/`%j`/`%%` (every token semiotic emits internally + the realistic chart-axis subset). Pre-tokenizes the spec so per-tick formatting walks a resolved program rather than re-scanning the spec string. `dayOfYear` (`%j`) reads local calendar components and projects onto a UTC integer day count to avoid 23h/25h DST days skewing the integer division. 13 round-trip tests cover semiotic's default `%b %d, %Y` form and each token. Dropped `%U`/`%W`/`%Z`/`%c`/`%x`/`%X`/`%f` — none appear in chart axis labels. Also drops the transitive `d3-time` (~40KB) since `d3-time-format` was its only consumer in the tree. **~120KB unpacked saved (incl. d3-time).**

  Cumulative: ~258KB unpacked install-size reduction, ~40KB gzipped on the `xy`/`ordinal`/`network`/`geo`/`realtime` bundles. No public API change; the four removed packages plus `@types/d3-scale-chromatic`/`@types/d3-format`/`@types/d3-time-format` come out of `package.json`. Companion analysis identified `d3-brush`/`d3-selection`/`d3-zoom` as theoretically droppable but the bundle savings (~150KB) don't justify the touch-event correctness risk concentrated in the resulting custom pointer model — left those alone. Full suite (3560 tests across 192 files; +32 from the new format-shim suites) green; all 9 release gates clean; rebuilt bundles smoke-tested via `check:pack`.
- **`check:jsdoc-coverage` gate** — new `scripts/check-jsdoc-coverage.mjs` enforces a minimum agent-visible documentation surface on every HOC registered in `chartSpecs.ts`: a top-line one-sentence summary (TypeDoc renders this as the component blurb on `/api/charts`) and at least 2 `@example` blocks (examples drive `/api/typedoc`, generated AI docs, and the MCP `getSchema` prompt context — a single example doesn't show variation). Replaces the previous baseline of "TypeDoc resolves the type" — that only proved the JSDoc parsed, not that any of it was useful, so a new HOC could ship with zero examples and nothing in CI would notice. The 2026-04-26 38/38 audit was hand-checked at the time but had no regression detection; today's gate locks it in. Initial run flagged 8 gaps the previous audit missed: `AreaChart` and `StackedAreaChart` (a single `@example` apiece — both got a second covering gradients/normalization), and all 5 realtime charts (1 `@example` each, plus `RealtimeHistogram` had a multi-scenario block flattened into a single `@example` — split into proper separate blocks). Backwards-compat aliases (`export const RealtimeHistogram = RealtimeTemporalHistogram`) are followed once: the gate audits the canonical declaration so the alias's intentionally-minimal `@deprecated` block stays honest. Wired into `release:check`, `prepublishOnly`, and the CI workflow alongside `check:test-quality`. Closes the API Reference Documentation P0 next-work bullet.
- **`check:ai-examples-coverage` gate** — new `scripts/check-ai-examples-coverage.mjs` catches drift in `ai/examples.md`, the canonical copy-paste reference that ships in the npm tarball. Two failure modes: (1) **stale chart references** — a chart was renamed or removed in `chartSpecs.ts` but its section in `examples.md` survived, so agents that follow the example produce code that fails type-check (heuristic identifier match against the registry, with an explicit allowlist for non-chart surface APIs like `ThemeProvider` / `LinkedCharts` / `Tooltip` so they don't false-positive); (2) **coverage gaps** — a renderable chart was added to `chartSpecs.ts` but `examples.md` was never updated, so MCP / `--doctor` agents that read the file as the canonical example reference can't find a starting point. The 22-chart copy-paste backlog at gate-shipping time (`SwarmPlot` / `BoxPlot` / `RidgelinePlot` / `DotPlot` / `PieChart` / `DonutChart` / `GaugeChart` / `FunnelChart` / `SwimlaneChart` / `LikertChart` / `BubbleChart` / `QuadrantChart` / `MultiAxisLineChart` / `CandlestickChart` / `ScatterplotMatrix` / `MinimapChart` / `ChoroplethMap` / `ProportionalSymbolMap` / `FlowMap` / `DistanceCartogram` / `RealtimeSwarmChart` / `RealtimeWaterfallChart`) is captured in a one-way `COVERAGE_BASELINE` set inline in the script — mirrors `check:test-quality`'s burn-down approach: any baseline name that becomes covered in a future PR must be removed from the set in the same diff (otherwise a regression that drops the example would silently pass), and adding a NEW name to the baseline requires diff justification. The HOC's source-level `@example` blocks are still enforced by `check:jsdoc-coverage`, and MCP / `--doctor` agents still discover each chart through `chartSpecs.ts` + `getSchema`, so the baseline charts aren't agent-invisible — just narrative-light in the canonical copy-paste file. Wired into `release:check`, `prepublishOnly`, and the CI workflow alongside `check:ai-contracts`. Closes the AI Surface Behavior Contracts P0 next-work bullet (the "regenerate examples from runtime fixtures and diff" half — the rule-section regeneration half was already covered by `check:ai-contracts`).
- **OUTSTANDING_WORK P0 cleared** — all four previously-tracked P0 items are closed (API Reference Documentation, Chart Spec Registry, AI Surface Behavior Contracts, Test Quality Gate). The doc now points at the gates that hold the line for each, so future drift surfaces in CI rather than as backlog text. Re-open P0 only when a new release-confidence or doc-correctness gap surfaces — it should be the place that catches "we haven't written the gate yet," not "we keep meaning to come back to this."
- **Canvas render-helper module (`canvasRenderHelpers.ts`)** — extracted four primitives that recurred across `bar`/`area`/`line`/`pointCanvasRenderer.ts` in byte-identical form: `resolveCurveFactory(curve)` (the d3-shape token switch was duplicated identically between `area` and `line`; adding a curve token previously required two lockstep edits), `resolveCanvasFill(ctx, fill, fallback)` (replaces the `(typeof X === "string" ? resolveCSSColor(ctx, X) : X) || fallback` form that appeared 5+ times across the four renderers and silently fell back to `#000000` when consumers passed CSS-variable strings), `buildLinearFillGradient(ctx, fillGradient, baseFill, x0, y0, x1, y1)` (replaces `barCanvasRenderer`'s `buildBarGradient` and `areaCanvasRenderer`'s inline gradient block — both implemented the same `colorStops` / `topOpacity` two-shape switch with the same offset clamping and the same `parseCanvasColor` opacity-form normalization; `bar` already filtered NaN offsets before the 2-stop minimum check, `area` filtered them inline and could silently render a 1-stop transparent fill — the helper unifies on `bar`'s stricter behavior, with the renderer falling back to flat fill when the helper returns `null`), and `buildColorStopGradient(ctx, strokeGradient, x0, y0, x1, y1)` (replaces the stroke-side colorStops gradient construction in `area`'s top-stroke branch and `line`'s stroke branch). Renderer-specific path tracing (rounded-corner bar paths, area decay strips, line threshold-color crossings, area `traceAreaPath` with curve-vs-linear branching) stays in the renderer that owns the mark — this is an extraction of mechanical seam boilerplate, not an abstraction over what each mark draws. Net renderer surface: 784 → 686 lines (-98), with 163 lines of helpers added (net +65, but every duplication is gone — adding a new curve token, gradient form, or fill resolution case is one edit instead of four). New `canvasRenderHelpers.test.ts` (11 tests) locks in null-return semantics for pathological inputs (1-stop colorStops, NaN offsets), fallback behavior on null/undefined fills, and the linear-fallback sentinel. Companion P3 plan for a `findNearestSceneNode` hit-tester factory was audited and skipped — only XY + Ordinal share the quadtree-fast-path + closest-wins shape (~10 line overlap), Network and Geo have genuinely different two-loop / three-phase structures, and the per-mark hit functions that make up the bulk of each tester don't share. Full suite (3515 tests) green; `check:test-quality` baseline (156) unchanged.
- **`setupCanvasMock` adoption sweep — four rAF stubbing flavors + leak-tight cleanup** — `setupCanvasMock` now accepts `stubRaf: boolean | "noop" | "microtask"` so the four test-side rAF cadences live in one place: `true` (default, synchronous fire) for assertions that just want a paint, `false` for force-simulation specs that need jsdom's setTimeout cadence, `"noop"` for "observe initial mount-time state" regression suites that would recurse under sync fire (the per-frame `*Style → pipelineConfig` regression specs in `StreamGeoFrame.test.tsx` and `StreamNetworkFrame.test.tsx` now use this), and `"microtask"` for tests where sync fire would recurse `scheduleRender` but jsdom's setTimeout latency is too costly (the StrictMode HOC suite). Migration cleared the last three test files reimplementing canvas + Path2D + rAF/cAF spies inline (`StreamGeoFrame.test.tsx`, `StreamNetworkFrame.test.tsx`, `StrictMode.test.tsx`); `StrictMode.test.tsx`'s previous `teardownMocks` only restored rAF/cAF and leaked `getContext` + `Path2D` into later test files via the shared `HTMLCanvasElement.prototype` and `globalThis`, which the helper's symmetric capture-then-restore now closes. Sync-fire flavor returns rAF id `0` deliberately: `useFrame.scheduleRender` treats `rafRef.current` as a truthy "pending" flag (`if (rafRef.current) return`), and the assignment sequence `rafRef.current = requestAnimationFrame(cb)` lets a non-zero return overwrite the renderer's own `rafRef.current = 0` reset and silently coalesce the next `scheduleRender` into a phantom pending rAF. Caught during the migration when the previously-inlined sync stubs in `DotPlot.streaming-order` / `LikertChart.streaming-order` / `StreamOrdinalFrame` / `StreamXYFrame` push-API specs started returning `getScales() === undefined` after the second push; the docstring on the sync branch now spells out the invariant so a future "let's number the ids properly" change won't regress it. `noop` and `microtask` flavors return monotonically-increasing ids because their callers never relied on the truthy-flag invariant. The paired `cancelAnimationFrame` mock now honors cancellation for the `"microtask"` flavor (tracks ids in a `cancelled` set; the deferred callback no-ops on fire) so production cleanup paths — `useFrame` unmount, `DataSourceAdapter` chunk timers, `MinimapChart` polling — don't leak into post-unmount state updates or runaway loops in StrictMode-style tests; sync-fire and noop flavors don't need it (already-fired and never-fires respectively). Full suite (3515 tests across 189 files) green; `check:test-quality` baseline (156 mount-only candidates) unchanged.
- **Shared AI/MCP component metadata** — `ai/componentMetadata.cjs` is now the shared source for component category, import, renderability, and registry metadata across the CLI, MCP resources, and surface-parity checks. `check:surface` is wired into release gates so schema, `semiotic/ai`, MCP renderability, and server-renderer support cannot drift silently.
- **Shared chart recommendation engine** — `ai/chartSuggestions.cjs` powers both MCP `suggestChart` and `npx semiotic-ai --suggest`, with recommendations for network, hierarchy, geographic, temporal, categorical, and magnitude data shapes. The CLI supports stdin on all platforms via fd `0`.
- **MCP protocol smoke coverage** — `src/__tests__/scenarios/mcp-protocol.test.ts` exercises stdio JSON-RPC and Streamable HTTP initialization/tools-list flows, including robust parsing for JSON and SSE responses.
- **API docs extraction coverage** — `api-docs-extraction.test.js` locks down TypeDoc re-export resolution, props alias handling, function-signature formatting, examples, inherited-prop labels, and component summaries.
- **Docs route smoke check** — `check:docs-routes` validates prerendered homepage/API routes, route metadata, sitemap entries, and generated API JSON assets; `website:build` now runs it after prerender.
- **AI behavior contracts** — `ai/behaviorContracts.cjs` is now the structured source for agent-visible semantic rules that schema parity cannot express: categorical color precedence, required prop combinations, push/ref behavior, ID-accessor mutation requirements, and renderChart/static-data boundaries. `semiotic-ai --doctor` and MCP `diagnoseConfig` now accept `usageMode: "static" | "push"` so static/renderChart configs still require data while ref-push React HOCs can intentionally omit it. The MCP `semiotic://behavior-contracts` resource and generated AI docs consume the same rule metadata; `check:ai-contracts` is wired into release gates.
- **Test quality gate** — `check:test-quality` baselines existing frame/canvas mount-only assertion candidates and fails when new candidates are introduced without updating the baseline. The release and prepublish gates now run it so new tests must prefer semantic assertions against scene summaries, rendered output, callbacks, or user-visible behavior.
- **Streaming legend frame-domain subscriptions** — `StreamOrdinalFrame` and `StreamXYFrame` expose `legendCategoryAccessor` and `onCategoriesChange`; pushed legends now populate, shrink, relabel, and clear after insert/remove/update/clear. `LinkedCharts` has a live category registry so unified legends and shared category colors update from child chart domains.
- **ThemeProvider first-render coverage** — new tests prove preset/object themes, CSS custom properties, prop changes, and forced-colors initialization are visible to children on the first render.
- **PipelineStore config-only cache regressions** — cache tests now cover scene rebuilds from `themeSemantic.primary`, `themeSequential`, and `barColors` changes without data ingest.
- **HOC JSDoc coverage** — every public HOC (38/38) now ships with at least 2 `@example` blocks, a top-line summary that cross-references sibling charts via `{@link}`, and `@default` annotations on the most-used optional props. Previously only 5 HOCs had any examples; the rest relied on schema summaries. Format is consistent across families: simple usage → encoded variants → push-API or advanced cases. Surfaced through TypeDoc (`/api/typedoc`) and TypeScript hover-help.
- **streamProps construction helpers** — `src/components/charts/shared/streamPropsHelpers.ts` exposes three pure helpers that replace the spreads recurring in every XY/ordinal HOC's `streamProps = { ... }` literal: `buildBaseMetadataProps` (the `...(title && { title })` chain across `title`/`description`/`summary`/`accessibleTable`/`className`/`animate`, with per-field truthy-vs-defined gates that match the inline form), `buildTooltipProps` (the `tooltip === false ? () => null : (normalizeTooltip(tooltip) || defaultTooltipContent)` ternary), and `buildCustomBehaviorProps` (the conditional `customHoverBehavior` / `customClickBehavior` spread, with a `linkedHoverInClickPredicate` flag so geo / `CandlestickChart`-style HOCs that exclude `linkedHover` from the click predicate get the right semantics from the same helper). 19 HOCs migrated across the four families; the 9 holdouts have non-standard variants (LineChart's 4-state `tooltip === "multi"` branch, ChoroplethMap's 4-state `tooltip === true` branch, the geo HOCs' `resolved.X` metadata destructure, LikertChart and FunnelChart's chart-specific tooltip flow, MultiAxisLineChart's series unitization, QuadrantChart's overlay graphics) and stay inline because the helper would have to grow more knobs than the boilerplate it's saving. Net 19 files changed, 228 deletions vs 171 insertions (-57 lines on the HOC surface; the helper module adds ~135). The bigger win is centralizing the three predicates so a future change to the linked-hover-vs-click wiring rule edits one spot instead of 19. Unused `normalizeTooltip` imports in the migrated files dropped during the same pass; typecheck + 3515 unit tests + chart-specs / context7 / mcp-registry / test-quality gates all green.
- **AI-discoverability prep + DISCOVERABILITY.md playbook** — `server.json` at the repo root refreshed for the official MCP Registry publish flow (version + npm identifier sync'd to current `package.json`, title/websiteUrl/registryBaseUrl fields added that the registry validator wants). README gained an `mcp-name: io.github.nteract/semiotic` literal string in the MCP Server section (registry validator substring-matches it as proof the npm package and the registry entry are the same artifact) and a "Where to find Semiotic for AI assistants" section linking the discovery surfaces (Context7, DeepWiki, GitMCP, MCP Registry, Smithery) plus the agent-facing files that ship inside the package (`CLAUDE.md`, `llms.txt`, `llms-full.txt`, `ai/schema.json`, `ai/behaviorContracts.cjs`). New `check:mcp-registry` gate (`scripts/check-mcp-registry.mjs`) cross-references all three sources — `server.json`, `package.json#mcpName` / `name` / `version`, and the README literal — and fails the build if any of them drift, since drift only surfaces at publish time otherwise. Wired into `release:check`, `prepublishOnly`, and the CI workflow alongside `check:context7`. New top-level `DISCOVERABILITY.md` documents the 9 places worth listing Semiotic with copy-pasteable submission text and CLI commands; the README's discovery section is the consumer-facing summary, `DISCOVERABILITY.md` is the maintenance playbook.
- **Context7 manifest + freshness gate** — `context7.json` lives at the repo root and points the Context7 indexer at the agent-facing surface (`CLAUDE.md`, `docs/public/llms-full.txt`, `docs/src/pages/charts`, `ai/`) with `excludeFolders` for `dist`/`build`/`node_modules`/snapshot dirs, plus a `rules` array distilled from `behaviorContracts.cjs` (sub-path imports, push-mode `data` semantics, ID-accessor requirements for `remove`/`update`, categorical color precedence, geo-import discipline, required prop combinations, server-rendering boundaries). New `check:context7` gate (`scripts/check-context7.mjs`) validates JSON syntax, the 255-char-per-rule limit Context7 silently rejects on, that every `folders` entry resolves on disk, and that the sub-path rule's import names line up with `package.json`'s `exports` keys. Wired into `release:check`, `prepublishOnly`, and the CI workflow. `behaviorContracts.cjs` carries an inline maintenance note pointing edits at `context7.json` so content drift between the two stays visible during code review (the gate catches format drift but not semantic drift).
  - **`useFrameImperativeHandle(ref, { variant, frameRef, overrides?, deps? })`** at `src/components/charts/shared/useFrameImperativeHandle.ts` — extracts the 7-method `RealtimeFrameHandle` bridge (`push` / `pushMany` / `remove` / `update` / `clear` / `getData` / `getScales`) every HOC implemented inline. Three variants: `"xy"` (vanilla pass-through to `frameRef.current`), `"network"` (topology-walking `removeNode` / `updateNode`), and `"geo-points"` (`removePoint`-based with emulated `update`). HOCs with bespoke wrappers — `BubbleChart`'s wrapped push that tracks the streaming size domain, `SankeyDiagram` / `ChordDiagram`'s edge-shaped `getData` — pass `overrides` to selectively replace methods while keeping the variant defaults for the rest. `MultiAxisLineChart` and `LikertChart` keep their inline handles (per-series unitization and pre-aggregation diverge enough that the helper would fight rather than help). Migrated 22 HOCs across the four families.
  - **`const { width, height, enableHover, showGrid, showLegend, title, description, summary, accessibleTable, ...rest } = resolved`** — every HOC unpacked the post-`useChartMode` alias bundle into a 9-to-11-line block of `const X = resolved.X` lines. Replaced with a single destructure across 32 HOCs. Plain JS object destructuring (no helper, no API surface, no test) handles the same job, including the `?? false` fallback case that ForceDirectedGraph uses (translates cleanly to the destructure-default `showLabels = false` form because the `ChartModeResult` shape allows only `boolean | undefined`).
- **`useChartSetup` unification closed** — the standing question of whether `useChartSetup` should grow optional inputs for dual-axis (`MultiAxisLineChart`) and projection (geo) cases is resolved with no API change. `MultiAxisLineChart` already integrates by passing `colorBy: SERIES_FIELD` (a synthetic series field) and bumping `marginDefaults.left/right` to 70 for the dual-axis layout — the unitization step that makes the chart dual-axis lives above setup, not inside it. `ProportionalSymbolMap`, `FlowMap`, and `DistanceCartogram` integrate cleanly today with the existing setup surface; the d3-geo projection lives inside `StreamGeoFrame`, not in any HOC-reachable seam, so there is no "pre-projected coordinates" path that wants exposing. `ChoroplethMap` is a separate shape (sequential gradient legend driven by a value scale, not categorical) and is intentionally outside `useChartSetup`'s scope. Outcome: no new optional inputs added, no new consumers in the queue — the unification work is complete.
- **LineChart drops standalone `useStreamingLegend` — `useChartSetup` owns the full legend pipeline** — LineChart used to layer a separate `useStreamingLegend` call on top of `useChartSetup`: that hook re-tracked discovered categories via `wrapPush`/`wrapPushMany`, registered them with the parent `LinkedCharts` via `useLinkedChartCategories`, and produced a `streamingLegend` element + `streamingMarginAdjust` that the HOC merged on top of `setup.legend` / `setup.margin`. After this change, `useChartSetup` already does the equivalent end-to-end: `useChartLegendAndMargin` (called inside setup) registers the live category domain with `LinkedCharts`, and the synthesized `legendColorScale` + `setup.legend` carry the same provider → scheme → theme → STREAMING_PALETTE precedence the marks use. LineChart now spreads `setup.legendBehaviorProps` (which includes `legendCategoryAccessor` + `onCategoriesChange` for the frame, plus the legend slot and legend-interaction handlers) and reads `setup.legend` / `setup.margin` directly. `useStreamingLegend` stays in the codebase as a low-level escape hatch for aggregator HOCs that need to intercept push calls BEFORE ingest (LikertChart re-aggregating streamed rows into level × count); its docstring now flags this as a niche case and points new code at `setup.legend` / `setup.margin`. No behavior change in either bounded or push mode for LineChart consumers; 3507 unit tests including the dedicated push-mode legend color regression suite continue to pass.
- **Test quality gate burn-down: ordinal bar family + Playwright** — Two passes against the mount-only assertion baseline:
  - **Ordinal bar family unit tests:** `BarChart.test.tsx` (16 mount-only checks), `StackedBarChart.test.tsx` (8), and `GroupedBarChart.test.tsx` (1) replaced their `expect(frame).toBeTruthy()` mount-only assertions with semantic checks against the props the HOC actually forwards to `StreamOrdinalFrame`: `chartType`, `data`, `oAccessor`/`rAccessor`, `projection`, `oSort` (plus a sortedness check on the pre-sorted data when `sort` is `"asc"`/`"desc"`), `barPadding`, `enableHover`, `showGrid`, `size`, `stackBy`, `groupBy`, `normalize`, `legend.legendGroups[0].items` (distinct colors per category for `colorScheme` checks), and `frameProps` escape-hatch overrides. Caught and locked in a real distinction along the way: `GroupedBarChart` routes through `chartType: "clusterbar"`, not `"bar"`. The intentional sparse-array hardening test gets the documented `// test-quality-gate: allow-mount-only` opt-out so the gate doesn't fight a test whose whole purpose is to prove no-crash-on-sparse-input.
  - **Playwright integration specs:** 9 `canvas.toBeVisible()` / `svg.toBeVisible()` mount-only checks across `accessibility.spec.ts`, `brush-selection.spec.ts`, `coordinated-views.spec.ts`, `geo-charts.spec.ts`, `hoc-legend.spec.ts`, `realtime-charts.spec.ts`, and `streaming-regression.spec.ts` replaced with semantic `aria-label` regex matches (`/\d+/`). The data canvas's `aria-label` is set by `computeCanvasAriaLabel` only after the scene populates (e.g. `scatter, 50 points`), so the new check requires real paint — a regression that wires the canvas up but never draws would slip past `toBeVisible()` but trip the regex. The coordinated-views hover test now asserts a `.stream-frame-tooltip` element appears after hover (proving the interaction-canvas hit-test resolved a point) instead of just checking the overlay canvas exists.
  - **Net baseline change:** 190 → 156 mount-only candidates (~18% reduction across both passes). The Playwright sweep is the higher-leverage half: those tests run in a real browser, where mount-only checks are blind to drawn-pixels regressions that semantic assertions catch.
- **Sparse-array prop hardening across every ingestion path** — public chart HOCs now filter `null`/non-object entries from array props (`data`, `points`, `nodes`, `edges`, `flows`, `series`, `areas`) before any iteration. CSV/loader pipelines commonly emit `[null, validRow, undefined]`-shaped input, which previously crashed inside `useChartSetup`, `useColorScale`, `inferNodesFromEdges`, the choropleth geometry validator, and the StreamFrame ingestion path. A new shared identity-preserving helper at `src/components/charts/shared/sparseArray.ts#filterSparseArray` returns the original reference when nothing is dropped (preserving `useMemo` cache hits in the clean case) and is wired through every ingestion seam:
  - `useChartSetup` filters its `data` input and exposes the sanitized array as `setup.data`; the empty-state check filters `rawData` too, so `[null, undefined]` lands on the empty-state UI rather than rendering blank.
  - `DataSourceAdapter` filters `setBoundedData`, `setReplacementData`, `push`, and `pushMany`. Push-mode `ref.pushMany([null, valid])` now silently drops the null and lands the valid row instead of crashing extent reads inside the pipeline store.
  - `StreamGeoFrame.pushPoint`/`pushMany` and `StreamNetworkFrame.pushEdge`/`pushManyEdges` mirror the same filtering at the geo/network frame boundaries (those frames don't route through `DataSourceAdapter`).
  - 26 HOCs replaced their `safeData = data || []` with the identity-preserving filter; `MultiAxisLineChart`'s `series` prop, the network family's `nodes`/`edges`, and `ChoroplethMap`'s resolved `areas` got the same treatment.
  - `ForceDirectedGraph`/`SankeyDiagram`/`ChordDiagram` empty-state checks route through their filtered arrays so sparse-only input triggers empty UI.
  - `ProportionalSymbolMap` and `FlowMap` were migrated to drop their own pre-setup filter and read `setup.data` directly (eliminates the double-scan when `useChartSetup` would re-filter the same array).
  - A new `EMPTY_ARRAY` singleton (frozen) is used as the stable push-mode default in HOCs that need an array literal; per-render churn through the sparse-filter `useMemo` is gone.
  - New regression test `src/__tests__/scenarios/sparse-array-hardening.test.tsx` covers one HOC per data-iteration shape, plus push-mode ingestion drops and empty-state routing — 17 cases, all green.
- **Push-mode legend color regression suite (XY + geo)** — `src/__tests__/scenarios/push-mode-legend-colors.test.tsx` exercises the legend-color synthesis precedence (`CategoryColorProvider` → explicit `colorScheme` array → string scheme name → `ThemeProvider` categorical → default theme) against `LineChart` (xy / `useStreamingLegend` path) and `ProportionalSymbolMap` (geo / `useChartSetup` path) mounted in push mode for each tier. 10 tests total. The "bare push" tier's behavior is documented inline: it resolves to `LIGHT_THEME.colors.categorical` because the theme store seeds a non-empty default categorical palette, leaving `STREAMING_PALETTE` as a defense-in-depth fallback rather than a reachable production path. Negative-anti-source assertions catch any regression that surfaces `STREAMING_PALETTE` from a wrongly-ordered precedence chain.
- **StreamGeoFrame push-mode legend category emission** — `StreamGeoFrame` now reads `legendCategoryAccessor` + `onCategoriesChange` from props and emits the live category domain after every scene rebuild, mirroring `StreamXYFrame` / `StreamOrdinalFrame`. Push-mode geo HOCs (`ProportionalSymbolMap`, `FlowMap`) now propagate their discovered categories back through `useChartSetup`'s `frameCategories` state, so the synthesized legend renders with the correct swatches the moment data starts flowing. Previously the props were accepted on the HOC side but unread by the frame, so push-mode geo legends never populated. Frame-level coverage in `StreamGeoFrame.test.tsx` exercises the emission across `pushMany` / `removePoint` / `clear` so a regression in the wiring is caught at the frame level, not just through HOC scenarios.
- **Chart Spec Registry — Phases 1–4 (all 43 chart families)** — `src/components/charts/shared/chartSpecs.ts` is the single source of truth for the prop specifications of every Semiotic HOC: 15 ordinal + 12 XY + 7 network + 4 geo + 5 realtime = 43 charts. Three pure generators in `scripts/lib/chart-specs-generators.mjs` (`generateSchemaToolEntry`, `generateValidationMapEntry`, `generateMetadataEntry`) produce `ai/schema.json`, `validationMap.ts`, and `componentMetadata.cjs` entries from each `ChartSpec`; `scripts/regenerate-schema.ts` re-baselines `ai/schema.json` from the registry. A 130-test round-trip suite (`chart-specs-round-trip.test.ts`) iterates over `CHART_SPECS` and asserts deep structural equality on the parsed schema tool entry and validationMap entry per chart, plus componentMetadata category correctness and a top-level set-parity check that `CHART_SPECS` keys exactly match the canonical name sets in `ai/schema.json`, `validationMap.ts`, and `ai/componentMetadata.cjs`. `check:chart-specs` is wired into release/prepublish gates and the CI workflow. Adding a new chart is now one edit (a `ChartSpec` entry) plus regeneration; previously it required three coordinated hand-edits across schema/validation/metadata files.

### Changed

- **Docs prerendering pipeline** — route extraction handles nested and multiline route declarations, root and nested pages get idempotent canonical/LLM alternate/JSON-LD/noscript metadata, homepage metadata is normalized consistently, and prerender functions can be imported directly for scenario tests.
- **TypeDoc API reference** — `/api/typedoc` now covers the full chart HOC surface, resolves re-exported props declarations instead of stopping at reference stubs, shows component summaries/examples, formats callback prop signatures, and labels inherited props from shared interfaces.
- **ThemeProvider initialization** — the scoped ThemeStore is seeded with the resolved initial theme before children render. This removes the previous light-theme-first path for `useTheme()`, chart color defaults, and CSS variables.
- **Canvas theme bridge** — `useFrame` owns theme-change invalidation from a layout-timed effect: clear CSS-var color cache, mark the frame dirty, and schedule a repaint whenever the ThemeStore theme changes.
- **Streaming legends and linked colors** — push-mode legends now source swatch colors from the same provider/theme/color-scale path as rendered marks, so child legends and unified `LinkedCharts` legends agree.
- **HOC shared setup unification** — `LineChart`, `AreaChart`, `StackedAreaChart`, `QuadrantChart`, `ConnectedScatterplot`, `BubbleChart`, `ProportionalSymbolMap`, `FlowMap`, and `DistanceCartogram` now use `useChartSetup` for categorical color scales, legends, selection/hover/click behavior, loading/empty states, and margins, while keeping chart-specific logic (statistical overlays, gap handling, direct-label margins, line/area/stack transforms, size domains, quadrant overlays, projection, flow point→edge hover translation, and cartogram layout) local. `useChartSetup` itself now synthesizes a push-mode legend color scale from discovered categories using the same precedence as `useColorScale` (provider → explicit scheme → theme → STREAMING_PALETTE), so legend swatches and rendered marks agree on every converted chart without each one needing to layer `useStreamingLegend` separately.
- **StackedAreaChart AI contract** — `areaBy` is now marked required in the AI schema and validation map, matching the existing LLM guidance that StackedAreaChart needs an explicit grouping field for stacked series.
- **HOC rendering scenario tests** — high-value public wrapper smoke tests now assert scene summaries, legend labels, annotation labels, and explicit empty/loading states instead of only proving that a canvas mounted.
- **OUTSTANDING_WORK.md** — collapsed into an active priority backlog only; completed dependency migrations, theming milestones, AI/MCP work, prerendering, streaming legend work, quadtree work, and cache/theme fixes were removed from the backlog and recorded here instead.

### Removed

- **`check:schema` / `check-schema-freshness.js`** — schema↔validation per-prop drift is now construction-guaranteed by the Chart Spec Registry round-trip (`check:chart-specs`). The CLAUDE.md component-coverage cross-check that lived inside `check:schema` is preserved as a slim, focused gate at `scripts/check-claude-md-coverage.js` (`npm run check:claude-md-coverage`). `check:surface` no longer asserts schema↔validation name parity (also covered by registry round-trip) and instead focuses on `semiotic/ai` exports, MCP renderable registry entries, AI component metadata, and server renderChart configs. CI workflow and release/prepublish gate scripts are updated accordingly.

### Fixed

- **Production builds preserve `"use client"` after terser** — `npm run dist:prod` was failing the post-build directive-placement gate: every client bundle's minified output came out missing the directive. Root cause: `useClientPlugin.renderChunk` was prepending `"use client";` to the output, then terser's `renderChunk` ran AFTER it and silently dropped the top-level string expression through its parse → compress → emit pipeline (default terser doesn't preserve `"use client"` the way it preserves `"use strict"`). Fix: split `useClientPlugin`'s registration so its `transform` hook still scans modules during the parse phase but its `renderChunk` is appended LAST in the plugin array — after terser. The directive is the absolute final write to the chunk; terser never sees it. Caught by the inverse-direction post-build assertion that gates client-only bundles must carry the directive (added in the previous round); without that gate the regression would have shipped silently.
- **`PipelineStore.ingest` is idempotent on identical bounded data refs** — the SSR branch in every Stream Frame calls `store.ingest({ inserts: data, bounded: true })` from inside render. React StrictMode renders components twice in dev mode, so the second render's ingest would clear the buffer and re-fill it from the same data array — wasted work, and a real correctness risk if a future change made the second pass non-trivially different. Now: the first call records `_lastBoundedInsertsRef`; a subsequent call with the same reference returns `false` immediately as a no-op. `clear()` resets the dedupe ref so post-clear ingests re-run normally. Streaming (non-bounded) ingests are unaffected — each push is meaningful and shouldn't dedupe.
- **Build's `"use client"` detection accepts leading comments** — the rollup plugin used `code.startsWith('"use client"')`, which silently missed every source file that opened with a JSDoc block (StreamOrdinalFrame, useFrame, useHydration, useChartSetup, several others — 7 files total). Bundles still ended up directive-tagged in practice because each chunk pulled in *some* other module that opened with the bare directive, but a future change isolating one of those JSDoc-headered files into its own chunk would silently lose the directive on its bundle. Replaced with `hasLeadingUseClientDirective()` that skips leading whitespace + line comments + block comments before checking — the same way Next.js / React's parsers interpret the directive. Added: (1) a 14-case unit test covering positive (with/without leading comments, single vs double quotes) and negative (directive in a string, after an import, no directive at all) inputs; (2) a complementary post-build assertion that `clientOnly: true` bundles MUST carry the directive on output (catches the inverse regression where a detection bug silently drops the tag from a chart-family bundle, which would crash Next.js Server Components importing from that sub-path with browser-API errors at runtime).
- **`cancelIntroAnimation` now clears per-node `_introClipFraction`** — `synthesizeIntroPositions` sets `_introClipFraction = 0` on line and area scene nodes (the canvas renderers consume it directly to clip the path from the left). The earlier Phase 4 `cancelIntroAnimation` cleared `prevPositionMap` / `prevPathMap` / `activeTransition` but left the per-node flag, which would silently produce a fully-clipped (blank) line / area chart on the first canvas paint after SSR hydration. Now walks the scene and resets the flag to `undefined` for line / area nodes. Regression test in `PipelineStore.cancelIntro.test.ts` asserts every line node's clipFrac is undefined after cancel.
- **CSR mounts skip the wasted SVG render** — the SSR/hydration gate on every Stream Frame was `if (isServerEnvironment || !hydrated)`, which forced a full SVG render on the first render of every client-side mount, even when there was no SSR HTML to match. Tightened to `if (isServerEnvironment || (!hydrated && wasHydratingFromSSR))` — the SSR signal we already use for intro-animation cancellation now also gates this branch. CSR mounts skip the SVG render entirely and go straight to canvas; SSR rehydration still gets the byte-identical SVG output it needs. Net effect: one less synchronous scene-build + SVG conversion per client-only chart mount, with no behavior change for SSR consumers.
- **`createStore` no longer calls `createContext` at module load** — even with the `"use client"` directive removed from `semiotic/server`, the bundle still pulled in `createStore.tsx`, which called `React.createContext` eagerly when each store factory ran. React Server Components ship a build of `react` that omits `createContext` entirely, so importing `semiotic/server` from a Server Component threw `(0, p.createContext) is not a function` before `renderChart` ever ran. Refactored `createStore` to defer the `createContext` call until `Provider` / `useSelector` actually executes — both of which only run on the client. Added an `RSC import safety` regression test that mocks `react` to throw on `createContext` and asserts the factory call doesn't trip it. Caught by the SSR demo's `manual-placeholder` route at request time.
- **`ForceDirectedGraph` accepts `nodeIdAccessor` (camelCase)** — the historical prop name was `nodeIDAccessor` (uppercase ID), which was inconsistent with the rest of the network HOCs (`SankeyDiagram`, `ChordDiagram`, `TreeDiagram`, `OrbitDiagram` all use camelCase `nodeIdAccessor`). The casing inconsistency surfaced during the SSR demo's verification matrix. Both prop names are accepted now; `nodeIdAccessor` is canonical and `nodeIDAccessor` is a `@deprecated` alias slated for removal in 4.0. When both are passed, `nodeIdAccessor` wins. Codemod follow-up tracked for the external `semiotic-codemod` repo: a `force-directed-graph-node-id` transform that renames the JSX attribute on existing `<ForceDirectedGraph>` usages.
- **`semiotic/server` no longer carries `"use client"`** — the build's directive plugin tagged any chunk that contained a transitively-imported client module, which leaked the directive into the server-only entry point. Calling `renderChart` (or any other server export) from a Next.js Server Component threw at runtime: "Attempted to call X() from the server but X is on the client." The fix is a per-bundle `serverOnly` flag on the build config that opts the server bundle out of the directive unconditionally, plus a post-build assertion (`assertDirectivePlacement`) that fails the build if the regression ever returns. Caught by an SSR demo that exercised the manual-placeholder pattern; the auto-hydrating XY/ordinal/network HOCs were unaffected because they don't import from `semiotic/server`.
- **HOC JSDoc accuracy pass** — 13 doc inaccuracies caught and corrected against source: `ForceDirectedGraph` `nodeSize` / `nodeSizeRange` defaults, push-mode opt-in for `nodes`/`edges`, and the fabricated `frameProps.initialPositions`; `PieChart.startAngle` units (degrees, not radians) and the matching example value; `PieChart.valueAccessor` aggregation by `Math.abs` for negatives; `QuadrantChart` example commentary; `ChoroplethMap.areas` shape (`Feature[]`, not `FeatureCollection`) and the async `resolveReferenceGeography` example pattern; `MinimapChart` examples that referenced non-existent `chart`, `minimapHeight`, `initialExtent`, `onBrushChange` props; `ScatterplotMatrix` example that wrapped the matrix in an outer `<LinkedCharts>` even though the component already creates its own provider internally; `ProportionalSymbolMap` push example missing the `id` field required by `pointIdAccessor`. All examples now match the real prop surface and copy-paste cleanly.
- **AI chart suggestions copy/paste correctness** — ForceDirectedGraph suggestions no longer imply nodes are optional, hierarchy suggestions reference the provided data shape, heatmap recommendations require two dimensions plus a value, sample inputs are capped, and generated JSX string props are escaped safely with `JSON.stringify`.
- **MCP HTTP test robustness** — startup retries wait for child-process exit before rebinding; response parsing handles plain JSON and SSE data events instead of assuming a single `data:` line.
- **Prerender structured-data duplication** — injected JSON-LD now carries the same `data-jsonld="semiotic"` marker the client hook checks, preventing duplicate runtime scripts. De-duplication is scoped to Semiotic-owned JSON-LD rather than all SoftwareApplication schemas.
- **Prerender metadata consistency** — canonical and `og:url` metadata are normalized together, including the homepage URL shape.
- **SSR alignment test isolation** — `ssr-alignment.test.ts` checks a temporary SceneToSVG copy instead of mutating tracked source files during parallel Vitest runs.
- **GaugeChart LLM docs** — machine-readable docs now correctly list `thresholds` as optional, matching the TypeScript API.
- **`validateProps` data shape handling** — the `"none"` data shape is handled explicitly so no-data components do not accidentally fall through realtime validation assumptions.

### Tooling

- **3324 unit tests pass** after the latest backlog cleanup and cache regression additions.

## [3.4.2] - 2026-04-23

### Added

- **`gradientFill` on `BarChart`** — same API as `AreaChart.gradientFill`: `true` for a default 80%→5% opacity fade on the resolved bar color, `{ topOpacity, bottomOpacity }` for explicit opacity stops, or `{ colorStops: [{offset, color}, ...] }` for arbitrary multi-color gradients. Direction always runs from each bar's tip (opposite the baseline) toward its base, so positive/negative and vertical/horizontal orientations all do the right thing. The scene builder now tags every rect with `roundedEdge` unconditionally (previously only when `roundedTop > 0`) so gradient direction resolves without requiring rounded corners. New `buildBarGradient` helper in `barCanvasRenderer.ts` builds the `CanvasGradient` per bar; `StackedBarChart` / `GroupedBarChart` get it for free via the shared scene + renderer.
- **SVG / SSR rendering for bar gradients** — `ordinalSceneNodeToSVG` in `SceneToSVG.tsx` emits `<defs><linearGradient>` + `fill="url(#id)"` for rect nodes carrying `fillGradient`. Works through both `renderToStaticSVG` (server) and `animatedGif` (GIF export) automatically since both delegate to the shared scene-to-SVG converter. Uses `gradientUnits="userSpaceOnUse"` with absolute coords so each bar's gradient tracks its own rect. New `safeSvgId` helper coerces category names containing spaces/punctuation to a legal SVG id charset before embedding them in the gradient's `id` and `url(#...)` reference.
- **`renderers/colorUtils.ts`** — shared `parseCanvasColor(ctx, color)` used by both `barCanvasRenderer` and `areaCanvasRenderer`. Resolves any valid CSS color (named like `"steelblue"`, `hsl()`, `rgb()`, hex short/long) to an `[r, g, b]` tuple via a `ctx.fillStyle` round-trip that the browser normalizes. Uses a sentinel-probe pattern so silently-rejected invalid colors (canvas ignores them and leaves `fillStyle` at the previous value) fall back safely instead of being mis-parsed as the prior color. Unified the two previously-duplicated local `parseColor` helpers. Bar-gradient dev demos on `/charts/bar-chart` cover three shapes: opacity fade, multi-color stops, and horizontal bars.

### Changed

- **JSX transform flipped to the automatic runtime.** `tsconfig.json` and `tsconfig.mcp.json` now use `"jsx": "react-jsx"` instead of the classic `"jsx": "react"`. JSX compiles to imports from `react/jsx-runtime` rather than `React.createElement(...)`, matching React 17+ guidance and removing the "outdated JSX transform" runtime warning that was peppering test output. ESLint flat config layers `reactPlugin.configs["jsx-runtime"].rules` on top of `recommended` to disable `react/react-in-jsx-scope` and `react/jsx-uses-react` (both obsolete under the new runtime). 17 test files lost their now-redundant `import React from "react"` imports; the 51 files that reference `React.X` types kept theirs. Rollup's `external` predicate in `scripts/build.mjs` extended to cover the `react/jsx-runtime` and `react/jsx-dev-runtime` subpaths alongside the existing `react-dom/server` entry (auto-external marks package roots external but not subpaths).
- **Empty legends no longer reserve margin.** `useChartLegendAndMargin` previously returned a truthy legend object with `legendGroups: [{ items: [], label: "" }]` when mounted with no `data` (push-API pattern) plus `colorBy` — that reserved 110px of right margin and rendered only the legend's header neatline. Zero-item legends now resolve to `undefined`, so no margin is reserved and the chart uses the full width until categories arrive. Surfaced by the "Update: Bar Chart" demo on `/features/push-api`.
- **Dependency hygiene.** `react-router` and `marked-gfm-heading-id` moved from `dependencies` → `devDependencies` (both are docs-only — never imported by anything under `src/`). Removed `tslib` as an explicit dev dep (no `importHelpers: true` in either tsconfig, so TypeScript never emits tslib references). `@testing-library/dom` now an explicit `devDependency` (was a transitive peer of `@testing-library/react@16+`; missing on `npm install --legacy-peer-deps` and broke 79 test files on the publish workflow). Net: Cloud consumers installing the library get 19 runtime deps instead of the 22 they were getting before. `grep -c "react-router\|marked-gfm-heading-id\|tslib" dist/semiotic.module.min.js` returns 0.

### Fixed

- **Publish workflow OOM in `prepublishOnly`.** Four of the five `node scripts/build.mjs` invocations across package.json scripts were missing the `--max-old-space-size=8192` flag that `dist` and `dist:prod` carry; the one that ran on publish hit Node's 4GB default heap ceiling and died during rollup minification with a mark-compact GC failure (exit 134). All five invocations (`build:analyze`, `build:prod`, `pretest:dist`, `release:check`, `prepublishOnly`) now share the heap bump, and the last two route through `npm run dist:prod` so there's one source of truth for how to invoke the build.
- **`parseCanvasColor` detects silently-rejected invalid colors.** The browser ignores invalid CSS color assignments without throwing — `fillStyle` stays at whatever was set before. Without a probe, feeding an invalid color to the parser would mis-read the *previous* color as the caller's input. Added a sentinel-set-first pattern: assign `#010203` before the user's color, then compare; if the sentinel is still there (and the input wasn't literally the sentinel), return the fallback tuple. Also guards the non-string `fillStyle` case (`CanvasGradient` / `CanvasPattern`).
- **`buildBarGradient` / `buildRectSVGGradient`: < 2 valid stops falls back to solid.** Both previously checked `fg.colorStops.length >= 2` but then filtered out `NaN` offsets inside the loop — a configured list of 2 stops with one NaN produced a single-stop gradient (flat color) or, on the SVG path, emitted `offset="NaN"` which invalidates the whole gradient. Now both filter for finite offsets first, clamp, then require ≥2 valid survivors before building.
- **Bar renderer preserves `CanvasPattern` fills when `fillGradient` is set.** The opacity branch of `buildBarGradient` used a hardcoded `"#4e79a7"` fallback when the resolved fill wasn't a string, silently replacing a `CanvasPattern` fill with a grey gradient. Now guards: if the resolved fill isn't a string, the gradient is skipped entirely and the pattern fill renders as intended.
- **Candlestick transition exit stubs preserve bodyWidth.** `snapshotPositions` now captures `node.bodyWidth` into `prev.w` so the candlestick exit node reads the pre-transition width instead of falling through to the 6px default on the final frame. `getNodeIdentity` prefers an existing `_transitionKey` over the datum-derived key so exit stubs stay stable across overlapping transitions (affects all exit-node types, not just candlestick).
- **`CandlestickChart` OHLC validation gap.** When the user asks for OHLC mode but the data is missing `open`/`close` fields, `warnMissingField` and `validateArrayData` now cover all four accessors. Previously the scene builder silently dropped bars and the chart rendered blank with no feedback.

### Tooling

- **`noUnusedLocals` / ESLint cleanup pass.** 17 test files under `src/components/` and `src/__tests__/scenarios/` had bare `import React from "react"` imports that existed only to satisfy the classic JSX transform. Removed with the transform flip. The 51 files that use `React.SomeType` / `React.ComponentProps<>` kept their imports.
- **3246 unit tests pass** (was 3216 in 3.4.1). Net adds: 9 `buildBarGradient` tests + 6 SVG `gradientFill` tests in `SceneToSVG.test.tsx` + 1 `BarChart` empty-legend suppression test + 8 `parseCanvasColor` tests covering hex normalization, named colors, invalid-with-string-prev, invalid-with-non-string-prev, and the sentinel-self edge case + 2 `ordinalSceneBuilders` tests for roundedEdge tagging and fillGradient attachment + 2 NaN-stop fallback tests.

### Docs

- **`/charts/bar-chart`** — new "Gradient Fill" section under Examples with three live demos (default opacity fade, multi-color colorStops, horizontal direction flip) and a props-table row. Generator seeds match the page's existing deterministic pattern (no `Math.random()` at module scope).
- **OUTSTANDING_WORK.md** — added "Legend auto-population from pushed categories [YELLOW]" under the Push API section. Captures the 3.4.2 short-circuit (empty legends don't reserve margin), the real design (an `onCategoriesChange` callback on StreamOrdinalFrame + StreamXYFrame threading through `useChartSetup` state into `useChartLegendAndMargin`'s existing `categories` param), known landmines (first-ingest timing, sorted-array dedupe, XY's `groupAccessor` variant, `LinkedCharts` + `CategoryColorProvider` interaction), and an estimated ~150 LOC surface across 5 files.

## [3.4.1] - 2026-04-22

### Added

- **`CandlestickChart` HOC** (`semiotic/xy`) — wraps `chartType="candlestick"` with the same mode-aware, animated, push-API conventions as the other XY HOCs. Required: `highAccessor`, `lowAccessor`. Optional: `openAccessor` + `closeAccessor` — omit both and the chart degrades to a range/dumbbell visualization (endpoint dots + wick, no body). Honors `mode="primary" | "context" | "sparkline"`: `scalePadding` scales from width (12 / 10 / 3) to keep leftmost/rightmost bars from clipping, `extentPadding` drops to 2% at widths ≤200 so the y-domain isn't padded into uselessness, and sparkline zeroes `top`/`bottom` margin (axes are stripped, so the 2px defaults were dead space). Full docs page at `/charts/candlestick-chart` with static ↔ streaming toggle, range-chart demo, compact-mode grid for OHLC + Range, and an Animation section demoing data-morph (seeded regenerate button) and a sliding push/remove window.
- **Candlestick animation support** — the transition pipeline in `pipelineTransitions.ts` gained full enter/update/exit branches for `type: "candlestick"` nodes. Bars matching by x-identity smoothly interpolate all four y-coords (`openY`, `closeY`, `highY`, `lowY`) when data updates; new bars fade in; scrolled-off bars fade out with a held-in-place gray stub. Snapshot carries `bodyWidth` too so exits don't jump to a 6px fallback on the final frame. Renderer now composites `decayOpacity * style.opacity` so decay and transition fades stack. `getNodeIdentity` prefers an existing `_transitionKey` over the datum-derived key so exit stubs stay stable across overlapping transitions (fixes a latent reshuffle risk for *all* exit-node types, not just candlestick).
- **Server-side rendering for candlestick** — `renderChart("CandlestickChart", ...)` works through a new entry in `serverChartConfigs.ts`. Passthrough config: HOC-level accessors map 1:1 to frame-level ones; `openAccessor`/`closeAccessor` are forwarded without defaults so `PipelineStore` can auto-detect range mode.
- **`compactMode: boolean` on `useChartMode` return** — the context∨sparkline union now lives on the hook instead of being recomputed in each HOC. `GaugeChart` consumes it (replaces the local `modeIsContext || modeIsSparkline` flag and collapses three conditional-render branches into one).
- **`candlestick-range-*` visual regression fixtures** — 3 new modes × 3 browsers = 9 baselines added to the chart-modes matrix specifically covering range-mode rendering (the path that motivated the dot-radius cap).

### Changed

- **Candlestick sparkline rendering** — three rendering changes converge to make high/low lines actually visible at 120×24:
  - Wick is drawn **on top** of the body at `layout.height < 60` with a 2px minimum stroke. At sparkline heights the protrusion above/below a tiny body is often <2px and lands on subpixel boundaries, antialiasing to ~11% alpha (invisible). Drawing the wick last shows the full high-low range as a continuous line through the body.
  - **Range-mode dot radius** scales with `bodyWidth/2` and caps at `layout.height * 0.12` (was hardcoded `max(wickWidth * 2, 4)` — ≥4px always, marble-sized on a 24px row). Scales up for primary/context.
  - Scene builder now computes the **same gap-derived `bodyWidth`** in OHLC and range modes so the renderer has a scale-aware basis for dot sizing.
- **`GaugeChart` needle formula simplification** — `innerRadius > 20 ? innerRadius - 8 : radius - 1`. The `Math.max(1, ...)` / `Math.max(2, ...)` floors in the previous formula were dead: the guarded expression is always well above the floor in either branch.
- **Type safety sweep** — ~216 `any` types eliminated across the codebase. Scene-node interfaces, scale helpers, hook returns, and accessor resolution gained concrete types. No behavior change; catches more regressions at compile time.
- **Major dependency updates** — `@playwright/test` + `playwright-chromium` `^1.17.1` → `^1.59.1` (regenerated 9 darwin baselines for chromium font-rendering shifts on label-heavy charts), `vitest` + `@vitest/coverage-v8` + `@vitest/ui` `^4.0.18` → `^4.1.4`, `typedoc` `^0.28.17` → `^0.28.19`, `@axe-core/playwright` `^4.11.1` → `^4.11.2`, `@modelcontextprotocol/sdk` 1.27.1 → 1.29.0, `@types/node` aligned to Node 22.19.17 (matches the Volta-pinned runtime). `.node-version` corrected from `18` → `22.22.1`.

### Fixed

- **`RealtimeHistogram.showLegend` dead pass-through** — `showLegend` was being fed into `useChartMode` but the resolved value was never consumed (the HOC doesn't construct a `legend` prop for StreamXYFrame). Removed the feed-in and updated the comment to explain the absence.
- **`arrowOfTime` wrongly exposed on `StreamOrdinalFrame`** — removed. The prop only applies to XY time-series layouts; its presence on the ordinal frame was a leftover from a shared-types refactor.
- **Doc TOC duplicate-key warning** — two sections titled "When to reach for which" on `/theming/semantic-colors` slugged to the same React key. Renamed to "When to reach for which role" and "When to reach for which primitive"; `PageLayout` additionally de-dupes TOC keys defensively so a transient DOM overlap during route transitions can't re-surface the warning. `item.id` still carries the real heading id for anchor navigation; `item.key` is a separate React-only identifier.
- **Shadowed cookbook import in `App.js`** — `import CandlestickChartPage from "./pages/cookbook/..."` was re-importing the same symbol used by the new `/charts/` route, so the charts-route fell through to the cookbook recipe. Renamed to `CandlestickCookbookPage`.

### Tooling

- `ai/schema.json` and `validationMap.ts` gained `CandlestickChart` entries; `check-schema-freshness.js` and `check-ssr-alignment.js` both pass.

## [3.4.0] - 2026-04-18

### Added

- **Tooltip format cascade** — `valueFormat` on ordinal HOCs and `xFormat`/`yFormat` on XY HOCs now flow through to the default tooltip automatically, so a BarChart with `valueFormat: d => \`$\${d/1000}k\`` shows "$450k" on both the axis and the tooltip. Wired into: BarChart, StackedBarChart, GroupedBarChart, DotPlot, SwarmPlot, SwimlaneChart, LineChart, AreaChart, StackedAreaChart, Scatterplot, BubbleChart, ConnectedScatterplot, QuadrantChart, Heatmap. `buildOrdinalTooltip` and `buildDefaultTooltip` gained format params; a new `applyFormat` helper wraps formatter calls in try/catch so a misbehaving formatter falls back to the built-in `formatVal` instead of breaking the tooltip. Custom `tooltip` props still fully override the default (re-pass the formatter inside `Tooltip({format})` / `MultiLineTooltip({fields:[{format}]})` if you want it to apply). New "Format Cascade" section on `/features/tooltips`.
- **`sort: "auto"` on ordinal HOCs** — preserves insertion order while streaming and falls through to value-desc on static data. Applied to `oSort` on the frame and to `sort` on BarChart / StackedBarChart / GroupedBarChart / DotPlot. **DotPlot's default changed from `sort: true` to `sort: "auto"`** — fixes categories shuffling during streaming in the quick-start docs demo and any push-API usage.
- **`replace()` method on `StreamOrdinalFrameHandle`** — atomically swaps the dataset while preserving the store's category insertion-order memory and the transition position snapshot. Routes through a new `DataSourceAdapter.setReplacementData()` (emits `{bounded: true, preserveCategoryOrder: true}`); falls through to progressive chunking for large replacements. `LikertChart`'s re-aggregation now uses `replace()` instead of `clear() + pushMany()` so streaming question order stays stable across ticks.
- **`Changeset.preserveCategoryOrder`** — new flag on the ingest changeset. When true on a bounded changeset, the store replaces the buffer contents but does NOT clear its category insertion-order memory, and marks itself as having received streaming-sourced data. The machinery that makes aggregator HOCs (LikertChart, future density/bin charts) behave like live streams even though the transport is wholesale replacement.
- **`getScales()` on the shared `RealtimeFrameHandle`** (optional) — routed through 8 ordinal HOCs + 9 XY HOCs + 5 realtime HOCs. Returns the frame's resolved scales (`{o, r, projection}` for ordinal, `{x, y}` for XY). Network/geo/hierarchy HOCs stay compliant by virtue of the method being optional.
- **`LikertChartHandle`** — narrowed ref handle type exported from the public entry point. Extends `RealtimeFrameHandle` and types `getScales()` as returning `OrdinalScales`, so `ref.current?.getScales()?.o.domain()` works without casts.
- **`useFrame` composition hook** (`src/components/stream/useFrame.ts`) — extracts shared Tier A concerns across all four Stream Frames (size + responsive sizing, margin merge, foreground/background graphics resolution, animate → transition, current theme subscription, stable accessible-table id, rAF-coalesced render scheduling with unmount cleanup, pointer-coalesced hover handlers, theme-change effect). ~300 lines of duplication removed. No behavioral change for consumers.
- **FlowMap SSR support** — `renderChart("FlowMap", ...)` now works server-side via a new `flowMap` entry in `serverChartConfigs.ts`. Expands `{flows, nodes}` into the line-shape StreamGeoFrame expects, with value-proportional edge widths, `edgeColorBy` / `edgeWidthRange` / `edgeOpacity` / `edgeLinecap` honored. Function-valued `edgeColorBy` returning literal CSS colors passes through unchanged (via shared `getColor`).
- **`LikertChart`** added to the server-side `ChartName` union — was registered in `CHART_CONFIGS` but absent from the TS union, so `renderChart("LikertChart", ...)` would type-error despite working at runtime.
- **`animate` prop on every HOC chart** — `animate?: boolean | { duration?, easing?, intro? }` wired across all XY, ordinal, network, and geo HOCs. Stream Frames resolve `animate` → `transition` internally, with synthesized intro animations: bars from baseline, wedges from collapsed arc, lines/areas clipped from left, points from `r=0`, network nodes from chart center, geo points from center. Wedge angle interpolation for pie/donut data changes. Respects `prefers-reduced-motion`.
- **Quadtree spatial index** for point hit testing on XY (scatter/bubble), Geo (proportional symbol maps), and Ordinal (swarm plots) when point count exceeds 500. Each store tracks `maxPointRadius` so the hit tester widens its query for variable-size points (BubbleChart, proportional symbols). Shared `findHitPointInQuadtree` (`src/components/stream/quadtreeHitTest.ts`) uses `quadtree.visit()` to enumerate every candidate within the search region, eliminating the nearest-only miss that `quadtree.find()` had on heterogeneous-radius scenes.
- **`Path2D` cache on network edges** (`NetworkBezierEdge` / `NetworkRibbonEdge` / `NetworkCurvedEdge`) — `_cachedPath2D` + `_cachedPath2DSource` fields invalidate when `pathD` changes. Shared between `NetworkCanvasHitTester` and `networkEdgeRenderer`.
- **`waitForChartReady` / `waitForAllChartsReady` / `waitForRafs` / `waitForStreamingUpdate`** in `integration-tests/helpers.ts` — event-driven Playwright waits replacing the per-spec `waitForVisualization` + `waitForTimeout(N)` pattern.
- **`HoverPointerCoords` type** in `hoverUtils.ts` — narrower hover-handler signature replacing the `as unknown as React.MouseEvent` cast that the rAF-coalesced path used to need.
- **`ordinalFixtures.ts` + `recordCanvasOps` test utilities** — shared sample datasets for bar-chart tests; behavior-level draw-op recorder that replaces brittle `toHaveBeenCalledTimes` assertions in canvas-renderer tests.
- **`describe.each` combinatorial coverage** for `lineCanvasRenderer` over (curve × decay × thresholds), exercising the path-selection invariants that previously had a single test.
- **3000+ unit tests passing** (was 2890 in 3.3.x). Added cache-invalidation regressions for `_colorMapCache`, `_colorSchemeMap`, `_categoryIndexCache`, `_stackExtentCache`, accessor explicit-clear, ParticlePool free-list, `findHitPointInQuadtree` variable-radius, `resolveCSSColor` version counter, swimlane bandwidth clamp.
- **Theme-driven selection opacity** — `theme.colors.selectionOpacity` (already defined on `SemioticTheme`; built-in presets set it to 0.1–0.15) is now wired into the dimming applied by `hoverHighlight`, legend isolate, and linked selections. Previously the value was emitted as the `--semiotic-selection-opacity` CSS variable but never read. A new `useResolvedSelection(selection)` hook merges the theme value into the selection config; every HOC plus `Treemap` now passes through it. Resolution order is `selection.unselectedOpacity` (per-chart) → `theme.colors.selectionOpacity` → `DEFAULT_SELECTION_OPACITY` (library fallback). Clients that previously reached into the package to change `DEFAULT_SELECTION_OPACITY` can now do `<ThemeProvider theme={{ colors: { selectionOpacity: 0.5 } }}>` instead.

### Changed

- **Function comparator on ordinal `sort` / `oSort` is now a category-key comparator** — prior types said `(row, row) => number` but the frame always invoked it with category name strings, so any user passing a row-comparator was getting silently incorrect ordering. Tightened to `(a: string, b: string) => number` on BarChart, DotPlot, GroupedBarChart, StackedBarChart, and the frame's `oSort` type. `useSortedData` treats function-valued sort (and `"auto"`) as pass-through since the frame owns category ordering. No usages in `src/`, `docs/src/`, or `integration-tests/` passed a function comparator.
- **Stream Frame perf pass** — `OrdinalPipelineStore` decay/pulse no longer rebuild a `Map<datum, index>` every frame (cached against `_dataVersion`); pulse wedge inner loop went from `O(wedges × data)` to `O(matches per category)` via `getCategoryIndexMap`. `PipelineStore` stacked-area extent fused into a single pass; `resolveColorMap` short-circuits on `_ingestVersion`. Geo line projection fused project + filter into one pass.
- **`ParticlePool.spawn()`** — O(1) free-list (stack of free indices) replaced the O(capacity) linear scan. `evaluateBezier` rewritten as `evaluateBezierInto(out)` so positions write into the particle directly — zero per-particle allocation per frame.
- **rAF-coalesced pointermove** in all four Stream Frames — caps hit-testing + React re-renders at the display refresh rate (60 Hz) instead of the native pointer rate (often 120–240 Hz). `onMouseLeave` cancels any pending move; latest coords always processed.
- **CSS-var color cache** (`resolveCSSColor`) — version-counter design plus a singleton `MutationObserver` on `document.documentElement` and a `prefers-color-scheme` `matchMedia` listener. Themes/class toggles/media-query swaps that bypass React still invalidate; per-frame `getComputedStyle` thrashing is gone.
- **`DEFAULT_SELECTION_OPACITY`: 0.2 → 0.5** — unselected (dimmed) elements stay readable when a selection is active. Override via `selection.unselectedOpacity` (per-chart) or `theme.colors.selectionOpacity` (via `ThemeProvider`, applies to every chart). Built-in theme presets set this to 0.1–0.15.
- **`barPadding` ratio clamped to ≤ 0.9** in `OrdinalPipelineStore` — degenerate layouts (e.g. horizontal swimlane where `showCategoryTicks: false` shrinks the left margin and the vertical content area is less than `barPadding * 2`) no longer paint zero-bandwidth bands.

### Fixed

- **Streaming ordinal category shuffle** — re-aggregating from a live buffer (LikertChart) or pushing into DotPlot made categories visibly jump around when per-category values changed rank. Two root causes, both fixed: (1) `replace()` now routes through the new `preserveCategoryOrder` ingest path so the category Set isn't wiped on every re-aggregation; (2) `sort: "auto"` (DotPlot's new default) collapses to insertion-order while streaming instead of value-desc.
- **Composing charts as `position: absolute` overlays no longer hides the base layer** — StreamXYFrame and StreamOrdinalFrame used to paint `--semiotic-bg` across the full canvas regardless of whether the chart was on top of another. Pass `frameProps={{ background: "transparent" }}` on the overlay to short-circuit the fill; the built-in composed-brush demos (`/charts/realtime-histogram`) now use this pattern. Network/Geo frames already behaved correctly.
- **MultiAxis ordinal `rExtents` not cleared on bounded ingest** — when `rAccessor` is an array, the per-axis `rExtents[i]` instances are distinct from `this.rExtent`, so clearing only the latter left stale min/max on subsequent bounded replacements. All per-accessor extents now clear together.
- **Streaming axis rendered ghost ticks after `replace()` dropped a category** — `resolveCategories` retains its insertion-order memory for FIFO stability on re-appearance, but only the `undefined`/`"auto"` branch was filtering to live categories. Explicit `"desc"`/`"asc"`/`false`/comparator branches rendered empty columns for evicted categories. Live-category filtering now happens once at the top of the function and every branch reads from it.
- **DataSourceAdapter progressive-chunk timer state** — `scheduleNext` early returns (completed dataset, superseded data) didn't reset `chunkTimer`, so `setBoundedData` / `clearLastData` could call `cancelAnimationFrame` on a stale token. Every exit path now resets `chunkTimer = 0`, preserving the "`chunkTimer === 0` iff no rAF scheduled" invariant. Fixed in both `setBoundedData` and the new `setReplacementData`.
- **`setReplacementData` microtask race** — a `push()` / `pushMany()` buffered just before a `replace()` could flush after the replacement and append stale points onto the fresh dataset. `setReplacementData` now clears the pushBuffer + `flushScheduled` state before emitting the changeset.
- **`react-dom/server` stripped to `(void 0)(...)` in the server bundle** — `rollup-plugin-auto-external` marks package roots external but not subpaths, so `renderToStaticMarkup` was being tree-shaken to an undefined binding. Added `id === "react-dom/server"` to the rollup external predicate. Verified no other production subpath imports hit the same trap.
- **`StreamOrdinalFrameHandle.replace()` JSDoc and atomicity** — routes through `setBoundedData`-style progressive chunking for large datasets, not a single synchronous change. Corrected the "Atomically replace" wording to describe the actual two-phase behavior (small datasets synchronous, large datasets chunked).
- **DataSourceAdapter unmount cleanup** — `StreamXYFrame` and `StreamOrdinalFrame` now call `adapter.clear()` in their lifecycle cleanup so in-flight progressive chunking and pending push microtasks can't fire after unmount.
- **MinimapChart polling rAF** — tracks its handle and cancels on unmount + data change. Was leaking a recursive `requestAnimationFrame` poll that kept calling `setOverviewScales` on unmounted components.
- **Cache invalidation completeness** — `PipelineStore._stackExtentCache` now invalidates on `timeAccessor` / `valueAccessor` / `runtimeMode` changes; `OrdinalPipelineStore._colorSchemeMap` on `themeCategorical` / `colorAccessor`; `OrdinalPipelineStore._categoryIndexCache` on `categoryAccessor` / `oAccessor`.
- **Accessor re-resolution gates** — `updateConfig` blocks for x/y/time/value (`PipelineStore`) and category/o/value/r (`OrdinalPipelineStore`) used `config.X !== undefined`, which silently skipped re-resolution when a caller explicitly cleared an accessor (`{xAccessor: undefined}` — valid React pattern). Switched to `"X" in config` so defined → undefined transitions revert to the fallback key.
- **GeoCanvasHitTester wasted fallback** — when a quadtree is built, the linear scan after a quadtree miss is now skipped (the visit-based path is authoritative). Per-hit `.filter()` array allocations for areas/lines also removed.
- **StreamGeoFrame hover via `e.currentTarget`** — handler reads `canvasRef.current` instead so it works under the rAF-coalesced path that passes a synthetic `{clientX, clientY}` payload.
- **`_resetCSSColorCacheForTest` observer leak** — disconnects the global `MutationObserver` and `matchMedia` listener it installed; bumps `currentVersion` rather than resetting to 0 so any surviving WeakMap entries can't be re-validated.

### Security

- Bumped `hono` 4.12.8 → 4.12.14 and `@hono/node-server` to 1.19.14 (transitive via `scripts/og-server.mjs`). Resolves seven advisories — six in `hono` (cookie validation, IPv4-mapped IPv6 mismatch, path traversal in `toSSG`, `serveStatic` slash bypass, `hono/jsx` HTML injection) and one in `@hono/node-server` (`serveStatic` middleware bypass via repeated slashes). All moderate; reachable only from the OG-image build script, not from the published library.

### Tooling

- **Dev deps:** `@modelcontextprotocol/sdk` 1.27.1 → 1.29.0, `esbuild` 0.27.4 → 0.28.0, `@types/node` aligned to Node 22.19.17 (matches the Volta-pinned runtime).
- **Realtime encoding docs** — new "Tuning for streaming cadence" subsection on `/features/realtime-encoding` with guidance on duration-vs-push-interval tradeoffs (fast / pulsed / slow streams) and the `replace()` requirement for aggregator HOCs to participate in the transition system.
- **CLAUDE.md / AI docs** — "Composing overlays" pitfall note added.
- `scripts/create-release-branch.sh` now (a) syncs `ai/schema.json` version to the bumped package version, (b) verifies `CHANGELOG.md` has an entry for the new version, and (c) gates on `npm audit --audit-level=moderate`. Override the audit floor with `AUDIT_LEVEL=...` if a release is intentionally shipping with known low-severity transitives.
- `prettier` 3.8.1 → 3.8.3 (dev-only patch).

### Removed

- The per-spec `waitForVisualization` helpers in 9 Playwright spec files (consolidated into `integration-tests/helpers.ts`).

## [3.3.1] - 2026-04-11

### Added

- **`sort` prop on StackedBarChart and GroupedBarChart** — Default: `false` (data insertion order). Accepts `"asc"`, `"desc"`, `boolean`, or custom `(a, b) => number` comparator. Maps to frame `oSort`. Previously categories were always sorted by total value.
- **`edgeIdAccessor`** on `NetworkPipelineConfig` — Enables `removeEdge(edgeId)` single-ID edge removal. Accepts string or function accessor. Throws descriptive error if not configured when single-ID form is used.
- **Transition exits on `remove()`** — `remove()` now calls `snapshotPositions()` before buffer mutation in PipelineStore and OrdinalPipelineStore. Removed items get fade-out exit transitions instead of vanishing instantly.
- **Selection clearing on `remove()`** — All three stream frames (XY, Ordinal, Network) clear hover state when the removed datum matches the current hover. Prevents stale tooltips and ghost highlights.
- **`serverChartConfigs.ts`** — Extracted `renderChart()` dispatch from a 400-line switch statement into a lookup table of `{ frameType, buildProps }` entries. Each chart type is independently readable and testable.
- **Shared `computeDecayOpacity()`** — Decay algorithm consolidated from 4 inline implementations (OrdinalPipelineStore, NetworkPipelineStore, GeoPipelineStore) into the existing `pipelineDecay.ts` utility. Single source of truth.
- **`HoverData` unified type** — All four stream frames now construct typed `HoverData` objects instead of ad-hoc shapes. Network frames use `nodeOrEdge` field (replaces untyped `type`); geo frames use `properties` field. Fixed GeoFrame mismatch where tooltip and `customHoverBehavior` received different shapes. **Breaking**: Network `customHoverBehavior`/`tooltipContent` callbacks no longer receive `d.type` — use `d.nodeOrEdge` instead.
- **SSR angle convention fix** — SVG wedge/arc rendering adds `π/2` to convert from canvas convention (0 = 3 o'clock) to d3-shape convention (0 = 12 o'clock). Fixes -90° rotation on all SSR pie, donut, gauge, and chord charts.
- **SSR hierarchy theme colors** — Treemap, CirclePack, and TreeDiagram `colorByDepth` now uses `config.colorScheme` (from theme) instead of hardcoded `DEPTH_PALETTE`. Default fill uses first scheme color instead of `#4d430c`.
- **SSR GaugeChart needle** — Needle rendered via React elements (XSS-safe), positioned from inner (margin-adjusted) dimensions, uses `resolveTheme()` for color, divide-by-zero guard on `gMax === gMin`.
- **SSR `sweepAngle` passthrough** — `sweepAngle` was on the props but missing from the `pipelineConfig` builder. Gauge arcs now render with correct sweep.
- **SSR `hierarchySum` string resolution** — String `valueAccessor` (e.g., `"value"`) now resolved to a function before passing to `d3-hierarchy.sum()`.
- **SSR bottom legend positioning** — Legend placed at `totalHeight - margin.bottom + 38` (below axes) instead of hardcoded offset that overlapped chart area.
- **SSR ID uniqueness** — All SVG element IDs (`data-area`, `axes`, `grid`, `legend`, `chart-title`, `annotations`, `semiotic-title`, `semiotic-desc`, hatch patterns) prefixed with `_idPrefix` in multi-chart documents. `renderDashboard` passes per-chart prefixes.
- **88 new tests** — Push API edge cases (17), server rendering coverage (27), HOC rendering integration (22), callback wiring + accessibility + bad data resilience (22). Plus 9 PipelineStore cache invalidation tests.
- **Ordinal scene builder tests refactored** — 14 exact-pixel assertions replaced with relationship/proportional assertions. Tests now survive layout constant changes.

### Changed

- **Unsafe any casts reduced: 240 → 164** — Hover data types, renderer arrays, pipeline config, accessor utils, SSR prop threading.
- **SSR `frameProps` override priority** — `frameProps` spread first, explicit top-level props override. `margin`/`colorScheme`/`legendPosition` only override when defined (not `undefined`).
- **SSR gallery** — All 15 charts use `renderChart` with explicit themes (11 different presets). Dark-themed charts have dark card backgrounds.

### Fixed

- **`getColor()` / `getSize()` null datum guard** — Optional chaining prevents crash when datum is undefined.
- **`ProportionalSymbolMap` sizeDomain crash** — `filter(Boolean)` + optional chaining in accessor.
- **`resolveCSSColor` cache** — Restored per-canvas `WeakMap` cache with `has()` check (handles falsy values). `clearCSSColorCache()` invalidates on theme change.
- **`pieceStyle` merge null guard** — User `frameProps.pieceStyle` returning `undefined`/`null` no longer crashes spread.
- **GeoFrame hover/click shape mismatch** — `customHoverBehavior` and `tooltipContent` now receive the same `HoverData` object.
- **Bottom legend overlap** — Positioned below axes area in reserved margin.

## [3.3.0] - 2026-04-08

### Added

- **`semiotic/server` production API** — `renderChart(component, props)` renders 27+ HOC chart types to standalone SVG strings. Supports all themes, legends (4 positions), grid, annotations (y-threshold, x-threshold, category-highlight, widget, enclose), and accessibility attributes (`role="img"`, `<title>`, `<desc>`, `aria-labelledby`). SVG groups have `id` attributes for Figma layer naming (`data-area`, `axes`, `grid`, `annotations`, `legend`, `chart-title`).
- **`renderDashboard(charts, options)`** — Multi-chart dashboard layout with title, theme, configurable columns. Each chart entry supports `colSpan` for wide charts.
- **`renderToImage(component, props, options)`** — PNG/JPEG rasterization via sharp (peer dependency). Configurable `scale` for retina output.
- **`renderToAnimatedGif(chartType, data, props, options)`** — Animated GIF from streaming data windows. Options: `fps`, `transitionFrames`, `easing`, `decay`, `windowSize`, `loop`, `scale`.
- **`generateFrameSequence(frames)`** — Snapshot-based animation for topology changes (network failover, edge removal). Each frame is an independent `renderChart` call.
- **SVG hatch patterns** — `createSVGHatchPattern()` for server-rendered diagonal hatch fills. Used by FunnelChart vertical mode for dropoff bars.
- **Push API `remove()` and `update()`** — Selective data removal and in-place update across all stores (RingBuffer, PipelineStore, OrdinalPipelineStore, NetworkPipelineStore) and all HOC/frame handles. `remove(id)` or `remove([ids])` by ID (requires `pointIdAccessor`/`dataIdAccessor`). `update(id, updater)` for in-place mutation. Network: `removeNode(id)` cascades to edges, `removeEdge(source, target)` removes parallel edges.
- **`pointIdAccessor` / `dataIdAccessor`** — ID accessor props on BaseChartProps for `remove()` and `update()` targeting.
- **GaugeChart server rendering** — Sweep angle, start angle, inner radius, threshold zone fills, needle indicator.
- **FunnelChart server rendering** — Horizontal and vertical modes with trapezoid connectors. Vertical mode supports hatch pattern dropoff bars.
- **Sparkline server rendering** — `renderChart("Sparkline", props)` with no axes, 2px margins, no grid/legend/title.
- **6 interactive docs pages** — Render Studio, Theme Showcase, Dashboard Gallery, Email Preview, Export & Embed (with real GIF downloads), Push API demo.

### Changed

- **`hoverHighlight` simplified** — Changed from `boolean | "series"` to just `boolean`. Any truthy value triggers series-based dimming (requires `colorBy`).
- **CSS variable resolution in canvas** — `resolveCSSColor()` resolves `var(--name, fallback)` via `getComputedStyle` at paint time. Per-canvas cache avoids repeated calls within a paint cycle; `clearCSSColorCache()` invalidates on theme change. All 9 canvas renderers updated.
- **`extentPadding` nullish coalescing** — Changed `|| 0.05` to `?? 0.05` so `extentPadding: 0` is respected.
- **Swimlane `skipMaxPad`** — Prevents trailing gap in swimlane charts by skipping max-side extent padding.
- **`frameProps.pieceStyle` merging** — Ordinal HOCs now merge user's `pieceStyle` with computed base style instead of excluding it. Enables stroke overrides.
- **`resolveGroupColor()` in server rendering** — XY line/area style fallbacks call `resolveGroupColor(group)` instead of hardcoding `#007bff`. Theme categorical colors flow through to server SVG.
- **Force layout `iterations: 0`** — Now skips simulation entirely for pinned node positions. Previously warm-start detection overrode to 40 iterations.
- **Background rect positioning** — Server SVG background rect renders at SVG root, not inside translated group (fixes Figma import).
- **Dependency bumps** — vite 8.0.5, typedoc 0.28.18, vulnerable devdeps fixed.

### Fixed

- **Server legend margin** — Legend position expands margin before width/height calculation (right:100, left:100, bottom:70, top:40).
- **Server `frameProps` passthrough** — `frameProps` spread into renderer common object so `pieceStyle`, `lineStyle` flow through.
- **Server `effectiveColorScheme`** — Falls back to `theme.colors.categorical` when `colorScheme` prop not set.
- **Network `remove()` return value** — Returns node data before removal instead of empty array.
- **RingBuffer `update()` snapshot safety** — Proper type-aware cloning (array spread for arrays, object spread for objects).
- **Timestamp buffer desync on remove** — Lockstep compaction removes matching indices from timestamp buffer.
- **`buildRealtimeNodes` preserving positions** — Uses `x: d.x ?? 0, y: d.y ?? 0` instead of hardcoded zeros.
- **Dark mode CSS var strokes** — Docs site sets `--semiotic-bg` in both dark/light blocks. `LiveExample` uses MutationObserver for chart remount on theme toggle.

## [3.2.3] - 2026-04-03

### Added

- **GaugeChart** — New ordinal HOC for single-value gauges with threshold zones, needle indicator, and configurable sweep angle. Built on StreamOrdinalFrame radial projection (reuses pie/donut rendering pipeline). Supports `fillZones={false}` for fixed-zone displays where only the needle moves (e.g. election needle). Exported from `semiotic` and `semiotic/ordinal`.
- **Range/dumbbell plot** — Candlestick chart type now supports range mode: omit `openAccessor`/`closeAccessor` and provide only `highAccessor`/`lowAccessor` to render vertical lines with endpoint dots. Single `rangeColor` via `candlestickStyle`. No new HOC — demonstrates StreamXYFrame flexibility.
- **`scalePadding`** — Pixel inset on XY scale ranges to prevent glyph clipping at chart edges. Available on `StreamXYFrameProps`; HOCs pass via `frameProps={{ scalePadding: 12 }}`. Domain and tick values unchanged.
- **`xScaleType="time"`** — New scale type creates `d3.scaleTime` for Date-aware tick generation. Required for landmark ticks with timestamp data.
- **`sweepAngle`** — New prop on `StreamOrdinalFrameProps` limiting pie/donut arc to less than 360° (used internally by GaugeChart).
- **Multi-point tooltip** — `tooltip="multi"` on LineChart shows all series values at hovered X with color swatches. Custom functions receive `datum.allSeries` with `{group, value, valuePx, color, datum}`.
- **Click-to-lock crosshair** — In `linkedHover` x-position mode, click locks the crosshair. Escape or click again to unlock. Source-aware unlock prevents multi-chart interference.
- **Hover-based sibling dimming** — `hoverHighlight` on all HOCs dims non-hovered series on data mark hover (requires `colorBy`).
- **Per-series fillArea** — `fillArea={["A","B"]}` on LineChart fills named series as areas, others stay as lines. New `"mixed"` chart type with dedicated scene builder.
- **Multi-color gradient fills** — `gradientFill={{ colorStops: [{offset, color}] }}` on AreaChart for semantic color bands. Supports `transparent`.
- **Line stroke gradients** — `lineGradient={{ colorStops }}` on LineChart/AreaChart for horizontal gradient strokes.
- **Axis config extensions** — `includeMax` forces domain-max tick, `autoRotate` rotates labels 45° when crowded, `gridStyle` ("dashed"|"dotted"|string) for grid lines, `landmarkTicks` bolds month/year boundaries.
- **`baselinePadding`** — Boolean prop on bar chart HOCs. Default `false` makes bars flush with 0 baseline.
- **`hoverRadius`** — Configurable hit-test distance (default 30px) on all XY HOCs and `StreamXYFrameProps`.
- **ReactNode tick labels** — `xFormat`, `yFormat`, `categoryFormat` accept `=> string | ReactNode` with `<foreignObject>` fallback.
- **Tick deduplication** — Adjacent identical tick labels automatically removed.
- **`getHitRadius`** and `MultiPointTooltip` exported from `semiotic/utils`.
- **`isTimeLandmark`** and **`toDate`** exported from `hitTestUtils.ts` (shared across SVGOverlay and tests).

### Fixed

- **30px default hit radius** — All 4 hit testers (XY, Network, Geo, Ordinal) now use `getHitRadius()` from shared `hitTestUtils.ts`. Previous 12px Fitts's law cap was too small for comfortable interaction.
- **`lineDataAccessor` data flattening** — StreamXYFrame now flattens line-object data before pipeline ingestion. Previously the pipeline read `xAccessor` on line objects (which lack that field), producing NaN extents.
- **`scaleTime` domain comparison** — `valueOf()` comparison for Date objects prevents stale scales from blocking updates.
- **Annotation dark mode** — `Annotation.tsx` text uses `var(--semiotic-text)`, connectors use `var(--semiotic-text-secondary)` instead of hardcoded black.
- **SwimlaneChart `showCategoryTicks={false}`** — Now suppresses both tick labels and axis title.
- **Floating point tooltip precision** — `formatValue` rounds via `toPrecision(6)`.
- **Default tick format Date-aware** — `defaultTickFormat` handles Date objects (formats as "Jan 7" style).
- **`bodyWidth: 0` on candlestick** — Body rect skipped entirely, no invisible canvas elements.
- **Ordinal bar baseline** — Value axis baseline draws at `rScale(0)`, not chart edge. Include-zero applied before padding.
- **Remap fast-path with `scalePadding`** — Disabled proportional remap when padding is set (forces full rebuild for correctness).
- **Candlestick `updateConfig`** — OHLC accessors and `candlestickRangeMode` recomputed on prop changes.

### Changed

- **`baselineStyle` renamed to `gridStyle`** — Applies to grid lines (not axis baselines, which stay solid).
- **Build system** — `rollup-plugin-typescript2` replaced with `@rollup/plugin-typescript` (fixes TS compilation).
- **Playwright CI** — `serve-examples:ci` script skips redundant `npm run dist`. Timeout bumped to 120s.

## [3.2.2] - 2026-03-30

### Added

- **Exhaustive scene builder test coverage** — 346 new tests across all XY scene builders (line, area, stacked area, point, swarm, heatmap, waterfall, candlestick, bar) and ordinal scene builders (funnel, bar-funnel, swimlane). Tests assert actual coordinates, baselines, cumulative positions, and style resolution — not just "it didn't crash."
- **FunnelChart and LikertChart HOC tests** — First test suites for the two previously untested HOCs. FunnelChart: 29 tests covering horizontal/vertical modes, multi-category mirroring, connector opacity, tooltip metadata. LikertChart: 31 tests covering raw/pre-aggregated modes, diverging colors, neutral sentinels, error states.
- **Render pipeline benchmarks** — `benchmarks/unit/render-pipeline.bench.ts` covering scene builder throughput (scatter 50k: 4ms, line 10k: 0.45ms, stacked area 10k: 1.3ms), RingBuffer push/iteration, and end-to-end ingest-to-scene-build. Identified heatmap at 50k (49ms) as the only builder exceeding frame budget.
- **Dev-mode `d.data` access warning** — Frame callbacks (`nodeStyle`, `edgeStyle`, `nodeSize`) now warn in development when users access properties that exist on `.data` but not on the RealtimeNode/RealtimeEdge wrapper (e.g., `d.category` instead of `d.data?.category`). Zero production overhead. Applied to all 5 layout plugins (sankey, force, chord, orbit, hierarchy).
- **Streaming-first docs narrative** — Landing page and Getting Started page restructured to lead with the streaming engine (push API, two-canvas RAF loop, ring buffer, decay/pulse/staleness/transitions) as the primary differentiator.

### Performance

- **Heatmap scene builder optimized** — Streaming path uses flat `Int32Array`/`Float64Array` grids instead of `Map<string, {data[]}>`, eliminating 50k string key allocations and per-datum array pushes. Static path uses numeric Map keys and precomputed 256-entry color LUT (cached per scheme) instead of per-cell `scaleSequential` calls. Streaming 50k points into 20×20 grid: **0.37ms** (was ~49ms with Map+string approach). Static path ~15% faster at high cardinality.

### Fixed

- **`@modelcontextprotocol/sdk` removed from production dependencies** — The MCP CLI (`semiotic-mcp`) now bundles the SDK via esbuild, so `npm install semiotic` no longer pulls in the 4MB+ MCP SDK and its transitive deps. The bundled CLI works identically — zero behavior change for `npx semiotic-mcp` users.
- **`@types/d3-quadtree` moved to devDependencies** — Type declaration packages are always dev-only.
- **Stacked area points at wrong Y position** — `emitPointNodes` used raw `ctx.getY` instead of cumulative stacked Y. Fixed by adding `yGetOverride` parameter and computing stacked positions from `buildStackedAreaNodes`' `stackedTops` map — no duplicate stacking pass.
- **Null Y datums assigned stacked Y** — Added `y != null && !Number.isNaN(y)` guard before setting stacked point positions.
- **Stale forecast overlays on prop removal** — Early return in LineChart effect when both `forecast` and `anomaly` become falsy now clears previous statistical overlays.
- **GeoCanvasHitTester inconsistent hit radius** — Quadtree path used `(r||4)+4`, linear scan used `Math.max((r||4)+5, 12)`. Unified to `Math.max((r||4)+5, 12)` everywhere.
- **backgroundGraphics not honoring margins** — StreamXYFrame and StreamGeoFrame rendered `backgroundGraphics` outside the margin-translated `<g>`. Fixed in both client and SSR paths.

## [3.2.1] - 2026-03-30

### Added

- **LikertChart** — new ordinal HOC for Likert scale survey data. Horizontal (default): diverging bar chart centered at 0% with negative levels extending left, positive right, and neutral (odd count) split 50/50 across the centerline. Vertical: stacked 100% bar chart. Supports raw integer scores (1-based, auto-aggregated) and pre-aggregated (question, level, count) data. Works with any scale size (3-point to 7-point+). Push API for streaming — the chart accumulates raw data and re-aggregates percentages on each push.
- **`onClick` prop on all HOCs** — Direct click handler receiving `(datum, { x, y })` with the original unwrapped datum. Works on lines, bars, areas, pie slices, nodes, and geo features. No more `onObservation` filtering or `frameProps.customClickBehavior` escape hatch for simple click handling.
- **`categoryFormat` prop on ordinal HOCs** — Custom formatting function for individual category tick labels. Receives `(label, index?)` and returns a formatted string. Covers truncation, abbreviation, and custom labeling without dropping to `frameProps.oLabel`.
- **`category-highlight` annotation type** — Highlights a specific category column/row in ordinal charts with a semi-transparent band. Usage: `{ type: "category-highlight", category: "Q3", color: "#4589ff", opacity: 0.15 }`. Uses raw band scale from annotation context for correct positioning.
- **`labelPosition` on threshold annotations** — `y-threshold` supports `"left"` | `"center"` | `"right"` (default). `x-threshold` supports `"top"` (default) | `"center"` | `"bottom"`. Previously labels were fixed at right/top.
- **Coordinate-based linked crosshair** — `linkedHover={{ name: "sync", mode: "x-position", xField: "time" }}` broadcasts the hovered X data value across charts. Consuming charts render a synced vertical crosshair at that X position with independent Y values. Wired through all 9 XY HOCs via shared `getCrosshairProps` utility. Crosshair positions are cleaned up on unmount.
- **Tooltip viewport-aware flip** — Tooltips auto-flip horizontally and vertically when near container edges. Uses `useLayoutEffect` measurement with proper dependency array for precise flip decisions. Applied to all four stream frames (XY, ordinal, network, geo).
- **Data-driven histogram bin snapping** — RealtimeTemporalHistogram brush now snaps to actual computed bin boundaries (binary search via `floorBinBoundary`/`ceilBinBoundary`) instead of uniform grid math. Works with irregular bin widths. `snapDuring: true` enables continuous snap feedback during drag. Bin boundaries are defensively sorted. Auto-populated from pipeline store — zero config change for existing usage.
- **IBM Carbon color palettes** — `CARBON_CATEGORICAL_14` (14-color), `CARBON_ALERT` (danger/warning/success/info), and `"carbon"`/`"carbon-dark"` theme presets. Exported from `semiotic` and `semiotic/utils`. Integrated into Theme Explorer and Theme Provider docs.
- **Legend line wrapping** — horizontal legends now wrap to multiple rows when items exceed the available chart width, preventing overflow. Applies to all charts with `legendPosition="bottom"` or `"top"`.
- **`showPoints` on AreaChart and StackedAreaChart** — Data point markers are now supported on area charts, matching LineChart's existing `showPoints`/`pointRadius` props. Scene builders (line, area, stacked area) now emit `PointSceneNode` entries when `pointStyle` is configured, and `pointCanvasRenderer` is included in the renderer dispatch for all three chart types.

### Changed

- **ThemeProvider categorical colors flow to all HOCs** — When `colorBy` is set but `colorScheme` is not explicitly provided, charts now use the ThemeProvider's `colors.categorical` palette instead of falling back to d3 `category10`. Priority: explicit `colorScheme` > theme categorical > `"category10"`. Previously, ordinal and XY charts always defaulted to `category10` regardless of theme.
- **12px minimum hit target (Fitts's law)** — All four canvas hit testers (XY, ordinal, network, geo) now enforce `Math.max(node.r + 5, 12)` as the minimum interactive hit radius. Previously formulas varied across hit testers (some as small as 5px), making small points difficult to hover.
- **`useColorScale` `colorScheme` parameter is now optional** — Callers that don't pass a color scheme get the effective scheme fallback instead of requiring an explicit argument. Fallback uses scheme-based scale instead of hardcoded `"#999"`.
- **`LinkedCrosshairStore` optimized subscriptions** — `useCrosshairPosition` uses no-op subscribe/snapshot when the crosshair name is undefined, avoiding unnecessary store subscriptions on charts that don't use crosshairs.

### Fixed

- **Legend `styleFn` contract** — LikertChart (and any chart using custom `legendGroups`) now passes `(item: LegendItem, index)` to `styleFn` correctly, fixing grey legend swatches.
- **LikertChart tooltip** — shows category name (bold) and level name with percentage/count instead of raw internal field values. Uses standard tooltip chrome (dark background, rounded corners) matching all other charts.
- **`category-highlight` annotation in ordinal charts** — Annotations now receive the raw band scale (`scales.o`) and `projection` in the annotation context, fixing cases where the `oCentered` wrapper didn't expose `.bandwidth()`.
- **Crosshair cleanup on unmount** — Linked crosshair positions are cleared when a chart unmounts or when crosshair config changes, preventing stale crosshair markers in coordinated dashboards.
- **`FlippingTooltip` `useLayoutEffect` dependency array** — Added proper dependencies (`children`, `className`, `containerWidth`, `containerHeight`) to prevent stale measurements.
- **Removed dead `slicePadding` prop** — Removed from PieChart and DonutChart interfaces, validation map, schema, tests, and all documentation. The prop was declared but never wired to any rendering logic.
- **Removed unused `DEFAULT_COLOR` import in Heatmap** — Eliminated dead import.

### Removed

- **`slicePadding` prop on PieChart/DonutChart** — This prop was never functional. Use `frameProps={{ oPadding: value }}` for slice padding.

## [3.2.0] - 2026-03-25

### Added

- **Hover dot color matching** — The hover indicator dot now automatically matches the hovered element's color (line stroke, area stroke, point fill) instead of hardcoded blue. Override with `frameProps={{ hoverAnnotation: { pointColor: "#custom" } }}`. Fallback chain: explicit `pointColor` → element color → `--semiotic-primary` CSS var → `#007bff`. Affects all XY and Geo charts.
- **`pointColor` option on `HoverAnnotationConfig`** — New opt-in override for hover dot color on Stream Frames.
- **Adaptive time tick formatting** — New `adaptiveTimeTicks(granularity?)` export from `semiotic`. Produces hierarchical axis labels: first tick is fully qualified, subsequent ticks only show what changed (e.g. seconds when the minute is the same, full timestamp when the hour rolls over). Tick labels auto-space based on label width to prevent overlap.
- **Forecast: training line styling** — `trainStroke` ("darken" or CSS color), `trainLinecap` ("round"), `trainUnderline` (true | "lighten"), `trainOpacity`, `forecastOpacity` on `ForecastConfig`. Enables dashed training lines with solid underlines for visual distinction.
- **Forecast: per-datum anomaly styling** — `anomalyColor`, `anomalyRadius`, and `anomalyStyle` on `ForecastConfig` now accept functions `(datum) => value` for data-driven anomaly rendering (e.g. sizing dots by anomaly count).
- **Forecast: multi-metric boundary duplication** — `_groupBy` internal field on `ForecastConfig`. When `lineBy` and `forecast` are both active, boundary points are duplicated within each metric group (not across groups), preventing stray cross-metric connecting lines in interleaved data.
- **`training-base` segment type** — New segment for solid underlines beneath dashed training lines. PipelineStore renders training-base first (insertion order) so the solid line appears beneath the dashed one.
- **`resolveNodeColor` shared utility** — Extracted to `sceneUtils.ts`, used by both StreamXYFrame and StreamGeoFrame for consistent hover color resolution. Handles `CanvasPattern` fills correctly.
- **128 new unit tests** — Multi-metric boundary duplication (3 tests), ThemeStore dark mode merging (5 tests), PipelineStore reproduction (9 tests), LineChart integration (8 tests), plus expanded statisticalOverlays coverage.

### Fixed

- **SVGOverlay left axis label missing in dual-axis mode** — `MultiAxisLineChart` passes left axis label via `axes` config, but SVGOverlay only read the `yLabel` prop (which is suppressed in dual-axis mode). Now reads `leftAxis?.label || yLabel`.
- **ThemeStore `mode: "dark"` merged onto wrong base** — `{ mode: "dark", colors: { categorical: [...] } }` was merging onto `LIGHT_THEME`, so dark-mode text/background/grid colors were lost. Now correctly merges onto `DARK_THEME`.
- **Tick label overlap on time axes** — X-axis tick spacing now accounts for actual label width (estimated at 6.5px/char) instead of using a fixed 55px minimum, preventing label collision on dense time axes.
- **`tickFormat` signature expanded** — `AxisConfig.tickFormat` and `xFormat` now receive `(value, index, allTickValues)` so formatters can produce hierarchical labels (e.g. show full date only on first tick or at boundary crossings).
- **Function accessors with forecast/anomaly** — When `xAccessor` or `yAccessor` is a function, resolved values are now baked into data under `__resolvedX`/`__resolvedY` fields so the statistical overlay pipeline and annotation renderer can access them by string key.
- **Geo hover ring color** — Geo frame point hover ring now uses `resolveNodeColor` (shared utility) instead of inline logic, and correctly handles `CanvasPattern` fills.
- **Tick color dark mode fallback** — SVGOverlay tick color CSS var chain is now `--semiotic-text-secondary` → `--semiotic-text` → `#666`, improving visibility when only `--semiotic-text` is set.
- **Annotation accessor fallback** — SVGOverlay annotation renderer receives `"__resolvedX"`/`"__resolvedY"` when accessors are functions, preventing annotations from rendering at wrong positions.

### Changed

- **`SegmentType` union expanded** — Added `"training-base"` to the exported type.
- **`ForecastConfig` interface expanded** — Added `trainStroke`, `trainLinecap`, `trainUnderline`, `trainOpacity`, `forecastOpacity`, `anomalyStyle`, `_groupBy`. `anomalyColor` and `anomalyRadius` now accept functions.
- **HOC early return guard** — LineChart (and other HOCs with statistical overlays) no longer returns early before loading/empty state, ensuring all hooks are called unconditionally (React rules of hooks compliance).

## [3.1.2] - 2026-03-21

> **Note:** v3.1.1 was yanked from npm due to broken MCP tool schemas. Upgrade directly from 3.1.0 to 3.1.2.

### Fixed

- **MCP server tools received no arguments** — all 5 tools used empty `{}` Zod schemas, causing the MCP SDK to strip all incoming parameters. Every tool call silently fell into "missing field" error paths. Fixed by defining proper Zod input schemas for all tools (`getSchema`, `suggestChart`, `renderChart`, `diagnoseConfig`, `reportIssue`).
- **MCP geo chart rendering** — `renderHOCToSVG` called `validateProps` which rejected geo components not in its validation map. Geo components (ChoroplethMap, ProportionalSymbolMap, FlowMap, DistanceCartogram) now skip validation and render correctly.
- **MCP `--port` parsing** — `--http` without `--port` no longer produces NaN (falls back to 3001).
- **MCP "top-level fields" dead code** — removed unreachable spread logic from `renderChart`/`diagnoseConfig` handlers; updated Zod descriptions to match actual schema behavior (MCP SDK strips fields not in Zod schema).
- **suggestChart Histogram heuristic** — removed unreachable `data.length >= 10` check (suggestChart accepts 1–5 samples per its Zod schema).
- **renderHOCToSVG validation fragility** — tightened unknown-component skip check to require exactly one "Unknown component" error instead of `.every()` over all errors.

### Added

- **MCP geo chart support** — ChoroplethMap, ProportionalSymbolMap, FlowMap, and DistanceCartogram added to the MCP render registry (25 renderable components total).
- **MCP HTTP transport** — `npx semiotic-mcp --http --port 3001` starts a session-based HTTP server with CORS headers for browser-based MCP inspectors and remote access.
- **suggestChart input validation** — Zod schema enforces `.min(1).max(5)` on data array.

## [3.1.1] - 2026-03-21 (yanked)

### Added

- **MCP `reportIssue` tool** — generates pre-filled GitHub issue URLs for bug reports and feature requests directly from AI coding assistants. No auth required.
- **MCP `getSchema` tool** — returns the prop schema for a specific component on demand, reducing token overhead vs loading the full 63KB schema. Omit `component` to list all 30 chart types.
- **MCP `suggestChart` tool** — analyzes a data sample and recommends chart types with confidence levels and example props. Supports `intent` parameter for narrowing suggestions (comparison, trend, distribution, relationship, composition, geographic, network, hierarchy).
- **MCP server documentation** — comprehensive setup instructions, tool descriptions, and usage examples in README.
- **npm keywords** — `mcp`, `model-context-protocol`, `mcp-server`, and other discovery keywords for MCP directory indexing.
- **CI coverage thresholds** — unit test coverage gated at 62/52/63/65% (statements/branches/functions/lines) with `@vitest/coverage-v8`.
- **CI bundle size guardrails** — `size-limit` checks for all 6 entry bundles in CI pipeline.
- **axe-core accessibility scanning** — automated `@axe-core/playwright` scans across all chart category pages in E2E tests.
- **Self-healing error boundaries** — `SafeRender` runs `diagnoseConfig` on chart failures (dev mode) and displays actionable fix suggestions alongside the error message.
- **61 new unit tests** — coverage for `withChartWrapper` (SafeRender, warnDataShape, warnMissingField, renderEmptyState, renderLoadingState), network utilities, and push API on 7 ordinal chart types.

### Changed

- **MCP server** — added `getSchema`, `suggestChart`, and `reportIssue` tools (5 tools total). Added geo chart rendering support (ChoroplethMap, ProportionalSymbolMap, FlowMap, DistanceCartogram).
- **npm description** — updated to highlight MCP server capability for discoverability.
- **`prepublishOnly` cleans dist/** — prevents stale dynamic import chunks from accumulating in published tarball.

### Fixed

- **MCP `component` key leaking into props** — flat-shape calls like `{ component: "LineChart", data: [...] }` no longer pass `component` as a chart prop.
- **Missing dynamic import chunk** — `dist/*-statisticalOverlays-*.js` added to `files` array so forecast/anomaly features work when consumed via ESM.

## [3.1.0] - 2026-03-20

### Added

- **Geographic visualization** — new `semiotic/geo` entry point with 4 HOC chart components and a low-level `StreamGeoFrame`, all canvas-rendered with d3-geo projections.
  - **`ChoroplethMap`** — sequential color encoding on GeoJSON features. Supports `areaOpacity`, function or string `valueAccessor`, and reference geography strings (`"world-110m"`, `"world-50m"`, etc.).
  - **`ProportionalSymbolMap`** — sized/colored point symbols on a geographic basemap with `sizeBy`, `sizeRange`, and `colorBy`.
  - **`FlowMap`** — origin-destination flow lines with width encoding, animated particles (`showParticles`, `particleStyle`), and `lineType` ("geo"|"line").
  - **`DistanceCartogram`** — ORBIS-style projection distortion based on travel cost. Concentric ring overlay (`showRings`, `ringStyle`, `costLabel`), north indicator (`showNorth`), configurable `strength` and `lineMode`.
  - **`StreamGeoFrame`** — low-level geo frame with full control over areas, points, lines, canvas rendering, and push API for streaming.
- **`GeoCanvasHitTester`** — spatial indexing for hover/click hit detection on canvas-rendered geo marks.
- **`GeoParticlePool`** — object-pool polyline particle system for animated flow particles. Supports `"source"` color inheritance, per-line color functions, and configurable spawn rate.
- **`GeoTileRenderer`** — slippy-map tile rendering on a background canvas. Mercator-only with retina support. Configurable `tileURL`, `tileAttribution`, `tileCacheSize`.
- **Zoom/Pan** — all geo charts accept `zoomable`, `zoomExtent`, `onZoom`, with imperative `getZoom()`/`resetZoom()` on the frame ref. Re-renders projection directly (no CSS transform).
- **Drag Rotate** — `dragRotate` prop for globe spinning (defaults true for orthographic). Latitude clamped to [-90, 90].
- **Reference geography** — `resolveReferenceGeography("world-110m")` returns Natural Earth GeoJSON features. `mergeData(features, data, { featureKey, dataKey })` joins external data into features.
- **Geo particles** — `showParticles` and `particleStyle` on `FlowMap` and `StreamGeoFrame` for animated dots flowing along line paths.
- **6 geo documentation pages** — ChoroplethMap, ProportionalSymbolMap, FlowMap, DistanceCartogram, StreamGeoFrame, and GeoVisualization overview.
- **2 geo playground pages** — interactive prop exploration for geo charts.
- **1 geo recipe page** — ORBIS-style distance cartogram walkthrough.
- **Geo test suites** — unit tests for FlowMap (25 tests), ChoroplethMap (16 tests), DistanceCartogram (19 tests), colorUtils (+6 tests), hooks (+3 tests).

- **Accessibility foundation** — moves Semiotic from ~30% to ~70% WCAG 2.1 AA compliance.
  - **Canvas `aria-label`** — every `<canvas>` element now has a computed `aria-label` describing chart type and data shape (e.g., "scatter chart, 200 points"). All four Stream Frames: `StreamXYFrame`, `StreamOrdinalFrame`, `StreamNetworkFrame`, `StreamGeoFrame`.
  - **Legend keyboard navigation** — interactive legend items are focusable (`tabIndex={0}`, `role="option"`), with `role="listbox"` on the container. Enter/Space activates (click), Arrow keys navigate between items. Visible focus ring on keyboard focus.
  - **`aria-multiselectable`** on legend listbox when `legendInteraction="isolate"` or `customClickBehavior` is present.
  - **`aria-selected`** on legend items reflecting isolation state.
  - **`aria-live="polite"` region** — `AriaLiveTooltip` component mirrors tooltip text for screen reader announcements on hover.
  - **SVG `<title>` and `<desc>`** — all SVG overlays (`SVGOverlay`, `OrdinalSVGOverlay`, `NetworkSVGOverlay`) include `role="img"` and accessible `<title>`/`<desc>` elements derived from the chart title.
  - **`aria-label` on ChartContainer toolbar buttons** — Export, Fullscreen, and Copy Config buttons have descriptive labels and title attributes.
  - **35 Playwright integration tests** — `integration-tests/accessibility.spec.ts` covering canvas aria-labels, AriaLiveTooltip, legend keyboard traversal, focus rings, SVG title/desc, and ChartContainer toolbar buttons.

- **Streaming legend support** — new `useStreamingLegend` hook discovers categories from pushed data and builds legends dynamically with minimal re-renders via version counter. Integrated into StackedBarChart, PieChart, DonutChart, GroupedBarChart.

- **Streaming regression test suite** — 20+ Playwright integration tests (`streaming-regression.spec.ts`) covering:
  - Canvas pixel sampling to verify colored fills (saturation > 0.1) across 8 streaming chart types
  - Legend items appear after push API data arrives (4 chart types)
  - Area chart tooltip contains numeric values, not dashes
  - LineChart streaming stability (no "Maximum update depth" errors)
  - Force graph content centroid within 30% of canvas center
  - Error-free rendering across all 11 streaming test fixtures

- **Performance: color map cache** — `PipelineStore` caches the category→color map across rebuilds using a sorted category set as cache key. Skips rebuild when categories are unchanged. (`PipelineStore.ts`)
- **Performance: stacked area cache** — `PipelineStore` caches stacked area cumulative sums using a `buffer.size + ingestVersion` hash. Skips expensive groupData + cumulative sum computation when data is unchanged. (`PipelineStore.ts`)

### Fixed

#### Streaming Color Pipeline (root cause)

- **Grey fills on push API charts** — When using `ref.current.push()`, HOC charts passed undefined color scales to style functions, causing grey fallback fills. Fixed end-to-end:
  - HOC `pieceStyle`/`pointStyle`/`lineStyle` functions now omit fill/stroke when colorScale is unavailable
  - `OrdinalPipelineStore.resolvePieceStyle` fills in from the frame's color scheme when HOC returns no fill
  - `PipelineStore.resolveLineStyle`/`resolveAreaStyle`/point scene builder do the same for XY charts
  - New `resolveGroupColor` method provides centralized `STREAMING_PALETTE` assignment for streaming groups
  - Affected charts: StackedBarChart, PieChart, DonutChart, GroupedBarChart, BubbleChart, StackedAreaChart, AreaChart, LineChart, Scatterplot, QuadrantChart, ChordDiagram

#### Runtime Errors

- **LineChart infinite re-render loop** — circular dependency between `useEffect` → `setSegmentAwareStyle` → `baseLineStyle` → `colorScale` → `statisticalResult`. Fixed by guarding statistical effect to only run when forecast/anomaly is present and deriving `effectiveLineStyle` without unnecessary state.
- **`createColorScale` crash on undefined data** — added null guards (`d?.` + `.filter(v => v != null)`) so push API charts with sparse data don't throw.
- **`OrdinalSVGOverlay` duplicate React keys** — keys now include category/group for uniqueness across stacked/grouped layouts.

#### Tooltips

- **Area/StackedArea tooltips showing "-"** — `hitTestAreaPath` now extracts the specific data point at the hover index (like `hitTestLine` does) instead of returning the entire data array.
- **Ordinal frame tooltips** — default tooltip now shows category + value using `__oAccessor`/`__rAccessor` metadata.
- **Geo chart tooltips** — ChoroplethMap shows country names (not numeric IDs), ProportionalSymbolMap shows formatted metrics with labels, FlowMap shows source → target with values.

#### Layout & Interaction

- **Force graph centering** — added `forceCenter` to simulation, strengthened `forceX`/`forceY`, clamped node positions to canvas bounds. Fixed `finalizeLayout` overwriting force-computed positions from stale bounding boxes during streaming warm-starts.
- **Streaming force refresh** — force simulation now runs on topology changes during push API streaming.
- **FIFO category ordering** — streaming ordinal charts preserve insertion order instead of re-sorting by value (fixes violin/histogram column flicker).
- **Edge hit areas** — expanded to 5px minimum tolerance across XY lines, network edges (bezier + path), and geo lines. Added `pointToSegmentDist` for accurate perpendicular distance. Line hit tolerance now scales with stroke width.
- **Network edge ctx.lineWidth leak** — `hitTestBezierEdge` and `hitTestPathEdge` now save/restore `ctx.lineWidth` around `isPointInStroke` calls.
- **Sankey crossing reduction** — added barycenter-based initial node ordering before iterative relaxation.
- **QuadrantChart streaming** — fixed quadrant backgrounds disappearing after first point; points now auto-color by quadrant when no `colorBy` provided.
- **Anti-meridian line handling** — geo lines that wrap across the projection edge are split into segments with smooth opacity fades.
- **Distance cartogram centering** — center node is pinned to viewport center during streaming.
- **Orthographic drag jank** — pointer-move rotations now coalesce via `pendingRotationRef`, applying once per rAF frame.

#### Visual / Dark Mode

- **Orbit diagram** — ring/connecting lines changed from `currentColor` (invisible on canvas) to `rgba(128,128,128,0.35)`. Root nodes use scheme color instead of grey depth palette.
- **Treemap/CirclePack labels** — luminance-based contrast text color (white on dark fills, dark on light fills). Treemap parent labels positioned at top-left of rectangle.
- **ScatterplotMatrix diagonal histograms** — now colored by category with O(1) Map lookups instead of grey fills with O(n) `.indexOf()`.
- **Dark mode fixes** — serialization page text contrast, streaming system model background, candlestick wick color, uncertainty tooltip background.

#### Bug Fixes

- **`tooltip={false}` now correctly disables tooltips** on all 22 remaining HOCs. The pattern `normalizeTooltip(tooltip) || defaultTooltipContent` was replaced with an explicit `tooltip === false ? undefined : ...` check.
- **`normalizeTooltip` unwrap heuristic tightened** — the HoverData unwrap now only triggers when the object has `.type === "node" | "edge"` AND `.data`, preventing false unwraps when a user's datum has a `.data` property.
- **ForceDirectedGraph empty state** — `renderEmptyState` now checks `nodes` instead of `edges`, so a graph with nodes but no edges no longer shows the empty state.
- **ChoroplethMap validation** — added GeoJSON-aware validation that checks for a `geometry` property on area features, replacing the inapplicable `validateArrayData` check.
- **"Rendered more hooks than during previous render"** in `FlowMap` and `ChoroplethMap` — hooks were called after early returns for loading/empty states. All hooks now run unconditionally before any early return.
- **`colorScale` crash with null areas in ChoroplethMap** — `useMemo` now returns a fallback sequential scale when `resolvedAreas` is null during async loading.
- **Variable name collision in ChoroplethMap** — local `areaStyle` renamed to `areaStyleFn` to avoid collision with destructured prop.
- **Function `colorBy` produced undefined colors** — `useColorScale` now derives categories from data when `colorBy` is a function and builds a proper ordinal scale. `getColor` maps non-CSS-color strings through `colorScale`.
- **LineChart validation** — `validateArrayData` now receives the raw `data` prop instead of post-processed `safeData`, so push API mode (`data` undefined) correctly skips validation instead of triggering "No data provided".
- **QuadrantChart `sizeDomain` NaN** — `sizeBy` values are now filtered to finite numbers before computing min/max, preventing NaN propagation to point radius.

#### Documentation (25+ fixes)

- Home page: meaningful tooltips on bar chart, bubble chart, network graph (degree centrality)
- Streaming sankey pastel colors, chord multi-color fix
- Highlight hover uses distinct red line, more distinctive custom theme
- Top/bottom legend examples, chart container year controls work
- Responsive frame data fix, styling offset fix, linked dashboard color consistency
- Candlestick dark mode, uncertainty tooltip dark mode, isotype chart person icons
- Radar/isotype duplicate key fix, network explorer `.data` wrapper access
- Rosling bubble annotations/extent/tooltip, benchmark log scale fix, forecast sparkline card
- Force graph sparse preset parameters, choropleth playground sizing
- DocumentFrame: added 100+ missing prop names to `processNodes`
- Tile map: production provider documentation

## [3.0.1] - 2026-03-12

### Added

- **`emphasis` prop** — all charts accept `emphasis="primary" | "secondary"`. `ChartGrid` detects `emphasis="primary"` on children and spans them across two grid columns for F-pattern dashboard layouts.
- **`directLabel` rendering** — new `"text"` annotation type in `annotationRules.tsx` so `directLabel` labels actually render. Automatic right margin expansion prevents label clipping.
- **`gapStrategy` fixes** — `"break"` now correctly splits lines at null boundaries using synthetic `_gapSegment` group keys. `"interpolate"` filters gap points in the HOC before data enters the pipeline, preventing `resolveAccessor`'s unary `+` from coercing `null` to `0`.
- **Chart States docs page** (`/features/chart-states`) — dedicated page for empty, loading, and error state documentation. Moved from LineChart and ChartContainer pages.
- **Gap strategy tabs** — consolidated three separate subsections in LineChart docs into a tabbed interface.
- **Tabs component** — reusable tab switcher for docs pages.

### Changed

- **Export default format** — `exportChart()` now defaults to PNG instead of SVG. PNG export composites the canvas data layer underneath the SVG overlay, producing a complete chart image. SVG export only captures the overlay (axes, labels).
- **Type widening** — eliminated unsafe any casts at HOC/Frame boundaries by widening `rFormat`, `oSort`, `colorBy`, and `TooltipFieldConfig.accessor` types in stream type definitions.

### Fixed

- **Export captured only axes** — PNG export now finds the `<canvas>` element and draws it as the base layer before compositing the SVG overlay on top.
- **`directLabel` annotations silently dropped** — `type: "text"` was not a recognized annotation type; it fell through to the default case and returned `null`.
- **`gapStrategy="break"` drew lines through gaps** — flattening re-merged segments because the Frame re-grouped by the original `groupAccessor`.
- **`gapStrategy="interpolate"` dropped to zero** — `resolveAccessor` used `+(d)[key]` which converted `null` to `0`.
- **`colorBy` type mismatch in network charts** — hierarchy charts that color by depth index returned a number, but the type expected a string. Added `String()` coercion.
- **Duplicate `amplitude` property** in `StreamOrdinalFrameProps`.

## [3.0.0] - 2026-03-10

Complete rewrite of Semiotic. Stream-first canvas architecture, 37 HOC chart
components, full TypeScript, AI tooling, coordinated views, realtime encoding,
and native server-side rendering.

### Architecture

**Stream-first rendering.** All frames are canvas-first with SVG overlays for
labels, axes, and annotations. Legacy frame names (`XYFrame`, `OrdinalFrame`,
`NetworkFrame`) have been removed entirely.

| Frame | Purpose |
|---|---|
| `StreamXYFrame` | Line, area, scatter, heatmap, candlestick charts |
| `StreamOrdinalFrame` | Bar, pie, boxplot, violin, swarm charts |
| `StreamNetworkFrame` | Force, sankey, chord, tree, treemap, circlepack |

Every frame supports a ref-based push API for streaming data.

**Functional components + hooks.** All components converted from class-based to
functional. Full TypeScript strict mode with generic type parameters on all
Frame and Chart components. `"use client"` directives for React Server
Components compatibility.

### Added

#### Chart Components (HOCs)

38 higher-order chart components that wrap the core Frames with curated,
simple prop APIs.

**XY Charts** (wrap StreamXYFrame):
- `LineChart` — line traces with curve interpolation, area fill, and point markers
- `AreaChart` — filled area beneath a line
- `StackedAreaChart` — multiple stacked area series
- `Scatterplot` — point clouds with color and size encoding
- `ConnectedScatterplot` — sequential path through 2D space with Viridis gradient
- `BubbleChart` — sized circles with optional labels
- `Heatmap` — 2D binned density visualization

**Ordinal Charts** (wrap StreamOrdinalFrame):
- `BarChart` — vertical/horizontal bars with sort and color encoding
- `StackedBarChart` — stacked categorical bars
- `GroupedBarChart` — side-by-side grouped bars
- `SwarmPlot` — force-directed point distribution
- `BoxPlot` — statistical box-and-whisker
- `Histogram` — binned frequency distribution
- `ViolinPlot` — kernel density per category
- `DotPlot` — sorted dot strips
- `PieChart` — proportional slices
- `DonutChart` — ring variant of PieChart

**Network Charts** (wrap StreamNetworkFrame):
- `ForceDirectedGraph` — force-simulation node-link diagrams
- `ChordDiagram` — circular connection matrix
- `SankeyDiagram` — flow diagrams with weighted edges
- `TreeDiagram` — hierarchical tree layouts
- `Treemap` — space-filling hierarchical rectangles
- `CirclePack` — nested circle packing
- `OrbitDiagram` — animated orbital hierarchy with solar/atomic/flat modes

**Realtime Charts** (canvas-based streaming):
- `RealtimeLineChart` — streaming line
- `RealtimeHistogram` — streaming histogram bars
- `RealtimeSwarmChart` — streaming scatter
- `RealtimeWaterfallChart` — streaming waterfall/candlestick
- `RealtimeHeatmap` — streaming 2D heatmaps with grid binning

All chart components feature:
- Full TypeScript generics (`LineChart<TDatum>`)
- Sensible defaults for width, height, margins, colors, hover
- `frameProps` escape hatch for accessing the underlying Frame API
- Automatic legend rendering when `colorBy` is set
- Smart margin expansion to accommodate legends and axis labels
- Built-in error boundary (never blanks the page) and dev-mode validation warnings

#### Server-Side Rendering

Two SSR paths, both producing identical SVG output:

**Component-level SSR** — Stream Frames detect server context
(`typeof window === "undefined"`) and render `<svg>` elements with scene
nodes instead of `<canvas>`. Same component, same props — works automatically
in Next.js App Router, Remix, and Astro.

**Standalone SSR** — `semiotic/server` entry point for Node.js environments
(email, OG images, PDF, static sites):

```js
import { renderToStaticSVG } from "semiotic/server"

const svg = renderToStaticSVG("xy", {
  lines: [{ coordinates: data }],
  xAccessor: "date",
  yAccessor: "value",
  size: [600, 400],
})
```

- `renderToStaticSVG(frameType, props)` — generic entry point
- `renderXYToStaticSVG(props)` — XY-specific
- `renderOrdinalToStaticSVG(props)` — ordinal-specific
- `renderNetworkToStaticSVG(props)` — network-specific
- Shared SceneToSVG converters used by both paths

#### Realtime Visual Encoding System
- `decay` prop — configurable opacity fade for older data (linear, exponential, step modes)
- `pulse` prop — glow flash effect on newly inserted data points with configurable duration/color
- `transition` prop — smooth position interpolation with ease-out cubic easing
- `staleness` prop — canvas dimming + optional LIVE/STALE badge when data feed stops
- All four features work on StreamXYFrame, StreamOrdinalFrame, and all realtime HOCs
- Features compose freely (e.g., decay + pulse creates a data trail with flash-on-arrival)

#### Marginal Graphics
- `marginalGraphics` prop on `StreamXYFrame`, `Scatterplot`, and `BubbleChart`
- Four types: **histogram**, **violin**, **ridgeline**, **boxplot**
- Margins auto-expand to 60px minimum when marginals are configured

#### Coordinated Views
- `LinkedCharts` — cross-highlighting, brushing-and-linking, and crossfilter between any charts
- Selection hooks: `useSelection`, `useLinkedHover`, `useBrushSelection`, `useFilteredData`
- `ScatterplotMatrix` — N×N grid with hover cross-highlight or crossfilter brushing
- `CategoryColorProvider` — stable category→color mapping across charts

#### Threshold-based Line Coloring
- Annotations with `type: "threshold"` automatically split lines into colored segments
- Interpolates exact crossing points between data samples

#### ThemeProvider
- `ThemeProvider` wraps charts and injects CSS custom properties
- Presets: `"light"` (default) and `"dark"`
- `useTheme()` hook

#### Layout & Composition
- `ChartGrid` — CSS Grid layout with auto columns
- `ContextLayout` — primary + context panel layout

#### AI Tooling

- **`semiotic/ai`** — HOC-only surface optimized for LLM code generation
- **`ai/schema.json`** — machine-readable prop schemas for every component
- **MCP server** (`npx semiotic-mcp`) — renders charts as SVG tools for any MCP client
  - Per-component tools for all 21 SVG-renderable chart types
  - Generic `renderChart` tool accepting `{ component, props }`
  - `diagnoseConfig` tool for anti-pattern detection
- **`validateProps(componentName, props)`** — prop validation with Levenshtein typo suggestions
- **`diagnoseConfig(componentName, props)`** — anti-pattern detector with 12 checks:
  `EMPTY_DATA`, `EMPTY_EDGES`, `BAD_WIDTH`, `BAD_HEIGHT`, `BAD_SIZE`,
  `ACCESSOR_MISSING`, `HIERARCHY_FLAT_ARRAY`, `NETWORK_NO_EDGES`,
  `DATE_NO_FORMAT`, `LINKED_HOVER_NO_SELECTION`, `MARGIN_OVERFLOW_H`, `MARGIN_OVERFLOW_V`
- **CLI** (`npx semiotic-ai`) — `--schema`, `--compact`, `--examples`, `--doctor`
- **`CLAUDE.md`** — instruction file for Claude, Cursor, Copilot, Windsurf, and Cline
- **Schema freshness CI** — cross-references schema.json, VALIDATION_MAP, and CLAUDE.md

#### Other
- `onObservation` — structured events (hover, click, brush, selection) on all HOCs
- `useChartObserver` — aggregates observations across LinkedCharts
- `toConfig`/`fromConfig`/`toURL`/`fromURL`/`copyConfig`/`configToJSX` — chart serialization
- `fromVegaLite(spec)` — translate Vega-Lite specs to Semiotic configs
- `exportChart()` — download charts as PNG (default) or SVG
- `ChartErrorBoundary` — React error boundary
- `DetailsPanel` — click-driven detail panel inside `ChartContainer`
- Data transform helpers (`semiotic/data`): `bin`, `rollup`, `groupBy`, `pivot`
- `Tooltip` and `MultiLineTooltip` components with field-based configuration
- Keyboard navigation utilities

#### Granular Bundle Exports

Eight separate entry points for reduced bundle sizes:

| Entry Point | Contents |
|---|---|
| `semiotic` | Full library |
| `semiotic/xy` | XY Frame + XY charts |
| `semiotic/ordinal` | Ordinal Frame + ordinal charts |
| `semiotic/network` | Network Frame + network charts |
| `semiotic/realtime` | Realtime charts |
| `semiotic/server` | SSR rendering functions |
| `semiotic/ai` | HOC-only surface for AI generation |
| `semiotic/data` | Data transform utilities |

#### HOC Shared Infrastructure

Extracted shared logic from all HOC chart components into reusable hooks:

- **`useChartSelection` hook** — selection/hover setup used by 21 charts
- **`useChartLegendAndMargin` hook** — legend + margin auto-expansion used by 18 charts
- **`buildOrdinalTooltip` helper** — shared tooltip builder for ordinal charts
- **Network utilities** — `flattenHierarchy`, `inferNodesFromEdges`, `resolveHierarchySum`, `createEdgeStyleFn`

### Changed

#### Build System

- Rollup 2.x → Rollup 4.x with Terser minification
- Modern ESM output with `const` bindings (ES2015 target)
- `sideEffects: false` for aggressive tree-shaking
- Modern `exports` field in package.json for proper ESM/CJS resolution

#### React 18 Requirement

Minimum React version is now 18.1.0 (was 16.x in v1, 17.x in v2).
Also supports React 19.

#### Network Layout Refactoring

The monolithic `processing/network.ts` has been split into focused layout plugins:
sankey, force, chord, tree, cluster, treemap, circlepack, partition.

### Removed

- **All legacy frames** — `XYFrame`, `OrdinalFrame`, `NetworkFrame` and their Responsive/Spark variants. Use `StreamXYFrame`, `StreamOrdinalFrame`, `StreamNetworkFrame`.
- **`FacetController`** — use `LinkedCharts`
- **`RealtimeSankey`**, **`RealtimeNetworkFrame`** — use `StreamNetworkFrame` with `chartType="sankey"`
- **`baseMarkProps`**, **`ProcessViz`**, **`Mark`**, **`SpanOrDiv`** — removed internal utilities

### Fixed

- Chord diagram arc/ribbon angle alignment
- Stacked area streaming flicker (stable sort of groups)
- Violin plot IQR positioning
- Sankey particle colors
- Canvas clip region (marks no longer draw into margins)
- Tooltip position flipping at chart edges
- Stacked bar color encoding, streaming aggregation, and category flicker
- Force layout initial positions (phyllotaxis spiral)
- Treemap hover (smallest containing rect wins)
- Axis label floating-point noise and overlap
- ThemeProvider integration with SVG overlay axes and canvas background
- HOC chart data validation (visible error element instead of blank)
- 30+ additional rendering, theming, and coordination fixes

---

## [2.0.0-rc.12] - 2021

Version 2.0 was an internal milestone that began the transition from class
components to functional components and introduced initial TypeScript support.
It was never promoted to a stable release.

Notable changes from v1:
- Initial functional component conversions
- TypeScript adoption began
- React 17 compatibility

---

## [1.20.6] - 2020-12-02

- Add `customClickBehavior` with hover pointer state for legend interactions
- Make difference between vertical and horizontal group rendering explicit

## [1.20.5] - 2020-01-21

- Fix canvas interactivity with custom canvas function

---

For the complete v1.x changelog, see the
[git history](https://github.com/nteract/semiotic/commits/main).
