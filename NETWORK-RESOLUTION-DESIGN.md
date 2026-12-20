# Network Resolution

The experimental [Network Atlas implementation](src/components/recipes/atlas/resolution/)
covers NR0–NR4. NR5 promotion remains deferred. The record below describes the
entry points, supported readers, evidence queries, publication adapter and tests.

The [October design and proposed acceptance criteria](https://github.com/nteract/semiotic/blob/f2f969ccf038fa862e3e82bd47cb1a14f1b9dd85/NETWORK-RESOLUTION-DESIGN.md)
are preserved at the 3.15.3 revision. The [supplied validation results](scripts/network-resolution/reference-results.json)
come from the reference implementation. The record below lists the checks run
against Semiotic separately. It keeps the original section number for existing links.

## 16. NR0–NR4 implementation record

The foundation was pinned to commit `01bd7270fe81b33d5b98834318584d6d40e24044`,
package 3.12.0. Before changes, `npm run check:network-atlas-acceptance` passed
252 tests across 22 files, the atlas fixture checker, and its TypeScript gate.
The supplied Python checker and original fixture source files were not present.
`scripts/network-resolution/reference-results.json` preserves the supplied report;
`fixtures.ts` explicitly reconstructs F01 from its description and edge ledger.
The authored reference pages reproduce all four supplied cycle/ownership ledgers.
Automatic detection also folds the eligible x–y serial interior on its first
folding page, so its intermediate counts differ from the authored partitions.
Its final domain view still has five blocks, seven boundary records, six
compatible bundles, and total cycle rank five. This distinction is tested.

The runtime is deliberately opt-in:

```tsx
import { prepareNetworkAtlas } from "semiotic/atlas/core"
import {
  prepareNetworkResolution,
  defaultResolutionView,
  traceComponentPort,
  exportResolutionEvidence
} from "semiotic/experimental/network-resolution"
import {
  ResolutionAtlasChart,
  BoundaryLoomChart,
  ComponentCutaway,
  NodeResolutionStrip,
  EdgeWitnessGlyph,
  resolutionChartProps
} from "semiotic/experimental/network-resolution/react"
```

Package review found that eager additions to `semiotic/atlas` and
`semiotic/atlas/core` exceeded their existing bundle budgets. The two experimental
entry points isolate that cost and keep stable imports within their existing
limits. No dependency or lockfile changed. Capability registration, stable chart
names in the server/MCP registry, and promotion remain NR5 work. For static SVG
and render evidence now, use `renderChartWithEvidence("NetworkCustomChart",
resolutionChartProps(props, "resolution-atlas"))`; the corresponding mode is
`"boundary-loom"`. The React readers add projection-aware tables and inspectors.

Contract refinements relative to the supplied standalone TypeScript:

- `pageRuleCounts` optionally batches consecutive rules into a displayed page;
  the counts must sum to `rules.length`. The default is one rule per page.
- `set-union/v1` references child sets without copying full membership into each
  ancestor. Expansion validates codecs, reference domains, and cycles.
- The sidecar retains an independent admitted source snapshot, section order,
  edge semantics, and observation coverage so it survives JSON/worker transport.
- Evidence queries return revision/scope/coverage envelopes. `getEdgeHistory`
  returns its history under `value`.
- Missing edge semantics keep records separate. Transitive subduing requires
  homogeneous semantics explicitly allowing the reachability reading. Witnesses
  replay through retained condensation relations; subdued edges remain owned.
- Views disclose projected records and exact per-page literal/component/omitted
  edge sets. Original-edge columns are the initial Loom format; parallel bundles
  remain available in the analytical ledger with exact endpoint pairs.
- Cutaway's `offset` selects an 8-by-8 matrix tile, traversing every egress tile
  before advancing the ingress tile. Missing, unqueried, ambiguous restricted
  parallel-edge evidence, and exhausted budgets remain unknown.
- Cutaway draws original internal connections and outside neighbors above the
  support result. One pair uses a compact verdict; multiple pairs use cells no
  larger than 34 by 32 pixels. Selecting a pair highlights its entry, exit, and
  exact witness edges. The evidence control switches between structural paths
  and observed journeys; changing the component resets the selection and tile.
  The drawing admits at most 32 nodes and 64 edges, discloses omissions, and never
  changes the scope of the support queries. Ambiguous observed edge identities
  highlight the known nodes without claiming specific parallel edges.
- Atlas groups with contiguous member rows use one capsule across section
  boundaries. Section membership appears in the label and tooltip. Gaps occupied
  by other groups require numbered parts with one canonical selection. Each part
  reports its local members; hover matches complete membership across generations.

The contiguous-section layout correction was checked in the shared React/static
Atlas renderer and the Novel Network Lab's Editorial view. Editorial has one
capsule with five members, eight internal edges, and Editing/Review attributes;
original boundary edges, self-loops, source selections, and cross-generation
highlighting are retained. Interrupted member rows still require separate spans.
Verification passed 52 focused unit tests, eight browser tests (including real
hover and selection after resize), source/docs type checks, targeted lint, and
the production library/documentation build.

Preparation is synchronous and browser-independent. Hosts can call
`handleResolutionRequest` in their existing worker or upstream process. Requests
and replies carry request ID, generation, source/base revisions, spec/input
hashes, and evidence-policy ID. Begin/cancel/publish functions prevent superseded
or cancelled replies from replacing the last coherent sidecar. Cancellation
prevents publication; hosts terminate their worker when they need to interrupt
CPU work. The library does not create a worker or fetch evidence automatically.
Only admitted/authorized source data belongs in the base atlas; evidence export
also accepts an authorization callback and refuses denied source records.

The source separation is analysis (`prepare`, `rules`, `plan`, `ownership`,
`cycles`), queries (`ports`, `witnesses`, `queries`), projection (`project`,
`glyphs`), geometry (the three layouts), and React readers. Layouts reuse existing
network scene primitives, pointer handling, selection provenance, and SSR.
Source metrics are never recalculated on resized geometry. Label pins expose
original-node portals, and local component inspection opens a separate Cutaway.
History tables retain original edge identity and classify each page's ownership.

Run the focused acceptance checks with:

```sh
npx tsc -p scripts/network-resolution/tsconfig.json
npx vitest run src/components/recipes/atlas/resolution
npm run check:network-atlas-acceptance
CI=1 npx playwright test integration-tests/network-resolution.spec.ts --project=chromium --workers=1
node --test scripts/network-resolution/package.test.mjs
node --import tsx scripts/network-resolution/render-editions.ts
```

The edition generator writes two SVGs, render/accessibility evidence packets,
and a reviewable HTML page to `/private/tmp/semiotic-network-resolution` by
default; an explicit output directory may be passed. The browser fixture is
`/network-resolution-examples/` on the integration Vite server, with `?mode=loom`
for the incidence reader. Both editions use the same prepared synthetic source.

The interactive documentation now includes **Charts → Network → Resolution
Atlas** at `/charts/resolution-atlas-chart` and **Boundary Loom** at
`/charts/boundary-loom-chart`. Run `npm run docs:dev` to explore them on port 3000.
Both pages expose representation selection, compact/zoomed views, original-edge
and group inspectors, single-pair and multiport Cutaways, structural/observed
comparisons, a missing-journey example, and JSON/SVG exports. Native
controls and source tables remain available alongside horizontally scrollable
drawings on phones.

The Cutaway/fragment review covers both documentation pages, the Novel Network
Lab's Editorial group, shared client/static layouts, canonical source selections,
the existing theme/appearance roles, and the ESM/CommonJS experimental entry
points. Regression coverage includes original node/edge hover, cell selection,
resize placement, unknown evidence, and numbered-part highlighting. Browser
verification also exposed pointer tooltips reopening after Escape; frame
keyboard dismissal now cancels queued pointer updates in network, XY, ordinal,
and geographic readers. Physics uses its separate semantic pointer handling.

This follow-up passed the 240-test resolution/lab/frame suite, the additional
20-test geographic/keyboard suite, and all 11 documentation browser tests. The
three new Cutaway/Editorial browser tests also passed three consecutive runs.
Source, test, and focused documentation type checks, targeted ESLint, custom
lints, the file-size gate, both package-entry tests, the production library
build, and the production documentation build completed successfully. The
file-size gate retains non-blocking warnings for existing large files. The
documentation build prerendered 326 routes and checked 1,138 JavaScript assets.

Verification includes exact edge ownership and nested transitions, prototype-like
IDs, malformed/stale inputs, 76 exhaustive small graphs / 499 connected
partitions, false quotient routes, mixed journeys, repeated occurrence offsets,
parallel-edge ambiguity, retained-DAG certificates, 20-of-200 projection coverage,
all Cutaway matrix tiles, JSON round trips, worker races/cancellation, static
render evidence and accessibility, real node/edge hover, tooltip placement after
resize and zoom/pan, and tooltip dismissal. No reader study, production-data
performance claim, or NR5 promotion follows from these checks. Large-scale
performance tuning, optimized crossings, and automatic worker scheduling remain
outside this implementation pass.

Completed verification for this implementation:

- The expanded network-atlas acceptance suite passed 284 tests across 26 files,
  its fixture checker, and TypeScript gate. The 32 resolution tests were also
  rerun after the final coverage change.
- Two Chromium tests passed against the built package imports, including real
  mark hover, tooltip placement and dismissal after resize and camera changes,
  original-edge inspection, and unsupported endpoint routes.
- Three documentation browser tests passed for both navigation paths, real
  mark hover after layout/camera changes, source-edge inspection, Cutaway scope,
  JSON/SVG exports, phone overflow, and automated accessibility. The documentation
  build, prerendered HTML, route metadata, sitemap entries, asset budgets, and
  protected-source checks passed via `npm run check:website-build:from-dist`.
  Focused page type checks and lint passed. This audit covers both readers and
  their shared demo, including the static and tabular export paths.
- Library and focused TypeScript checks, targeted ESLint, custom lints,
  file-size checks, chart-spec checks, and the production build passed.
- Stable API checks, package-surface checks, package smoke tests, two resolution
  export/bundle tests, existing bundle budgets, and the cold-consumer check passed.
  The cold-consumer helper's 21 tests passed; its generated report changed only
  the experimental export exclusions.
- The static edition generator completed successfully. Both editions contain
  data marks, retain all 18 projected edge records, and have no critical failures
  in the configuration accessibility audit. Manual accessibility checks remain
  unverified; this is not an accessibility certification.

The original Python reference checker could not be rerun because its code and
fixture sources were absent. The supplied report is preserved, and reconstructed
fixture comparisons are explicitly scoped above. NR5 checks and the full release
suite were outside the requested scope.

### Atlas hover and shared appearance follow-up

Atlas component hover now matches original node membership across all displayed
pages, including split visual fragments. Earlier components are matched directly
to the hovered members; later unions do not broaden the match back into unrelated
earlier components. Hover uses the frame restyle channel and does not rebuild
geometry or analysis. Leaving a mark restores its styles, including pre-existing
subdued edge opacity and linked selection provenance.

`ResolutionAppearance` supplies generation palettes, per-role styles or callbacks,
label styles, and selection opacity for both readers, Cutaway, and compact glyphs.
Generation colors use absolute ordinals and the full analysis domain retained in
the projection. Scheme names inherit `ThemeProvider.colors.sequential` (blues by
default); arrays and callbacks are explicit overrides. Text, surfaces, semantic
marks, and selection dimming use existing theme tokens. The network layout context
now forwards sequential and selection-opacity tokens in browser and static paths;
its optional type additions are reflected in generated API snapshots.

The related-surface audit covered Atlas, Loom, embedded and standalone Cutaway,
both glyphs, React/server SVG rendering, linked selection, palette changes, and
light/dark/high-contrast themes. Both documentation pages now use the documentation
theme, and Atlas includes a generation-palette control. Verification passed 81
focused unit tests across nine files, four documentation browser tests (including
canvas fill samples, real hover, dismissal, resize/zoom, and phone accessibility),
two package export tests, TypeScript, lint/custom lints, the production and
documentation builds, API snapshots, and existing bundle budgets.

### Boundary Loom connection colors

Loom now colors connections by endpoint ownership on the selected page: theme
secondary for intra-group edges and primary for inter-group edges. The same colors
apply to endpoint marks, self-loops, collapsed-group caps, and the legend. History
cells retain the classification for their own page. Tooltips report the applicable
page and classification. `appearance.edgeColors` overrides the two colors; the
shared override also applies to Atlas boundary edges and true self-loops.

The related-surface audit covered expanded/collapsed Loom geometry, all generations,
parallel edges, self-loops, history cells, selection restyling, Atlas edge marks,
and static SVG. Verification passed all 44 resolution unit tests, five documentation
browser tests (including sampled endpoint colors and real hover in both themes),
library/focused/documentation TypeScript, targeted ESLint, the custom lint gate,
and the production and documentation builds. No analysis rules or counts changed.
