#![cfg(not(target_arch = "wasm32"))]
//! Deterministic scale benchmark for `dag-optimal`.
//!
//! Five graph classes at 16, 32, 64 and 128 nodes, each with and without links
//! that skip a column. Every instance is solved through the public entry point
//! and its reported score is recomputed by an independent segment oracle.
//!
//! The `stated_reach_*` tests run with the ordinary suite and hold the cells
//! the contract states. The table itself is the ignored benchmark:
//!
//! ```sh
//! cargo test --release -p semiotic4-network --test dag_scale -- --ignored --nocapture
//! DAG_SCALE_BUDGET=1000000 DAG_SCALE_SEEDS=40 cargo test --release ...
//! ```

use semiotic4_network::author::optimal_layout_json;
use serde_json::{json, Value};
use std::collections::{BTreeSet, HashMap};
use std::time::Instant;

struct Lcg(u64);
impl Lcg {
    fn new(seed: u64) -> Self {
        let mut rng = Lcg(seed ^ 0x9e37_79b9_7f4a_7c15);
        rng.next();
        rng
    }
    fn next(&mut self) -> u64 {
        self.0 = self
            .0
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        self.0 >> 33
    }
    fn below(&mut self, n: usize) -> usize {
        (self.next() % n as u64) as usize
    }
    fn shuffle<T>(&mut self, items: &mut [T]) {
        for i in (1..items.len()).rev() {
            items.swap(i, self.below(i + 1));
        }
    }
}

/// Nodes carry their column. Links run from a lower to a higher column.
pub struct Instance {
    pub layers: Vec<usize>,
    pub links: Vec<(usize, usize)>,
}

struct Builder {
    layers: Vec<usize>,
    links: BTreeSet<(usize, usize)>,
}
impl Builder {
    fn new() -> Self {
        Builder {
            layers: vec![],
            links: BTreeSet::new(),
        }
    }
    fn node(&mut self, layer: usize) -> usize {
        self.layers.push(layer);
        self.layers.len() - 1
    }
    fn link(&mut self, a: usize, b: usize) -> bool {
        self.layers[a] < self.layers[b] && self.links.len() < 256 && self.links.insert((a, b))
    }
    fn column(&self, layer: usize) -> Vec<usize> {
        (0..self.layers.len())
            .filter(|&v| self.layers[v] == layer)
            .collect()
    }
    fn finish(self) -> Instance {
        Instance {
            layers: self.layers,
            links: self.links.into_iter().collect(),
        }
    }
}

fn grid(n: usize) -> (usize, usize) {
    match n {
        16 => (4, 4),
        32 => (4, 8),
        64 => (8, 8),
        _ => (8, n / 8),
    }
}

/// Parallel lanes through successive stages with occasional forks and joins.
fn pipeline(n: usize, skip: bool, rng: &mut Lcg) -> Instance {
    let lanes = match n {
        16 => 4,
        32 => 5,
        64 => 6,
        _ => 8,
    };
    let stages = n / lanes;
    let mut b = Builder::new();
    let mut at = vec![vec![0; lanes]; stages];
    for (stage, row) in at.iter_mut().enumerate() {
        for slot in row.iter_mut() {
            *slot = b.node(stage);
        }
    }
    while b.layers.len() < n {
        b.node(rng.below(stages));
    }
    for stage in 1..stages {
        for lane in 0..lanes {
            b.link(at[stage - 1][lane], at[stage][lane]);
            if rng.below(4) == 0 {
                b.link(at[stage - 1][rng.below(lanes)], at[stage][lane]);
            }
        }
    }
    for v in stages * lanes..n {
        let stage = b.layers[v];
        if stage > 0 {
            b.link(at[stage - 1][rng.below(lanes)], v);
        } else {
            b.link(v, at[1][rng.below(lanes)]);
        }
    }
    if skip {
        for _ in 0..n / 8 {
            let stage = rng.below(stages.saturating_sub(2).max(1));
            if stage + 2 < stages {
                let lane = rng.below(lanes);
                b.link(at[stage][lane], at[stage + 2][lane]);
            }
        }
    }
    b.finish()
}

/// A rooted tree drawn by depth.
fn tree(n: usize, skip: bool, rng: &mut Lcg) -> Instance {
    let depth = match n {
        16 => 3,
        32 | 64 => 4,
        _ => 5,
    };
    let mut b = Builder::new();
    let mut parent = vec![usize::MAX];
    b.node(0);
    for v in 1..n {
        let candidates: Vec<_> = (0..v).filter(|&u| b.layers[u] < depth).collect();
        let p = candidates[rng.below(candidates.len())];
        b.node(b.layers[p] + 1);
        b.link(p, v);
        parent.push(p);
    }
    if skip {
        for _ in 0..n / 8 {
            let v = rng.below(n);
            if b.layers[v] >= 2 {
                b.link(parent[parent[v]], v);
            }
        }
    }
    b.finish()
}

/// Fork and join blocks in series. Equal branch lengths keep every link
/// between neighboring columns. Unequal lengths make the last link of a short
/// branch skip to the join.
fn series_parallel(n: usize, skip: bool, rng: &mut Lcg) -> Instance {
    let mut b = Builder::new();
    let mut fork = b.node(0);
    while b.layers.len() + 3 <= n {
        let room = n - b.layers.len() - 1;
        let branches = (2 + rng.below(3)).min(room).max(1);
        let longest = (1 + rng.below(3)).min(room / branches).max(1);
        let base = b.layers[fork];
        let mut tails = vec![];
        let mut reached = 0;
        for branch in 0..branches {
            // The first branch keeps the full length so columns stay contiguous.
            let len = if skip && branch > 0 {
                1 + rng.below(longest)
            } else {
                longest
            };
            let mut tail = fork;
            for step in 0..len {
                if b.layers.len() + 1 >= n {
                    break;
                }
                let v = b.node(base + step + 1);
                b.link(tail, v);
                tail = v;
                reached = reached.max(step + 1);
            }
            tails.push(tail);
        }
        let join = b.node(base + reached + 1);
        for tail in tails {
            b.link(tail, join);
        }
        fork = join;
    }
    while b.layers.len() < n {
        let v = b.node(b.layers[fork] + 1);
        b.link(fork, v);
        fork = v;
    }
    b.finish()
}

/// Random links between neighboring columns of a grid.
fn layered(n: usize, links: usize, skip: bool, rng: &mut Lcg) -> Instance {
    let (columns, rows) = grid(n);
    let mut b = Builder::new();
    for column in 0..columns {
        for _ in 0..rows {
            b.node(column);
        }
    }
    for v in rows..n {
        let before = b.column(b.layers[v] - 1);
        b.link(before[rng.below(rows)], v);
    }
    let mut attempts = 0;
    while b.links.len() < links.min(256) && attempts < 100_000 {
        attempts += 1;
        let span = if skip && rng.below(6) == 0 { 2 } else { 1 };
        let column = rng.below(columns - span);
        let (left, right) = (b.column(column), b.column(column + span));
        b.link(left[rng.below(rows)], right[rng.below(rows)]);
    }
    b.finish()
}

pub const CLASSES: [&str; 5] = ["pipeline", "tree", "series-parallel", "sparse", "dense"];

pub fn instance(class: &str, n: usize, skip: bool, seed: u64) -> Instance {
    let tag = CLASSES.iter().position(|c| *c == class).unwrap() as u64;
    let mut rng = Lcg::new(seed * 1_000_003 + tag * 7919 + n as u64 * 31 + u64::from(skip));
    let mut made = match class {
        "pipeline" => pipeline(n, skip, &mut rng),
        "tree" => tree(n, skip, &mut rng),
        "series-parallel" => series_parallel(n, skip, &mut rng),
        "sparse" => layered(n, n * 5 / 4, skip, &mut rng),
        _ => layered(n, n * 2, skip, &mut rng),
    };
    // Authored order is arbitrary. Relabel so the solver cannot read a drawing from it.
    let mut relabel: Vec<usize> = (0..made.layers.len()).collect();
    rng.shuffle(&mut relabel);
    let mut layers = vec![0; made.layers.len()];
    for (old, &new) in relabel.iter().enumerate() {
        layers[new] = made.layers[old];
    }
    for link in &mut made.links {
        *link = (relabel[link.0], relabel[link.1]);
    }
    made.links.sort_unstable();
    made.layers = layers;
    made
}

pub fn request(inst: &Instance, budget: Option<u64>, values: &mut dyn FnMut() -> u64) -> Value {
    let nodes: Vec<_> = inst
        .layers
        .iter()
        .enumerate()
        .map(|(i, layer)| json!({"id": format!("n{i}"), "layer": layer}))
        .collect();
    let edges: Vec<_> = inst
        .links
        .iter()
        .enumerate()
        .map(|(i, (a, b))| {
            json!({"id": format!("e{i}"), "source": format!("n{a}"), "target": format!("n{b}"), "value": values()})
        })
        .collect();
    let mut out = json!({"kind": "dag-optimal", "nodes": nodes, "edges": edges});
    if let Some(budget) = budget {
        out["searchBudget"] = json!(budget);
    }
    out
}

type Point = (i64, i64);
fn orientation(a: Point, b: Point, p: Point) -> i64 {
    ((b.0 - a.0) * (p.1 - a.1) - (b.1 - a.1) * (p.0 - a.0)).signum()
}
/// Proper intersections of the drawn segments, with no reference to the solver.
pub fn drawn_crossings(order: &Value, inst: &Instance) -> u64 {
    let mut position = HashMap::new();
    for (x, column) in order.as_array().unwrap().iter().enumerate() {
        for (y, id) in column.as_array().unwrap().iter().enumerate() {
            position.insert(id.as_str().unwrap().to_owned(), (x as i64, y as i64));
        }
    }
    let segments: Vec<_> = inst
        .links
        .iter()
        .map(|(a, b)| (position[&format!("n{a}")], position[&format!("n{b}")]))
        .collect();
    let mut crossings = 0;
    for (i, &(a, b)) in segments.iter().enumerate() {
        for &(c, d) in &segments[..i] {
            if orientation(a, b, c) * orientation(a, b, d) < 0
                && orientation(c, d, a) * orientation(c, d, b) < 0
            {
                crossings += 1;
            }
        }
    }
    crossings
}

/// Every seeded graph of one scale-table cell is proved optimal at the default
/// budget. The contract states these cells as the reach a caller can rely on,
/// so a solver change that opens one fails here and the two cannot part
/// silently. The benchmark below prints every cell.
fn proved(class: &str, skip: bool, sizes: &[usize]) {
    for &n in sizes {
        for seed in 0..40 {
            let inst = instance(class, n, skip, seed);
            let mut one = || 1;
            let bytes = serde_json::to_vec(&request(&inst, None, &mut one)).unwrap();
            let (report, _, _) = optimal_layout_json(&bytes).unwrap();
            let cell = format!("{class} n={n} skip={skip} seed={seed}");
            let upper = report["upperBound"].as_u64().unwrap();
            assert_eq!(
                drawn_crossings(&report["order"], &inst),
                upper,
                "{cell}: reported score is not the drawn score"
            );
            assert_eq!(
                report["lowerBound"].as_u64(),
                Some(upper),
                "{cell}: no longer proved optimal at the default budget"
            );
            assert_eq!(report["optimal"], json!(true), "{cell}");
        }
    }
}

#[test]
fn stated_reach_pipelines() {
    proved("pipeline", false, &[16, 32]);
}

#[test]
fn stated_reach_trees() {
    proved("tree", false, &[16, 32, 64, 128]);
}

#[test]
fn stated_reach_series_parallel() {
    proved("series-parallel", false, &[16, 32, 64, 128]);
    proved("series-parallel", true, &[16, 32]);
}

#[test]
fn stated_reach_layered() {
    proved("sparse", false, &[16, 32]);
    proved("dense", false, &[16]);
}

fn percentile(sorted: &[u128], p: usize) -> u128 {
    sorted[((sorted.len() * p).div_ceil(100)).clamp(1, sorted.len()) - 1]
}

#[test]
#[ignore = "benchmark: run with --ignored --nocapture in release"]
fn dag_scale_table() {
    let seeds: u64 = std::env::var("DAG_SCALE_SEEDS")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(40);
    let budget: Option<u64> = std::env::var("DAG_SCALE_BUDGET")
        .ok()
        .and_then(|s| s.parse().ok());
    let only = std::env::var("DAG_SCALE_ONLY").unwrap_or_default();
    let detail = std::env::var("DAG_SCALE_DETAIL").is_ok();
    let sizes: Vec<usize> = std::env::var("DAG_SCALE_NODES")
        .ok()
        .map(|s| s.split(',').filter_map(|n| n.parse().ok()).collect())
        .unwrap_or_else(|| vec![16, 32, 64, 128]);
    println!(
        "profile={} seeds={seeds} searchBudget={}",
        if cfg!(debug_assertions) {
            "debug"
        } else {
            "release"
        },
        budget.map_or("default".into(), |b| b.to_string())
    );
    println!("| class | skip | nodes | links | columns | widest | proved | mean gap | max gap | mean score | p50 ms | p99 ms | methods |");
    println!(
        "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |"
    );
    for class in CLASSES {
        if !only.is_empty() && !only.split(',').any(|c| c == class) {
            continue;
        }
        for skip in [false, true] {
            for &n in &sizes {
                let mut proved = 0;
                let mut gaps = vec![];
                let mut scores = 0u64;
                let mut links = 0;
                let mut columns = 0;
                let mut widest = 0;
                let mut times = vec![];
                let mut methods: HashMap<String, usize> = HashMap::new();
                for seed in 0..seeds {
                    let inst = instance(class, n, skip, seed);
                    let mut one = || 1;
                    let bytes = serde_json::to_vec(&request(&inst, budget, &mut one)).unwrap();
                    let mut report = Value::Null;
                    for _ in 0..3 {
                        let start = Instant::now();
                        let (geometry, _, _) = optimal_layout_json(&bytes).unwrap();
                        times.push(start.elapsed().as_micros());
                        report = geometry;
                    }
                    let upper = report["upperBound"].as_u64().unwrap();
                    let lower = report["lowerBound"].as_u64().unwrap();
                    assert_eq!(
                        drawn_crossings(&report["order"], &inst),
                        upper,
                        "{class} n={n} skip={skip} seed={seed}: reported score is not the drawn score"
                    );
                    assert!(lower <= upper);
                    assert_eq!(report["optimal"], json!(lower == upper));
                    assert_eq!(report["gap"], json!(upper - lower));
                    if detail {
                        println!(
                            "  {class} skip={skip} n={n} seed={seed}: {lower}..{upper} {} {}",
                            report["method"], report["work"]
                        );
                    }
                    proved += usize::from(lower == upper);
                    gaps.push(upper - lower);
                    scores += upper;
                    links += inst.links.len();
                    let depth = inst.layers.iter().max().unwrap() + 1;
                    columns += depth;
                    widest += (0..depth)
                        .map(|l| inst.layers.iter().filter(|&&x| x == l).count())
                        .max()
                        .unwrap();
                    *methods
                        .entry(report["method"].as_str().unwrap().to_owned())
                        .or_default() += 1;
                }
                times.sort_unstable();
                let mut names: Vec<_> = methods.into_iter().collect();
                names.sort();
                let s = seeds as f64;
                println!(
                    "| {class} | {} | {n} | {:.0} | {:.1} | {:.1} | {:.0}% | {:.2} | {} | {:.1} | {:.2} | {:.2} | {} |",
                    if skip { "yes" } else { "no" },
                    links as f64 / s,
                    columns as f64 / s,
                    widest as f64 / s,
                    100.0 * proved as f64 / s,
                    gaps.iter().sum::<u64>() as f64 / s,
                    gaps.iter().max().unwrap(),
                    scores as f64 / s,
                    percentile(&times, 50) as f64 / 1000.0,
                    percentile(&times, 99) as f64 / 1000.0,
                    names
                        .iter()
                        .map(|(m, c)| format!("{m} {c}"))
                        .collect::<Vec<_>>()
                        .join(", ")
                );
            }
        }
    }
}
