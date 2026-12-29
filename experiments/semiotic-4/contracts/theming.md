# Themes and style rules

A chart request can carry a `theme` and, for line and bar charts and every chart-feeds mount, a list of `styleRules`. The Rust engine resolves both once and every renderer draws the result: native SVG, the WASM hosts, the canvas scatterplot and the Python wrapper, which forwards the request unchanged. A request with neither member draws exactly as it did before themes existed. [Theme schema](theme.schema.json) · [Shared cases](../fixtures/theme-v1.json) · [Engine](../crates/chart-core/src/theme.rs) · [Host types and helpers](../packages/host-core/src/theme.ts)

```json
{
  "version": 4,
  "chart": "bar",
  "plot": { "width": 320, "height": 140 },
  "rows": [{ "id": "mon", "category": "Mon", "value": 3 }, { "id": "tue", "category": "Tue", "value": 9 }],
  "theme": {
    "version": 1,
    "extends": "semiotic",
    "mode": "dark",
    "paint": "cascade",
    "tokens": { "brand": { "ink": "var(--brand-ink, #e8edf2)", "accent": "#7fb8f0" } },
    "colors": { "text": "{brand.ink}", "primary": "{brand.accent}" },
    "typography": { "fontFamily": "'Source Sans 3', sans-serif", "tickSize": 12 },
    "marks": { "bar": { "bandPadding": 0.35, "cornerRadius": 4 } }
  },
  "styleRules": [{ "when": { "axis": "value", "gte": 8 }, "style": { "fill": "var(--semiotic-danger)" } }]
}
```

## When data is incomplete

Start with what you know. A missing observation, a value that can still change and an estimate make three different promises to the reader.

| What you know | What to set | What the reader gets |
| --- | --- | --- |
| The request has no answer yet | `chartPlaceholder(host, { title, size })` | A reserved space and a loading message. Call `empty()`, `failed(reason)` or `dispose()` when the request resolves. |
| The source supplied a provisional value | A matching rule with `dataState: "pending"` | A shaded grid or faded line and the word “pending” |
| The value is a forecast | A matching rule with `dataState: "projected"` | A shaded grid with a dashed edge, a dashed line or a lightly filled point with a dashed edge |
| The report is final | Remove the matching rule or set `dataState: "settled"` | The usual mark, subject to any other matching styles |
| A feed has gone quiet | `animation.stale` | A freshness status and optional dimming. A late feed can still contain final measurements. |
| A texture distinguishes a category | `style.pattern` | A visual distinction without a claim about certainty |

The application supplies the reporting boundary in the same units as the data. A device clock, position on screen or the order in which a stream happens to arrive cannot decide whether a reading is final.

```js
const through = 5
const styleRules = [
  { when: { axis: "x", eq: through + 1 }, style: { dataState: "pending" } },
  { when: { axis: "x", gt: through + 1 }, style: { dataState: "projected" } }
]
const chart = await mountArea(host, {
  title: "Orders by month",
  data: {
    series: ["Orders"],
    rows: [
      { id: "Apr", x: 4, values: [18] },
      { id: "May", x: 5, values: [25] },
      { id: "Jun", x: 6, values: [27] },
      { id: "Jul", x: 7, values: [34] }
    ]
  },
  styleRules,
  animation: { texture: { when: "pending", periodMs: 1800, amount: 0.5 } }
})
```

The solid area ends at May. May to June is the pending interval, and June to July is projected. An area or stacked area uses the state or pattern of the reading at the end of each interval. A synthetic zero crossing follows that interval and adds no row. A plain color rule still highlights individual observations. In a matrix of series, `axis: "x"` uses the supplied coordinate or the zero-based position of the source row. For a stack of parts, test `field: "category"` against the series name. A network that mixes node and link records uses qualified IDs such as `node:Press`.

To change the look of all pending fills, pass a theme. To distinguish just one mark, set the pattern on its matching rule. Both accept the same descriptor.

```json
{
  "version": 1,
  "dataStates": {
    "pending": { "fill": {
      "fillOpacity": 0.15,
      "pattern": { "type": "grid", "cell": "diamond", "pitch": 8, "size": 4, "density": 0.75 }
    } },
    "projected": { "fill": {
      "pattern": { "type": "hatch", "angle": 135, "spacing": 6 }
    } }
  }
}
```

An explicit pattern replaces the state's interior. Set `pattern: "none"` to restore solid ink while retaining the state and its outline. Set `fillOpacity` explicitly for a tint beneath a transparent pattern. Use `opacity` to fade the entire mark. A line uses stroke and dash. A projection turns the drawing while the rule continues to read the original record.

## Choosing a theme

| Form | Example | How it is read |
| --- | --- | --- |
| Preset name | `"semiotic-dark"` | One of `semiotic`, `semiotic-dark`, `classic`, `light`, `dark` and `high-contrast` |
| Version 1 document | `{ "version": 1, "extends": "light", "colors": { … } }` | Strictly. An unknown or duplicate member, a wrong type or a value out of range refuses the request and names the member |

`semiotic` is the built-in look and the default; naming it changes no pixel. `semiotic-dark` is its dark scheme and paints its own backdrop. `classic` carries the Semiotic 3 defaults, with `light` and `dark` naming its two schemes. `high-contrast` is black on white, or white on black in its dark scheme, with a color-blind-safe palette. Its light scheme keeps three palette colors that fall short of 3:1 against white and reports them; `"contrast": "enforce"` adjusts them. A version 1 document extends `semiotic` unless it says otherwise.

An object must state `version: 1`. A missing or unsupported version returns `unsupportedVersion` at `version`. Use `extends: "classic"` to choose the earlier palette explicitly. When moving a theme, put selection color and opacity under `selection`, use `typography.titleSize` and `titleWeight` for headings, and use `radius` on the theme or tooltip. Unknown keys and out-of-range values fail before the new theme replaces the active one.

These theme settings are optional once the version is set.

| Member | Fields |
| --- | --- |
| `scheme` | `"light"` or `"dark"` |
| `radius` | Corner radius in pixels, used by the tooltip unless it sets its own |
| `colors` | `background`, `surface`, `text`, `textSecondary`, `primary`, `secondary`, `border`, `grid`, `cellBorder`, `focus`, `annotation`, `success`, `warning`, `danger`, `error`, `info`, `neutral`, a `categorical` list of 1 to 64 colors, and `sequential` and `diverging` as color stops or a scheme name |
| `typography` | `fontFamily`, `titleFontFamily`, `tickFontFamily`, `legendFontFamily`, `titleSize`, `titleWeight`, `labelSize`, `tickSize`, `legendSize`, `legendWeight` |
| `axis` | `line`, `tick`, `grid` and `baseline`, each with `color`, `width` and `visible`. `tick` adds `length` and `grid` adds `dash` |
| `legend` | `swatch` (`mark`, `square`, `circle` or `line`) and `swatchSize` |
| `marks` | `bar` (`bandPadding`, `maxWidth`, `cornerRadius`), `line` (`width`, `pointRadius`) and `point` (`radius`, `opacity`) |
| `selection` | `color`, `opacity`, `strokeWidth` |
| `tooltip` | `background`, `text`, `border`, `radius`, `fontSize`, `shadow`, `padding` |
| `dataStates` | `settled`, `pending` and `projected`, each with a look for `fill`, `line` and `point` marks |
| `accessibility` | `contrast` (`report`, `enforce` or `off`), `colorBlindSafe`, `highContrast` |

A size is a number of pixels or a string such as `"12px"`. A color is a hex value with three, four, six or eight digits, `rgb()`, `hsl()`, a CSS color name, or `var(--name, <color>)`. Only `colors.background` may be `transparent`. A translucent color is composited over the chart's backdrop, so the resolved value is always opaque. A font family is a plain comma-separated list or `var(--name, <list>)`. No authored string reaches an SVG attribute or a CSS property without passing one of these grammars; `url()` is never accepted.

## Tokens and modes

`tokens` is a tree of named values. A leaf is a string, a number, or a design-token object with a `$value`. Any string in the theme may be a whole-string reference such as `"{brand.ink}"`, and a token may alias another up to eight levels deep. A theme holds at most 2,048 tokens.

`modes` holds up to 16 named layers. Each has the same members as the theme, plus its own `tokens`, and is applied over the shared theme when `mode` names it. `"light"` and `"dark"` are always available and select the preset's scheme; a named mode states its own `scheme` when it differs. Every mode is validated when the theme is resolved, including the ones not selected, so a host can switch modes at run time without meeting a new refusal.

```json
{
  "version": 1,
  "mode": "dusk",
  "tokens": { "ink": "#162936" },
  "colors": { "text": "{ink}" },
  "modes": { "dusk": { "scheme": "dark", "tokens": { "ink": "#e8edf2" }, "colors": { "background": "#141a21" } } }
}
```

## Inline and cascade paint

With `"paint": "inline"`, the default, every color and font in the SVG is a concrete value. The output is self-contained and reads the same in a browser, an image converter and a notebook.

With `"paint": "cascade"`, each one is written as `var(--semiotic-<role>, <resolved value>)`. Page CSS can restyle the SVG layers. The Canvas painter reads the resolved fallback for its marks. A color authored as `var(--brand-ink, #e8edf2)` keeps its place in that chain, so a design system's own custom property drives the chart and the hex value serves everything that cannot read it:

```svg
<g data-layer="labels" fill="var(--semiotic-text, var(--brand-ink, #e8edf2))">
```

The fallback is mandatory. Scatter, line, bar and retained rectangle painters use concrete colors for Canvas fills and outlines.

These custom properties let a parent element change the palette without running a new layout.

| Group | Properties |
| --- | --- |
| Surfaces and text | `--semiotic-bg`, `--semiotic-surface`, `--semiotic-text`, `--semiotic-text-secondary`, `--semiotic-border`, `--semiotic-grid`, `--semiotic-cell-border` |
| Series and status | `--semiotic-primary`, `--semiotic-secondary`, `--semiotic-category-1` onward, `--semiotic-success`, `--semiotic-warning`, `--semiotic-danger`, `--semiotic-error`, `--semiotic-info`, `--semiotic-neutral` |
| Emphasis | `--semiotic-focus`, `--semiotic-annotation-color`, `--semiotic-selection-color`, `--semiotic-selection-opacity` |
| Axes | `--semiotic-axis-line`, `--semiotic-axis-tick`, `--semiotic-axis-baseline` |
| Type | `--semiotic-font-family`, `--semiotic-title-font-family`, `--semiotic-tick-font-family`, `--semiotic-legend-font-family`, `--semiotic-title-font-size`, `--semiotic-title-font-weight`, `--semiotic-axis-label-font-size`, `--semiotic-tick-font-size`, `--semiotic-legend-font-size`, `--semiotic-legend-font-weight` |
| Shape and tooltip | `--semiotic-border-radius`, `--semiotic-tooltip-bg`, `--semiotic-tooltip-text`, `--semiotic-tooltip-border`, `--semiotic-tooltip-radius`, `--semiotic-tooltip-padding`, `--semiotic-tooltip-font-size`, `--semiotic-tooltip-shadow` |

## The resolved theme

A scene reports the theme the engine resolved whenever the request named one: `scene.theme` for line and bar charts and `scene.presentation.theme` for the scatterplot. Colors are six hex digits, sizes are numbers of pixels and font families are lists. `variables` maps each custom property to the value the theme gives it. `diagnostics` lists what the author should know, each with a `level`, `code`, `path` and `detail`.

| Diagnostic | Meaning |
| --- | --- |
| `lowContrast` | A color falls short of its contrast goal against the backdrop |
| `contrastAdjusted` | The `enforce` policy moved a color to meet its goal |
| `angleSnapped` | A hatch angle was drawn at the nearest of 0, 45, 90 and 135 degrees |
| `fixedTypeScale` | The scatterplot kept its own type sizes |

Contrast is measured in integer arithmetic against `colors.background`, or against `colors.surface` when the background is transparent. Text aims for 4.5:1 and marks, status colors and the focus color for 3:1. `"contrast": "report"` is the default. `"enforce"` adjusts a color's lightness until it meets the goal and reports the change. `"off"` skips the check. `highContrast` enforces 7:1 for text and 4.5:1 for marks. `colorBlindSafe` swaps the categorical palette for one that stays distinguishable under the common color vision deficiencies.

## Style rules

A style rule pairs a condition with a style. The engine rejects unknown fields, including cursor and glyph callbacks. Rules apply to line and bar charts and to every chart-feeds mount, up to 64 per chart.

```json
[
  { "when": { "axis": "y", "gte": 18 }, "style": { "fill": "var(--semiotic-danger)" } },
  { "when": { "axis": "x", "gte": 6 }, "style": { "dataState": "projected" } },
  { "when": { "field": "id", "in": ["thu"] }, "style": { "pattern": { "type": "hatch", "angle": 45 } } }
]
```

`when` is `true`, `false` or a threshold. A threshold reads a resolved channel with `axis` (`x`, `y` or `value`) or a record field with `field` (`id`, `x`, `y`, `value`, `category` or `index`, as the chart has them). It compares with `gt`, `gte`, `lt`, `lte`, `eq`, `ne`, `within`, `outside` and `in`; every comparison present must hold. A record with no value for the channel matches nothing.

Every matching rule applies, in order. For a single property the last matching rule wins, so a general rule can precede its exceptions.

| Style | Effect |
| --- | --- |
| `fill` | The mark's color: a color, a theme role such as `"var(--semiotic-danger)"`, or a token reference |
| `fillOpacity`, `strokeOpacity`, `opacity` | 0 to 1 |
| `pattern` | A hatch or grid texture as used for data states. Set `"none"` to clear an earlier pattern while retaining the fill color |
| `dataState` | `"settled"`, `"pending"` or `"projected"` |
| `stroke`, `strokeWidth`, `strokeDasharray` | The outline of a bar or a point, or the stroke of a line |
| `radius` | A line point's radius in pixels |

On a line, `fill` colors the points it matches and the segment arriving at each of them. `stroke` sets the segment alone. When rules are present the scene adds `lineRuns`, a list of `[segment, first, last]` entries naming the points each drawn path connects, since one segment may now be several paths.

A texture stands in for the solid fill. A hatch is drawn in the mark's color over an empty interior unless it names a `background`. A grid without a `background` leaves the mark's color behind the cells at `backgroundOpacity`.

## Data states

Choose which observations are settled, pending or projected with `styleRules`. Choose how those states look with `theme.dataStates`. The defaults follow Semiotic 3 and keep the series color.

| State | Filled mark | Line | Point |
| --- | --- | --- | --- |
| Settled | Ordinary fill | Ordinary stroke | Ordinary fill |
| Pending | Shaded squares over a 30% tint, pulsing on Canvas | 50% stroke opacity | 50% fill opacity |
| Projected | Shaded squares over a clear interior, 1 px outline with a 4 4 dash | 4 4 dash | 20% fill, 1 px outline with a 2 2 dash |

The squares measure 3 px on a 4 px grid. The cells fade from full strength at the bottom to 35% at the top. On live mounts, a pending fill rule at creation enables a 1,600 ms pulse with an amplitude of 50%. Use `animation.texture` to change the timing or to enable a pulse before adding a rule later. Use `animation: false` for a still chart. Reduced motion leaves the pattern legible. Static images preserve the design at rest.

### Style Sankey flows by endpoint

In **Transfers**, the band from Press to Bind pulses with Press while the band from Bind to Store carries Bind’s projected pattern and outline. Change **Pending flows** and **Projected flows** independently to see which transfers inherit each design.

```js
const chart = await mountSankey(host, {
  nodes, edges,
  styleRules: [
    { when: { field: "id", eq: "node:Press" }, style: { dataState: "pending" } },
    { when: { field: "id", in: ["node:Bind", "node:Store"] }, style: { dataState: "projected" } }
  ],
  edgeStyleBy: "source"
})

// Keep the pending design on outgoing flows and show projections on incoming flows.
chart.setEdgeStyleBy({ pending: "source", projected: "target" })
```

Choose `"source"` for outgoing flows, `"target"` for incoming flows, `"either"` for both directions or `"none"` to turn inheritance off. A single value applies to both states. Omitted states default to `"none"`. If both ends qualify, the source wins. An explicit data state on the flow takes priority.

Customize `dataStates.pending.fill` and `dataStates.projected.fill` in the theme. The flow follows the node’s color, pattern, outline and any texture pulse. It keeps its measured width, value and recorded state. Hover and selection still emphasize the flow. Static SVG and reduced motion show the design at rest.

To synchronize just the pulse while preserving each band’s own paint, use `edgePulseBy` with the same direction choices on a live chart. Call `chart.setEdgePulseBy("target")` to change direction.

### Design your own state

In the warehouse notebook choose **Edit the dataStates theme**, change a coordinate, then **Apply theme**. The editor takes the contents of `dataStates`. To use a design across charts, put it in a theme and pass the same theme to each chart. A named mode can replace any of the nine state and mark combinations.

```js
const theme = {
  version: 1,
  tokens: { review: { ink: "#995123" } },
  dataStates: {
    pending: {
      fill: {
        fill: "{review.ink}", fillOpacity: 0.15,
        pattern: {
          type: "grid", pitch: 10, size: 7,
          cell: { polygon: [[0, 0], [0.5, 0.35], [1, 0], [1, 0.6], [0.5, 1], [0, 0.6]] },
          shade: { top: 0.45, bottom: 1 }
        }
      },
      line: { stroke: "{review.ink}", strokeOpacity: 0.6, strokeWidth: 2 },
      point: { fill: "{review.ink}", radius: 1.3 }
    },
    projected: { fill: { pattern: { type: "hatch" }, stroke: "mark", strokeDasharray: "1 3" } }
  }
}
```

A supplied entry replaces the entire look for that state and mark kind. Omit `projected.point` to keep its default. Set it to `{}` to use normal point styling while retaining the projected reading. An optional `settled` entry applies to unflagged records as well. Use `fill: "none"` for an open mark and `stroke: "mark"` to outline it in its own color. A theme point radius multiplies the base size. An explicit rule radius sets pixels.

Repeating square cells with whole-pixel size and pitch start on whole pixels in the pattern. For example, a 3 px square on a 4 px grid leaves a 1 px gap on the right and bottom. Fractional sizes, fractional pitches and other shapes keep their centered placement.

A polygon uses 3 to 16 vertices in a unit square. The top left is `[0, 0]` and the bottom right is `[1, 1]`. The engine closes it automatically. This supports custom cells in JSON, including server renders. `shade.top` and `shade.bottom` are opacity multipliers between zero and one. The tint and stroke keep their own opacity. For a visual exception on a single mark, put the property on the matching style rule.

State is never carried by appearance alone. The mark has `data-state`, its accessible name ends in the state (`sat, projected`), and the chart description counts the records in each state. Line and bar frames also report provisional records by source ID in `scene.dataStates`. The mounted cursor and data table, including the static fallback table, read that same state.

## Textures

The Canvas bar painter clips the texture to the moving bar. In the static bar host a texture uses one path inside a nested `<svg data-layer="texture">` that follows its mark, shares its box, clips to it and is hidden from assistive technology and pointer events. That bar snapshot contains no `<pattern>`, `<defs>`, `id` or `url()`, so two charts on one page cannot collide and an SVG sanitizer has nothing to strip.

| Texture | Fields |
| --- | --- |
| `hatch` | `background`, `stroke`, `lineWidth` (0.25 to 16), `spacing` (2 to 64), `angle`, `lineOpacity` |
| `grid` | `cell` (`square`, `dot`, `diamond`, `cross`, `triangle` or a polygon), `shade`, `density` (0 to 1), `pitch`, `size`, `color`, `opacity`, `background`, `backgroundOpacity` |

Bar snapshots center whole cells in each bar. The engine widens the pitch when a mark would exceed 512 stripes or 4,096 cells. Other filled shapes repeat a plot-aligned tile and clip it to the path, including donut holes and map boundaries. Canvas and standalone SVG use the same resolved paths, colors and opacities. The SVG definitions are local to the drawing.

A grid defaults to full density. A four-by-four ordered grid rounds density to sixteenths. Reducing it removes sites without moving the remaining ones. Zero density leaves only the background. Choose a visible tint or stroke for very small marks. The pattern is a visual key. The table retains the source value.

On the shared Canvas mounts, the summary counts pending and projected readings. A state with a common pattern gets a small swatch beside the count when the legend is enabled. The tooltip and data table state the status in words. Native solver tables include it in `details.dataState`, alongside any bar trace. Settled rows omit the field.

## Refusals

A refused theme or rule fails the render with the same one-word diagnostic every other refusal has: `invalidTheme` or `invalidStyleRules`. The scatterplot adds `invalidPointStyle` for a point color outside the theme's grammar. The full refusal names the member and the reason:

```json
{ "error": "invalidTheme", "code": "invalidColor", "path": "modes.dusk.colors.text", "detail": "expected a hex, rgb(), hsl() or named color, or var(--name, <color>)" }
```

| Code | Raised by |
| --- | --- |
| `unknownField`, `invalidField`, `outOfRange` | A member that is not part of the document, has the wrong type or lies outside its range |
| `invalidColor`, `invalidFont` | A value outside the color or font grammar |
| `unknownToken`, `tokenCycle`, `invalidToken`, `tooManyTokens` | Token references and limits |
| `unknownMode`, `tooManyModes`, `unknownPreset`, `unsupportedVersion` | Selection of a mode, a preset or a document version |
| `unknownScheme` | A heatmap whose `sequential` or `diverging` ramp names a scheme the engine has no color stops for |
| `invalidRules`, `invalidRule`, `tooManyRules` | The shape of the rule list |

The native command prints the full refusal on stderr. The scatterplot returns it as its error. The static WASM module returns the one-word diagnostic from a render and the full refusal from `static_theme()`; the browser hosts make that second call and reject with a `ThemeError` carrying `error`, `code`, `path` and `detail`.

## Native and browser use

```sh
echo '{"theme": "high-contrast"}' | cargo run --locked -p semiotic4-static -- theme
cargo run --locked -p semiotic4-static -- svg < themed-chart.json > chart.svg
```

`theme` reads `{ "theme", "styleRules", "chart" }` and prints the resolved theme without drawing. The static WASM module has two exports for this: `static_theme()` answers the same query, and `static_restyle(handle)` replaces the theme and rules of the open chart at that handle while keeping its rows.

```ts
import { mountChart, resolveTheme, tooltipStyle, defineTheme } from "@semiotic-experiment/static-host"

const theme = defineTheme({ version: 1, extends: "semiotic", mode: "dark" })
const chart = mountChart(element, { version: 4, chart: "bar", plot: { width: 320, height: 140 }, data, theme })
await chart.update({ theme: { ...theme, mode: "light" }, styleRules: rules })
const resolved = await resolveTheme(theme)
```

| Helper | Purpose |
| --- | --- |
| `chart.update({ theme, styleRules })` | Replace the theme, the rules or both on a mounted line or bar chart, keeping its rows. A member left out stays as it is, and one given as `undefined` returns to the built-in default. Resolves with the theme's diagnostics. A refusal rejects and leaves the chart as it was |
| `resolveTheme(theme?, { styleRules, chart })` | Resolve or validate without mounting |
| `defineTheme(theme)` | Type a theme where it is written and drop `undefined` members |
| `themeValue(resolved, "--semiotic-text")` | One role's CSS value under the theme's paint mode |
| `tooltipStyle(resolved)` | Inline styles for a tooltip element |
| `applyThemeVariables(element, resolved)` | Publish the custom properties for page chrome that should match its charts |
| `categoryColors(resolved, categories)` | Assign the categorical palette to a category order, as a scatterplot's `points.colors` |

React, Vue and Angular pass `theme` and `styleRules` on the request and reach `update` through the chart handle. Python passes both members through to the native engine and raises a `ValueError` carrying the full refusal.

## Scatterplot

A scatterplot request takes the same `theme`. With one present, `points.fill` and each entry of `points.colors` accept the theme's color grammar, including a role such as `"var(--semiotic-category-2)"` and a token reference. Without one, they accept hex colors as before. The theme sets the backdrop, axis and text colors, font families, title weight, point radius and opacity, the selection stroke and the tooltip.

Three limits apply. The scatterplot's type sizes and layout are fixed, and a theme that asks for other sizes is told so with `fixedTypeScale`. The theme is fixed when the chart is created; mount again to change it. Compiled snapshots and the snapshot player keep the built-in look. With cascade paint a row reports `paint` beside `fill` when the SVG value differs from the concrete color, so a host that adds SVG marks writes the same attribute the engine would.

## Histogram, heatmap and waterfall

`mountHistogram`, `mountHeatmap` and `mountWaterfall` take `theme` and `styleRules` on the request. The Rust view module resolves them and sends each rectangle's fill and the themed axis group to the host. [Rectangle presentation](chart-updates.md#rectangle-presentation)

```js
const chart = await mountHistogram(element, {
  xField: "minute", x: { start: 0, step: 10, bins: 6 }, categoryField: "ward",
  theme: { version: 1, colors: { categorical: ["#1f7a5c", "#a8582a", "#6b4fa0"] } },
  styleRules: [{ when: { field: "value", gte: 40 }, style: { stroke: "#b03a2e", strokeWidth: 2 } }],
  data
})
```

| Chart | Fill under a theme |
| --- | --- |
| Histogram | The theme's series color |
| Histogram with categories | The categorical palette by the category's rank among the categories present, in sorted order. Records without a category use `colors.neutral` |
| Heatmap | `colors.sequential` sampled between its nearest stops. A scale that includes negative values uses `colors.diverging`, centered on zero |
| Waterfall | `colors.success` for a gain and `colors.danger` for a loss. `positiveColor` and `negativeColor` on the request take precedence |

A heatmap needs color stops. A ramp given as a scheme name must be one of `blues`, `greens`, `greys`, `oranges`, `purples`, `reds`, `viridis`, `rdbu`, `rdylbu`, `brbg` and `piyg`; any other name is refused with `unknownScheme` at `colors.sequential` or `colors.diverging`.

The theme also sets the axis group: backdrop, grid lines on a histogram or waterfall, axis line, tick marks, a baseline at zero, and the tick labels' color, size and font family. The margins grow with the tick size. A themed value axis shows the settled ticks that fit. A chart without a theme keeps its built-in look: the page's text color and font, the ends of the value scale, and the fills it has always had.

A rule's `when` reads `field`: `id`, `category`, `value` (the displayed value of the rectangle) or `index` (its place in reading order). `fill` replaces the chart's own color. `stroke`, `strokeWidth`, `strokeDasharray`, `fillOpacity` and `dataState` are carried as the rectangle's `paint`. A rule's `opacity` is folded into the fill and stroke opacities, because the animation painter owns the `opacity` attribute during a transition. The resolved texture fills each rectangle and follows its geometry during updates. Its state appears in the accessible name and the data table.

A refused theme or rule rejects the mount with a `ThemeError` carrying `error`, `code`, `path` and `detail`, and no chart is created. `update({ theme, styleRules })` on the handle replaces the look of a mounted chart, and a look it refuses leaves the one in force. The tooltip takes the theme's `tooltip` colors; without a theme it keeps its built-in ones.

## The other chart-feeds mounts

The treemap and the 36 mounts that share one Canvas view take `theme` and `styleRules` on the request and `update({ theme, styleRules })` on the handle, as the three charts above do. A scatterplot matrix takes the same two members and gives them to every panel and to its one legend. The Rust view module resolves the theme and returns the colors each view paints with, so a view holds no color of its own once a theme is in force.

| Part of a chart | Under a theme |
| --- | --- |
| Series, parts and rows | The categorical palette, in the order the legend lists them |
| A choropleth's regions and its legend | `colors.sequential`, or `colors.diverging` for a scale that includes negative values |
| A candlestick's rises and falls | `colors.success` and `colors.danger` |
| Text, grid, outlines and neutral tracks | `colors.text`, `colors.grid`, `colors.border` and `colors.neutral` |
| The cursor and the selection ring | `colors.focus` and the theme's selection stroke. The unselected marks step back by its selection opacity |
| Axes, titles, legend and backdrop | As on a histogram |

The theme's selection `strokeWidth`, its line `width` and `pointRadius` on a line or bar chart, and its point `radius` on a scatterplot are what a chart of the usual size draws. A smaller plot draws them thinner and smaller in the same proportion as the built-in look's, from the same plot size, so a theme stays as much heavier or lighter as it was. [A theme's sizes](chart-sizes.md#a-themes-sizes)

A rule's `when` reads `field` on one record for each reading in the data table: `id`, `index`, and `value`, `category`, `x` and `y` where the chart has them. A point chart such as bubble or quadrant offers `x` and `y`. A chart of series offers `category`, which is the series, part or group a reading belongs to. [Axes, legends, themes and chart state](chart-furniture.md#theme-and-intent)

## Verification

The shared fixture records, for each case, the request, SVG fragments that must and must not appear, scene values, diagnostic codes, and each refusal's error, code and path. The native tests, the schema checks and the native-to-WASM parity checks all read it. [Engine tests](../crates/chart-core/tests/theme.rs) · [Line and bar tests](../crates/static/tests/theme.rs) · [Histogram, heatmap and waterfall tests](../crates/static/tests/rect.rs) · [Axes, legends and paints for the other mounts](../crates/static/tests/frame.rs) · [Every chart-feeds mount in a browser](../scripts/check-chart-furniture.mjs) · [Scatterplot tests](../crates/cli/tests/theme.rs) · [SVG conformance](../scripts/svg-conformance.mjs) · [Static parity](../scripts/check-static-parity.mjs) · [Scatterplot parity](../scripts/check-wasm-parity.mjs)
