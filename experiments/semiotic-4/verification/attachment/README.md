# Framework chart attachment lifetime

React, Vue and Angular use one attachment function for Histogram, Heatmap, Waterfall and the named Line and Scatterplot adapters. Each invocation has its own surface, owner slot and lifecycle. The host starts mounting immediately. The application can unmount it while the owner or its readiness promise is still pending. [Production attachment](../../packages/layout-feed/attachment.mjs)

## What the kernel checks

The model takes arrivals, readiness, rejection, error notification and detach in arbitrary order. An induction covers every finite event history, including every finite prefix of an unbounded stream. [Lifecycle and proofs](Attachment.lean)

| Guarantee | Theorem |
| --- | --- |
| Each attachment acquires, releases, publishes, clears, reports an error and removes its surface at most once. Acquisitions minus releases count exactly the live owner. Publications minus clears count exactly the visible handle. | `lifetime_accounting` |
| A handle can be published only when an accepted owner signals readiness. A pending failure can report once. Success and failure cannot both be delivered. | `notification_gates`, `ready_and_failure_exclusive` |
| Detaching twice is equivalent to detaching once. After detaching, any sequence of late events leaves publications, clears, error reports and surface removals unchanged. | `detach_idempotent`, `detach_quarantines` |
| If an owner arrives after cancellation it is released in that same transition. The final ownership ledger equals the one for an owner that arrived immediately before unmount. | `cancelled_arrival` |
| Interleaving two attachments gives exactly the result of delivering each attachment its own ordered subsequence. | `independent_attachments` |

These are safety claims. Eventual resolution of a third-party promise requires a progress assumption about that promise. The proof counts requested effects at transition boundaries. A user callback can throw, and a browser controls when promises and DOM changes become observable.

## How the guarantee reaches the shipped code

Lean emits the initial phase and the JavaScript transition table directly from the function used in the theorems. The emitter enumerates all seven phases and five events. Three further theorem roots check the enumerations and wire-name uniqueness. Omitted table cells mean the state stays unchanged and emits zero effects. CI compares the generated section byte-for-byte with the production source and checks the source each of the three frameworks packages. [Emitter](Emit.lean) · [Binding check](bind-table.mjs)

The JavaScript interpreter commits the next phase before invoking callbacks and removes the owner from its slot before disposal. Its effect handlers translate releases into `dispose()`, notifications into callbacks, and removals into DOM operations. A focused native-Promise test exercises replacement, readiness failure, unmount re-entered during release, and disposal exceptions during failure and teardown. The interpreter observes the readiness promise even for an owner delivered after unmount. If mounting and disposal both throw, the error callback receives both causes in an `AggregateError`. The packed consumer test still covers real DOM, hydration, WASM and framework mounting in Chromium. The older scatter and static compatibility entry points have separate attachment code. Their packed browser tests exercise a clear callback that re-enters teardown, a throwing disposer, and fallback visibility when a replacement mounts. [Scatter compatibility](../../scripts/check-browser-host.mjs) · [Static compatibility](../../scripts/check-static-host.mjs) [Interpreter probe](check-binding.mjs) · [Packed clients](../../scripts/check-framework-chart-feeds.mjs)

## Reproducing the check

From the experiment root, with Node, the pinned Lean 4.36.0 toolchain and the experiment's independent checker on the path, run the gate.

```sh
bash verification/attachment/check.sh
```

After changing the lifecycle function, regenerate the embedded table with `bash verification/attachment/check.sh --write`, then run the default read-only check. The gate audits the permitted axioms of every exported root and sends the declarations and their dependencies to nanoda. [Audited roots](Audit.lean) · [Independent checker](../recheck-export.sh)
