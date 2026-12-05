# Beside tooltip placement

A mark tooltip must show the inspected source record, stay anchored to the displayed mark across resize, and leave its anchor visible whenever the available space permits. Scatter SVG and Canvas, static line/bar, snapshot, and retained rectangle charts use the same tooltip, `createTooltip` in `packages/host-core/src/tooltip.ts`, and the same placement function in `packages/host-core/src/beside.ts`. [Shared host behaviour](host-core.md)

The host measures the visible mark and tooltip after filling its text. The shared function converts viewport coordinates into the plot’s local CSS pixels, including borders and independent horizontal and vertical scaling. It considers right, left, above and below positions. Each candidate is clamped inside the plot. The chosen position minimizes intersection area with the anchor’s bounding rectangle, followed by distance moved by clamping. Right, left, above and below break ties in that order. Oversized tips start at zero on an axis whose available space they exceed. A chart can supply anchor fractions for tall bars.

Pointer hover and keyboard focus share the mark’s accessible description. The shared tooltip closes on Escape wherever focus is. Each host clears it on teardown, on a lost mark and when the pointer leaves. Canvas tests animated positions during playback. The shared function makes no assumption about whether the mark is an SVG element or a projected screen rectangle.

A histogram, heatmap or waterfall takes its rectangles and their labels from the Rust view module. The host shows a rectangle's label in the shared tooltip, and a theme on one of these charts sets the tooltip's colors, as on a line or bar chart. [Rectangle presentation](chart-updates.md#rectangle-presentation)

Run the packed `check-canvas-host.mjs`, `check-static-host.mjs`, `check-snapshot-player.mjs` and `check-mounted-counts.mjs` browser checks for hover content, placement at actual painted geometry, dismissal, and resize behavior. The objective concerns a single anchor and the four available placements. Neighboring labels, arbitrary rotations of the host and multiple concurrent tooltips are outside this contract.
