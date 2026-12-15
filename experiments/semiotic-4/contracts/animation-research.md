# Evidence for animation and streaming encodings

Try [reading motion in a still chart](motion-annotations.md) to compare the same timed readings with and without playback.

## What the viewer is trying to see

| Viewer question | Published evidence | Semiotic design choice |
| --- | --- | --- |
| Where did the same object go? | Heer and Robertson's controlled experiments found that thoughtfully designed transitions helped participants track objects and interpret changes in several chart transformations. [Animated Transitions in Statistical Data Graphics](https://idl.uw.edu/papers/animated-transitions) | Match marks by stable identity. Interrupt a transition from its currently displayed position. Domain and viewport changes can move a mark without changing its data. |
| What changed since the last update? | Archambault, Purchase and Pinaud compared dynamic graph displays. Highlighting the union of adjacent states reduced errors in counting inserted and removed edges. [Difference Map Readability for Dynamic Graphs](https://www.labri.fr/perso/bpinaud/diffmap/DiffMapFinalVersion.pdf) | Offer a stationary change summary alongside enter and exit animation. Keep removed marks out of the live data model. Extending this idea beyond graphs is an engineering choice. |
| Which way did it travel? | Xu and Padilla found in three preregistered connected-scatterplot studies that explicit arrows, especially with a redundant trace or animation cue, reduced errors about the direction of time. [Shifting Expectations for Encoding Rules](https://vis.khoury.northeastern.edu/pubs/Xu2025ShiftingExpectationsEncoding/) | Keep an optional directional trace. A stationary trace can communicate direction when movement is reduced. The study evaluated connected scatterplots. |
| Which readings need attention? | Bartram, Ware and Calvert found simple motions helped people detect peripheral notifications during a primary task. The tested motions also varied in distraction and irritation. [Moticons](https://doi.org/10.1016/S1071-5819(03)00021-1) | Let authors limit a highlight to a warning or critical value. A sustained status remains inspectable after attention moves elsewhere. |
| How much is moving along this route? | Romat and colleagues tested edge-particle frequency, speed and pattern as distinct visual variables. Their design distinguishes the frequency of departing particles from their speed of travel. [Animated Edge Textures in Node-Link Diagrams](https://doi.org/10.1145/3173574.3173761) | Tie a flow channel to the chart's directed path. Record whether a quantity changes particle rate or motion speed. The numerical edge weight remains available for inspection. |
| How does this trend compare with others? | Robertson and colleagues compared animated trends with static traces and small multiples. The static alternatives performed better for the study's analytical tasks. [Effectiveness of Animation in Trend Visualization](https://www.microsoft.com/en-us/research/publication/effectiveness-of-animation-in-trend-visualization/) | Keep the final data readable at rest. Provide pause and inspectable data. Animation duration and trail length are author choices. |
| How should an author describe a transition? | Gemini uses declarative components, changes and timing to specify transitions across statistical graphics. Its authoring study reproduced nine of eleven participant designs. [Gemini](https://idl.uw.edu/papers/gemini) | Use one JSON object for a mounted chart. Named channels express intent, and their parameters refine it. The schema supplies the machine interface. |
| Is this reading provisional? | In Boukhelifa and colleagues' experiments with uncertain lines, participants expressed a preference for dashes over the tested blur, gray and sketch effects. The study concerns uncertainty in lines. [Evaluating Sketchiness](https://ieeevis.org/year/2012/paper/infovis/evaluating-sketchiness-visual-variable-depiction-qualitative-uncertainty) | Use an authored data-state label and a stationary visual distinction for observations under review. The specific meaning of a dash or halo belongs in a legend or text description. |

## From Semiotic 3

| Semiotic 3 mechanism | Semiotic 4 channel | Author intent |
| --- | --- | --- |
| `animate` and `transition` | `transition` | Keep identity visible during entry, removal and changes to geometry. |
| `pulse`, separate XY, ordinal, geographic and network implementations | `highlight` | Draw brief attention to a recent arrival or change. |
| `decay` | `age` | Give more emphasis to newer observations. |
| `staleness`, badge and dimming | `stale` | Tell the reader when a source has stopped updating. |
| Breathing fill-pattern motifs | `texture` | Show ongoing activity within a filled mark. |
| Per-mark pending, projected and settled styles | `dataState` | Name a provisional or forecast reading by stable ID. Keep the distinction visible at rest. |
| Threshold pulse | `highlight.when` | Give sustained attention to a value beyond a warning or critical threshold. |
| Historical paths and successive positions | `trail` | Preserve positions that a moving point has visited. |
| Network particles and geographic route particles | `flow` | Communicate direction and optionally quantity on a route. |
| Enter/exit cues and ad hoc update counts | `changes` | Compare the previous and current data state without having to catch a transition. |
| `animate.easing` as a function, `cubicBezier()` | `transition.easing` as four control points | Shape how a mark approaches its place, including a curve that overshoots and settles. |
| `animate.travelDuration`, `durationForTravel()` | `transition.travel` | Let a long move take longer than a short one, for the whole update or mark by mark. |
| `animate.intro.schedule`, `frontSchedule()` | `transition.front`, and `transition.marks` for a hand-written schedule | Draw a chart in as one sweep, each mark moving as the sweep reaches it. |
| Mark replacement during a content change | `transition.sequence: "exitFirst"` | Order exits and arrivals within one chart. The application owns a swap between two chart containers. |
| `onTransitionEnd` | `chart.animation.finished()`, `onTransitionEnd` and `frame.transitions` | Act once the chart is at rest, and know whether it landed or was cut. |
| `hoverRun`, `data-semiotic-hover-run` | `state().hoverRun` and the same attribute on the tooltip | Animate a tooltip or a cursor in once per run of hovers and keep it still after. |

Flow needs a directed route. A position trail needs a sequence of related positions. Use `trail.by: "series"` to link successive observations in one sequence across all marks. Use `"group"` to keep each explicit group's sequence separate. Ungrouped marks then keep their individual trails. Texture needs a filled rectangular surface. The [animation contract](animation.md) gives the supported families and option ranges.

### Timing and the ZRender question

Semiotic 3 gained per-mark timing by measuring itself against ZRender, the retained-mode renderer under ECharts, where every element owns an animator with its own delay, duration and easing and reports when it is done or aborted. Semiotic 4 could reach the same behavior by drawing through ZRender or by keeping its own engine. It keeps its own engine, for these reasons.

| Question | Finding |
| --- | --- |
| Where does it run? | ZRender is a JavaScript scene graph for a browser Canvas or SVG. The motion engine also runs in the native command line, in a worker with no document, and in the replay the two targets are compared by. A second renderer could serve none of those. |
| Who owns the marks? | ZRender animates elements it retains. Semiotic 4's marks are retained in Rust, identified by source ID, and painted by whichever surface the host chose. Drawing through ZRender would keep every mark twice and run two clocks. |
| What was missing? | Each mark already had its own start, end and curve, and an interruption already began from the displayed position. The six behaviors in the table above needed a schedule, a curve given as control points, a duration from distance, an order between leaving and arriving, a per-mark override, and an event when the run ends. Each is a member of `transition`. |
| What does it cost? | No dependency, no second scene and no new module to load: the timing is arithmetic inside the motion module a moving chart already loads. A chart that names none of these options is scheduled by the code it was scheduled by before. |

A page that already draws with ZRender can still drive it from Semiotic 4: a headless owner hands each frame to `onAnimation`, and the frame's marks and `transitions` say where to draw and when the run ended.

What ZRender offers beyond those six is not carried over, and nothing in Semiotic 3 depended on it: keyframe tracks with more than two stops, color and gradient interpolation, path morphing between unlike shapes, additive animation, named element states, and export to CSS keyframes. The names of ZRender's 31 easing functions are not accepted either. Four control points come close to its polynomial, sine, exponential, circular and back curves; its elastic and bounce curves have no equivalent.

Three Semiotic 3 additions from the same work stay with the host in Semiotic 4.

| Semiotic 3 | In Semiotic 4 |
| --- | --- |
| `crosshair.render: "svg"`, a hover cursor a stylesheet can transition | The cursor is painted on the Canvas with the marks. A host that wants a styled cursor draws one from `state().hovered` and `state().hoverRun`. |
| `mixOklab(from, to, amount)` | Not provided. The engines mix no color in a perceptual space: their color arithmetic avoids the transcendental functions that differ between math libraries. A page can use CSS `color-mix(in oklab, …)`. |
| `ChartContainer` cross-fading between two charts | There is no container component. `sequence: "exitFirst"` orders the marks of one chart; swapping one chart for another is the page's own transition. |

### Chart-specific migration details

| What the data mean | Current coverage and migration boundary |
| --- | --- |
| Whether an observation is confirmed | The v4 `dataState` map preserves the v3 distinction between settled, pending and projected records. Stationary cues distinguish pending and projected marks. Choosing `texture.when: "pending"` animates just the pending rectangles. A feed can be fresh while it carries a forecast. These authored meanings are independent of observation age and source staleness. [v3 data-state styles](../../../src/components/stream/dataStateStyle.ts) |
| When an observation happened | Time-based `age` measures elapsed time since the owner received or revised a mark. Rank measures retained observation order. An event recorded yesterday can arrive fresh today. Semiotic 3's motion encoding also names event, ingest, simulation and presentation clocks. Event-time ordering, late data, watermark policy and historical replay require the underlying chart or data source to carry those clocks. [v3 motion encoding](../../../src/components/charts/shared/motionEncoding.ts) · [v3 event-time line](../../../src/components/charts/realtime/RealtimeLineChart.types.ts) |
| Which object or edge appeared | `changes` tracks adjacent committed states by identity. A short `trail` holds displayed positions for a mark or series. For example, these cues can show an added edge. A split, a merge or a shipment's source-to-destination admission requires authored provenance. The v3 EventDrop chart also distinguishes recorded admissions already present from admissions that should travel from their source, and keeps an event ledger. That replay and its spawn timing remain chart-specific. [v3 physics chart contracts](../../../src/components/charts/shared/chartSpecsPhysics.ts) |
| What a simulated body did | The v4 physics feed can animate from one published placement to the next. Its native physics request defines velocity, target, contacts and discrete simulation steps. An interpolated body or trail between publications does not reconstruct intermediate collisions, dwell in a queue or process history. Use the simulation report for those conclusions within the supported physics profile. [v4 physics profile](physics-frame.md) |
| Where a network or geographic route goes | V4 uses the network owner's selected directed geometry, including separate segments on a faded return. Semiotic 3 additionally reinterpolates a Sankey link's attachment, width and circular corners together during relayout. That particular band morph and the OrbitDiagram's continuous hierarchical rotation have separate layout behavior. V3 geographic particles follow projected map polylines. An equivalent v4 map view needs its geographic owner to publish updated projected paths on zoom or projection changes. [v3 Sankey interpolation](../../../src/components/stream/networkEdgeTransitions.ts) · [v3 orbit layout](../../../src/components/stream/layouts/orbitLayoutPlugin.ts) · [v3 geographic particles](../../../src/components/stream/GeoParticlePool.ts) |

## Reader controls

An automatically updating visualization beside other content needs a way to pause, stop, hide, or control its update frequency, except where the updates are essential. WCAG treats automatically moving content and automatically updating information separately. A live monitoring view can resume at the current reading. Reduced motion and pause serve different needs. [WCAG 2.2.2](https://www.w3.org/WAI/WCAG22/Understanding/pause-stop-hide.html)

Interaction-triggered, nonessential motion should honor the reader's motion preference. WCAG also sets limits for flashing content. A chart can convey the last update using a stationary mark, a directional trace and a written summary. A user pressing Pause should be able to inspect the chart without holding focus on a control. [WCAG 2.3.3](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html) · [WCAG 2.3.1](https://www.w3.org/TR/WCAG22/#three-flashes-or-below-threshold)

The experiments cover specific tasks, displays and datasets. The best duration, particle density and cue combination for a deployment still depend on its viewing conditions and readers' tasks.
