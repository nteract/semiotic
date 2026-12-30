# Animation and streaming encodings

[Read motion in a still chart](motion-annotations.md) with speed bars, velocity arrows, sampled paths, rotation and signed torque. Try comparing two floats moving toward each other at the same speed.

Put `animation` next to `data` in a Semiotic 4 chart request. An ordinary chart can start with rows, accept pushes, or do both. Omit `animation` or use `false` for a still chart. Use `true` for a 300 ms keyed transition, or name the specific channels a reader needs. Each enabled channel has defaults. The JSON Schema includes descriptions, ranges and examples. [Author schema](animation.schema.json) · [Interactive harbor example](../examples/animation/README.md)

```js
const chart = mountScatter(element, runtime, {
  version: 3, idType: "string", capacity: 200,
  plot: { width: 600, height: 240 },
  title: "Harbor traffic", seriesLabel: "Vessels",
  axes: { x: { label: "Distance (km)" }, y: { label: "Speed (knots)" } },
  data: [{ id: "Heron", x: 8, y: 11 }],
  animation: {
    transition: true,
    highlight: { when: "arrival" },
    changes: true,
    stale: { afterMs: 6000 },
    dataState: { Tern: "projected" }
  }
})
chart.push({ id: "Tern", x: 46, y: 12 })
chart.animation.setPaused(true)
// A push still enters the data window while the reader inspects the displayed frame.
chart.animation.setPaused(false)
```

## Choosing a channel

| A reader wants to know… | Setting | What they see |
| --- | --- | --- |
| Where did the same mark go? | `transition` | Previous and current positions and sizes are joined by identity. Set duration, easing, entry, exit, or a delay between marks ordered by input, x or y. An interruption starts at the currently displayed position. [Transition timing](#transition-timing) sets when each mark moves, for how long and along which curve. |
| What arrived, changed, or needs attention? | `highlight` | A brief halo on arrival or revision. Set `when: "attention"` with `warningAbove` or `criticalAbove` for persistent value-based cues. Thresholds are inclusive. A second ring distinguishes critical status. |
| What changed in the last update? | `changes` | A plus for an arrival, diamond for a revision, cross for a removal, and a connector to the previous position after a move. These remain inspectable after a transition ends. |
| How recent is this observation? | `age` | Opacity reflects elapsed time or relative rank in the retained data. Choose linear, exponential or stepped decay and a minimum opacity. |
| Is the feed still current? | `stale` | A quiet feed changes status after `afterMs`. Optional graded aging adds stages. An author can explicitly report a live, stale, settling, stopped or failed source. A resize preserves the source clock. |
| Where has this mark been? | `trail` | A bounded history and direction arrow. Trace the same ID, each explicit group, or one series across records. Groups fall back to individual IDs when absent. |
| Which way and how much is flowing? | `flow` | Particles follow the directed route. Speed is distance per second. Set rate in particles per second or spacing in plot units. `byValue: "rate"` changes density with weight. `byValue: "speed"` changes travel speed. A palette can identify source, target or link. |
| Which filled areas are active? | `texture` | A patterned interior changes intensity. Choose `when: "pending"` to confine it to provisional values. Period and amount are adjustable. |
| How certain is an individual record? | `dataState` | Map stable mark IDs to `pending` for awaiting confirmation, `projected` for a forecast or `settled` for confirmed. A dotted outline and a dashed outline distinguish pending and projected marks at rest. Add a legend that explains those meanings for the dataset. |

For machine validation, check the presentation field against `animation.schema.json`. The native chart schemas describe geometry input. Validate those fields after removing `animation` and expanding the chart’s `data` shorthand. Both the mounted chart and the dynamic emitter perform that separation.

An object enables only the named channels. For example, `{ "changes": true }` provides comparison without spatial animation. Thresholds use the mark's numeric value. When both thresholds are supplied, the critical threshold must be at least the warning threshold. A data-state map accepts up to 1,024 keys, which can include future arrivals. For custom projections, a mark can carry its own `dataState` or `attention`. An explicit map entry takes precedence over a projected data state.

## Transition timing

Every mark keeps its own clock in the motion engine: a start, an end and a curve. The options below choose those three for each mark. None of them changes a transition that does not name it, and the engine replays the same frames natively and in WebAssembly.

```js
animation: {
  transition: {
    durationMs: 600, order: "x", enter: "grow",
    easing: [0.2, 0, 0, 1],
    front: { markDurationMs: 180 },
    sequence: "exitFirst",
    marks: { Heron: { delayMs: 120 } }
  }
}
```

| Option | What it sets |
| --- | --- |
| `easing` | `"linear"`, `"easeOut"`, `"easeInOut"`, or the four control points of a CSS `cubic-bezier(x1, y1, x2, y2)`. The two x values lie from 0 to 1 and the y values from -8 to 8, so a curve may overshoot and settle. |
| `travel` | Take the duration from how far the marks move, in plot units, in place of `durationMs`. `steps` lists rising distances with the duration each covers, such as `[{ upTo: 40, durationMs: 150 }, { upTo: 160, durationMs: 250 }, { durationMs: 400 }]`. Only the last step may leave out `upTo`. With `per: "update"`, the default, the farthest mark sets one duration and every mark lands together. With `per: "mark"` each mark takes the duration of its own distance. A fade covers no distance and takes the first step. Up to 16 steps. |
| `front` | On a whole-chart entrance, a sweep follows `order` along x, y or the input sequence. Each mark starts the first time the sweep reaches it, even if the front's easing later reverses direction. `durationMs` sets the crossing time and defaults to the transition duration (or its shared travel duration). `markDurationMs` sets each mark's move and defaults to 200 ms. The sweep reveals a line along its path. Choose either a front or a stagger. |
| `sequence` | With `"exitFirst"`, arrivals and moves wait for the last outstanding exit to finish. A push during those exits waits only the time they have left. The default is `"together"`. |
| `marks` | Override `delayMs`, `durationMs` or `easing` for an arriving or moving mark by stable ID. A mark's delay replaces the base, stagger or front delay. It still waits for any exits in an exit-first update. A mark can have a positive duration with a base duration of zero. Up to 1,024 IDs. |

The whole drawing arrives with its first data, on replay, or when an update replaces every drawn mark. On an entrance with `enter: "none"`, a scheduled mark stays hidden through its delay, then appears at its final position. When an update keeps a drawn mark, new arrivals follow the ordinary `enter` setting.

### When a transition ends

A run begins when the engine schedules a transition, including its delay. A push before the last mark's deadline extends that run from the currently displayed positions. A push after the deadline closes the old run as `"done"` before starting another, even if the host has yet to paint the final frame.

| Member | Meaning |
| --- | --- |
| `chart.animation.transitioning` | Whether a run is under way. |
| `chart.animation.finished()` | A promise for the run in progress. When idle it resolves immediately with `{ reason: "done", entrance: false }`. |
| `chart.animation.onTransitionEnd(listener)` | Hear every end. Returns the function that stops it. A headless owner takes the same listener as its `onTransitionEnd` option. |

`reason` is `"done"` when every mark reached its place and `"interrupted"` when the motion was cut: by reduced motion, a reset, a replay, or the chart's disposal. `entrance` is true when the run began with the whole drawing arriving. A frame from the engine carries the same events as `frame.transitions`, absent from a frame on which none happened, so a headless renderer can act on them without a clock of its own.

```js
chart.push(next)
const end = await chart.animation.finished() // chart was mounted with animation enabled
if (end.reason === "done") showNextStep()
```

## Recency and freshness

With `age: { basis: "rank", curve: "exponential", halfLifeRows: 4, minOpacity: 0.2 }`, a new mark starts at opacity 1. Four newer rows lower it to 0.6. Eight lower it to 0.4. For a cutoff, `{ basis: "rank", curve: "step", stepAfterRows: 4 }` keeps the newest four marks at full opacity. Both settings use row distances, so adding older history ahead of the retained marks preserves their emphasis. Omitting the row setting uses the relative range of the retained window.

For a feed expected every five seconds, `stale: { afterMs: 5000, graded: { agingAt: 1, staleAt: 2, expiredAt: 6, staleOpacity: 0.6 } }` starts aging at five seconds, becomes stale at ten seconds and expires at thirty seconds. The default multipliers are 1, 1.5 and 3. Equal multipliers skip a band. Each timestamp must be at least the previous one, and the latest boundary must fit a browser timer (2,147,483,647 ms). Opacities stay level or decrease. The aging opacity defaults to halfway between 1 and the stale opacity, and the expired opacity defaults to half the stale opacity. These deadlines continue to operate with reduced motion.

## Chart coverage

| Chart | Geometry and identity |
| --- | --- |
| Scatter | Stable source ID, stringified for numeric-ID charts. SVG, Canvas and worker charts use the same motion engine. Pointer hits follow displayed geometry. |
| Line and bar | Source row ID. Line transitions preserve breaks for missing values. Smooth lines interpolate the incoming handle, knot and outgoing handle with each identified point. Retargeting starts at the currently drawn curve. The line from each direct label follows its moving endpoint while the text stays in its new slot. Area fills close on the zero tick of the displayed axis, which updates when the data changes. Bars grow from zero along the value axis. A custom rectangle uses `baselineX` for horizontal growth or `baseline` for vertical growth. Supply only one. |
| Histogram and heatmap | `bin:<index>` identifies an occupied bin. The retained count owner sends changed count bins directly to motion from the Rust receipt when the selected cues permit keyed updates. Supply `animationPlot: { width, height }` for the consumer's plot units. |
| [32 solver mounts](chart-solvers.md#motion-between-frames) | Match by role and key. Move compatible points, rectangles, paths, sector angles and radii, and word positions on a shared clock. The browser accepts timing, easing and optional fades. A shared clock also drives patterned interiors and source freshness. |
| Waterfall and time swarm | Source row ID, including signed waterfall bars and category groups on swarm points. |
| Network | Node key `node:<id>`. Routes come from the chosen layout, including separate visible pieces of circular overflow links. Flow follows edge ports and curved centerlines. Chord streams use `"chord:" + JSON.stringify([sourceId,targetId])` for each actual direction, including self-loops. Matrix cells use rectangular cues keyed by `"cell:" + JSON.stringify([rowId,columnId])`. Other directed paths use `"edge:" + JSON.stringify([edgeId,part,""])`, where `part` is empty for whole edges, or `"in"` / `"out"` for fading return ports. For link coloring, a chord direction uses its first contributing record ID. Optimal network owners request a display scene automatically when animation needs marks and the author omitted `includeScene`. |
| [Geographic layers](geo-frame.md#motion-between-frames) | Symbols move by identity. Changed polygons and clipped paths fade intact. Direct navigation stays immediate. |
| Networks, Plot and the scatterplot matrix | Connected scenes crossfade as complete drawings. Matrix panels share a clock. The value recipe formats intermediate numbers using the supplied number format. |
| Physics | Body ID and optimized position from the direct frame or recipe, including its radius. Use a trail to preserve the positions observed across updates. |

Mounted line, bar, connected scatterplot, histogram, heatmap, treemap and waterfall charts paint their supported transitions and cues on Canvas by default. The main-thread and worker-backed scatterplots paint transitions, age, staleness, highlights, trails, change markers and data-state outlines on their Canvas surface. The shared painter also draws flow on directed paths and texture on rectangular marks when supplied by a host. [Canvas-first rendering](rendering.md)

Headless owners accept the same top-level `animation`, plus an optional `onAnimation(frame)` renderer or `projectAnimation(snapshot)` that supplies plot-space marks with stable IDs. An explicit mount option overrides the authored setting, including `false`. `frame.marks` carries sparse overrides to apply to the committed scene. `paintAnimationOverlay(svgGroup, frame, spec)` paints decorative cues in that coordinate system. For Canvas, draw the marks first, then call `paintAnimationOverlay(ctx, frame, spec, foreground)` using the same plot transform and clip. Set the context’s layer alpha to include `frame.opacity`. The painter preserves the caller’s drawing state and current path. Pass the resolved foreground color for cues that use `currentColor` (default black). Network particles require directed route geometry, texture requires a rectangle, and a trail needs two distinct observed positions. Route particles immediately follow the newly committed centerline on a layout change. Simulation ticks, event-time playback and interpolation of a Sankey ribbon’s shape are chart-specific operations. [v3 migration notes and research](animation-research.md)

### Heatmap color changes

A heatmap can change its reading while every cell stays in place. With a transition, Rust interpolates the red, green and blue channels of solid cells using the same easing and time as their geometry. A new change starts from the displayed color. At rest the authored fill takes over. The labels and tooltip report the committed value throughout. Canvas and SVG select contrasting label ink against the current fill. Reduced motion goes straight to the new scale.

For a custom rectangular mark, `fillRgb: [r, g, b]` takes three integer sRGB bytes. Supply it on both frames. Colors do not change a mark’s identity. Paths, points and pattern references keep their own paint.

### Patterned readings

Use a style rule to give a reading meaning, then set `animation.texture` if activity matters. On a solved or connected drawing, `{ texture: { when: "pending" } }` varies the opacity of just the pending patterns. It schedules no texture frames once the last matching fill is gone. Pending fill rules on live Canvas mounts use the Semiotic 3 pulse by default (1,600 ms, 50% amplitude). Set `animation.texture` explicitly for your own timing. Rectangle hosts can also apply the texture overlay to unpatterned marks. Use `animation.stale` for time since delivery and read `chart.animation.current.status` for the freshness label. A stale feed can include pending, settled and projected observations simultaneously. Reduced motion keeps the pattern at its full strength.

### Complete scenes

For `mountPlot` and `mountNetwork`, use `animation: true` on a Canvas mount and call `chart.replace(data)` to transition to a complete dataset. `push` appends and `reset` starts a new generation immediately. On tree, chord and Sankey mounts, `reset(data)` transitions between complete layouts with matching nodes and connections. Tree branches follow parent and child IDs, chords interpolate angular ports on the ring, and Sankey strokes move their bends, endpoints and width together. Interrupting a move starts the next one from the displayed geometry. A changed parent, a different set of transfers or a switch from rail to stubs gets a whole-scene fade. Orbit, process and circle pack use that fade on pushes. The scatterplot matrix uses a single transition for all panels. During a crossfade the incoming scene owns inspection. A still SVG remains available for export.

Use `animation: { transition: true, flow: { speed: 40, spacing: 30, byValue: "rate" } }` on `mountSankey`, `mountProcess` or `mountChord`. Particles wait for the route to settle. They follow each overflow half separately. Chords show both directions when the bundle contains opposing transfers. The band width, hover text and keyboard readings remain available at rest. Call `chart.animation.setReducedMotion("reduce")` for still arrows or `"system"` to follow the reader's preference. [Map trails](geo-frame.md) also follow projected routes.

```js
const first = valueView({ label: "Orders", value: 870, animation: true })
const chart = await mountPlot(element, first.request)
await chart.animation.finished()
chart.replace(valueView({ label: "Orders", value: 1030 }).request.data)
await chart.animation.finished()
chart.dispose()
```

## Playback, accessibility and cost

A mounted chart exposes `chart.animation` when motion is enabled. Pause holds the visible frame and inspection state while incoming data accumulates. Resume displays the latest accepted scene. Hidden documents suspend painting automatically. The system reduced-motion setting takes effect automatically. `setReducedMotion("reduce")` can also request stationary cues. Use `"system"` to follow the device again. Thresholds, data-state symbols, change markers and direction arrows remain available at rest. Headless push receipts describe the accepted data. A later projection or paint failure is available from `presentationError` and `onAnimationError`. The next accepted update can recover the presentation. A custom headless renderer supplies its own pause control and accessible description. [WCAG guidance on pausing](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)

Mounted scatter, line and bar charts can change their configuration with `chart.setAnimation(spec)`. Generated React, Vue and Angular charts have an `animation` input. Dynamic delivery accepts the same JSON through the source emitter and validates it with the native motion CLI. SSR, static images and compiled snapshots present the committed data immediately. [Generated delivery](../examples/delivery/README.md)

Rust determines the next time anything visible needs to change. A settled chart with stationary cues sleeps indefinitely. A future freshness boundary gets one timer. Visible moving marks or particles request a frame. Each chart has a separate retained owner. Charts using the same packaged binary share its compiled module and one instance of it, where each owner is kept at its own handle (`motion_call(handle)`, `motion_close(handle)`). If a call stops that engine, the chart that made the call reports `engineFault`, and every other chart attempts to reopen in a fresh instance from its last marks, without a transition. If that restore fails, the player reports `engineFault` and needs remounting. Channels are opt-in, so ordinary still charts skip motion capture and loading the motion WASM, and a chart-feeds chart fetches the player's JavaScript only when it animates.

For a small edit the host can send Rust a keyed patch. A headless producer that already knows the changed IDs can use `controller.canPatch` and `controller.patch(upsert, remove)` to submit those changes directly. Histogram and heatmap pushes use this path. Reordering rank-based age, staggers, a front, and sequence histories needs the complete ordered marks, so `canPatch` is false while any of them is set. Capturing a full projected list and diffing it in JavaScript still costs time even when the wire packet contains a single mark. The math lab measures this boundary against a pinned version of the animation package. [Animation bridge workload](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/animation-bridge.mjs) The native benchmark separately compares full and incremental commands. [Benchmark and Lean proof scope](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/animation/README.md)
