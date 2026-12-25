# Sealed scatter snapshots

The native compiler accepts a complete numeric-ID v1 scatter source and returns a fixed-data artifact for the engine-free JavaScript player. All fields, including missing rows and authored order, are exported. The native core prepares each viewport's scatter scene. It uses the M5 point-layer projection and the same title, axes, tick layout, clipping rectangle, `markBleed`, legend and radius as the dynamic scatter renderer. [Compile request schema](snapshot-compile.schema.json) · [Artifact schema](snapshot-artifact.schema.json) · [Example request](../examples/snapshot-compile.json)

```sh
cargo build --release --locked -p semiotic4-scatter
target/release/semiotic4-scatter compile < examples/snapshot-compile.json > target/trips.artifact.json
target/release/semiotic4-scatter compile-svg < examples/snapshot-compile.json > target/trips.svg
```

The checked-in artifact is the complete output of the first command on the Apple Silicon release target. The conformance check loads it on every host and compares its producer source fingerprints, all variants and semantics with fresh output. Native output on other targets records its own provenance and assurance. [Representative sealed artifact](../fixtures/compiled-scatter.artifact.json)

The input requires `version: 1`, `source` and `viewportPolicy`. The `source` uses the existing numeric-ID v1 snapshot format with a producer-asserted revision. Optional `title`, `seriesLabel`, `axes.x.label` and `axes.y.label` use the live scatter defaults. The closed profile defines the all-fields export policy, title and axis labels, normalized binary64 data, fixed point glyph, deterministic native text reservations and browser builtin-font policy. It includes no external resources. The complete accessible table is always available. An input that requests a different projection, live capture, resume data, custom font, or additional resource is rejected. [Source contract](native-scatter.md) · [Native projection](snapshot-body.md)

| Viewport policy | Behavior |
| --- | --- |
| `fixed` | One variant at the source plot dimensions. |
| `scale` | One variant uniformly scaled by the player, including typography. |
| `variants` | Exactly two precomputed views. Each supplies `minWidth` and `plot`. The first threshold is zero and the second is a positive integer up to 4096 CSS pixels. The greatest threshold at or below the container width wins. Both views preserve the same source IDs, rows and navigation order. |

The budgets are 4 MiB per compile request, 50,000 rows, at most two variants, a positive inner plot dimension up to 4096 CSS pixels on each axis, and 16 MiB of complete wire output including the CLI newline. Variant order fixes logical IDs `v0` and `v1`. For intersecting marks, array order determines paint order. Each point's first coordinate is the source handle. Player focus and selection use this ID within one immutable snapshot.

## Encoding and identity

The emitted UTF-8 JSON envelope contains `artifactId` and `payload`. Within `payload`, `manifest` carries producer fingerprints, the source identity/revision, capability versions and assurance scope. `semantics` holds the original plot, labels, normalized table, ordered missing-axis records, navigation IDs and numeric domains. Each `variants` entry owns one plot, ordered point triples and chart presentation. Variants share the single semantic record by containment in the same sealed payload. A native SVG for the first variant can be emitted separately for first paint. It is an independently generated fallback asset outside the sealed artifact.

The native serializer uses the locked serde_json/float-roundtrip version with lexically sorted object keys, preserved array order, compact separators and finite shortest round-trip numbers. Both hashes use SHA-256 with lowercase hex and the `sha256:` prefix. Their definitions make byte-level cross-language verification possible without reprinting numbers.

- `artifactId` hashes the exact UTF-8 bytes of the complete JSON value under `payload`, from its first opening to final closing brace. This binds the entire manifest and every body record. Outer-object whitespace and the CLI newline are outside the covered range.
- `manifest.source.snapshotId` hashes the UTF-8 domain tag `semiotic/native-scatter-v1/all-fields/builtin-fonts-v1` followed by one LF byte and the exact JSON value under `payload.semantics`. This binds the producer revision, source dimension, normalized values, semantic order and labels within this profile. Recompilation of equivalent normalized source with another viewport policy preserves this ID. Replacing data at the same revision changes it.
- The compiler fingerprint hashes its module's source bytes. The engine fingerprint hashes the length-prefixed Rust preparation, projection, presentation/serialization source files and locked dependencies. Each length is an eight-byte big-endian integer. Artifacts also identify the native architecture and OS. Build fingerprints and content hashes identify code and bytes; the caller establishes publisher trust.
- For the example request, the source digest is `sha256:5b29c149c6fd610a250ca304e5793334fc5983c9ebfb7a875a81d28a6d7b1afc`. Artifact IDs depend on the compiler build and target. [Cross-language vectors and mutation tests](../scripts/check-snapshot-artifact.mjs)

Pass the original JSON text or UTF-8 bytes to `loadArtifact`. A web deployment needs a secure context with Web Crypto, served over HTTPS or localhost. Reformatting payload bytes requires recompilation. The loader bounds input size, nesting, string size, collection lengths and the total count of JSON values (651,000), rejects duplicate and unknown fields, checks both digests, then validates versioned capabilities, required resource policy, reference order, domains, omissions, bounded marks, clip extents and chart/label compatibility. A validated result is deeply frozen. Invalid inputs raise `ArtifactError` with a machine-readable `code`. The native CLI returns a nonzero status, empty stdout and a JSON error on stderr for rejected compile requests.

## Assurance boundary

The native compiler uses the actual field-preservation function from M5. Its recorded theorem concerns the in-memory fixed point layer on Apple Silicon. Artifacts from that target reference the reviewed source revision only when the projection module matches its reviewed SHA-256 digest. Other targets carry an empty preservation-claim list. Source scene construction, content hashing, serialization, browser loading, rendering and generated host behavior have separate executable checks. The numeric ID and producer revision identify supplied input; this compiler accepts no engine-commit authority, external callback or analytical command. [M5 guarantee manifest](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/guarantees.json)

Download the compiled player, native compiler and self-contained example together. [Native rendering and offline embeds](native-delivery.md)
