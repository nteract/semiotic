# Ordered network charts

The Rust and WASM author profiles `arc-optimal`, `radial-optimal`, `chord-optimal` and `matrix-optimal` share the native family renderers. Each preserves node identity, edge records, direction, value and the selected family's bundling rules. An optimum applies to every permutation of the supplied node set under the named drawing costs.

## Arc, radial and chord orders

Use `costs.avoidCrossings` to price a pair of connections with four distinct endpoints alternating around the display order. This measures actual crossing of straight chords between distinct points on the radial circle. Arc and chord price endpoint alternation. Ribbon area overlap, shared-endpoint collisions, labels and curve tangencies are outside that measure. Arc and radial count individual records; chord counts each bundled unordered connection once. Loops contribute zero. `costs.keepOrder` prices one reversed pair of authored node IDs. The default crossing price is one and the default order price is zero.

Four vertices admit three complementary pairings. Exactly one alternates in each order. If their matching multiplicities are 2, 4 and 7, every ordering incurs at least two crossings on that quartet. Summing these floors includes each pair of disjoint links exactly once. In particular, a complete bundled graph has exactly one alternation for each four vertices under every order. In a tree a depth-first preorder puts each child subtree into consecutive positions and creates zero alternating edge pairs. The solver tests the authored and depth-first orders with an endpoint sweep before constructing quartets. Counting that order takes O((n + m) log(n + m)) time for n nodes and m records, including chord deduplication. The zero-score route takes no permutation search.

For unresolved cases the search assigns display positions in order. Two assigned vertices of a quartet are adjacent within that quartet and rule out their pairing. Three assigned vertices determine the alternating matching. Inversions between an assigned and an unassigned node are already fixed. These terms yield valid lower bounds on all completions at every prefix. A zero inversion price also allows a fixed first vertex by cyclic rotation. Interrupted searches retain a bound for the unopened branches.

## Matrix orders

`costs.shortenLinks` prices a one-cell move away from the diagonal, multiplied by the record's value. Each record contributes once even when symmetrically displayed. `costs.keepGroupsTogether` prices the number of rows strictly between same-group pairs, and `costs.keepOrder` prices authored-pair inversions. The defaults are one, zero and zero. Sorted row/column IDs, directed record identities, source values and mirrored cells are preserved by the renderer.

Every pair separated by d rows crosses exactly d boundaries. The subset recurrence charges a boundary cut and the number of previously placed nodes with higher authored indices. It solves an arbitrary weighted matrix in O(n·2ⁿ) work and O(2ⁿ + n²) memory, reusing the complementary cuts and tight predecessor reconstruction of the process solver. The native cap for the full table is 20 nodes.

The solver first examines weighted similarities at each distinct positive threshold. Ordinary edges each require at least one row step. A complete component with k vertices contributes at least k(k−1)/2 plus k(k−1)(k−2)/6 row steps, attained precisely when its members occupy consecutive rows for k≥2. Connected components across successive thresholds are nested, so joining each block contiguously yields a simultaneous optimum whenever the threshold components are cliques and authored-order costs permit that order. This applies to arbitrarily many nested families. A 48-node matrix with six eight-node families and twelve stronger four-node subfamilies reached its minimum **864** with two thresholds and zero subsets. Above 20 nodes, unresolved cases use bounded swaps and the threshold lower bound; each swap delta inspects only the rows incident to two changed vertices.

## Wire and verification

Use the family node and edge objects, with 1–64 nodes and up to 256 edges. `costs` accepts booleans or whole prices from 0 to 1,000. Missing keys in an explicit costs object have price zero. `searchBudget` defaults to 20,000 and admits 0–100,000. It limits circular prefix evaluations and large-matrix swap trials, with an additional eight-million-term work cap. Exact subset DP is independent of this budget. `includeScene` returns the chosen and authored drawings. Each result gives its scores, lower and upper bounds, gap, chosen order and work counts.

Lean checks the arbitrary-size quartet inequality, matrix cut-and-inversion dual and complete-block distance bound. The instance bridge recomputes the matching multiplicities from records, replays small crossing searches independently over all orders and verifies matrix potentials against the original groups and weights. The small factorial checker accepts at most six vertices and the per-instance matrix dual checker accepts up to nine. Each receipt covers the order score in its declared scope. The renderer is cross-checked against those measures separately.

| Fixture | Result and work |
| --- | --- |
| Arc dispatch | Optimum 9, one endpoint alternation and one authored inversion at prices 8 and 1. Search evaluates 85 prefixes. A zero budget returns the independently verified interval [0, 9]. |
| Chord collaboration | The complete five-node support forces five bundled alternations at price 6. The exact score is 30 with zero prefix evaluations. |
| Radial branches | Depth-first order attains zero alternations without generating quartets. |
| Recycling matrix | The global minimum is 151 from 128 subsets and 448 predecessor choices. |

For offline replay, prepare the pinned runtime workspace in the math lab and run its checkers. [Lab setup](https://github.com/nteract/semiotic-math-lab#reproduce-the-laboratory) · [test_ordered_optimality.py](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/test_ordered_optimality.py)

The deterministic differential suite also compares 288 native results against an independent exhaustive scorer across weighted multigraphs, order prices, loops and search budgets. The proof suite rejects two altered, correctly scored drawings that falsely claim global optimality. [Model](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/OrderedLayouts.lean) · [Independent checker](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/verification/network/check_ordered_optimality.py)
