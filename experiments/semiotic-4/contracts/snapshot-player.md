# Snapshot player

`@semiotic-experiment/snapshot` paints the compiler’s fixed scatterplot on Canvas by default. Pass `renderer: "svg"` to mount an SVG. The Canvas painter and complete accessible HTML table are shared with the dynamic scatter host. The package contains the native-format decoder, browser presentation and interaction code. Browser tests install its tarball offline, disable WebAssembly, reject engine requests and check the network log. [Packed consumer checks](../scripts/check-snapshot-player.mjs)

```ts
import { mountSnapshot } from "@semiotic-experiment/snapshot"

const lifetime = new AbortController()
const response = await fetch("./trips.snapshot.json", { signal: lifetime.signal })
if (!response.ok) throw new Error("Snapshot download failed")
const session = await mountSnapshot(container, await response.text(), {
  signal: lifetime.signal
})
const location = session.state()
session.dispatch({ op: "select", id: 5, target: location })
// Serve a newly compiled artifact after the source changes.
await session.replace(nextArtifactBytes)
lifetime.abort()
```

The input is the sealed JSON string or its UTF-8 bytes. The mount promise resolves after validation and publication of the surface and table. The player accepts precomputed plot positions, domains, layer clip, labels, ticks, legend and numeric IDs. Pointer hit testing uses the inverse displayed scale, clips at the plot bounds grown by the artifact's `markBleed` and gives the last painted point precedence. An artifact sealed before `markBleed` existed has none and clips at the plot bounds. The arrow keys, Home and End select in compiled navigation order. Escape clears selection. The table includes omitted rows and their missing values.

| Viewport policy | Behavior |
| --- | --- |
| Fixed | Preserve the compiled viewport's CSS dimensions. A narrower container scrolls horizontally. |
| Scale | Fit the viewport uniformly to the content width. Height follows the original aspect ratio. |
| Variants | Choose the last compiled breakpoint at or below the container's content width, and scale that viewport uniformly. Selection and keyboard position follow eligible IDs. |

`session.capabilities()` returns the current artifact’s frozen list of versioned capabilities. `session.state()` returns the artifact ID, source revision, displayed variant ID, generation, presentation revision and IDs for hover, focus and selection. `session.subscribe(listener)` observes changes after registration and returns an unsubscribe function. Subscribers and the optional mount-time `onChange` callback receive the same immutable state. Keyboard navigation describes the focused record through a tooltip associated with the plot. Resizing repositions a keyboard tooltip and checks whether a stationary pointer still hits a mark.

`dispatch({op: "select", id})` accepts a plotted ID or null and returns a presentation revision. Data updates, domain changes and other unsupported commands return `{error: "unsupported-capability"}`. A location captured from `state()` can be supplied as `target`. A revoked generation returns `stale-owner`. Presentation changes advance the presentation revision. The source revision belongs to the supplied native snapshot.

`replace(input, {signal})` validates and prepares the entire replacement before publishing it. Invalid or canceled replacements preserve the displayed chart. A subsequent replacement or disposal revokes a pending one. Successful replacement clears interaction state even when another artifact reuses an ID or source revision. The mount signal or `dispose()` removes the owned DOM, queued resize, listeners and observer. [Interactive example](../examples/snapshot-scatter.html)

To run the example from the experiment directory, compile `examples/snapshot-compile.json` with `semiotic4-scatter compile` into `target/snapshot-demo.json`, build `packages/snapshot` with `npm --prefix packages/snapshot run build`, then serve this directory over localhost and open `examples/snapshot-scatter.html`.
