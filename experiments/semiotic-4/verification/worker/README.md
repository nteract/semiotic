# Worker command and presentation lifetimes

A worker chart has two independent sets of promises. `dispatch`, `push` and `setData` wait for a command receipt. `presented(n)` waits for the view to reach revision `n`. One slow paint can leave several callers waiting on the same revision. Each call owns its own promise. The owner has 64 command slots and 64 presentation slots. A command that finds its queue full resolves with a `queueFull` receipt. A presentation request that needs a full waiter queue rejects with that diagnostic. An already displayed revision can still be acknowledged immediately. [Public contract](../../contracts/browser-host.md) · [Browser implementation](../../packages/browser/src/worker.ts)

## A failure that occurred in the browser

Suppose 63 commands are awaiting receipts. The application dispatches a 64th command whose `op` property has a getter. Posting the command invokes the browser's structured clone algorithm, which can run that getter synchronously. If it dispatches another command, only one of the two calls can take the last slot. In the prior implementation, the host read the getter while calculating whether the command changed the chart data, before reserving the slot. Chromium admitted all 65 commands. A getter that disposed the chart at that point left the outer command's promise pending indefinitely.

The host now reserves the slot before posting. The worker determines whether the source changed from the clone it actually received. If a getter disposes the owner during transport, disposal consumes and rejects the ticket. A subsequent cloning exception has no pending ticket to consume. Internal command and frame IDs use a monotonically increasing bigint. Waiters use object identity so two callers can independently wait on the same revision. [Generated posting operation](../../packages/browser/src/worker-post.ts) · [Receiving worker](../../packages/browser/src/worker-entry.ts) · [Packed regressions](../../scripts/check-worker-host.mjs)

## Guarantees

| Question | Checked result |
| --- | --- |
| Can a request disappear or settle twice? | Across every finite history, an admitted ticket occurs exactly once, either among pending tickets or among accumulated settlements. A duplicate or unknown receipt has no effect. After disposal, the pending sets are empty and every formerly pending ticket has received one rejection. Later events leave the outcome fixed. The bounds hold for any interleaving of the two registries. [Registry proofs](Registry.lean) |
| Which presentation waiters finish? | A waiter resolves when a displayed revision reaches its requested revision. If an applicable failure reaches it first, it rejects. Other waiters stay pending. A newly made request for an already displayed revision succeeds even if an earlier failure covered it. Visiting waiters one by one and consuming each eligible entry produces the same ordered outcomes as a complete sweep. [Decision rules](Policy.lean) · [Sweep and iteration](Registry.lean) |
| What if a getter dispatches or disposes synchronously? | The checked posting sequence makes the outer ticket visible at clone entry. Once it occupies the last slot, further admissions without a release cannot change the registry. The proof allows any finite sequence of nested events followed by either a successful post or a transport error. Disposing inside that sequence accounts for the outer ticket exactly once even if posting then throws. [Dispatch proof](Dispatch.lean) |

Eventual completion needs an event. An open command can remain pending if the worker never replies. A presentation request for a future revision can remain pending if the chart pauses, the stream never reaches that revision, or the browser never delivers the frame. A matching reply, an eligible presentation or failure, and owner teardown give the respective settlement guarantees.

## How the proof reaches the browser

Lean emits the admission, consumption and presentation rules as TypeScript. A second emitter translates the same reservation and transport sequence used by the reentrancy theorems into the two statements executed on each command. The gate compares both files byte-for-byte, checks 1,200 decision cases against the shipping TypeScript, audits the axioms of 18 theorem roots, and passes the roots and dependencies to nanoda. Five deliberate defects must break their designated theorems, including allowing a full queue, dropping a teardown rejection and moving the reservation after posting. [Policy emitter](Emit.lean) · [Dispatch emitter](DispatchEmit.lean) · [Audit](Audit.lean) · [Mutation checks](check-mutations.sh)

The registry proof assumes the semantics of private JavaScript maps and sets, fresh tickets, and ordinary native promises. In a presentation sweep the host visits each existing waiter in insertion order, deletes those that finish, and invokes promise reactions on a later microtask. The browser tests exercise those effects, structured cloning, reordered replies, DOM teardown, WASM and actual presentation. The host also keeps at most one early receipt per live command while waiting for initialization and discards duplicate or unrelated replies. The browser test covers that adapter behavior. [Worker implementation](../../packages/browser/src/worker.ts) · [Browser suite](../../scripts/check-worker-host.mjs)

The existing browser assertions all cross an execution boundary. They stay in the suite. The regressions run against the packed module worker in Chromium, Firefox and WebKit. The public worker facade and framework mounts share this path. The synchronous main-thread host and raw WASM owner have different lifetimes and were also exercised with disposal during command serialization. [Main-thread host](../../packages/browser/src/host.ts) · [WASM owner](../../packages/browser/src/runtime.ts)

## Reproduce

From `experiments/semiotic-4`, use the pinned Node and Lean 4.36.0 toolchains. This gate needs only the standard Lean distribution and its independent kernel. [Toolchain setup](../setup-lean.sh)

```sh
bash verification/worker/check.sh --mutation
```

After editing the Lean rules or the posting sequence, regenerate both TypeScript modules with `bash verification/worker/check.sh --write`. Run the mutation gate and the packed worker suite before committing.
