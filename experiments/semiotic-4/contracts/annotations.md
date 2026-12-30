# Annotations and placement

Use [motion annotations](motion-annotations.md) to turn a pointing arrow into a timed glyph and protect the surrounding marks.

A shape can carry data in one view and explain another. [Project a change arrow, promote it and annotate it with a line](visual-literacy.md).

A chart annotation identifies a subject and may add text, a leader, or both. Give a note its own `id` and use `pointId` to attach it to a particular observation. The chart reprojects the subject and remeasures the available space after a push. When a window evicts the observation, an ordinary point-ID note disappears with it.

```js
import { mountChart } from "@semiotic-experiment/static-host"

const chart = mountChart(element, {
  version: 4, chart: "line", plot: { width: 560, height: 240 }, capacity: 100,
  data: [
    { id: "upstream", x: 0, y: 100 },
    { id: "valve-50", x: 50, y: 50 },
    { id: "outlet", x: 100, y: 0 }
  ],
  annotations: [{
    id: "inspection", type: "callout-circle", pointId: "valve-50",
    label: "Valve inspected", priority: "high"
  }]
})
await chart.ready
await chart.push({ id: "new-reading", x: 54, y: 58 })
```

The same handle accepts initial data, later pushes, or both. `version: 4` identifies the experiment’s line/bar **wire format**. The chart and its annotation layer run in Semiotic 4.

## What moves and why

The label has eight candidate positions around its anchor. The solver places higher-priority notes first and breaks priority ties by ID. For each note it minimizes the following quantities in order.

1. Area of the label outside the plot.
2. Area covering previously placed label boxes.
3. Area covering data obstacles beyond the author’s allowance.
4. A change from the previously selected side.
5. Departure from the preferred side, with a deterministic order for ties.

The geometry is measured in integer CSS pixels. A fixed annotation keeps its exact alignment and pixel offsets. Automatic notes account for its box alongside earlier labels. `dx` and `dy` express a preferred direction. `priority` accepts a finite number or `"high"`, `"normal"`, or `"low"`. Set `allowedDataOverlap` to the number of square CSS pixels of data the label may cover before overlap counts against it. The default is zero. The allowance applies only to data. Plot edges and earlier labels keep their existing priority. A point on the upper right of a chart can move its label lower when data arrives. An equally legible alternative leaves the note on its current side. A crowded chart can have positive overlap on all eight sides.

Lean proves this choice is optimal among **all eight-position assignments for the priority-ordered objective**, for an arbitrary number of labels in the mathematical model. There is a cost to giving an earlier note its best side. In a verified two-note example, doing so leaves 12 square pixels of overlap. A different objective can place both notes with zero overlap by asking the first note to give up its preferred side. Leader crossings, exact glyph silhouettes, motion between committed frames and readers’ comprehension require separate evidence. [Proof, objective and counterexample](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/annotations/README.md)

A clear previous side, or a clear first preference for a new label, takes one candidate evaluation. The Rust solver prunes disjoint obstacle groups and sums enclosed groups by their stored area. Worst-case inputs can still require checking all eight positions and many obstacles. The SVG host measures text in the browser and sends padded boxes. Line charts protect the area of points **and connecting strokes**, including disconnected line runs. Native audits expose the five costs for every candidate and counts of work performed. [Placement implementation](../crates/static/src/annotation_placement.rs) · [Independent collision tests](../crates/static/tests/annotation_placement.rs)

## Using v3 annotation types

The names below are implemented through one subject resolver and one placement layer. Choose the form for the data being annotated. The v3 spelling `band` denotes a y range. A note can also consist entirely of its subject, for example an unlabeled threshold.

| Author intent | Supported forms and inputs |
| --- | --- |
| Name a reading | `label`, `text`, `callout`, `callout-circle`, `callout-rect`. Use `pointId`, coordinates, or an anchor mode. A callout accepts a title and label. |
| Put context on the whole plot | `frame-text` accepts the nine v3 plot positions and a text or label value. It pins to the named position by default. Set `placement: "auto"` to let it compete for space. |
| Show a limit, range or category | `x-threshold`, `y-threshold`, `x-band`, `band`, `category-highlight`. Use `value` for a threshold, `x0/x1` or `y0/y1` for a range, and `category` for a bar category. Use `layer: "under"` to draw a band below the marks. |
| Point out a group | `highlight` selects by point ID, field/value or an in-process predicate. `enclose` and `rect-enclose` take a `coordinates` array of positions or point IDs. `bracket` accepts a width or height and square or curly geometry. |
| Describe a fitted result | `trend` fits linear, polynomial or LOESS trends. A line `forecast` uses the v3 fit and interval model, with 1–256 future steps and a reserved x-axis horizon. `anomaly-band` uses the retained observations’ mean and population standard deviation. `envelope` joins finite per-row `lowerBounds` and `upperBounds` in x order. Line bounds contribute to the y domain. Use `axes.y.extent` to reserve room for an extrapolated prediction. |
| Add a control | `widget` accepts a string or a local `content(document)` factory returning a DOM element, with a declared width, height and accessible label. Application code owns the widget. |
| Compare two observations | `difference` takes `from` and `to` source IDs, connects those readings and derives a signed change. Supply a label to override the default Δ text. Either observation leaving the window removes the comparison. |

`mountChart` and `mountLine` copy the request when you submit it, including updates queued while a chart loads. A widget's `content` factory and a highlight's `filter` predicate stay in the browser by reference. Keep these callbacks out of serialized requests.

A trend is a fitted relationship. Give it a different stroke from the observed path. The shared `trend` annotation uses the v3 defaults of a two-unit stroke, a `"6,3"` dash pattern and `#6366f1`. Set `strokeDasharray: "none"` for a solid stroke. A fit with no horizontal span is omitted. On bars, x follows category position, so use a fit only where that order carries meaning.

```js
import { scatterAnnotations } from "@semiotic-experiment/static-host/scatter-annotations"
import { mountScatterplot } from "@semiotic-experiment/scatter-host"

const notes = [
  { type: "trend", method: "linear", layer: "under", strokeWidth: 2.5,
    strokeDasharray: "5,4", color: "#70409a", label: "Linear fit" }
]
const chart = await mountScatterplot(element, {
  data: [{ id: "A", x: 1, y: 3 }, { id: "B", x: 2, y: 8 }, { id: "C", x: 4, y: 9 }]
}, { annotations: await scatterAnnotations(notes) })
```

Bar annotations follow the data roles through a change of orientation. On a horizontal bar chart a `y-threshold` marks a value with a vertical line. A `band` covers a value interval, and `category-highlight` spans one horizontal row. A `pointId` targets the signed end of the bar even if its rank changes.

The line, connected scatterplot and bar hosts accept the same notes directly in the request's `annotations` field. On an ordered path with `direction: true`, the browser checks the direction marker against the fitted stroke. When the two coincide, the fit remains and the direction marker is withheld.

Notes accept separate `title` and `label`, wrapped or unwrapped text, color, description and optional leader. Use `disable: ["connector"]` to suppress a leader, or `connector: {type: "curve", end: "arrow"}` to specify one. A subject-only annotation still has an accessible name. Ordinary notes allow pointer events to reach the underlying chart marks.

`anchor: "latest"` follows the most recent retained row, even when sorting moves it to a different rank. On a sorted line, a late arrival can own this note while the direction cue still describes the final displayed segment. `"semantic"` resolves a stable source ID, including `provenance.stableId`. `"sticky"` can keep the last resolved plot position after eviction. A retracted note and a note superseded by an active revision are filtered using the shared v3 status rule. Author, source, basis and editorial status may be included in the accessible description. [Common input and projection types](../packages/static-host/src/annotation-spec.ts)

## Portable annotations in SVG exports

Use this subset when the first server response, a saved SVG and the mounted chart must point to the same observation. This example attaches the lead to the region that earned it, even if a sort moves the bar.

```json
{
  "version": 4, "chart": "bar", "orientation": "horizontal", "sort": "value-desc",
  "plot": { "width": 360, "height": 180 },
  "rows": [
    { "id": "South", "category": "South", "value": 147 },
    { "id": "North", "category": "North", "value": 155 }
  ],
  "annotations": [{
    "type": "label", "id": "lead", "label": "Lead $8", "pointId": "North",
    "placement": "fixed", "noWrap": true, "dx": -86, "dy": -12
  }]
}
```

Pass this request to `semiotic4-static frame`, `semiotic4-static svg` or the function returned by `await loadStaticRenderer()`. An ID refers to a displayed line point or the signed endpoint of a bar. A coordinate label uses either numeric `x` and `y` on a line or `category` and numeric `value` on a bar. Choose one anchor per label. A gap, evicted record, absent category or missing ID produces no note. Zero is a reading. The mounted chart and SVG export both check the projected anchor before applying offsets. An anchor on the plot edge is valid. If it projects outside the plot, the label is omitted even when its offset would move the text inside.

Choose one of five single-line subjects. A `label` connects the box to the anchor. A `text` note has no leader. A `callout` or `callout-circle` draws a ring with a default radius of 12 pixels. The arrow stops at that ring. A `callout-rect` starts its rectangle at the anchor and defaults to 12 pixels for both width and height. Set `noWrap: true` and supply a unique ID and a printable label. A plot edge can clip part of the subject.

For automatic placement omit `placement` or set it to `"auto"`. For example, replace the label above with the following note.

```json
{
  "type": "callout-circle", "id": "lead", "pointId": "North", "label": "Lead $8",
  "radius": 7, "priority": "high", "noWrap": true, "dx": -1, "dy": 1
}
```

The signs of the offsets suggest a side, southwest in this case. The placement solver scores eight positions with the fixed boxes reserved and the bar or line marks as obstacles. Set `priority` to `"high"`, `"normal"`, `"low"` or a finite number. The optional `allowedDataOverlap` is a nonnegative safe integer in square pixels. Placement is a best effort when no position fits. A browser measures real text, can remember a previous placement and may choose another side. The stable comparison is which reading a note names.

With `placement: "fixed"` the upper left of the box is offset from the anchor by `dx` and `dy` in pixels, each zero by default. Choose offsets that leave room inside the plot, especially near an edge. The export uses the intrinsic size and a conservative text width. A mounted chart measures the font and keeps the offsets in CSS pixels as the chart resizes. Fixed labels can overlap or clip. Use the mounted annotation API for wrapped text, custom styles, widgets, motion and other annotation types.

The [linked dashboard](../../../docs/src/v4/RegionalComparison.jsx) saves the currently displayed totals. A correction or filter recalculates the winner and wording before publishing the new chart. Pins, temporary highlights and tooltips stay in the interactive view.

## Frame and renderer coverage

- **Line and bar** accept annotations on the mounted chart request. Their source SVG, keyboard targets and accessible data table stay usable after placement and resizing.
- **Scatter** accepts an optional annotation factory for SVG or Canvas and main-thread or worker delivery. Import `scatterAnnotations` from `@semiotic-experiment/static-host/scatter-annotations` and pass `{ annotations: await scatterAnnotations(specs) }` in the mount options. [Scatter adapter](../packages/static-host/src/scatter-annotations.ts)
- **Every chart-feeds mount** accepts an optional answer layer. Import `readingAnnotations` from `@semiotic-experiment/static-host/reading-annotations` and pass `{ annotations: await readingAnnotations() }` in the mount options. The handle's `setAnswerAnnotations(notes, expectedRevision)` then places up to two callouts beside the readings they name, and `annotationScene()` reports where each went. Notes authored on the request itself remain a line, bar and scatter feature. [Reading adapter](../packages/static-host/src/reading-annotations.ts) · [Painted answers](chart-furniture.md#handle-members)
- **Network and physics** supply retained node, edge and body scenes through `networkAnnotationFrame` and `physicsAnnotationFrame`. Pass successive projections to the mounted layer’s `update` method. [Network and physics annotations](annotation-frames.md)
- **Other SVG renderers** can call `mountAnnotationLayer(plot, {width, height, annotations, obstacles})` with projected anchors and plot-local obstacle rectangles. Native line and bar SVGs support the fixed labels above. Sealed scatter snapshot playback omits the mounted overlay. Geographic projection, arbitrary React SVG rules, the editorial workflow, audience-specific density policies, arbitrary accessor fields and the full v3 styling vocabulary remain v3 features.

## Research behind these choices

Kittivorawong and colleagues show how marking occupied area enables fast collision checks against arbitrary chart geometry. The line host applies that insight by covering stroke and point ink with a bounded grid and merging occupied runs. Rust scores the supplied rectangles. [Fast and Flexible Overlap Detection for Chart Labeling with Occupancy Bitmap](https://www.domoritz.de/papers/2020-OccupancyBitmap-VIS.pdf)

Been, Daiches and Yap describe abrupt changes in label position or visibility during interaction as a consistency problem. Our streaming objective gives an incumbent position precedence on a geometric tie, while allowing it to move when new observations obscure it. Their work studied map navigation. [Dynamic Map Labeling](https://cs.nyu.edu/~visual/home/pub/infovis06.pdf)

Rahman and colleagues distinguish the analytical task, the annotation’s visual form and the origin of its data in a study of 1,888 annotated charts. Their comparison examples informed the two-reading `difference` annotation. It records both source IDs and the signed change so the comparison survives a stream update. The paper supplies a design rationale; the implementation checks the arithmetic and anchoring. [A Qualitative Analysis of Common Practices in Annotations](https://arxiv.org/abs/2306.06043)

## Run the streaming example

From `experiments/semiotic-4`, run `npm --prefix packages/static-host run build` and `node scripts/pack-annotations.mjs`. Open `target/annotations/index.html` in a browser. Choose **Push distant readings**, then **Push readings through the label**. The outline shows the note’s former box, and the page counts the new reading centers inside the former and current boxes. Select the 600-square-pixel allowance to repeat the sweep and compare the decision. The HTML file includes the Rust WASM and works offline.
