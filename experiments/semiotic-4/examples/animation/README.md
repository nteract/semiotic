# Harbor traffic

A Canvas scatterplot shows the distance and speed of six vessels. Send update revises an existing vessel twice and pushes a new vessel on every third report. Send burst sends four updates 40 milliseconds apart. Run feed sends an update every 1.2 seconds and stops after sixteen updates. The route view uses a native directed graph layout. Each consignment adds a weighted edge.

Pause view holds the presentation for inspection. The feed can continue to receive reports, and Resume view displays the latest dataset. Reduced motion follows the operating system by default. Choose Reduce motion to inspect stationary cues, including flow direction. The initial data and subsequent reports use the same Rust chart owner.

Each channel has a checkbox. **Show data status** marks Lark as awaiting confirmation and Tern as a forecast. Those meanings remain visible when motion is reduced. In the freight view, turn on **Animate fill** to distinguish the pending count on the quay from the projection for the rail depot. Choose **At or above threshold** to highlight warnings starting at 7 and critical readings starting at 12.

The JSON editor exposes the full specification, including custom thresholds and data status keyed by mark ID. Applying a change reopens the current data and restarts animation history. Selecting a chart or Reset restores its initial input. Hover a vessel or route, or focus the plot and use the arrow keys to inspect it. A route reports its endpoints and value. Choose **Open SVG reference** to inspect the vector version and **Save SVG** to download the displayed drawing.

From the Semiotic 4 experiment root, build the chart and animation packages and pack the review.

```sh
npm --prefix packages/browser run build
npm --prefix packages/layout-feed run build
node scripts/pack-animation-review.mjs
node scripts/check-animation-review.mjs target/animation/index.html
```

Open `target/animation/index.html` directly. Its JS, WASM and sample data are embedded for offline review. To exercise the source page, omit the HTML argument from the check. Set `ANIMATION_BROWSER=firefox` or `ANIMATION_BROWSER=webkit` to use another installed Playwright browser.

[Research and v3 migration notes](../../contracts/animation-research.md)
