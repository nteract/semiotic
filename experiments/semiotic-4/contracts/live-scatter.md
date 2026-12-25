# Live scatterplot protocol, version 3

A request creates an empty engine at revision zero, applies commands in array order and exports a single-series linear scatterplot. Each invocation owns its records, source identities, selection, revision and inner plot size. The TypeScript control and the Rust library also support keeping one engine in memory across calls. [Example request](../examples/live-scatter.json) · [JSON Schema](live-scatter.schema.json) · [Native engine](../crates/scatter/src/engine.rs) · [TypeScript control](../packages/control-ts/authored-live.mts)

## Input

On stdin, supply `version: 3`, a positive unsigned 32-bit `capacity`, a `plot` with finite positive `width` and `height` in CSS pixels, and a `commands` array. Optional `idType` chooses `"u32"` (default) or `"string"` for the entire request. Optional `title` is the chart's name, or `{ text, draw }` to name it without drawing the name. Optional `axes` is a boolean, or `{ x, y }` where each axis is a boolean or `{ label, draw, brush }`. The points set an axis's limits, so it takes no `extent`. A `brush` is a reader's control that a mounting host draws: the engine checks it and draws nothing for it. Optional `seriesLabel` names the records in the legend and `legend: false` leaves the legend out. The defaults are “Scatterplot”, “X”, “Y” and “Records”. Each supplied label must contain at least one character other than ASCII space, contain at most 120 Unicode scalar values, and be valid XML text free of C0 and C1 control characters.

Every command has an `op`, an unsigned 32-bit `expectedRevision` and the payload listed below. Unsigned integers use decimal integer literals in JSON. Objects accept only their documented fields. A row has an `id`, optional `x` and `y` coordinates, an optional `symbol`, an optional string `category` and, when a scale is configured, a `size`. A numeric observation time can serve as x. Set `points.colors` to a map from category names to hex colors, with `points.fill` as the fallback. An optional `theme` sets the chart's colors and fonts and lets both members name a theme role. [Themes and style rules](theming.md#scatterplot) An optional `intent` says what the chart is for and which readings matter most. The scatterplot has no setting an aim chooses. Every snapshot carries the same `intent` report, fixed when the session opens: measurements are shown, groups are shown when `points.colors` names a category color, and every other reading is absent. A malformed intent returns `invalidIntent` with the `code` and `path` of the member at fault. [Reader intent](intent.md) `points.radius` is measured in plot pixels and `points.opacity` ranges from zero to one. These settings apply to native SVG and both browser renderers. A configured palette also exposes the category in the data table. Missing values and nulls become null in the retained record. Other coordinate types and numbers outside finite binary64 reject the command. Only rows with both coordinates contribute to either domain. [Coordinate contract](scatter-coordinates.md)

| Operation | Payload | Effect on success |
| --- | --- | --- |
| `append` | `row` | Append one fresh live ID and evict the oldest row if needed. |
| `appendBatch` | `rows` | Append in order and keep the newest capacity-sized suffix. Each ID must be fresh against every row live on entry and every earlier ID in the batch. |
| `replace` | `rows` | Replace the entire window with the bounded suffix of the input. Existing IDs may recur once in the replacement. |
| `update` | `row` | Replace the matching live record in place. Omitted coordinates, category and size become missing. Omitted symbols revert to circles. |
| `remove` | `id` | Remove a live record, preserving the order of the others. |
| `clear` | none | Empty the window and clear selection. |
| `retainSelected` | none | Keep only the selected row, including its source identity and missing values. Without a selection, empty the window. Preserve capacity, selection and viewport. Advance the revision even when the window already matches. |
| `setCapacity` | `capacity` | Set a positive bound and immediately evict any excess oldest rows. |
| `select` | `id` | Select a live record, including an omitted mark. Explicit null clears selection. |
| `resizeViewport` | `plot` | Replace the inner plot dimensions and reproject the retained records. |

A command first passes wire shape and identity admission. An admitted command with a mismatched revision returns `staleRevision`. At the current revision, validation considers rows in input order, checking identity before coordinates and x before y. This includes rows that would immediately fall outside the window. A duplicate yields `duplicateId`, an absent target yields `missingId`, and a bad coordinate yields `invalidCoordinate` with its field. Errors that identify a row carry the authored ID. Zero capacity yields `invalidCapacity`. Invalid dimensions yield `invalidPlot`. Invalid label text identifies the field with `invalidLabel`. Malformed objects or identity types yield `invalidInput`.

Each accepted command advances the revision exactly once, including empty batches, selecting the existing selection and resizing to the current size. Valid operations at revision 4294967295 return `revisionOverflow`. Any command rejection preserves the prior revision, payloads, order, selection, dimensions and authored-ID assignments. If a selected record survives a successful change, selection follows its identity. Removing or evicting it clears selection.

## Sizing and coincident readings

To compare the value of orders over time, set `points.size` and supply an absolute amount as each row's `size`. A refund keeps its sign in the [regional total](v3-react-profile.md#tracing-a-correction). The amount used for a circle is nonnegative.

```json
{
  "version": 3, "capacity": 4, "plot": { "width": 400, "height": 200 },
  "points": { "size": { "label": "Absolute amount (USD)", "domain": [0, 100], "range": [2, 14] } },
  "commands": [
    { "op": "replace", "expectedRevision": 0, "rows": [
      { "id": 1, "x": 1, "y": 3, "size": 25 },
      { "id": 2, "x": 1, "y": 3, "size": 0 },
      { "id": 3, "x": 3, "y": 4, "size": null }
    ] },
    { "op": "update", "expectedRevision": 1, "row": { "id": 3, "x": 3, "y": 4, "size": 100 } }
  ]
}
```

* Supply a printable `label`, a nondecreasing finite nonnegative `domain` and two increasing radii in CSS pixels from 0.5 through 32. The scale stays fixed when the window, data or viewport changes. Use either `points.size` or `points.radius`. An invalid scale returns `invalidPointStyle` or, for a malformed shape, `invalidInput`.
* The default `scale: "area"` interpolates between the two circle areas. For a fraction *t* through the domain and radii *a* and *b*, the radius is √(a² + t(b² − a²)). A zero at the low end gets the visible minimum. Use `scale: "radius"` for linear radius interpolation. Equal domain endpoints admit only that value and give it the midpoint in the chosen scale.
* Wire admission checks each supplied size against the scale before engine revision and coordinate checks, including rows outside the retained suffix. A nonnumeric or out-of-domain size returns `invalidSize` with the source ID and field. The whole command fails. A row with a size field and no scale fails with `invalidInput`.
* A missing or null size keeps the row and its original coordinates in the table. Complete x/y pairs still contribute to both domains. The point stays out of paint, hit testing and navigation. Its omission includes `"size"` and the presentation reports `missingSize`. The correction above draws the third observation at radius 14.
* A sized scene exposes `presentation.size` and the row's `size`, `radius` and `coincident`. That count is the number of **other drawn rows** with exactly the same numeric x and y. The first two rows each report one. An omitted row has a null count. Pixel collisions alone never count. `coincidentPoints` flags a scene with at least one shared pair. Reading order keeps every drawn ID and the topmost painted shape under the pointer wins a hit.
* A semantic page keeps x and y in `cells` and adds `size`, `sizeLabel` and `coincident` to `details`. Each drawn SVG circle has `data-size` and `data-coincident`. Sized sessions publish a complete frame after each commit because a push or eviction may change an older row's count. The original TypeScript comparison engine and compiled v1 snapshots cover the coordinate-only profile.

## Identity

A numeric ID is its own engine handle. A string ID is a nonempty XML 1.0 string of at most 256 UTF-8 bytes. Strings preserve spelling, case and whitespace. The engine assigns successive handles starting at zero in first accepted encounter order, including input rows immediately evicted by the same command. It holds a name only while its record is in the window. Eviction, removal, clear, `retainSelected` and replacement forget the names of the records they take out, so the names an owner holds are bounded by its window and not by how long it runs. A name that returns is a new record and takes the next handle. A handle is never given to a second name. A rejected operation reserves no names or handles. After 4,294,967,296 assignments a new name is rejected with `identityLimit`. Existing assignments remain usable.

## Output

| Mode | Successful stdout |
| --- | --- |
| `scene` | One JSON snapshot after the final accepted command. |
| `svg` | Standalone native SVG of that same revision. |
| `trace` | JSON with `version: 2`, an `initial` snapshot, and a `steps` array containing a `result` and full `snapshot` after each command. |

A successful receipt has the form `{"revision":1}`. In trace mode, a command rejection appears in the corresponding receipt and the next command runs against the previous committed state. In scene and SVG modes, the first rejection returns a nonzero exit status, empty stdout and its JSON diagnostic on stderr. Invalid top-level input or an exceeded transport limit aborts the entire request in every mode.

A snapshot includes `sourceRevision` and `sceneRevision`, which coincide for synchronous native preparation. It carries the inner `plot`, `capacity`, selected handle or null, ordered `rows`, `sourceMap` pairs of live handle and authored ID, inferred `xDomain` and `yDomain`, `marks` as [handle, xPixel, yPixel], and `omissions` as [handle, missingFields]. Geometry is relative to the inner plot origin. [Domain and projection rules](scatter-coordinates.md)

The `presentation` object gives the outer viewport, inner `plotRect`, mark clipping, axes with tick values, text and plot-relative positions, chart title, single-series legend and paint order. `markClip` names the rectangle the clip is measured from, and `markBleed` is how far the clip extends beyond it on every side: the largest configured radius plus half the selection stroke. A point on a domain extreme is therefore drawn and hit whole, and a point beyond the domain is still cut off. The middle tick of an axis is labelled with the decimal its two endpoints imply, such as 0.1 between -1.3 and 1.5, and stays at the exact centre of the axis. Its accessibility navigation lists drawn handles in retained order. Its table lists columns and row handles for every live record, including incomplete ones. Join those handles to `rows` for values and `sourceMap` for original IDs. Evidence counts retained, drawn and omitted records. Diagnostics include `emptyScene` when there are no marks and `missingCoordinates` when at least one row lacks an x or y coordinate.

The SVG uses the same axes, tick labels, legend and clipped points. Its mark layer is a nested `<svg>` that keeps plot coordinates: `x`, `y` and the origin of its `viewBox` are `-markBleed`, and its width and height are the plot's plus twice the bleed. Each drawn circle carries its normalized `data-record-id`, authored `data-source-id` and selection styling when applicable. The SVG provides a title, description and revision. The semantic JSON supplies the complete table projection and navigation order to a host. The experimental browser host uses these outputs for SVG pointer selection, keyboard navigation and an HTML data table. [Browser host](browser-host.md)

## Resource limits and verification

The CLI admits 4 MiB of UTF-8 input, at most 4,096 commands and at most 50,000 offered rows across append, update, appendBatch and replace payloads. Numeric handles need no dictionary. The string dictionary holds the names of the records in the window and assigns at most 4,294,967,296 handles per owner. The serialized result is limited to 16 MiB plus a trailing newline. The transport errors are `inputTooLarge`, `tooManyCommands`, `tooManyRows` and `outputTooLarge`. A trace materializes a full snapshot for each step and can reach the output limit before the other limits.

The authoring schema checks the request shape. The runtime additionally checks numeric token spelling and conversion, byte budgets, revision history, identities and bounds. Hand-authored traces specify receipts and full scene states. The process-level check replays those commands in the real Rust CLI and the independent TypeScript owner. A separate checker parses native SVG as XML. Lean's current guarantees cover the M1 retention operations. The M2 command extensions, layout and exporters have executable conformance coverage. [Fixture corpus](../fixtures/live-scatter-v1.json) · [Cross-engine check](../scripts/check-live-native.mts) · [Chart artifact check](../scripts/check-chart.mts) · [Proof coverage](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/guarantees.md)

The M2 decoder audit found that Serde also accepted positional arrays for named objects. Both protocols now require a JSON object wherever they read a header, request, plot or row. The live protocol applies the same rule to its title and axes, command envelopes and every row in a batch. Regression checks exercise both final output modes and revision-preserving rejection in trace mode. [Snapshot wire checks](../scripts/check-native-scatter.mts) · [Live wire checks](../scripts/check-live-native.mts)

## Symbols and fits

Use a symbol to distinguish a refund from a sale even if both share a color.
Set `row.symbol` to `circle` (the default), `triangle`, `diamond`, `star`,
`square`, `chevron`, `cross` or `wye`. The radius sets the half-size of
the symbol's bounding square. Shapes differ in filled area. Compare amounts
within one shape when area is the quantity of interest.

```js
import { mountScatterplot } from "@semiotic-experiment/scatter-host"
import { scatterAnnotations } from "@semiotic-experiment/static-host/scatter-annotations"

const annotations = await scatterAnnotations({
  regression: { method: "linear", color: "#694597", label: "Sales trend" }
})
const orders = await mountScatterplot(element, {
  data: transactions, idField: "id", xField: "day", yField: "items",
  symbolBy: "kind", symbolMap: { sale: "circle", refund: "diamond" }
}, { annotations })
```

The mount assigns unmapped categories the listed symbols in first-seen order,
cycling after eight. Supply a map to keep choices stable across separate charts
and filtered snapshots. Use `customMark: row => row.refund ? { custom: [[-1,-1],[1,0],[-1,1]] } : "circle"`
in place of `symbolBy` for a custom shape. A polygon has 3 to 32 vertices
with both coordinates between −1 and 1. The origin is the reading and positive
y points down. Leave off the closing vertex. Edges cannot cross, touch
nonadjacent edges or have collinear consecutive segments. A rejected batch
leaves the chart intact. The callback runs on the host for initial data, pushes
and replacements. For native requests, workers and raw update commands, supply
the resolved symbol per row.

The scene carries the normalized vertices. SVG, Canvas and pointer picking use
the same outline. A transparent corner can expose an earlier record. Semantic
navigation uses the center and radius. With polygon marks present a change
requests a complete frame. A circle-only stream can still use append patches.

`scatterAnnotations({ regression: true })` fits a linear trend.
Use `"polynomial"` or `"loess"` to change the method. An object can set
`order`, `bandwidth`, `color`, `strokeWidth`, `strokeDasharray` or `label`.
Combine the fit with other notes in the `annotations` array. Fits use only
drawn observations and refresh after corrections. A missing size excludes
the row from a fit even when both coordinates are present.
