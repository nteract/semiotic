# Semiotic 4 remaining work

**The first dashboard release candidate needs an estimated 6–12 person-days**, plus scheduling a return visit and fixing any blockers the review uncovers. The [candidate scope](RELEASE-CANDIDATE.md) covers line, single-series bar and scatter in JavaScript and React. Start booking the author, touch and screen-reader sessions first.

| Work | Person-days | What determines the schedule |
| --- | ---: | --- |
| [Dashboard candidate](#dashboard-candidate) | 6–12 | One build, independent participants, target devices and certification |
| [Next chart changes](#next-chart-changes) | 6–12 | Three independently shippable features |
| [Migration and rendering](#migration-and-rendering) | 22–42 | Clean upgrades and agreement across runtimes |
| [Networks, maps and motion](#networks-maps-and-motion) | 31–58 | Matching geometry, interaction and still output during updates |
| [Live data and linked views](#live-data-and-linked-views) | 25–50 | Keeping records, selections and exports consistent |
| [Chart choice and reader studies](#chart-choice-and-reader-studies) | 21–42 | Unseen tasks and independent readers |
| [Additional Lean verification](#additional-lean-verification) | 20–40 | Model boundaries and executable counterexamples |
| **Total including the candidate** | **131–256** | Excludes [conditional work](#conditional-work) and fixes discovered during review |

These are planning estimates for one experienced contributor, including focused tests and documentation. Count hands-on time only. Scheduling, CI queues and external review add elapsed time. **Low** means a local change or repeatable check. **Medium** spans components or requires a supervised exercise. **High** crosses runtimes, changes state during updates or requires a new model. Only the first section gates the dashboard candidate.

## Dashboard candidate

| ID | Remaining work, in order | Days | Complexity |
| --- | --- | ---: | --- |
| P1 / M3 | Get the candidate build green. [Certify the axis-label changes](graduation/affected.mts) in the math lab, refresh the [receipt](contracts/formal-claims.md#whether-the-certification-still-stands) for that runtime and keep the matching [review kit](examples/review-kit/README.md). | 1–2 | Medium |
| M1 / M2 | Observe an independent author install the [JavaScript and React starters](examples/review-kit/author/README.md), upgrade from v3 and recover from an unsupported option. Record missing dependencies, confusing defaults and any help required. | 1–2 | Medium |
| H1 / H2 | Run the [regional exercise](REGIONAL-SESSION.md) on a physical phone and with a screen-reader user. Capture the first answer, refund correction, filter announcements, focus after removal, transfer to another ledger and unaided recall on a later visit. | 2–4 | High |
| S1h / P2 | Profile six report replacements on target hardware. Record peak process and graphics memory where measurable, teardown and interaction latency. Reproduce repeated timing warnings against the base with [raw traces](evidence/release-timing.md). | 1–2 | Medium |
| M4 | Compare the corrected reading, selection, focus and download in both clients against server output. Record the build, checks, participant findings, limits and go/no-go decision in the candidate PR. | 1–2 | Low |

**If a session exposes a wrong reading, lost data or focus, inaccessible recovery, blocked install or reproducible slowdown, hold the candidate.** Budget 1–3 additional days per local fix or 3–10 per cross-runtime fix. Rebuild and repeat affected checks and sessions.

## Next chart changes

| ID | Remaining work | Days | Complexity |
| --- | --- | ---: | --- |
| C2n | Add a fixed-width context panel beside the main chart with independent above/below positioning on phones. Keep [reading order and keyboard focus](contracts/interaction.md#responsive-small-multiples) through resize. | 2–4 | Medium |
| O6 | Allow custom browser tick labels on histogram, heatmap and waterfall axes. Check collisions after resize and preserve [raw intervals and portable export labels](contracts/chart-updates.md#dates-and-currency-on-bins-and-balances). | 2–4 | Medium |
| F1 | Support custom node labels on chord, tree and hierarchy charts. Check long names, overlap, keyboard access and the text available to static renderers. | 2–4 | Medium |

## Migration and rendering

| ID | Remaining work | Days | Complexity |
| --- | --- | ---: | --- |
| M1 / M2 | Compare [released v3 tasks](contracts/v3-react-profile.md) for grouped and stacked bars, distributions, bins and connected scatter. Test omitted rows, defaults, clipping, ref updates and refusals. Identify which conversions authors actually need. | 4–7 | High |
| M3 | Rehearse upgrades and cleanup in Vue, Angular, Svelte and Web Components. Repeat the [delivery correction](examples/frameworks/shipments/README.md), resize and recovery with the same routes in each host. | 4–8 | High |
| M3 / M4 | Exercise clean Rust, Python and Node installs and MCP requests. Compare changed rows, rejected inputs, SVG, PNG and citations on the same fixtures. | 4–8 | High |
| M4 | Compare Canvas, SVG, server output and hydration at additional device scales for the proposed chart families. Check theme, text, clipping and fallback behavior. List unsupported paths before extending support. | 3–6 | Medium |
| M4 / C3 | Carry more [annotation types and automatic placement](contracts/annotations.md) through server output, hydration and export. Test subjects near plot edges and IDs that disappear. | 4–8 | High |
| M2 / P2 | Benchmark the same v3 and v4 dashboard on fixed devices. Compare download size, memory after disposal and time from push to an inspectable frame, including worker scatter on phones, Firefox and WebKit. | 3–5 | Medium |

## Networks, maps and motion

| ID | Remaining work | Days | Complexity |
| --- | --- | ---: | --- |
| F1 | Add Sankey node alignment and source-to-target gradients. Verify return links and static exports. | 3–5 | Medium |
| F1i | Add vertical time and tapered transfers to [Process Sankey](contracts/network-author.md#following-transfers-through-time). Check stock, gap boundaries and edge picking in both orientations. | 4–7 | High |
| F1 | Expose flow particles on mounted chord, Sankey and process charts. Keep direction and amount readable with motion disabled. | 4–8 | High |
| F1f | Add geographic flow trails that follow projections through zoom, pan, resizing and the date line. | 4–8 | High |
| F1 / S1 | Interpolate tree branches, chord ribbons and rerouted links between layouts. Keep endpoints attached during interruptions and use [whole-scene transitions](contracts/animation.md#complete-scenes) when correspondence is ambiguous. | 6–12 | High |
| F1 | Add continuous orbit rotation with pause, reduced motion and accurate hit testing. | 3–5 | Medium |
| F1 | Expose force simulation controls for [custom networks](examples/network-recipes/README.md). Check restart, drag, iteration limits and disposal on a physical device. | 4–8 | High |
| S2 | Test [still motion cues](contracts/motion-annotations.md) for speed, direction, trajectory and rotation. Suppress or simplify cues that hide dense marks. | 3–5 | Medium |

## Live data and linked views

| ID | Remaining work | Days | Complexity |
| --- | --- | ---: | --- |
| O4b / C1b | Bind [histogram and heatmap contributors](contracts/chart-updates.md#tracing-a-bin) to one dashboard snapshot. Export the trace natively and reject stale records after correction or rebinning. | 4–8 | High |
| S1 | Follow one corrected connection through stacked bars, Sankey, map and tree under bounded retention. Measure movement, preserve identity and explain when the layout must change. | 6–12 | High |
| O2 / S1 | Extend event-time windows to multiple series. Test late and duplicate arrivals, gaps, hidden series, eviction and replay together. | 5–10 | High |
| C2 | Test linked totals against additional aggregate inputs. Distinguish an omitted record from a zero and require explicit mappings when membership is ambiguous. | 2–4 | Medium |
| P2 | Repeat missed and falsely flagged timing cases at both sample sizes on fresh runners. Check order effects and intermittent single-frame regressions before proposing any change to graduation limits. | 3–6 | Medium |
| C3 | Let an annotated trend open as a chart and return to the original mark. Preserve evidence, custom geometry, hit area, selection, accessible text and export. | 5–10 | High |

## Chart choice and reader studies

| ID | Remaining work | Days | Complexity |
| --- | --- | ---: | --- |
| A1 | Extend MCP generation, inspectable answers and editable source to more chart families. Run first attempts from clean installs and check drawn marks, generated code and refusals. | 5–10 | High |
| A1g | Challenge [ledger answers](../../evals/v4-ledgers.md) with unseen examples, image-only arithmetic and missing or ambiguous IDs. Score claims, citations, abstentions and repairs separately. | 3–6 | Medium |
| I2 | Rank [view arrangements](contracts/insights.md) as data, intent and reader skill change. Compare answer loss and switching cost on unseen cases before choosing a policy. | 5–10 | High |
| H1 / I1 | Run a separate reader study on [findings](contracts/insights.md) and [provisional data](ENCODING-REVIEW.md). Compare accuracy, time, confidence and later transfer with and without visual cues. | 3–6 | Medium |
| I3 | Test whether a [familiar chart](contracts/chart-metaphors.md) helps readers learn a less familiar one. Check for misleading analogies and retry without the teaching example. | 3–6 | Medium |
| F2 | Compare the watermark, Crucible and distribution examples in motion and at rest. Record which comparisons readers gain or lose during playback. | 2–4 | Medium |

## Additional Lean verification

Each estimate includes a bounded model, counterexamples and replay against runtime output. Follow the [reader guarantees proposal](../../rfcs/001-semiotic-4-reader-guarantees.md#which-work-deserves-lean) and state the limits of each claim.

| ID | Remaining claim | Days | Complexity |
| --- | --- | ---: | --- |
| P1 | A paused, refused or replaced view cannot attach a stale answer to a reused ID. Include late worker replies and eviction. | 6–12 | High |
| P1 | Window counts match admitted records, and partial evidence forces abstention when omitted rows could reverse the answer. | 5–10 | High |
| P1 | Every eligible item is reachable exactly once through paged navigation. Forward and backward traversal agree and omissions have reasons. | 4–8 | High |
| P1 / I2 | After I2 defines switching costs, prove the planner respects explicit constraints and chooses a best feasible plan within its stated search space. | 5–10 | High |

## Conditional work

| ID | Trigger and next step | Days | Complexity |
| --- | --- | ---: | --- |
| M3 | When two independent public releases exist, test mixed versions, upgrade, refusal and rollback before promising cross-release compatibility. | 2–4 | Medium |
| M2 | If readers need the [archived Flow Circuit](../../docs/src/v4/archive.js) interval reader, validate the use case and prototype separate observed, modeled and missing intervals. | 3–6 | Medium |
| P1 | If a task needs floating-point guarantees beyond the [exact arithmetic models](contracts/formal-claims.md), bound the inputs and rounding error for one aggregate before estimating a general proof. | 3–5 | High |
