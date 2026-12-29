# First dashboard release candidate

**29 December 2026 · Continue private testing. Hold the release tag.** The dashboard passed the technical rehearsal. No independent author, physical phone, screen-reader participant or return visit was observed on this build. The [remaining sessions and decision](BURNDOWN.md#dashboard-candidate) are still required. Keep an earlier working V3 version available until the upgrade passes.

## Tested build

The [green integration run](https://github.com/nteract/semiotic/actions/runs/52614879755) produced [review kit 18185911587](https://github.com/nteract/semiotic/actions/runs/52614879755/artifacts/18185911587) for `4359418adbf8baf1a6d840294cde713073dfe6f3`. The archive digest and all five package digests are in the [profile record](evidence/dashboard-profile-2026-12-29.json). The author, facilitator and shipment stamps agree. [Standing certification](https://github.com/nteract/semiotic/actions/runs/52614879733) and a fresh online check confirmed that the [lab receipt](https://github.com/nteract/semiotic-math-lab/actions/runs/52596200674) for `5dc2e557` covers all 19 unchanged solver families, including axis labels. The receipt covers the listed mathematical claims only.

| Exercise | Result on the saved kit |
| --- | --- |
| Clean upgrade | Outside the checkout with Node 22.23.2 and an empty npm cache, both starters built with 3.15.3 and again after uninstall and `npm ci`. React used five preview packages, JavaScript four with no React dependency after removal. Both loaded the two chart engines. Rejecting `valueFormat`, removing it and then removing v3 preserved every converted row and contributor. Gift stayed at zero and Pending was omitted. |
| Correct and undo | South led $154 to $150. Moving the refund from North on March 2 at −$5 to South on March 3 at −$7 put North ahead $155 to $147. The selected day stayed March 2, the order followed Refund and South stayed selected after reordering. Both clients kept keyboard focus on the available action and restored the original reading on undo. |
| Refusal and export | A broken engine, duplicate IDs or plausible rows with the wrong contributors kept the last complete report. Retry restored that report with selections cleared. A reader who moved to the download kept focus there. Original, corrected and restored SVG downloads matched the corresponding server bytes. |
| Rendering and access | Chromium 156.0.8078.4, Firefox 157.0 and WebKit 27.2 each passed 48 Canvas and SVG comparisons against native evidence and PNGs. Both clients passed server fallback, hover, dismissal, resize and keyboard checks. The reader page passed emulated touch, focus removal, filter text and delivery transfer. Actual gestures, speech and comprehension remain unobserved. |

### Six report replacements

On an Apple M3 Pro running macOS 26.6.2, each fresh Chromium process loaded 10,000 orders and replaced the linked report six times at 1×. Three ordinary runs and three separate instrumented runs recorded 15 checkpoints apiece. [Method and reproduction](contracts/v3-react-profile.md#memory-during-replacement) · [Samples](evidence/dashboard-profile-2026-12-29.json) · [Timing warnings and raw traces](evidence/release-timing.md#dashboard-replay)

| Measurement | Observed result |
| --- | --- |
| Summed process RSS, ordinary runs | 296.34–296.48 MiB before mount, 460.78–461.78 MiB sampled peak, 408.66–409.64 MiB after disposal. Shared pages can be counted twice. |
| Graphics, separate runs | GPU allocator peaks of 20.63–23.08 MiB. Detailed dumps raised peak process RSS to 702.50–708.44 MiB. Use the ordinary runs for process comparisons. |
| Staging and interaction, ordinary runs | The 18 replacements took 87.26–96.26 ms through a verified linked reading. The 21 keyboard selections took 12.7–30.7 ms through the second animation frame, median 25.0 ms. |
| Teardown | Synchronous disposal took 2.0–2.9 ms in ordinary runs. All six runs returned to zero canvases and zero DOM listeners. The two engines retained 31.19 MiB of linear memory for reuse. |

These are sampled desktop measurements. Spikes between stages, phone memory pressure and touch latency remain unknown. Repeat the [device exercise](REGIONAL-SESSION.md#device-profile) before setting a mobile budget.

## Start a review

Use one green `semiotic-4-review-kit` throughout and follow its [quick start](examples/review-kit/README.md). Each [author starter](examples/review-kit/author/README.md) builds from the enclosed private tarballs and saved server snapshots outside a checkout. The [facilitator guide](REGIONAL-SESSION.md) separates the answer key, notes and device profile from the reader site. The [delivery exercise](examples/frameworks/shipments/README.md) adds two experimental framework clients and a notebook comparison. Keep participant observations separate from automated checks. The five package versions are private previews. Retain the archive before it expires.

The kit above predates the observer checkbox for unaided recall. If using that kit, record whether the question preceded reopening in the private notes. Keep results from different builds separate. Rebuild and rerun affected checks after a fix.

## Support decision

Offer the [dashboard migration](contracts/v3-react-profile.md#dashboard-candidate-scope) for line, single-series bar and scatter, with a stable order ID. Use `@semiotic/migrate/v3` for the supported prop subset, `@semiotic/static-host` for line and bar and `@semiotic/scatter-host` for scatter. In React 19.3 use `@semiotic/react/static` and `@semiotic/react/scatter`. Bundle the matching host core and WASM. Keep app code off the shared core's internal modules.

The supported exercise includes server images and tables, SVG download, Canvas and SVG readings, direct JavaScript mounting or React hydration, keyboard, touch, hover, resize, linked selection, correction and retry. The [defaults and errors](contracts/v3-react-profile.md#dashboard-defaults-and-errors) apply. Keep record disclosure opt-in. An unsupported conversion must explain what to change or when to keep V3.

Label grouped and stacked bars, other chart families, broader framework and language bindings and automated explanations experimental for this release. Keep working V3 routes for features outside the pilot. The chart inventory, model scores and proof counts measure different things and cannot qualify a dashboard on their own.

## Decisions before tagging

| Requirement | Evidence today | What holds the candidate |
| --- | --- | --- |
| Package upgrade | [Independent private builds](contracts/v3-react-profile.md#compatibility-across-releases), clean installs with and without V3, prior host refusal and recovery | Repeat the clean starter install with an independent author and the exact artifacts selected for tagging. Block wrong bytes, missing peers, multiple cores, stale or partial charts and unsupported options silently changing the reading. Keep a public cross-release compatibility claim open until independent releases exist. |
| Correctness | Native and packed browser comparisons, linked report recovery and [standing certification](contracts/formal-claims.md) | Require green CI, the current receipt, an unchanged answer across the supported renderers, and no unresolved loss of data, focus, selection or export. Reproduce findings across both clients. |
| Performance | [Repeated controls](evidence/release-timing.md) and [memory workload](contracts/v3-react-profile.md#memory-during-replacement) | Keep existing graduation limits. Reproduce a suspected regression on a clean build against its base. Investigate a repeated frequency warning on that frame and check actual traces before attributing it to code. Resolve a reproducible user-impacting slowdown, crash or unbounded growth before tagging. Capture peak memory on target hardware. |
| People | [Reader and author protocol](REGIONAL-SESSION.md), offline collection and automated rehearsals | Observe an independent author install and a reader on physical touch and with speech. Record the first answer, correction, transfer and later recall. Fix and retest wrong readings, blocked critical tasks and inaccessible recovery. Record assistance, untested steps and remaining limitations. |

Record the tested revisions, browser and device versions, workflow links, measured peaks with method, unresolved findings and final decision in the candidate PR. Keep consent records and individual notes private. A pilot decision does not authorize publishing artifacts to a registry or changing the V3 default.
