# Bounded record identity, version 1

The first proof candidate is a live window for one chart. It receives normalized record handles and returns the IDs a future scatterplot can draw. This contract describes committed state. A viewport resize, scene revision and presentation receipt belong to later contracts.

## State and transitions

Initialize with a positive capacity, revision 0, empty ordered IDs and null selection. IDs, capacities and revisions are unsigned 32-bit integers, exactly representable in JavaScript and Rust. Zero is a valid ID. Shared fixture files represent these numbers with unsigned decimal digits without fractions or exponents. A JavaScript host normalizes decoded numeric values before dispatch. Capacity is an upper bound on live records and can grow without allocating a slot for each possible record.

Each command requires `expectedRevision` and exactly the fields below. Missing or extra fields, unsupported operations and values outside their declared types fail admission before entering the transition function. The TypeScript control's `decodeCommand` checks this boundary. Native Rust receives already typed commands. A future host will map source IDs to these integers and bind events to a chart owner and displayed revision before dispatch.

| Operation | Argument | Effect |
| --- | --- | --- |
| `append` | `id` | Reject a current live ID with `duplicateId`, including the oldest row in a full window. Otherwise append to the newest end and keep the last `capacity` IDs in arrival order. An evicted handle may be appended again. |
| `resize` | `capacity` | Zero yields `invalidCapacity`. Otherwise replace the retention capacity and keep its newest suffix. Growth preserves all live IDs in order. |
| `select` | `id` or explicit `null` | Null clears selection. A live ID becomes the sole selection. An absent ID yields `missingId`. |

1. Compare `expectedRevision` to the current revision. Any inequality yields `staleRevision`, including a future revision.
2. Check the operation-specific rejection conditions in the table.
3. If the current revision is 4,294,967,295, reject with `revisionOverflow`. The counter never wraps.
4. Apply the command and clear selection if its handle has left the window. Each accepted command advances the commit revision exactly once, including selecting the current selection or resizing to the current capacity.

A rejected command returns its error code and preserves the complete snapshot. A selection cleared by eviction stays clear if its old handle is later appended. The proof candidate assumes memory for the retained records is available. Host resource admission and owner disposal belong to the integration pilot. Batched changes, replacement, keyed update/removal and clearing records still need contracts. The draft scatterplot profile specifies how retained rows project onto two numeric axes. [Coordinate fixtures and v3 observations](scatter-coordinates.md)

## Relationship to Semiotic 3

- Suffix retention and chronological order follow the sliding window in the XY and ordinal stores. V3 also supports growing windows and initial bounded replacements larger than the live capacity. This trace begins empty and only accepts individual live appends. [Streaming window tests](../../../src/components/stream/streamingWindow.test.ts) · [Ring buffer](../../../src/components/realtime/RingBuffer.ts)
- The single live selection borrows the tested behavior of a keyboard-focused datum surviving eviction of other rows and clearing on its own eviction. Portable selection is a new state field. V3 also exposes linked selections and richer interaction state. [Streaming interaction tests](../../../src/components/stream/streamingInteraction.test.tsx)
- V3's ring accepts arbitrary row objects. XY keyed operations resolve an optional authored ID accessor. Unique live integer handles and duplicate rejection are experimental normalization decisions. Authored string IDs, row data and mappings stay requirements for the scatterplot slice. [XY store](../../../src/components/stream/PipelineStore.ts) · [Ring buffer](../../../src/components/realtime/RingBuffer.ts)
- V3 tracks changes to data, domains, geometry and paint separately and can skip work for identical configuration. The experimental revision acknowledges each accepted command and supplies optimistic concurrency. Its value makes no claim about what appeared on screen. [Update result tests](../../../src/components/stream/PipelineStore.updateResult.test.ts)

## Run the control

From `experiments/semiotic-4` with the repository's pinned Node version:

```sh
node --test packages/control-ts/check-retention.mts
```

The four traces contain hand-authored outcomes and full ordered states. The runner checks each result, prior snapshot integrity, live selection, unique IDs and revision behavior. A separate test starts one revision before exhaustion. The TypeScript control uses small immutable arrays to make the suffix rule inspectable. It supplies discrete conformance evidence. Browser and native performance comparisons require equivalent workloads in the later pilot. [Shared traces](../fixtures/retention-v1.json) · [Control](../packages/control-ts/retention.mts)
