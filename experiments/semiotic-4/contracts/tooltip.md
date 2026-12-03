# Beside tooltip placement

A mark tooltip must show the inspected source record, stay anchored to the displayed mark across resize, and leave its anchor visible whenever the available space permits. Scatter SVG and Canvas, static line/bar, snapshot, and retained rectangle charts use the same placement function in `packages/browser/src/beside.ts`.

The host measures the visible mark and tooltip after filling its text. The shared function converts viewport coordinates into the plot’s local CSS pixels, including borders and independent horizontal and vertical scaling. It considers right, left, above and below positions. Each candidate is clamped inside the plot. The chosen position minimizes intersection area with the anchor’s bounding rectangle, followed by distance moved by clamping. Right, left, above and below break ties in that order. Oversized tips start at zero on an axis whose available space they exceed. A chart can supply anchor fractions for tall bars.

Pointer hover and keyboard focus share the mark’s accessible description. Each host preserves its own inspection lifecycle, including clearing on Escape, teardown, lost mark or pointer departure. Canvas tests animated positions during playback. The shared function makes no assumption about whether the mark is an SVG element or a projected screen rectangle.

Run the packed `check-canvas-host.mjs`, `check-static-host.mjs`, `check-snapshot-player.mjs` and `check-mounted-counts.mjs` browser checks for hover content, placement at actual painted geometry, dismissal, and resize behavior. The objective concerns a single anchor and the four available placements. Neighboring labels, arbitrary rotations of the host and multiple concurrent tooltips are outside this contract.
