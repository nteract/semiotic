# Seeded Galton replay

Semiotic’s mechanical Galton mode generates decisions before drawing the balls. Each row of pegs consumes one Mulberry32 word per ball, in ball order. The number of right turns becomes that ball’s observed value. The pinned public chart also assigns a left, center or right side relative to half the row count. [Existing chart source](../../../../src/components/charts/physics/physicsGaltonData.ts)

The native `galton-sample` mode accepts a version-1 JSON object with `bins` (2–8), `pegRows` (1–64, default bins minus one), `count` (1–64, default 64), `seed` (unsigned 32-bit, default 1), and `branchProbability` (finite binary64 in [0,1], default 0.5). Optional `priority` and `budget` control the emitted chart request and default to separation-first and 20,000. The output includes every Boolean turn, each ball's right count, side and bin, and a `source` object that can be passed directly to the native `chart` or `project` mode.

The Lean model independently computes Mulberry32 using exact wrapping 32-bit operations. Its sample certificate proves that all turns, per-ball counts, sides, bins and emitted bin-source values match that replay for the supplied seed. For the JSON probability’s exact binary64 ratio, it proves that the integer threshold implements the same strict branch comparison as the public chart. General theorems bound the number of right turns and the bin index for every replay. The independent nanoda kernel checks the exported concrete claims. This verifies reproducibility and tallying for a given seed. Statistical randomness, continuous peg contacts, and a probability of reaching a particular bin across a population of seeds are separate questions. [Lean sampler](GaltonSampler.lean) · [Witness replay](check_galton.py)

The published-package differential invokes the public `GaltonBoardChart` through React SSR and reads the actual generated datums from its `valueAccessor` callback. A second render with one peg row exposes every successive turn as one ball’s value. The test compares those turns, complete sample identities and counts, sides and the published `buildGaltonBoardPhysics` histogram with native results for five seeds/probabilities, including always-left and always-right. [Cross-version check](../../scripts/check-galton-sample.mjs)

To replay the included four-ball witness, source the pinned Lean environment and run the following from `experiments/semiotic-4`.

```sh
crates/physics/target/release/semiotic4-physics galton-sample < fixtures/physics/galton-sample.json > /tmp/galton-sample.json
python3 verification/physics/check_galton.py fixtures/physics/galton-sample.json /tmp/galton-sample.json
python3 verification/physics/test_galton.py crates/physics/target/release/semiotic4-physics
```
