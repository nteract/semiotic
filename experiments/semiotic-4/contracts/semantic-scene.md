# Semantic scenes, navigation and render evidence

A chart can tell an author which retained observations became marks, which values were missing, where each mark was placed and what a keyboard traversal will visit. Scatter, line and bar renderers project these facts from the same native scene used for rendering. The semantic frame vocabulary describes what readers can infer from a visualization. A semantic scene describes a particular rendered dataset and viewport. [Frame vocabulary](semantic-frames.md)

| Runtime | Entry point | Source identity |
| --- | --- | --- |
| Native static compiler and static WASM | `semiotic4-static semantics [offset limit]`, `evidence`, `loadStaticEvidenceRenderer()` | Standalone line/bar requests have a null revision. Mounted line/bar owners count successful commits from zero. |
| Live browser charts | `chart.semanticScene(offset?, limit?)` | Scatter preserves numeric or string authored IDs. Line/bar preserve retained string IDs. Worker calls return a promise. Using `await` works on every host. |
| Native scatter and scatter WASM | `semiotic4-scatter semantics [offset limit]`, `evidence`, `scatter_semantics(offset, limit)` | The query uses the committed scatter revision, including retention and replacements. |
| Compiled scatter snapshot | Compile with `"spatialNavigation": true`, then call `session.semanticScene(offset?, limit?)` | Each sealed viewport includes two permutations of plotted mark indices. Playback expands the requested rows without loading WASM. Existing snapshots support their declared reading-order keyboard and table capabilities. |

React, Vue and Angular delegate through their chart handles to the same browser implementation. Other owners expose the same paged reading interface. Mounted histogram and heatmap owners report occupied bins and account separately for raw observations. Waterfall reports retained steps, including omissions. The pages for these three charts are written by the Rust view module from the rectangles it presents, so a page and the drawing cannot disagree. The evidence adds `basis` (`aggregate` for bins, `render` for waterfall steps), `scope` (`occupied bins`, `occupied bin groups` or `retained changes`) and, for bins, `observations` with the `retained`, `counted` and `omitted` totals. The host adds `evidence.presentation`, which states the revision on screen. The native `semiotic4-static rect semantics [offset limit]` prints the same page. [Rectangle presentation](chart-updates.md#rectangle-presentation) Network and physics owners report coordinates of committed layout anchors when their solver produces geometry. Network owners can also return incident selected-layout links. Inspect the evidence basis and scope before interpreting any value. Custom layers need their own row-to-mark adapters. [Chart answers and citations](chart-communication.md) Use the separate `annotationScene()` reading on mounted static and scatter owners for placed browser overlays, their text, origin and presentation revision. The native `annotationCount` covers the returned native SVG.

## Read a page

```ts
const page = await chart.semanticScene(0, 100)
const { drawnRowCount, omittedRowCount } = page.evidence
const row = page.table.rows[0]
if (row?.shape) console.log(row.id, row.shape, row.navigation)
```

Each result includes a complete chart-level evidence record and a bounded page of retained observations. The default page size is 100. The largest accepted page contains 512 rows. Each row carries its zero-based absolute source index, typed ID, two displayed coordinate cells, missing field names and its plot-local point or rectangle. Live scatter preserves the optional source category as `details.category`. Aggregated line rows carry `details.window` with its start, end, contributing observation count and partial flag. In these charts the evidence source count describes retained windows. Sum their observation counts only when the authored windows do not overlap. Add the evidence plot origin to obtain viewport coordinates. The plot rectangle defines clipping. Geometry describes the committed mark body before transient animation, selection strokes or host overlays. A zero bar includes its visible one-pixel baseline. Counts describe emitted SVG data marks. A line with three connected observations has three points and one connecting path.

The two statistics entries report finite numeric cell counts, minima and maxima for this page, including a present coordinate from a row missing the other coordinate. A categorical column has count zero and null extrema. The evidence domains come from the native chart scales. The DOM table uses native table, caption and header elements and pages after 100 rows. Scatter and snapshot tables also preserve authored category columns when their chart schema supplies them. The static fallback returned for server rendering retains its complete table.

```ts
import { observeSemanticPages } from "@semiotic-experiment/scatter-host"

for await (const page of observeSemanticPages(chart, { pageSize: 64, signal })) {
  await audit.write(page)
}
```

The iterator follows `nextOffset` and rejects if a commit or snapshot replacement changes the source before the next page. An audit that requires atomic publication should stage pages until the iterator finishes. On restart, open a fresh iterator. Scatter and static browser owners read current committed data even if presentation is paused. Snapshot playback also checks the mounted generation across viewport changes. Live producers rebuild the native axis orders for each explicit query, including successive pages of a long audit. Each query costs O(n log n) for n plotted marks and serializes only the requested rows and outgoing links. Normal initial paint and append update the bounded DOM table without requesting those sorts. A table page change, the line/bar summary button, spatial keyboard navigation or an author’s query requests observations on demand. The snapshot stores axis permutations once per selected viewport. Optional spatial navigation costs up to two additional integers per plotted point per viewport.

## Keyboard and accessibility

The graph excludes omitted rows and preserves them in the accessible data table. Previous and next follow retained source order. Left/right and up/down follow the order of mark centers along the corresponding screen axis. Equal coordinates use source order to break ties. Absolute neighbor indices can point outside the current page. Home and End address the first and last plotted rows. Ordinary arrows use reading order. Holding Shift with an arrow traverses the corresponding plot axis. Keyboard selection uses the committed graph only when it matches the presented revision.

The shared host implements directional keyboard access and places table headings, IDs and values in programmatic relationships. Plot groups carry accessible names. The hosts expose changes through existing status regions and the paged-table controls. The assembled application still needs assessment of its own controls, text alternatives, focus, content and assistive technology behavior. These contracts provide implementation and test evidence for that assessment. [WCAG 2.2 Keyboard](https://www.w3.org/WAI/WCAG22/Understanding/keyboard.html) · [Info and Relationships](https://www.w3.org/WAI/WCAG22/Understanding/info-and-relationships.html) · [Name, Role, Value](https://www.w3.org/WAI/WCAG22/Understanding/name-role-value.html) · [Status Messages](https://www.w3.org/WAI/WCAG22/Understanding/status-messages.html)

The European Accessibility Act sets accessibility requirements for products and services within its scope. The applicable obligations and conformance assessment depend on the product or service that embeds a chart. [Directive (EU) 2019/882](https://eur-lex.europa.eu/legal-content/EN/ALL/?uri=CELEX%3A32019L0882)

The native line and bar writers label each focusable mark as a graphics symbol with an image-role fallback. A Canvas mount associates its plot cursor with the tooltip for the current source ID. On an explicit SVG line or bar mount the focused mark owns the tooltip. The Fast Lane audits the three mounted chart producers in Chromium. [W3C Graphics ARIA roles](https://www.w3.org/TR/graphics-aria-1.0/#graphics-symbol)

## Assurance boundary

The math lab checks the normalized scatter observation partition, coordinate availability of domains, streaming observation laws and in-memory point-layer projection under its documented extraction assumptions. The proof refers to the source kernels and extraction targets named in the lab audit. This semantic wire format, directional graph, line/bar adapters, snapshot expansion, DOM interactions and assistive-technology behavior have separate runtime verification. Packed consumers exercise Rust/WASM parity, geometry, omitted rows, cross-page navigation, query rejection after a push, snapshot parity and keyboard traversal in real browsers. [Pinned scatter observation audit](https://github.com/nteract/semiotic-math-lab/blob/feebd920bf932e9d545bde8c1bf0abe8df295add/experiments/semiotic-4/verification/observations/README.md) · [Rust checks](../crates/static/tests/semantic_scene.rs) · [Static host checks](../scripts/check-static-host.mjs) · [Snapshot playback checks](../scripts/check-snapshot-player.mjs)
