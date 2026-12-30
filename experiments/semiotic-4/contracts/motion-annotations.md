# Reading motion in a still chart

A still chart should let you ask “which way?” even when you cannot watch it move. In the basin above, one plot unit stands for one centimetre. At second 3, A and B are 95 cm apart. At second 4, they are only 31 cm apart. Each travelled at 32 cm/s. Two equal bars tell you how fast. Two arrows facing each other tell you why you might pay attention.

In **Velocity** at second 5 the arrows would run through the other float. The chart keeps both dots, withholds the arrows and gives you both measurements in the table. Try setting the cue limit to zero, picking a float or revisiting the same second with trajectories. A missing arrow by itself says nothing about a float’s speed.

The source log gives another way to read those measurements. In Velocity and Trajectory, read down for time and across for position. A and B share one horizontal lane. Their left-to-right order reverses between seconds four and five. The lines connect samples, so the crossing alone cannot establish a collision. In Speed, the log ranks all ten floats without indicating direction. In Compare A + B, the log gives way to the evidence from the drawing alone. The measurements remain available in the table.

## When a direction marker helps

Reverse a series. Its dots and undirected line segments are identical, but the latest step changes. In the [shop example](/charts/connected-scatterplot), one reading implies a restock of 12 units and the reverse implies 24. A single arrow on the last segment tells those two readings apart. Its length conveys no speed. If time already runs along x and there is no such question, leave it off.

Set `direction: true` on a line or connected scatterplot. A line uses an eight-pixel chevron. A connected scatterplot uses a filled white arrow with a narrower stem, omitted for strokes under two CSS pixels. Both show the actual last step, including under reduced motion or with animation off. It tries the midpoint, then two interior positions, checking the plot edge, source marks, other strokes and placed notes. A gap, retraced segment or short final step can leave no candidate. It never moves the cue to an earlier step. Resizing checks again. The table keeps source order even when no marker fits.

Use `chart.annotationScene()` for the placed overlay. A visible cue has `origin: "motion"`, `kind: "direction"`, the latest point ID and a description naming both endpoints. Rust measures how much clear space surrounds each of the three candidate centers, using the actual point radii, outlines and individual segment widths. A uniform resize multiplies every clearance by the same factor. The browser checks these three numbers against the nine-pixel safety radius, then checks any measured labels and overlays. Nonuniform scaling needs a new screen-space check. A [resize test](../packages/static-host/interaction.test.mjs) compares both methods on a 20,002-point path. Across 60 uniform resizes it reproduces the same wings without repeating the 1,200,120 point checks. This measures cue placement alone. [SVG and PNG exports](native-delivery.md) use the same three sites at the requested plot size. For velocity or speed, supply timed measurements as described below.

## Give a shape one job at a time

| Question | Encoding | Evidence |
| --- | --- | --- |
| Where should I look? | An authored arrow between two positions | The author supplied the endpoints. There is no claim about time. |
| How fast? | A horizontal bar with two end caps | Length represents speed over a common time scale. A horizontal bar carries no heading. |
| Which way and how fast? | A straight arrow ending at the latest mark | The last two samples give the velocity. The tail scales with the time horizon. It need not be a previously observed location. |
| How did it get here? | A path through sampled positions, with a final arrowhead | The order follows event time. A pause leaves a trace even when current speed reaches zero. |
| How is the wheel spinning? | A circular arrow for the measured rotation | Supply signed degrees per second. Positive is counterclockwise. The reading retains the rate even if a nearby mark hides the arrow. |
| Which way would this force turn the gate? | A curved arrow around the hinge | The sign of the torque determines direction. Read the number for magnitude. |

A bend in a path can tell you that the heading changed. Torque requires more information. Supply an arm from the pivot to the application point in metres and a force in newtons, both in Cartesian coordinates with positive y up. The signed moment is `arm.x * force.y - arm.y * force.x`. A perpendicular 3 N force at 2 m gives 6 N·m. A parallel force gives zero. This calculation describes a contribution to torque, not the resulting rotation of the whole gate.

## Make the still picture first

```js
import { loadInteraction, motionPaths, mountMotionAnnotations } from "@semiotic-experiment/static-host"

const reader = await loadInteraction()
const scene = reader.motionAnnotations({
  width: 400, height: 200, horizonMs: 1000, limit: 4,
  items: [
    { id: "pier", kind: "arrow", from: { x: 240, y: 140 }, to: { x: 310, y: 140 } },
    { id: "A", kind: "velocity", label: "Float A", priority: 10, radius: 4,
      samples: [
        { atMs: 0, x: 20, y: 100 },
        { atMs: 1000, x: 80, y: 100 },
        { atMs: 3000, x: 80, y: 60 }
      ] },
    { id: "wheel", kind: "rotation", at: { x: 310, y: 70 }, degreesPerSecond: -20 },
    { id: "gate", kind: "torque", at: { x: 180, y: 50 },
      armMetres: { x: 2, y: 0 }, forceNewtons: { x: 0, y: 3 } }
  ]
})
const layer = await mountMotionAnnotations(plotSVG, scene, { motion: "none" })
console.table(scene.readings)
```

Float A travelled 100 plot pixels in three seconds. Its mean speed was about 33.3 plot pixels per second. Over the last two seconds it moved 40 pixels up, giving a latest velocity of `{ x: 0, y: -20 }` and speed of 20. It turned 90 degrees counterclockwise. With the one-second horizon the arrow measures 20 pixels. Change `kind` to `"trajectory"` to see the whole right-angle path.

Supply 2–16 positions with strictly increasing `atMs` values per timed subject. Plot positions use a top-left origin with y down. All measured velocities and speeds are in plot units per second. A calibrated scale makes centimetres meaningful in this example. A financial line chart with time on x and dollars on y has no such physical interpretation. Describe its slope in data units separately. A reversal alone cannot distinguish a left turn from a right turn.

Use a dedicated, zero-origin SVG overlay aligned with the plot. Each selected mark is a regular [projected annotation](annotations.md). `motionPaths(scene)` returns one SVG path string `d` and description per visible cue. Use those same paths in server SVG or stroke `new Path2D(d)` on Canvas. Preserve `readings` alongside the drawing for a table, an inspector or an AI explanation. Every candidate has an ID, a description and a drawing status. Only visible shapes enter the SVG layer.

## Two ways to follow a stream

**One subject across updates.** Capture stable, committed [layout checkpoints](temporal-stability.md) with the same reader. Record the event times at the source. For example, follow a dot or show how a network node shifted when its neighbors changed.

```js
const before = await reader.captureLayout(chart)
await chart.push(nextReading)
const after = await reader.captureLayout(chart)
const motion = reader.layoutMotion([
  { layout: before, atMs: previousEventTime },
  { layout: after, atMs: nextEventTime }
], { ids: ["A", "B"], kind: "velocity", retained: scene.visible })
layer.update(motion)
```

This measures **layout displacement**. A node can move when a layout settles even if the entity it represents stayed put. The reader rejects changes in owner, generation, plot, geometry revision or exposed x/y domains. It cannot detect an unreported projection change. Start a new history when the coordinate system changes. A subject missing from any requested checkpoint goes in `missing`. The reader never fills in the gap. Pass `ids` to focus on a few marks in a large chart. All current mark footprints still count as obstacles.

**Different records in one snapshot.** Each point on a streaming line can have a different ID. Supply the records of a continuous run, including any gaps, in time order. A single layout is enough, even after rescaling.

```js
const frame = await reader.captureLayout(line)
const paths = reader.seriesMotion(frame, [{
  id: "north", label: "North station", kind: "trajectory",
  observations: [
    { id: "reading-17", atMs: 0 },
    { id: "reading-18", atMs: 2000 },
    { id: "reading-19", atMs: 10000 }
  ]
}])
layer.update(paths)
layer.setMotion("system")
// In a user-initiated play handler
layer.replay()
```

Each trace can run through its own observations. Unrelated marks remain protected. Supply event times explicitly and split series at known gaps. A listed record without a plotted position withholds the series. The reader cannot discover records you left out. The returned `series` preserves the record IDs.

Both methods use the chart’s declared navigation geometry. An edge, a label or a line between points might have no footprint in that geometry. Reserve such regions explicitly with `obstacles`, an array of `{ x, y, width, height }` rectangles. For network links and simulation ticks, use the [network and physics adapters](annotation-frames.md). When combining the result with ordinary notes, pass `scene.obstacles` to the shared annotation layer. Those rectangles include the selected strokes as well as the protected marks. No motion layer is added automatically to any chart.

## How many cues are worth showing?

Without explicit questions, give important subjects higher `priority` values from 1 to 255. Give every other subject the same default weight of 1. A cue worth 5 might block two compatible cues worth 3 each. With room for both, the pair wins 6 to 5. With room for one, the single cue wins. This is a useful way to spend a reader’s attention when they select a series.

- The planner protects subject footprints and supplied obstacles. It checks shafts, caps, paths and arrowheads against a conservative grid. Nearby strokes can conflict without touching. It withholds cues outside the plot or below an eight CSS pixel minimum span. Pass `pixelsPerUnit` again after a uniform resize. For a trajectory the test applies to the final nonzero segment. When a moving subject's velocity arrow falls below the minimum, a direction question can still use a fixed-size chevron if it fits. This chevron earns no credit for speed.
- Up to 4,096 candidates can be submitted. In descending priority, then previous visibility, then stable ID order, the planner shortlists up to 16 drawable candidates. Later candidates receive `shortlist`. Use `retained: previous.visible` to prefer continuity across updates.
- Rust finds the highest total priority among compatible subsets of that shortlist within the count and stroke-length budgets. Ties favor more retained cues, then less ink, then earlier candidates. The defaults are six cues and `ceil(width + height)` plot units of ink. Inspect `scene.selection` for actual cost, total priority and shortlist size. When a cue loses a collision, its `conflictsWith` names the visible cues that need that space.
- `stationary`, `too-small`, `outside`, `obstacle`, `collision`, `ink`, `limit` and `shortlist` explain withheld shapes. Shortening a single arrow to squeeze it in would corrupt the shared velocity scale. Instead, change the common horizon or offer the reading as text.

The optimum applies to these declared priorities and conflicts within the shortlist. It cannot establish what a person understood. The Rust test compares the selector with independent enumeration for every conflict graph on four candidates across different limits and budgets. A perceptual study could compare direction errors, missed changes and time to answer against showing every arrow.

## How little motion information do we need?

Choose **Compare A + B**. A chevron shows a heading. Its size says nothing about speed. At second 3, two opposing headings settle the question of whether the gap is closing. Select **Gap and speeds** to see how much more drawing it takes to compare speeds as well. At second 5 the full arrows would cover the other float. Where there is enough room, two chevrons still show that the gap is widening.

Now try both eastbound scenarios. At second 3, A is in the same place and moving east at 32 cm/s in both. B starts ahead. At 16 cm/s, B is losing its lead. At 48 cm/s, B is pulling away. You could draw precisely the same two eastbound chevrons in both situations and give the reader no way to tell them apart. Semiotic asks for both velocity arrows. If only one fits, it spends zero ink on this pair and explains the answer in text.

The unit of value here is a complete answer. A comparison may need two marks. The same two marks can answer several questions.

```js
const items = [
  { id: "A", kind: "velocity", radius: 5, samples: [
    { x: 114, y: 95, atMs: 2000 }, { x: 146, y: 95, atMs: 3000 }
  ] },
  { id: "B", kind: "velocity", radius: 5, samples: [
    { x: 273, y: 95, atMs: 2000 }, { x: 241, y: 95, atMs: 3000 }
  ] }
]
const plan = reader.motionAnnotations({
  width: 600, height: 338, items, horizonMs: 1500, ink: 40,
  questions: [
    { id: "gap", kind: "separation", subjects: ["A", "B"], weight: 2 },
    { id: "rates", kind: "speed", subjects: ["A", "B"] }
  ]
})
console.table(plan.evidence.answers)
console.table(plan.evidence.frontier)
```

At one CSS pixel per plot unit the three useful budgets are 0, 40 and 132. Below 40 the drawing answers neither question. At 40 it shows the closing direction. At 132 it can also show the speeds. The minimum can change after resizing because a chevron needs enough room to be legible.

- Supply 1–32 questions with unique IDs, each worth 1–255 points (default 1). An answer earns its weight once, only when every required subject is represented. `direction` requests the heading sector of each moving velocity subject. `speed` accepts speed bars or full velocity arrows. `original` requires the supplied encoding, including a path or a torque glyph. Each accepts 1–16 distinct IDs.
- `separation` takes two moving velocity subjects at distinct positions with the same latest observation time. It reports `closing`, `opening` or `level` for the local rate implied by their latest velocities. A level rate means zero instantaneous change. This is a property of the plotted positions and estimated velocities. It cannot predict a collision or recover a physical distance on distorted axes.
- `requires` names the evidence policy. `covered` tells you what the **drawing** supports, independently of what the source measurements reveal. `reading.glyph` names the selected shape. `reading.kind` keeps the requested encoding. Missing or incompatible inputs yield `unavailable`. An unrequested mark still occupies space. An `incomplete` cue cannot complete another answer within the chosen plan.
- The same options work with `layoutMotion`, `seriesMotion` and `physicsMotionRequest`. For a changing network, describe a narrowing gap between drawn nodes as a layout change. A projected node is evidence about that drawing.

### Why a direction can be enough

Imagine a line from A to B. How much of A’s motion points along that line? How much of B’s motion points back toward A? Add those inward components. A positive sum means closing and a negative sum means opening.

There are eight heading sectors. East includes slopes from −½ to ½. The northeast sector spans the rays (2, −1) and (1, −2) in plot coordinates. Reflections and axis swaps supply the others. The planner checks the two bounding rays of each sector against the line between the marks. The gap must close exactly when all four inward projections are nonnegative and at least one float’s two projections are strictly positive. Reverse the signs for widening. So a sideways boundary for one float is fine if the other must be moving inward. If both could move sideways, the gap could be level. The planner then requires the full arrows.

The [Lean proof](https://github.com/nteract/semiotic-math-lab/tree/main/experiments/semiotic-4/verification/motion-evidence) checks both directions of that rule for closed sectors with integer coordinates in a common unit and unrestricted positive speed factors. Every direction in a sector is a nonnegative blend of its boundary rays up to a positive scale. Projection distributes over that blend. The proof also constructs opposite outcomes when the two inward contributions have opposite signs. The host computes signs over the exact binary values of the supplied plot positions and estimated velocities. The [view recommender](insights.md) applies the same question about sufficient evidence to whole charts and linked arrangements. The proof covers the mathematical rule. Floating-point measurement, the Rust implementation and human perception each need their own checks.

### Which kind of interference?

With `questions`, the default policy first maximizes covered weight under the cue and ink limits. Among equally valuable plans it minimizes newly reserved grid cells, then stroke length, then cue count. Previous visibility and stable order break remaining ties. Selected strokes cannot share a cell, so their extra footprints add exactly. `selection.addedCells` excludes already protected marks. `selection.cellSize` gives the grid spacing in plot units.

Shorter strokes can cover more space. In one fixture two chevrons use 40 units of ink but reserve 46 new cells. A chevron and a narrow arrow use 54 units and reserve only 44. Set `minimize: "ink"` to prefer the shorter drawing, as the harbor comparison does. `evidence.frontier` lists the minimum ink for each gain in covered weight under either policy.

The exact search is bounded to 16 glyph alternatives, with at most one selected per subject. The shortlist ranks by total weight of relevant questions, subject priority, previous visibility and stable ID. It first offers one drawable option per subject, then fills remaining slots with alternatives. This can exclude useful combinations on larger charts. Narrow your questions and inspect `selection.shortlistedOut`.

### A reproducible comparison

The [motion measurement script](../scripts/measure-motion-evidence.mjs) varies eight baseline orientations, eight headings for each mark, four separations and three display scales. Speeds are 32 and 48 plot units per second. Both policies protect the same dots and permit two cues. The baseline requires two velocity arrows. The adaptive policy may substitute chevrons when the answer survives.

| CSS pixels per plot unit | Cases | Full arrows sufficient | Adaptive drawing sufficient | Additional answers |
| --- | --- | --- | --- | --- |
| 0.5 | 2,048 | 1,332 | 1,412 | 80 |
| 1 | 2,048 | 1,580 | 1,708 | 128 |
| 1.5 | 2,048 | 1,580 | 1,744 | 164 |
| Total | 6,144 | 4,492 | 4,864 | 372 |

The adaptive policy retained all 4,492 comparisons the baseline could draw. On those shared cases, total newly reserved area fell from 5,746,432 to 5,120,512 square plot units (10.9%). Stroke length fell from 521,072 to 448,088 (14.0%). Minimizing ink alone increased reserved area in 24 cases. Minimizing footprint removed those regressions in this sweep. The remaining 1,280 pairs need a different presentation or more space.

Run `node scripts/measure-motion-evidence.mjs` from the experiment after building the static host. These are deterministic geometry tests on simulated pairs. For a reader study, randomize order and orientation, compare full arrows and compact cues on matched questions, include chasing pairs and allow “cannot tell.” Measure wrong answers, false confidence, response time and speed misreadings separately. A compact picture that invites readers to infer equal speeds would fail that test.

[Kindlmann and Scheidegger’s algebraic approach to visualization](https://people.cs.uchicago.edu/~glk/pubs/pdf/Kindlmann-AlgebraicVisDesign-VIS-2014.pdf) asks which changes in data should survive a change in representation. Here the concrete test is whether removing magnitude can reverse an answer.

## Make replay optional

`"none"` keeps every frame still. The default `"system"` also starts still. A call to `replay()` plays only selected trajectories, once, with linear interpolation between observations. It preserves their relative start times and sample intervals. It declines playback under reduced motion, without browser animation support or when the combined interval exceeds one minute. Changing the system preference to reduce motion, calling `stop()` or updating the scene cancels playback. Call `dispose()` when the plot unmounts. Configure the underlying chart’s [animation](animation.md) separately.

[MotionGlyphs](https://bib.dbvis.de/uploadedFiles/EuroVis_MotionGlyphs_final.pdf) explores encoding movement in glyphs. [Xu and Padilla](https://vis.khoury.northeastern.edu/pubs/Xu2025ShiftingExpectationsEncoding/) found that explicit arrows helped readers interpret the direction of time in connected scatterplots. [Robertson and colleagues](https://www.microsoft.com/en-us/research/publication/effectiveness-of-animation-in-trend-visualization/) found benefits for static traces and small multiples in trend analysis. These findings motivate keeping the still picture available throughout replay. See [animation research](animation-research.md) for more on the limits of that evidence.
