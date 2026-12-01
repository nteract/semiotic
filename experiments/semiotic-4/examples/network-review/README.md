# Review the NetworkFrame layouts

The [live network author review](../network-author/README.md) adds weighted reading goals across chart families, timed ribbon clearance and two-sided returns with paired fading endpoints.

Open `network-review.html` in the **semiotic-4-network-review** artifact from the experiment workflow. The downloadable HTML contains the examples, drawings and checked results. To use the version in your checkout, run the following command from `experiments/semiotic-4` and open [the comparison](http://127.0.0.1:4179/examples/network-review/).

```sh
python3 -m http.server 4179 --bind 127.0.0.1
```

Start with **Process Sankey → Packing and quality**. The left drawing starts with the current Semiotic order. The right drawing shows the best order for the selected rule. Change **Optimize first** to **Group alignment** to see the shipping lanes come back together. Use **Compare against** to inspect the authored lanes or the best adjacent swap. Hover a ribbon for the transfer, weight and time window. Click it to follow the same transfer in both drawings. The node and edge tables also work with the keyboard.

| Packing and quality | Modeled crossings | Group penalty | Weighted lane distance |
| --- | ---: | ---: | ---: |
| Semiotic process order | 2 | 0 | 15 |
| Best with crossings first | 0 | 2 | 9 |
| Best with group alignment first | 1 | 0 | 12 |

Lean checked all 24 legal orders. No order gets both zero crossings and a zero group penalty on this graph. The groups-first result removes one crossing while keeping each pair of teammates adjacent. On this drawing, the existing process renderer measures about 1,461 weighted vertical pixels of travel for its own order, 957 for crossings first and 1,409 for groups first. It also measures ribbon overlap with intermediate bands. These depend on the drawn sizes and are displayed separately from the certificate.

**Fulfillment · bounded search** has ten lanes and 3,628,800 possible orders. With a budget of 64 evaluations, crossings-first reduces the authored crossing score from 15 to 1. The certificate checks each reported score and proves the chosen result is at least as good as the authored order under the selected rule. The best score over the remaining orders is open.

In **Circular Sankey**, the recoat and recut flows return outside the production line. Change **Return side** and **Return clearance** to move both returns and adjust their spacing. The two-unit recoat flow outweighs the one-unit recut flow, so the certified order flips when the return side changes. That keeps the heavier flow closer to its rail. Clearance changes the drawing space. The crossing count covers forward links between adjacent columns. The example fixes the production stages and which links return. The comparison uses the current Semiotic Sankey solver constrained to those same stages and redraws its row order with the selected rail.

In **Layered DAG**, dependencies can cross several columns. The straight lines connect node centers. Semiotic’s current Sankey solver supplies the comparison’s vertical order, and Rust infers the fixed columns from the longest upstream paths. The certificate counts strict crossings on the open horizontal interval shared by two dependencies. In the crossing-first view, the best score is one crossing, with four obstructions. Some long dependencies run directly over short ones. The dashed strokes let you inspect both. Select **Clear paths** to accept a second crossing and eliminate all obstructions. An obstruction is a dependency passing exactly through the center of an unrelated node or a pair of dependencies sharing a segment of positive length. A single point of contact between edges contributes zero to both counts.

The forward-link score for two adjacent columns follows the standard bilayer crossing model. Two independent straight segments cross exactly when their endpoint order reverses. The time-overlap rule for process flows and the feature-group penalty are choices specific to this experiment. [Barth, Mutzel and Jünger, *Simple and Efficient Bilayer Cross Counting*](https://jgaa.info/index.php/jgaa/article/view/paper88)

## Read a certificate

For crossings-first, first minimize the crossing count. Among orders that tie for crossings, minimize the group penalty. On a DAG, break any remaining ties by minimizing obstructions. Finally minimize flow-weighted vertical distance. Groups-first exchanges the first two steps. Clear paths minimizes DAG obstructions first, then crossings, group penalty and distance. Each conclusion is relative to the graph, the fixed times or layers, and this comparison rule. Several layouts can share an optimum.

The Rust command validates the input, builds the graph and proposes orders. An independent Lean model computes the scores from the input. For an exact result it also checks the candidate against every permissible order. A second proof kernel, nanoda, checks the exported theorem. The gallery records the request, result and proof digests for each selected control setting. The review runs from these saved results. [Rust input and scoring contract](../../contracts/network-layout.md) · [Proofs and trust boundary](../../verification/network/README.md)

The process drawings use the repository's actual mass simulation and ribbon paths with one permanent lane per activity. Released Semiotic normally keeps groups bonded when computing its order. The experiment lets the priority control trade group separation for fewer crossings. The circular and DAG views use the Rust graph and selected row orders in a small SVG renderer. The proofs cover row assignment and scoring. Pixel-level band geometry, label overlap, multi-rail assignment and a subjective preference between layouts are outside that guarantee.

## Reproduce the comparison

Run these commands from `experiments/semiotic-4` after installing the repository's npm dependencies. The Rust CLI has no browser or Lean dependency. To replay certificates, source the repository's pinned Lean environment. The existing bootstrap script supports Apple Silicon macOS, as used by the proof CI runner. [Lean setup](../../verification/lean-environment.md)

```sh
cargo build --release --locked -p semiotic4-network
target/release/semiotic4-network < fixtures/network/process.json
node scripts/build-network-review.mjs target/release/semiotic4-network target/network-review.gallery.json
# After sourcing the pinned Lean environment:
node scripts/build-network-review.mjs target/release/semiotic4-network target/replayed-gallery.json --verify
cmp examples/network-review/verified.gallery.json target/replayed-gallery.json
node scripts/pack-network-review.mjs target/network-review.html
node scripts/check-network-review.mjs
```

To replay a graph of your own, put it in `request.json`, run `target/release/semiotic4-network < request.json > result.json`, then run `python3 verification/network/check.py request.json result.json`. Add `--work /path/to/new-directory` to save the generated Lean theorem and receipt. Exact search and exact proof replay both grow quickly with the number of choices. A smaller evaluation budget gives a checkable result on larger graphs.
