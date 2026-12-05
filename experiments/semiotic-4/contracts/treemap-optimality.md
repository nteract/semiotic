# Ordered treemap strip optimum

`treemap-optimal` answers a question for an author who wants to preserve reading order and area. Split a parent's children into consecutive strips so that the most elongated rectangle is as close to square as possible. Strips are a standard order-preserving treemap design. [Original strip treemap research](https://www.cs.umd.edu/users/ben/papers/Bederson2002Ordered.pdf)

A rectangle with long side four times its short side scores 4. A square scores 1. The profile minimizes the largest score over all displayed children. The child order and child area shares stay fixed. A strip spans the full width for horizontal strips or the full height for vertical strips. `axis: "either"` evaluates both complete tilings and selects the lower score. This family covers every possible break between consecutive children on the permitted axis. Mixed-axis and general rectangular subdivisions admit other shapes.

| Input | Meaning |
| --- | --- |
| `nodes` | An existing v4 hierarchy with one root, up to 64 nodes and positive integer leaf values. Omitted leaf values count as one. Branch values are the sums of their descendants. |
| `parentId` | Focus on this node’s immediate children. The default is the root. A focused leaf fills the rectangle itself. |
| `width`, `height` | Integer dimensions of the tiling, from 1 to 4,096. Defaults are 600 and 400. |
| `axis` | Choose `horizontal`, `vertical` or `either` (the default). |
| `includeScene` | Return the selected tiling and a greedy comparison using the same order, areas and permitted axes. |

Focus on each internal node independently to explore deeper hierarchies. The guarantee applies to the displayed siblings under the focused parent. Each model rectangle has exactly its requested share of the parent's area. The Rust solver compares rational numbers using integer arithmetic and 128-bit cross products. The output exposes reduced numerator and denominator as decimal strings so JavaScript can preserve the largest inputs. SVG coordinates use floating point. The replay bridge checks their placement against the analytic rectangles to a tolerance of 10⁻¹² and checks each mark’s identity and weight. Rectangle strokes have zero width so the visual footprint follows the intended area; font fit and pixel antialiasing have separate behavior.

## An eight-program portfolio

The first eight program branches represent weights 34, 25, 14, 12, 6, 5, 3 and 1. Housing’s 34 includes 19 for retrofits and 15 for new homes. A local comparison that keeps extending a strip while its worst aspect improves reaches 25/2, or 12.5, after trying both axes. The optimum is **27/8, or 3.375**. Three vertical strips, with two, two and four programs, achieve it. With only horizontal strips allowed, the optimum is 4. [Fixture](../fixtures/network/treemap-optimal.json)

## Why the search covers every strip tiling

The strip boundaries determine every rectangle. For a horizontal strip with sum S, parent area W × H, total weight T and child weight v, the child width is W·v/S and the strip height is H·S/T. The widest-to-tallest ratio in that strip occurs at the largest child weight; the greatest inverse ratio occurs at the smallest. When extending a strip, the solver updates S and these two extremes in constant time.

For each ordered prefix, try every position where its last strip could start. The best prefix score is the minimum over those choices of the larger of the last strip's score and the optimum preceding prefix. This takes n(n+1)/2 strip evaluations and O(n) auxiliary storage per permitted axis. For the eight-program fixture, 72 evaluations cover 256 possible axis-and-break choices. For 63 unequal children, 4,032 evaluations cover 2⁶³ choices across both axes.

For equal weights, any k-strip partition contains a strip with at most ⌊n/k⌋ children and another with at least ⌈n/k⌉. Those extremes respectively lower-bound the widest and tallest rectangles. Balanced strips attain both bounds. Scanning k from one to n and emitting the best balanced arrangement takes linear work per axis, matching the cost of reading and displaying the children. A 49-child square example uses seven strips of seven squares with an exact optimum of 1. The runtime checks 98 strip counts across both axes.

## Replay

Lean proves the prefix bound, the physical area and aspect formulas, the sufficiency of the two extreme weights in a strip, and the equal-weight balance bound. Independent receipts use an integer threshold test. Mark prefixes that can be tiled using only strips strictly better than the claimed optimum. Every acceptable last strip must take a marked prefix to another marked prefix. An unmarked final prefix rules out any better tiling. The chosen strips meet the reported threshold. Lean and nanoda check both directions. The checker also tests the greedy comparison as a forged optimum and alters a painted rectangle to exercise the geometry bridge. [Formal model](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/TreemapStrips.lean) · [Receipt checker](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/check_treemap_optimal.py)

Run the native example from `experiments/semiotic-4`.

```sh
cargo build --locked --release -p semiotic4-network
target/release/semiotic4-network author < fixtures/network/treemap-optimal.json
```

For offline replay, prepare the pinned runtime workspace in the math lab and run its checkers. [Lab setup](https://github.com/nteract/semiotic-math-lab#reproduce-the-laboratory) · [test_treemap_optimal.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/test_treemap_optimal.py)
