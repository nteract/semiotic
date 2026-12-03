# Fixed point-layer projection

Run `semiotic4-scatter snapshot-body < examples/scatter.json` to project one complete native v1 point scene. Input uses the v1 parser, admission limits, source ordering and diagnostics. A live v2 request returns `unsupportedMode`. The native CLI writes a bounded JSON body and enforces the 16 MiB output limit before writing stdout. [V1 input and geometry](native-scatter.md)

| Field | Wire contents |
| --- | --- |
| `format` | `"semiotic-point-body/1"` |
| `source` | `kind: "native-scatter-v1"`, `authority: "producer-asserted"`, and the exact input `revision` from `sourceRevision`. |
| `layer` | The `clip` rectangle from the plot dimensions, `xDomain`, `yDomain`, and `points` as ordered `[id, cx, cy]` triples. The fixed point layer uses the v1 paint order. |
| `semantics` | `table` contains every normalized source row including nulls. `omissions` identifies missing axes for omitted records. `navigation` lists drawable IDs in layer order, including distinct coincident points. |

The producer assigns the revision. Two inputs can share a revision and have different contents. The native in-memory projection moves the prepared geometry, order, omission and table vectors into the body. Lean checks equality of observations for arbitrary coordinate payloads and proves that a valid prepared partition stays valid. The serializer adds the protocol labels and enumerates the navigation list. The executable tests compare those serialized fields with the prepared scene and admitted fixtures, including numeric extremes. [Projection theorem](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/proofs/Snapshot.lean) · [Native wire checks](../scripts/check-native-scatter.mts)

The native compiler uses this point layer in its sealed scatter artifact. The artifact adds a content-bound identity, resource and capability manifest, viewport variants and a versioned loader. The guarantee manifest identifies assurance for each stage from native projection through browser execution. [Compiled format](compiled-snapshot.md) · [Guarantee manifest](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/guarantees.json)
