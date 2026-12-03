# Which worker frame reaches the chart

A worker can accept several commands before the browser displays their results. The **committed revision** is the newest revision the host has learned from a command receipt or a coherent worker reply. The **presented revision** identifies the base scene currently shown, including the data used by the accessible table. A command can finish while these revisions differ. [Public worker contract](../../contracts/browser-host.md)

## A missing base and a real recovery

Suppose the chart displays revision 4 and has a receipt for revision 5. It asks the worker for a frame based on 4. A delta that claims base 99 and target 100 cannot be applied. Injecting that mismatch into a genuine reply in the previous packed worker changed the public committed revision to 100 and rejected the caller waiting for 5.

With the checked admission rules, this sequence proceeds as follows.

| Event | Committed | Presented | What the caller sees |
| --- | ---: | ---: | --- |
| Command receipt for 5 | 5 | 4 | The old chart stays visible. A caller can wait for 5. |
| Wrong-base delta claiming 100 | 5 | 4 | The host requests a full scene. The wait remains pending. |
| Full scene for 5 on the new request | 5 | 5 | The chart and table show revision 5. The wait resolves. |
| Late duplicate from the first request | 5 | 5 | The displayed scene stays intact. |

An ordinary delta must name the displayed base and the very next revision. A full scene can advance across several commits. The host allows one outstanding frame request. If the full-only request itself receives a delta at the current target, presentation fails and the last good scene stays visible. A later commit can recover. If another commit overtakes a request while it is in flight, the host requests the newer frame and preserves any full-only requirement. [Host](../../packages/browser/src/worker.ts) · [Worker reply](../../packages/browser/src/worker-entry.ts)

## What the proof covers

- **Order and ownership.** After successful initialization, across every finite sequence of command allocations, commits, pauses, resumes, replies and teardown, the committed and presented revisions never decrease. The presented revision never exceeds the committed one. Once a request is consumed, its ticket cannot change state again, even after new requests are issued. [History and ticket theorems](Trace.lean)
- **Which data may appear.** A change to the modeled scene requires a matching request, an admitted response and publication of that candidate. An accepted delta transforms the exact prior semantic payload at its declared base. Its target must be the next unsigned 32-bit revision. A full reply must agree on its source and scene revisions. An obsolete reply preserves the entire prior semantic scene. [Admission rules](Policy.lean) · [Publication and lineage theorems](Trace.lean)
- **Pause and recovery.** Commits and replies can arrive while paused. Through a paused history the semantic scene stays fixed. A resume can request the current frame or wait for an outstanding request. Given delivery and publication of a matching current full response, the host catches up. A bad delta cannot raise the minimum revision required of its replacement. A missing worker reply, a still-paused chart or an unsuccessful renderer can leave a wait pending. [Pause, resume and recovery theorems](Trace.lean)

## How the proof reaches the package

Lean generates the TypeScript rules for issuing requests, matching tickets, checking revision headers, admitting frames, learning commits and choosing which frame to request next. The trace model uses those same rules. CI compares the generated module byte-for-byte, compares Lean and JavaScript decisions at the wire boundary, and sends 21 theorem roots and their dependencies to nanoda. Seven deliberate changes must fail the corresponding theorems, including allowing a stale paint, accepting a different delta base, or losing full-only mode on retry. [Generated policy](../../packages/browser/src/frame-policy.ts) · [Emitter](Emit.lean) · [Audited roots](Audit.lean) · [Gate](check.sh)

The native worker produces the scene payload and its revision. The proof checks protocol eligibility and the identity of the retained semantic payload. It assumes a single owner describes its data consistently at each revision. The JavaScript interpreter carries out the selected effects, and the browser controls message delivery, drawing and actual pixels. Annotation and animation callbacks can throw after the base scene has been installed. In that case the displayed revision can advance and the host can report an overlay error. The browser tests stay in place for these execution boundaries. [Presentation implementation](../../packages/browser/src/view.ts)

The packed worker tests use SVG marks, Canvas pixels and accessible table rows to check what remains visible while a reply is held, across pause/resume, and through a failed retry. They also check command and presentation results on malformed headers and subsequent recovery. The synchronous host uses the same delta lineage check and can rebuild from its owner immediately. A separate browser regression exercises a nested synchronous command that previously left revision 7 displayed while its older caller reset the reported commit to 6. [Packed worker tests](../../scripts/check-worker-host.mjs) · [Synchronous host tests](../../scripts/check-browser-host.mjs)

## Reproduce

From `experiments/semiotic-4`, use pinned Node and the Lean 4.36.0 distribution with nanoda. Run `--write` after editing the Lean policy to regenerate the shipped module. [Proof environment](../setup-lean.sh)

```sh
bash verification/worker-frame/check.sh --mutation
```
