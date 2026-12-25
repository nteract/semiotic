# Sizes that follow the plot, and the sparkline mode

A chart drawn 24 pixels tall needs thinner lines and smaller points than one drawn 240 pixels tall. Every mount fits its radii and strokes to its plot from one table in Rust, so a chart of any size is drawn with sizes that fit it. A chart of the usual size is drawn exactly as before. `mode: "sparkline"` uses the same table: it is shorthand for a small plot with nothing drawn around it, set inside a line of text.

```js
import { mountDonut, mountLine } from "@semiotic-experiment/chart-feeds"

const share = await mountDonut(element, {
  title: "Plan mix",
  mode: "sparkline",
  data: { rows: [{ id: "Free", value: 61 }, { id: "Team", value: 27 }, { id: "Enterprise", value: 12 }] }
})

share.sizes
// { box: [120, 24], used: { point: 1.5, stroke: 1.2, selection: 2, innerRatio: 0.5, ... },
//   crowded: [], leftOut: ["axes", "legend", "summary", "table", "reading"] }
```

The table and every rule here are in `crates/chart-core/src/theme/sizes.rs`. The 45 furnished chart-feeds mounts read it through the drawing module (`rect-view.wasm`). The line, bar and connected scatterplot mounts read it through the static module, and the scatterplot through its own module.

## The rule

Let `s` be the plot's short side. Each size is one role:

`size = min(ceiling, max(s ÷ per, floor), s ÷ 4)`

- The **ceiling** is what a chart of the usual size draws, so a large enough plot is unchanged.
- The **floor** is the least a size is drawn at while the plot has room for it.
- No size is ever more than a quarter of the short side, whatever its floor asks. When that cuts a size below its floor, the chart is drawn with what fits and names the size as `crowded`. A crowded chart is drawn, not refused.

| Role | Sizes | Ceiling | `per` | Floor | At 120×24 | At 8×8 | At 3×3 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| A point that encodes nothing by its size | `point` | 3 | 16 | 1.5 | 1.5 | 1.5 | 0.75, crowded |
| The largest mark sized by a value | `mark`, `symbol` | 12, 16 | 6 | 2 | 4 | 2 | 0.75, crowded |
| A line or an edge | `stroke`, `edge` | 1.75, 2 | 20 | 1 | 1.2 | 1 | 0.75, crowded |
| A ring around the cursor's or the selected mark | `cursor`, `outline`, `selection` | 2, 3, 3 | 12 | 1 | 2 | 1 | 0.75, crowded |

With the built-in look every size equals its ceiling from a short side of 96 pixels.

### A theme's sizes

A theme can draw a size heavier or lighter than the built-in look: `selection.strokeWidth` everywhere, `marks.line.width` and `marks.line.pointRadius` on a line or bar chart, and `marks.point.radius` on a scatterplot. Its value is the ceiling, and its share of the short side is scaled by its ratio to the built-in value, so the theme keeps its proportion to the built-in look and is drawn in full from the same plot. A theme's 32-pixel point is drawn at 32 in a plot 160 pixels tall, where the built-in 3 is drawn in full. In a sparkline 24 pixels tall it is drawn at 6, a quarter of the short side. The floor and the quarter of the short side bound a theme's size as they bound the built-in one. A plot whose sides are not both finite and above zero is refused, as it was before.

The gaps between bars and lanes are not in the table. The solvers already size them from the band.

### Sizes that depend on another

A size that depends on another is computed from the room the other left, in this order:

1. **The margin.** A line, bar or scatter chart drawn without axes keeps a margin as wide as the furthest a mark reaches past the plot, at most a quarter of the short side. At least half of each side is left to draw in.
2. **A ring's outer radius**: half the short side.
3. **Its thickness**: the share the ring's hole leaves, kept at least 2 pixels while the outer radius has room for that, and never more than the outer radius.
4. **Its inner radius**: the outer radius less the thickness. It is never negative and never reaches the outer radius. As the plot shrinks the hole closes and a donut becomes a pie: 24 pixels tall gives radii of 12 and 6, 6 pixels gives 3 and 1, 3 pixels gives 1.5 and 0. `used.innerRatio` is the hole a donut is drawn with, and `crowded` holds `"ring"` when the ring is thinner than 2 pixels.

Where a Canvas draws a sector or a point, a radius at or below zero draws nothing, and an inner radius is never drawn at or beyond its outer one. A floor or an inset larger than the plot cannot draw an inverted ring, a negative arc or a mark outside the plot.

### Sizes that encode data, and sizes the author states

A size that encodes a value keeps its proportions. A bubble chart's largest bubble is the plot's `mark` size, and every other bubble scales with it. A proportional symbol map scales all its symbols by one factor so that the largest is the plot's `symbol` size. No floor is applied to these, so a small value is not drawn larger than its share.

A size stated in the request is the author's. `radius` on a dot or swarm chart, `maxRadius` on a bubble chart and `innerRatio` on a donut are passed to the solver unchanged, and its own validation still refuses an invalid one. Only a size the request leaves to the solver is fitted.

A swarm that has no room for its points and a word cloud that has no room for its words are refused, as they were before: a swarm at 3×3, and a word cloud at 60×12 and below.

## The sparkline mode

`mode: "sparkline"` sets four members. Each one gives way to the same member stated in the request:

| Member | Set to |
| --- | --- |
| `plot` | `{ width: 120, height: 24 }` |
| `axes` | `false` |
| `legend` | `false` |
| `inline` | `true` |

Another mode is refused with a `TypeError`. `{ mode: "sparkline", axes: true }` is a sparkline with axes, and `{ mode: "sparkline", plot: { width: 200, height: 40 } }` is a sparkline 40 pixels tall. A [scatterplot matrix](chart-updates.md#scatterplot-matrix) is a set of linked panels, and it refuses `mode` and `inline` with a `TypeError`.

### `inline`

`inline: true` says the chart sits inside a line of text. It is set without `mode`, too.

- The chart is one image, named by its title and its one-line summary: `role="img"` with that name, and nothing inside it is read out separately.
- It has no tab stop, no visible summary line and no data table.
- It is read-only: no tooltip, cursor, hover or selection, and pointer and keyboard events are not listened for.
- Stating `tooltip` as a function turns reading back on. The chart then has one tab stop, and its tooltip follows the pointer and the keyboard as on any other chart: beside the mark after a resize, and dismissed by Escape.
- The chart is laid out as an inline block centred on the line.
- `semanticScene()`, `state()` and `snapshot()` answer as on any other chart.

A value other than a boolean is refused with a `TypeError`. A mounted chart keeps its inline setting: the static host's `update` refuses a change to it. Mount a new chart instead.

## The handle's `sizes`

Every mount's handle has `sizes`:

| Member | Meaning |
| --- | --- |
| `box` | The plot's width and height. |
| `used` | Every size the chart is drawn with. Each is above zero and at most a quarter of the short side. |
| `crowded` | The sizes the plot was too small to give their floor. |
| `leftOut` | The parts of this mount that the request or its mode left out. |

The mounts name their sizes in their own terms:

| Mounts | `used` | `leftOut` may hold |
| --- | --- | --- |
| The other 38 chart-feeds mounts, tree, chord, sankey, circle pack, orbit and treemap among them | `point`, `mark`, `symbol`, `stroke`, `edge`, `cursor`, `outline`, `selection`, `innerRatio` | `axes`, `legend`, `summary`, `table`, `reading` |
| Histogram, heatmap, waterfall | none: their bins are sized by `scene/rect.rs` | `axes`, `legend`, `summary`, `table`, `reading` |
| Line, bar, connected scatterplot | `point`, `stroke` | `axes`, `legend`, `title`, `table`, `reading` |
| Scatterplot | `point`, `selection` | `axes`, `legend`, `title`, `table`, `reading` |

A chart-feeds mount draws a summary line under its plot, and an inline one leaves it out. The static and scatter hosts draw their title above the plot, and an inline one leaves the title out, since the title is the image's name.

Before its first frame is drawn, a static or scatter host's `sizes` reports a box and sizes of zero.

## Plots for the network charts

Tree, chord, sankey, circle pack, orbit and treemap take `plot`. The network owner still lays each one out in its own 600×400 space, and the mount places that layout in the plot:

- A tree, a sankey and a treemap are stretched to fill the plot along each axis. A treemap's areas stay in proportion.
- A chord, a circle pack and an orbit take the one scale that fits and are centred, so a circle stays a circle.

A node's marker scales with the layout but is not drawn smaller than the plot's `point` size, nor larger than it was. `semanticScene()` reports each reading where it is drawn. Without a `plot` nothing moves, and a sankey keeps the size its layout found.

## Loading

A chart-feeds mount that draws only its marks (`axes: false`, `legend: false`, and no theme, style rules or intent) loads only its own module while its short side is at least 96 pixels, and draws with the usual sizes. Below that it loads the drawing module too, once per page, to fit its sizes. A sparkline is below it. The other mounts always load the module that draws them.

## Line, bar, connected scatterplot and scatterplot

These four take `axes` (`false`, or `{ x, y }` with either left out), `legend` and `title: { text, draw: false }` in their request, as well as `mode` and `inline`. A line chart's points and line, and a scatterplot's points and selection ring, are sized from the table. A theme's sizes follow [the rule for a theme](#a-themes-sizes). A scatterplot's stated `radius` is drawn as specified and is never reported as crowded. An explicit [point size scale](live-scatter.md#sizing-and-coincident-readings) keeps the authored radii and reserves extra space around the plot for the largest circle and its selection ring. In that case `sizes.used.point` gives the configured maximum and the scene rows give the individual radii.

## Outside this contract

- A distance cartogram is not redrawn as a strip, as Semiotic 3's sparkline drew it. It stays round, as a pie and a donut do.
- A network chart is placed in its plot, not laid out again for it.
- A bare chart-feeds Canvas is exactly the plot, so a point centred on its edge is cut in half. That was true at every size before sizes followed the plot.
- The histogram's bars at small sizes come from the formally mapped `scene/rect.rs`, which this contract does not change.
- No mode other than `sparkline`.

## Checks

`scripts/check-chart-sizes.mjs` mounts all 47 charts in Chromium at 240×160, 120×24, 60×12, 24×6, 8×8, 120×3, 3×3 and 1×1. It wraps the page's Canvas and `Path2D` methods and fails on any arc radius that is negative or not finite, any stroke that is not above zero, any sector whose hole reaches its edge, any reading shape off the plot, any refusal other than the two pinned ones, and any `sizes` that disagrees with the table. At the usual size it checks that nothing changed and that a marks-only chart fetched one module. It then mounts each chart as a sparkline and checks the image role and name, the missing tab stop, table and tooltip, an axe audit, the overrides, and, with a `tooltip` function, a hover over a real mark, its placement after a resize and its dismissal. A typed consumer compiled under `--strict` checks the declarations.

`cargo test -p semiotic-chart-core --all-features --lib theme::sizes` checks over short sides from half a pixel to 2,000 that every size is finite, above zero, at most a quarter of the short side, never smaller as the plot grows and equal to its ceiling from where it settles, for the built-in look and for lighter and heavier themes, and that `0 ≤ inner < outer` for every ratio. `cargo test -p semiotic4-static --test frame --test chrome` and `cargo test -p semiotic4-scatter --test chrome` check the sizes each module reports and the parts a request can leave out.
