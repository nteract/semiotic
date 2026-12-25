# First dashboard release candidate

**Status on 25 December 2026 — private rehearsal.** Use one recorded revision for the packages, reader exercise and evidence. Rebuild and rerun affected checks after a fix. Keep an earlier working V3 version available until the upgrade passes.

## Start a review

Use the `semiotic-4-review-kit` artifact from one green integration build and follow its [quick start](examples/review-kit/README.md). Each [author starter](examples/review-kit/author/README.md) builds from the enclosed private tarballs and saved server snapshots outside a checkout. The [facilitator guide](REGIONAL-SESSION.md) separates the answer key, notes and device profile from the reader site. The [delivery exercise](examples/frameworks/shipments/README.md) adds two experimental framework clients and a notebook comparison. Keep participant observations separate from automated checks. The five package versions are private previews. Retain the archive before it expires.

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
