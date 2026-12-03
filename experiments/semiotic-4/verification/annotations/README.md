# Annotation placement verification

A box occupies integer plot pixels. Two boxes collide when their intersection has positive area along both axes. Touching edges have zero cost. The solver measures how many square pixels of the label fall outside the plot, how many cover reserved captions and previously placed labels and how many cover data obstacles. Each protected box contributes separately, including coincident boxes. Each label may allow a nonnegative number of square CSS pixels of data overlap. The data penalty counts only the excess over that allowance. The reported raw overlap still includes all covered data. Reserved caption boxes count as previously placed labels and retain full protection from overlap regardless of the data allowance. These costs describe the rectangles supplied to the solver. Font measurement and construction of obstacles from chart marks belong to the rendering host.

## What the proofs establish

- **Keep a legible position across updates.** For any scene and label, its previous side wins whenever its three geometric costs are still minimal. The previous side stays through a push at or below its data allowance while its clipping and earlier-label costs are best. When its raw overlap rises above the allowance and another candidate stays within budget with equally good or better clipping and earlier-label costs, the solver moves the label. A fully visible incumbent or first preference meeting the allowance and clearing earlier labels can be accepted after one evaluation.
- **Select across eight sides per anchor.** The comparison minimizes, in order, outside area, earlier-label overlap, excess data overlap, change of side and the author's side preference with a deterministic tie break. Every selected side has the least possible score given the previously placed labels. The theorem covers any number of integer rectangles and labels. The Rust interface applies finite input bounds.
- **Give higher-priority labels precedence.** For a given label order, `priority_sequence_optimal` covers every one of the `8^n` joint assignments. Compare two assignments at the first label with a different score. The computed assignment has the lower score there. The native solver orders by descending priority, then by ascending ID. The replay checks that ordering independently. The theorem takes the resulting order as input.
- **Skip irrelevant geometry.** The Lean proofs show that a positive-area intersection is equivalent to intersection of the two interiors, that a disjoint bounding rectangle excludes all its contents, and that a query covering a bounding rectangle accounts for the entire area of each contained obstacle. The native audit replay compares all eight candidate costs with Lean's direct scan on an input that exercises the spatial tree.

Summed crowding across all labels is a different objective. The replay includes a 12 × 12 plot, zero gap, 6 × 4 labels, and anchors at (1, 2) and (1, 4). Giving the first label its preferred feasible position leaves 12 square pixels of overlap. Choosing east for the first label and southeast for the second clears both. The example locates precisely where a different author's priority policy would change the answer. Leader crossings, circular ink and perceived readability are outside the rectangular cost model.

## Proposed experiment: move neighboring labels together

Can the same readings stay visible with fewer label collisions if several neighboring notes can change sides together? Start with the two-label fixture above. Its first acceptance case is to reduce the 12-square-pixel overlap to zero with both labels inside the plot. Keep the current priority-first policy as the default during evaluation.

- Specify how a joint policy ranks clipping, overlap with pinned labels, overlap between label pairs, covered data and changes of side. Count each label pair once. Use an exhaustive Rust reference for small groups and replay the best score in Lean. Set a work budget for larger groups and report any gap between the returned score and a known lower bound.
- Connect two notes when any of their candidate boxes can overlap. Prove when independent groups can be solved separately under that objective. For a push or eviction, check both the old and new obstacle footprints and account for groups that join or split. A change in scale, text measurement or viewport can invalidate a previously independent result. Compare each incremental decision with a fresh solve on the same input.
- Replay identical streams side by side. Report label overlap and data coverage in square CSS pixels, how many labels changed sides, and median and p95 append-to-paint time on the same browser and machine. Include a quiet stream and a case where moving a higher-priority note clears another label. Use the replay to decide whether the extra movement merits an author-facing option.

## Reproduce

From `experiments/semiotic-4`, activate the [pinned Lean environment](../lean-environment.md), then run the following commands.

```sh
cargo build --locked -p semiotic4-static --bin semiotic4-static
python3 verification/annotations/check.py target/debug/semiotic4-static
```

The checker sends fresh JSON requests to the native command. Lean independently constructs the candidate boxes from the original anchors, sizes and current obstacles, then compares side, rectangle and complete score against the native result. The trace includes an irrelevant push, an occluding push, and a 6-square-pixel allowance crossed in steps of 5, 6 and 7 square pixels of raw overlap. It checks eviction, distinct per-label allowances, reserved captions, priorities, a preferred side, touching edges and a crowded plot. The checker also compares the production fast path with the audited path. It runs the axiom audit, passes the proof roots to the external nanoda kernel, and requires both a stale placement after an occluding push and a false raw-overlap report at the allowance boundary to fail verification. This connects the general model to the tested native requests. The browser test separately exercises measurement, rendering and updates through a mounted chart.
