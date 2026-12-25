# Semiotic 4 should keep readings consistent as data changes

- Status is **Proposed**. The [implementation backlog](../experiments/semiotic-4/BURNDOWN.md) tracks progress and evidence.
- [Visual learning principles](../experiments/semiotic-4/contracts/visual-literacy.md) describe the design goal behind these guarantees and how to review each frame with readers.
- Maintainer request, 11 December 2026. The decision concerns the Rust and Lean transition.
- Packed examples exercise [a live window](../experiments/semiotic-4/scripts/live-window-reading.mjs)
  and [a moving distribution](../experiments/semiotic-4/scripts/moving-bin-reading.mjs).
  [Observation continuity](../experiments/semiotic-4/contracts/continuity.md) extends
  that contract across frames. Its [packed example](../experiments/semiotic-4/scripts/check-continuity.mjs)
  follows one group through a split, a mixed cell, eviction and recovery as points.
  The remaining acceptance cases below are proposed work.

## Decision requested

Keep Rust as the owner of retained data and the meaning of a reading. Use
Lean to rule out specific ways a reader can be misled. Graduate v4 **one
reader task at a time**, with a reproducible history of changes and an
explicit list of supported delivery paths.

A reader should be able to point to a mark, reach it by keyboard, ask about
it, and return after a correction. Semiotic should be able to say **what was
measured, which observations support the answer, what changed and which
version the reader is looking at**. If the evidence runs out, the answer
must say where it runs out.

## Why change how we evaluate progress?

At `4fcc9aec3` the
[answer registry](../experiments/semiotic-4/packages/communication/capabilities.mjs)
listed 58 profiles with lookup, 56 with numeric comparison, one with a
sample threshold question and two with portable native source. The
[handbook](../docs/src/v4/chartSupport.js) assessed 62 of 64 chart and
frame routes as partial. These inventories count different things. A
registered capability, a v3 migration and a verified reader task each
need their own evidence.

Two failures show what chart counts and layout scores can miss.

1. **A sample disappeared.** At width 0.1, computing an end independently
   from the next start lost the binary64 value 0.6. A grid scan disagreed
   with both engines on 68 of 75 targeted histories. The
   [Rust change](https://github.com/nteract/semiotic/pull/1862) reduced this
   to zero. [Lean](https://github.com/nteract/semiotic-math-lab/pull/11)
   establishes the ownership rule given monotone endpoints and checked
   boundaries. The scan tests those engines on concrete inputs.
2. **A reading survived its value.** After resume, the table and citation
   showed mean 4, but the selected mark still carried 5 under the new
   revision. Restoring focus emitted events before the host had finished
   replacing the frame. The store compared IDs and a later update only
   changed the revision. The old package fails the
   [browser case](../experiments/semiotic-4/scripts/live-window-reading.mjs).
   Publishing all current cells together with the displayed revision
   fixes it without changing a component signature.

## The first release test

An operator asks **“Did any sample exceed 8, and is that the window I am
looking at?”** Use the public `mountLine`, `state`, `subscribe`,
`semanticScene` and `observeChartAnswer` APIs. The chart shows a mean,
keeps two windows and accepts late data. The stated intent is trend.

| Event | What the reader can inspect | What the system must establish |
| --- | --- | --- |
| Values 0 and 10 arrive in [0, 10) | Mean 5, two samples, partial | The range [0, 10] witnesses “yes”. One plotted window cannot yet show a sequence. |
| Pause and ingest 2 | The screen and focus still read 5 | The committed mean is 4. A request pinned to the old revision is stale. A new answer cannot annotate the paused picture. |
| Resume | Focus, selection, table, tooltip and citation read 4 | One coherent notification. The previous snapshot stays unchanged. The keyboard status reports the resumed selection. |
| A sample at time 21 advances time | The first window becomes complete | The chart now contains a sequence. Its intent report can change without reauthoring the request. |
| A late 20 arrives at time 4 | The same window now reads 8 from four samples | Complete describes the watermark. The keep policy still permits revision. The displayed mean alone cannot answer the sample question. |
| A third window enters retention | The first window leaves | Drop its selection. A complete lookup reports absence. Incomplete coverage cannot establish absence. |

The [packed check](../experiments/semiotic-4/scripts/check-chart-answers.mjs)
uses Canvas, SVG, real pointer and keyboard input, a reduced-motion case
and a bar replacement that reuses the same ID. Chromium, Firefox and WebKit
each passed. A separate run through the native MCP renderer checked 20
snapshots covering both late policies, both quantifiers and eviction.
Screen-reader usability still needs people doing the task.

A local math-lab prototype at `31ed804`, under
`experiments/semiotic-4/verification/reader-revisions`, models one inspection slot. Lean and nanoda
checked the invariant over arbitrary finite histories of pushes, rejection,
replacement, inspection, pause and resume. Replacement invalidates an old
generation even if IDs and revision numbers repeat. A replay also checked
28 concrete focus and selection equalities per browser. The replay trusts
the browser trace decoder and uses the table as a reference for the cells.
This prototype has no standing product certificate.

## A second release test for moving distributions

An operator asks **“Is this still the same interval, and how many observations does it contain now?”**
Three pieces of related work give us distinct tests.

| Prior work | Decision for Semiotic | Failure to catch |
| --- | --- | --- |
| [Object constancy](https://bost.ocks.org/mike/constancy/) uses a key to track a graphical element during change. | For a moving distribution, key the mark by both interval definitions and the group. Keep slot numbers local to the frame. | A selected bar silently becomes its neighbor as the grid slides. |
| [Vega-Lite selections](https://idl.uw.edu/papers/vega-lite) include a predicate that determines membership. | A lookup follows the same predicate. A citation also binds the revision and its measured value. | The same interval gains a contributor and retains yesterday's annotation. |
| [Olli](https://vis.csail.mit.edu/pubs/olli/) gives screen reader users a navigable representation. | Test the table, keyboard cursor, spoken status and chart answer across an update. | An operator moves through the paused chart and hears values from an unseen revision. |

Try the [lookup example](../experiments/semiotic-4/contracts/chart-communication.md#following-a-moving-bin).
With a capacity of five, the bin `[1, 2)` moves from slot 1 to slot 0 when
3 and a second 1 arrive. The monitored count rises from one to two.
During a pause the old value stays inspectable. An answer about the latest
commit can explain the new value and the omitted observation, but cannot
paint it onto the old chart. Resume refreshes the keyboard reading once.
If that interval disappears, clear the selection. An automatic rebin which
changes only the inclusion of an endpoint also changes membership.

This gives an intent rule we can apply immediately. **Lookup follows an
interval. Monitoring names the revision that changed.** A transition may
move a matched interval to its new column. It cannot imply continuity when
membership changes. This is a constraint on every motion policy, including
the still path. The current implementation does not infer an operator's
intent or choose a new policy from it.

The same reasoning yields a [Rust optimization](../experiments/semiotic-4/crates/static/src/count.rs).
After eviction, a trailing grid can reuse occupied totals on retreat when
every survivor was counted. Otherwise the chart must consider rows that
were out of view. Evicting 2 from a window containing 2 followed by 10,000
ones, then adding another 1, reduced `work.binWrites` from 20,002 to 4
with three unit bins. This counts bin mutations. It says nothing about
total frame time. With survivors −1 and 1, a blind shift loses −1.

The math lab's `verification/moving-bins` prototype proves equality with
a fresh bounded scan after classification into global interval numbers.
It preserves row multiplicity and payloads. A kernel replay checked all
cells and totals across 14 integer-grid snapshots in each of Chromium,
Firefox and WebKit. The browser also exercises decimal edges, automatic
widths, group keys, keyboard interaction and live-region text. The proof
assumes correct classification and previous counts. Binary64 arithmetic,
the browser bindings and actual screen reader speech remain outside it.
This is local evidence pending independent review and certification.

## Responsibilities and the boundary between versions

| Owner | Owns | Acceptance rule |
| --- | --- | --- |
| Rust, native and WASM | Admission, event time, retention, statistics, identity, projection, natural reading order, constrained layout and the evidence for each decision | Equivalent input histories yield equivalent readings under the declared ordering, retention and numeric rules. A refused batch leaves the previous history intact. |
| Host and framework adapters | Scheduling, presentation, hit testing, focus, DOM, status messages, motion preferences and cleanup | After a frame is installed, publish its identity and readings together. A dropped paint may skip intermediate frames. It cannot skip accepted data. |
| Communication package and MCP | Structured questions, coverage, citations, annotation validity and explicit abstention | A model may propose intent and questions. A deterministic evaluator checks typed IDs, scope, unit and revision before returning a fact. |
| Math lab | Small specifications, checked policies, implementation proofs where extraction works, adversarial oracles and replay | Each claim names assumptions, source and tested binaries. A counterexample must fail the corresponding gate. |

Use the [existing semantic scene](../experiments/semiotic-4/contracts/semantic-scene.md)
and bounded pages. Keep native and worker state near the data. Send changed
IDs and query witnesses on demand. Avoid serializing a full scene on every
animation frame.

A mounted reading needs the owner, generation, source revision, typed ID,
and the unit it denotes. For a changing bin, the interval or group matters
even when the slot ID stays the same. A sequence index is local to its
revision. A standalone artifact with a null revision needs its own source
identity before reuse.

**Committed** is the latest accepted state. **Presented** is the state a
reader can inspect. A point moving between two positions is visual feedback,
never a new sampled value. `state().presentationRevision` counts notifications,
so it cannot identify a data snapshot. A client asking about the screen can
pass the displayed `state().sourceRevision` as `expectedRevision`, retain the
generation, and discard the result if either changed while awaiting it.
Use the host's revision check again when attaching an answer. A client
asking for the latest data can instead label any difference from the screen.
When a host cannot establish presentation, restrict the claim to the source.

The experimental [linked reader](../experiments/semiotic-4/contracts/chart-communication.md#read-a-linked-dashboard)
now checks the displayed generation and revision of each view against one
publication of the group. Applications still coordinate the writes and
identify the ledger edition. [Browser tests](../experiments/semiotic-4/scripts/check-linked-recovery.mjs)
exercise rejection and replacement with repeated counters. These are
executable checks of the host protocol. A proof of the protocol remains open.

## Which work deserves Lean?

Choose a proof when the property is consequential, has a precise failure
and can be connected to the executable. Preserve the
[existing distinctions between model, replay and tests](../experiments/semiotic-4/contracts/formal-claims.md).

| Priority | Law to establish | How to make it fail |
| --- | --- | --- |
| 1. Revision consistency | For every accepted history, each reported mark resolves to the same cells in the presented generation and revision. A blocked or rejected presentation preserves the previous reading. No expired answer can attach to a reused ID. | Keep the ID and change the cells. Deliver an old worker response after replacement. Pause across eviction. |
| 2. Honest aggregation and answers | Tumbling counts conserve admitted observations. Each hopping window counts exactly its members. For nonempty windows, “any above” uses the maximum and “all above” uses the minimum. Two completions of a partial page that disagree require abstention. | Split a boundary, substitute the mean for the maximum, remove a range, or hide the maximum on a later page. |
| 3. Reachable evidence | A finite reading order visits each eligible item once. Next and previous agree across page boundaries. An omission is either discoverable with a reason or outside the stated scope. | Drop one item, introduce a cycle, collide numeric 7 with string "7", or point to an old page. |
| 4. Intent under change | A chosen candidate respects hard constraints, explicit settings and declared priorities among the feasible candidates examined. Reduced motion preserves the final reading. | Override an authored setting, pick a dominated option, erase the only cue in still mode, or change a count during relayout. |

Next, combine that prototype with the lab's
[worker frame history](https://github.com/nteract/semiotic-math-lab/tree/5b100cecba91ebae0c567bd758db64b3f1c09f34/experiments/semiotic-4/verification/worker-frame)
and the [answer policy](../experiments/semiotic-4/packages/communication/grounding.mjs).
Include asynchronous delivery, rejection of stale replies and disposal.
Replay actual subscriber histories. A policy emitted into the runtime must
reproduce byte for byte. A separate model needs tests of the translation
from real values. Keep theorem mutations, an independent kernel check and
exact candidate provenance in CI.

Human comprehension, beautiful movement, compatibility with a particular
screen reader, and the quality of a model's proposed question need task
observations. A proof about ordered candidates cannot settle them.

## Make intent change behavior predictably

The [current intent report](../experiments/semiotic-4/contracts/intent.md)
already distinguishes aims the data supports from settings the engine can
choose. On a line it can report an absent sequence. It does not currently
choose the motion or announcement policy. The next design step is to use
that evidence during updates.

1. Preserve data meaning, explicit author choices, user motion preferences
   and access to focused evidence. If they conflict, explain the conflict
   and keep the last valid reading.
2. Try the existing presentation first. Among feasible alternatives, rank
   the stated aims in order. Keep the current one on ties. Penalize movement
   of matched marks using the [stability measures](../experiments/semiotic-4/contracts/temporal-stability.md).
   Reconsider when data, space, task or audience changes. Never quietly
   change units or swap chart families under the reader.
3. For trend, preserve gaps and time order. For lookup, keep a selected
   identity reachable through sorting and resize. For monitoring, expose
   changes in threshold truth and late corrections in text. Allow pausing
   and a still path. Announce meaningful changes at a reader-controlled
   cadence. Test whether readers notice a correction without losing place.
4. Report the chosen setting, the reason, the aim that yielded and the
   feasible alternatives examined. Test near ties by alternating small
   changes. Count layout switches and focus losses as well as displacement.

## Graduation and compatibility

Leave v3 available for tasks whose evidence is incomplete. Preserve high-level component props,
serialized requests and framework handles. The experiment's internal owners
can evolve independently. Keep provider code, optional animation and proof
tooling out of the default rendering path. A new public field or a changed
default requires a separate compatibility decision.

| Next consumer task | Evidence needed before recommending migration |
| --- | --- |
| Monitor a live window | Run the history above with missing values, both late policies, invalid batches and replacement. Compare native, WASM, the mounted chart and a native MCP snapshot. Match counts and typed citations exactly. State the tolerance for each floating statistic. |
| Inspect a moving distribution | The packed test covers changing slots, hidden observations, pause, resume, stale answers and a selection moving from row 101 to row 100. Reader trials for rebinning and recovery remain open. |
| Follow one connection through relayout | Preserve edge identity through resize and an interrupted transition. Compare endpoint evidence, keyboard path, pointer hit, reduced-motion result and the reported intent tradeoff. |

Each migration decision should link a failing v3 or earlier-v4 case, its
fixed trace, the exact proof scope, named delivery paths, measured cost and
remaining limits. Keep the existing [solver graduation gate](../experiments/semiotic-4/graduation/README.md)
for solver changes. Run the consumer checks even when the solver bytes stay
identical. Avoid a composite readiness percentage.

Reuse the [original evaluation targets](https://github.com/nteract/semiotic-math-lab/blob/5b100cecba91ebae0c567bd758db64b3f1c09f34/rfcs/001-semiotic-4-rust-lean-evaluation.md#adopted-engine-thresholds).
Measure cold first usable render and p95 interaction latency against the
TypeScript control on fixed devices and histories, with a 10% target margin.
Count transferred bytes including WASM, memory after repeated disposal and
retention, and time from accepted push to an inspectable frame. Show a
material win such as 25% less time or memory on a high-volume workload, or
document the verification or native-delivery benefit and its browser cost.
These remain migration targets.

As a check on the cost of this particular host fix, I ran
[`check-line-canvas.mjs <static-host.tgz> --measure`](../experiments/semiotic-4/scripts/check-line-canvas.mjs)
three times per build on arm64 macOS 26.6.2 with Playwright 1.64.1 Chromium.
The table reports the median of the three p95s in milliseconds. Each run
used 512 retained rows, six warmup pushes, 30 measured pushes per renderer
and no animation.

| Renderer | Build | Push | Push through two animation frames |
| --- | --- | ---: | ---: |
| Canvas | `4fcc9aec3` | 8.6 | 33.4 |
| Canvas | `9b8ea9b2b` | 8.3 | 34.7 |
| SVG | `4fcc9aec3` | 7.9 | 33.6 |
| SVG | `9b8ea9b2b` | 7.9 | 34.1 |

The packed host's `dist/host.js` grew by 321 bytes at gzip level 9.
The two-frame times went up slightly and varied between runs. This small
comparison between two v4 builds cannot establish a speed advantage or
measure assistive technology latency.

Before recommending a task, require zero contradictory readings, silently
lost accepted observations, stale callouts or unreachable eligible items
on its declared fixtures. Record keyboard-only and screen-reader task
outcomes separately, including whether the reader noticed the late correction.
Publish the limits alongside the example. Keep the v3 path visible until
that evidence exists.
