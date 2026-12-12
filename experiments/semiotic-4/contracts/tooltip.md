# Beside tooltip placement

A mark tooltip must show the inspected source record, stay anchored to the displayed mark across resize, and leave its anchor visible whenever the available space permits. Scatter SVG and Canvas, static line/bar, snapshot, and retained rectangle charts use the same tooltip, `createTooltip` in `packages/host-core/src/tooltip.ts`, and the same placement function in `packages/host-core/src/beside.ts`. [Shared host behaviour](host-core.md)

The host measures the visible mark and tooltip after filling its text. The shared function converts viewport coordinates into the plot’s local CSS pixels, including borders and independent horizontal and vertical scaling. It considers right, left, above and below positions. If all four positions overlap the mark at the natural text width, the host tries wrapping the reading beside the mark. If that column is too narrow, it finds the narrowest wider column that fits the full text and leaves room beside the anchor. For a wrapped reading it considers only placements that leave clearance around the anchor. If no wrapped placement qualifies, it uses the natural width. Each candidate is clamped inside the plot. The chosen position minimizes intersection area with the anchor’s bounding rectangle, followed by distance moved by clamping. For a horizontal or vertical line whose reported box has zero area, the host minimizes the covered length. For a point it checks whether the tip contains the point. Right, left, above and below break ties in that order. Oversized tips start at zero on an axis whose available space they exceed. A chart can supply anchor fractions for tall bars.

Pointer hover and keyboard focus share the mark’s accessible description. The shared tooltip closes on Escape wherever focus is. Each host clears it on teardown, on a lost mark and when the pointer leaves a pointer-inspected mark. A keyboard reading stays with its focused source across pointer boundary events caused by layout changes. Canvas tests animated positions during playback. The shared function makes no assumption about whether the mark is an SVG element or a projected screen rectangle.

Every mount takes a `tooltip` option. `false` shows no tooltip and leaves the keyboard cursor and the spoken reading in place. A function receives the reading as `{ id, cells, columns, text }` and what it returns is shown as text, never as markup. On the Canvas mounts that draw their own axes, the tooltip is kept inside the plot and its furniture together, so a reading beside the plot's edge may sit over an axis. [Mount options](chart-furniture.md#mount-options)

## A run of hovers

A visible tooltip has `data-semiotic-hover-run="first"` on the source mark that starts a run of pointer or keyboard readings. Moving to another source ID changes the attribute to `continuing`, even when the two marks have identical tooltip text. A redraw that changes the value under the same ID keeps the current attribute. Hiding the tooltip removes the attribute. Moving onto a mark within 300 milliseconds continues the previous run, so crossing a gap between bars can keep a single entrance animation.

```css
@media (prefers-reduced-motion: no-preference) {
  @keyframes tooltip-in { from { opacity: 0 } to { opacity: 1 } }
  [role="tooltip"][data-semiotic-hover-run="first"] { animation: tooltip-in 120ms ease-out; }
}
```

For a custom pointer crosshair or detail panel, read `hoverRun` from `state()` or a state subscription. It follows `hovered.id` and is null when no mark is hovered. A keyboard-focused mark can still have a visible tooltip in that state. [Chart state](chart-furniture.md#handle-members) · [Source](../packages/host-core/src/hover-run.ts)

An inline chart, which a sparkline is, shows no tooltip. With a `tooltip` function it is readable again: it takes one tab stop, and its tooltip is placed, kept beside the mark after a resize and dismissed as on any other chart. [Inline](chart-sizes.md#inline)

A histogram, heatmap or waterfall takes its rectangles and their labels from the Rust view module. The host shows a rectangle's label in the shared tooltip, and a theme on one of these charts sets the tooltip's colors, as on a line or bar chart. [Rectangle presentation](chart-updates.md#rectangle-presentation)

Run the packed `check-canvas-host.mjs`, `check-static-host.mjs`, `check-snapshot-player.mjs`, `check-mounted-counts.mjs`, `check-solver-mounts.mjs`, `check-chart-furniture.mjs` and `check-chart-sizes.mjs` browser checks for hover content, placement at actual painted geometry, dismissal, and resize behavior. The objective concerns a single anchor and the four available placements. Neighboring labels, arbitrary rotations of the host and multiple concurrent tooltips are outside this contract.
