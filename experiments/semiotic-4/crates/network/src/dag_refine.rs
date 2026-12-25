//! Refinement of a layered order after the first bounds leave a gap.
//!
//! The score of a proper drawing is a sum over pairs of nodes that share a free
//! column. A pair has two states: authored order kept, or reversed. A unary
//! price depends on one pair. A coupled price depends on whether two pairs in
//! neighboring columns agree. Every lower bound here is a statement about that
//! sum, and every reported score is recomputed on the finished order by the
//! caller. A bound and a score that meet prove the order optimal. Nothing here
//! is certified by the laboratory. It is proved by search in Rust.
use super::{components, insertion, pair_price, subset, Crossing, Prices, SegmentPair};
use crate::MAX_TERM_VISITS;
use serde::Serialize;
use std::cmp::Reverse;
use std::collections::{BTreeMap, BinaryHeap};

#[derive(Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Refinement {
    /// Independent pieces that hold at least one pair.
    pub components: usize,
    /// Pieces whose bound and score meet.
    pub proved_components: usize,
    pub sweeps: usize,
    /// Price added to the pair floor by disjoint contradictory cycles.
    pub cycle_bound: u64,
    pub column_transitions: usize,
    pub search_steps: usize,
    pub search_rounds: usize,
    /// Nodes moved while sifting a drawing with skip links on its true segments.
    #[serde(skip_serializing_if = "is_zero")]
    pub segment_moves: usize,
}
fn is_zero(n: &usize) -> bool {
    *n == 0
}
impl Refinement {
    pub(super) fn absorb(&mut self, other: Refinement) {
        self.components = self.components.max(other.components);
        self.proved_components = self.proved_components.max(other.proved_components);
        self.sweeps += other.sweeps;
        self.cycle_bound = self.cycle_bound.max(other.cycle_bound);
        self.column_transitions += other.column_transitions;
        self.search_steps += other.search_steps;
        self.search_rounds += other.search_rounds;
        self.segment_moves += other.segment_moves;
    }
}

#[derive(Clone, Copy)]
struct Term {
    a: usize,
    b: usize,
    c: usize,
    d: usize,
    price: u64,
}

/// One independent part of the ordering problem, in local indices.
struct Piece {
    /// Global node ids of each column, in authored order.
    nodes: Vec<Vec<usize>>,
    /// Global column index of each local column. Consecutive by construction.
    level: Vec<usize>,
    /// `unary[j][x][y]` is the price of drawing x above y.
    unary: Vec<Prices>,
    /// `links[j]` couples local columns j and j + 1.
    links: Vec<Vec<Term>>,
}
type Order = Vec<Vec<usize>>;

fn positions(order: &Order) -> Order {
    order
        .iter()
        .map(|col| {
            let mut pos = vec![0; col.len()];
            for (i, &v) in col.iter().enumerate() {
                pos[v] = i;
            }
            pos
        })
        .collect()
}
impl Piece {
    fn cost(&self, order: &Order) -> u64 {
        let pos = positions(order);
        let mut total = 0;
        for (j, col) in order.iter().enumerate() {
            total += pair_price(&self.unary[j], col);
            if j + 1 < order.len() {
                total += self.links[j]
                    .iter()
                    .filter(|t| (pos[j][t.a] < pos[j][t.b]) != (pos[j + 1][t.c] < pos[j + 1][t.d]))
                    .map(|t| t.price)
                    .sum::<u64>();
            }
        }
        total
    }
    fn terms(&self) -> usize {
        self.links.iter().map(Vec::len).sum()
    }
    /// Pair prices of column j given the current order of the chosen neighbors.
    fn matrix(&self, j: usize, pos: &Order, left: bool, right: bool) -> Prices {
        let mut m = self.unary[j].clone();
        if left && j > 0 {
            for t in &self.links[j - 1] {
                if pos[j - 1][t.a] < pos[j - 1][t.b] {
                    m[t.d][t.c] += t.price
                } else {
                    m[t.c][t.d] += t.price
                }
            }
        }
        if right && j + 1 < self.nodes.len() {
            for t in &self.links[j] {
                if pos[j + 1][t.c] < pos[j + 1][t.d] {
                    m[t.b][t.a] += t.price
                } else {
                    m[t.a][t.b] += t.price
                }
            }
        }
        m
    }
}

/// Move each element to its cheapest slot until a pass changes nothing.
fn sift(p: &Prices, seq: &mut Vec<usize>) {
    for _ in 0..8 {
        let mut moved = false;
        for v in 0..p.len() {
            let Some(at) = seq.iter().position(|&u| u == v) else {
                continue;
            };
            seq.remove(at);
            let mut price: u64 = seq.iter().map(|&u| p[v][u]).sum();
            let mut slots = vec![price];
            for &u in seq.iter() {
                price = price - p[v][u] + p[u][v];
                slots.push(price);
            }
            // The first strict minimum keeps a tied element where it stood.
            let mut best = at;
            for (i, &s) in slots.iter().enumerate() {
                if s < slots[best] {
                    best = i;
                }
            }
            moved |= best != at;
            seq.insert(best, v);
        }
        if !moved {
            break;
        }
    }
}

/// A cheap order for one price matrix. Exact when every cyclic block is small.
fn order_column(p: &Prices, current: &[usize]) -> Vec<usize> {
    // Work in current-position space so ties keep the order they already have.
    let k = current.len();
    let q: Prices = (0..k)
        .map(|i| (0..k).map(|j| p[current[i]][current[j]]).collect())
        .collect();
    let mut out = Vec::with_capacity(k);
    for block in components(&q) {
        if block.len() == 1 {
            out.push(current[block[0]]);
        } else if block.len() <= 9 {
            out.extend(subset(&q, &block).0.into_iter().map(|i| current[i]));
        } else {
            let mut seq = insertion(&q, &block);
            if pair_price(&q, &block) <= pair_price(&q, &seq) {
                seq = block.clone();
            }
            // Sifting needs a dense index space.
            let dense: Prices = seq
                .iter()
                .map(|&i| seq.iter().map(|&j| q[i][j]).collect())
                .collect();
            let mut local: Vec<usize> = (0..seq.len()).collect();
            sift(&dense, &mut local);
            out.extend(local.into_iter().map(|i| current[seq[i]]));
        }
    }
    out
}

const ROUNDS: usize = 8;
/// One-sided sweeps in both directions, then two-sided descent. Returns the
/// number of column passes. `best` never gets worse.
fn improve(piece: &Piece, best: &mut Order, best_cost: &mut u64, floor: u64) -> usize {
    let cols = piece.nodes.len();
    let identity: Order = piece.nodes.iter().map(|c| (0..c.len()).collect()).collect();
    let mut passes = 0;
    // Each pass reads every term once. The guard keeps a dense piece bounded.
    let allowance = (MAX_TERM_VISITS / (1 + piece.terms())).max(4);
    let mut starts = vec![best.clone()];
    if *best != identity {
        starts.push(identity);
    }
    for start in starts {
        for forward_first in [true, false] {
            let mut cur = start.clone();
            let mut seen = piece.cost(&cur);
            for _ in 0..ROUNDS {
                let before = seen;
                for half in 0..2 {
                    let forward = (half == 0) == forward_first;
                    let range: Vec<usize> = if forward {
                        (1..cols).collect()
                    } else {
                        (0..cols.saturating_sub(1)).rev().collect()
                    };
                    for j in range {
                        let pos = positions(&cur);
                        let m = piece.matrix(j, &pos, forward, !forward);
                        cur[j] = order_column(&m, &cur[j]);
                    }
                    passes += 1;
                    let now = piece.cost(&cur);
                    if now < *best_cost {
                        *best_cost = now;
                        *best = cur.clone();
                    }
                    seen = seen.min(now);
                }
                if seen >= before || *best_cost == floor || passes >= allowance {
                    break;
                }
            }
            if *best_cost == floor || passes >= allowance {
                break;
            }
        }
        if *best_cost == floor || passes >= allowance {
            break;
        }
    }
    // Two-sided descent accepts strict reductions only, so it terminates.
    let mut cur = best.clone();
    for _ in 0..2 * ROUNDS {
        if *best_cost == floor || passes >= allowance {
            break;
        }
        let mut changed = false;
        for j in 0..cols {
            let pos = positions(&cur);
            let m = piece.matrix(j, &pos, true, true);
            let next = order_column(&m, &cur[j]);
            if pair_price(&m, &next) < pair_price(&m, &cur[j]) {
                cur[j] = next;
                changed = true;
            }
        }
        passes += 1;
        if !changed {
            break;
        }
    }
    let now = piece.cost(&cur);
    if now < *best_cost {
        *best_cost = now;
        *best = cur;
    }
    passes
}

/// One priced disagreement between two pair states. A unary price joins a
/// pair to the ground vertex, whose state is always 0. The price is paid when
/// the two states XOR to `bad`. The other side costs nothing.
struct Link {
    u: usize,
    v: usize,
    bad: u8,
    price: u64,
}
/// The pair model with every price reduced so its cheaper side costs nothing.
struct Pairs {
    base: Vec<usize>,
    width: Vec<usize>,
    /// Column and the two local nodes of each pair, lower index first.
    who: Vec<(usize, usize, usize)>,
    links: Vec<Link>,
    /// Link indices at each vertex. The ground vertex is last.
    at: Vec<Vec<usize>>,
    /// Sum of every cheaper side. A lower bound on the piece.
    floor: u64,
    /// Pairs whose state can change the score.
    relevant: Vec<usize>,
    weight: Vec<u64>,
    /// No unary price prefers a side, so reversing every column costs the same.
    symmetric: bool,
}
/// Disjoint contradictory cycles and what they leave of every link price.
struct Packing {
    total: u64,
    spare: Vec<u64>,
    /// Cycles through each link, with the price each cycle took from it.
    member: Vec<Vec<(usize, u64)>>,
    cycles: usize,
}
impl Pairs {
    fn id(&self, j: usize, x: usize, y: usize) -> usize {
        let (x, y) = (x.min(y), x.max(y));
        self.base[j] + x * (2 * self.width[j] - x - 1) / 2 + (y - x - 1)
    }
    fn build(piece: &Piece) -> Self {
        let mut m = Pairs {
            base: vec![],
            width: piece.nodes.iter().map(Vec::len).collect(),
            who: vec![],
            links: vec![],
            at: vec![],
            floor: 0,
            relevant: vec![],
            weight: vec![],
            symmetric: true,
        };
        let mut unary = vec![];
        for (j, col) in piece.nodes.iter().enumerate() {
            m.base.push(m.who.len());
            for x in 0..col.len() {
                for y in x + 1..col.len() {
                    let (keep, flip) = (piece.unary[j][x][y], piece.unary[j][y][x]);
                    m.floor += keep.min(flip);
                    // State 1 reverses the pair. The dearer state carries the difference.
                    unary.push((u8::from(flip > keep), keep.abs_diff(flip)));
                    m.who.push((j, x, y));
                }
            }
        }
        let ground = m.who.len();
        for (p, (bad, price)) in unary.into_iter().enumerate() {
            if price > 0 {
                m.symmetric = false;
                m.links.push(Link {
                    u: p,
                    v: ground,
                    bad,
                    price,
                });
            }
        }
        for (j, terms) in piece.links.iter().enumerate() {
            // A term crosses when exactly one of its pairs is reversed relative
            // to the other, counted from the authored orientation of each.
            let mut votes: BTreeMap<(usize, usize), [u64; 2]> = BTreeMap::new();
            for t in terms {
                let key = (m.id(j, t.a, t.b), m.id(j + 1, t.c, t.d));
                let bad = 1 ^ usize::from(t.a > t.b) ^ usize::from(t.c > t.d);
                votes.entry(key).or_insert([0; 2])[bad] += t.price;
            }
            for ((p, q), w) in votes {
                m.floor += w[0].min(w[1]);
                if w[0] != w[1] {
                    m.links.push(Link {
                        u: p,
                        v: q,
                        bad: u8::from(w[1] > w[0]),
                        price: w[0].abs_diff(w[1]),
                    });
                }
            }
        }
        m.at = vec![vec![]; ground + 1];
        m.weight = vec![0; ground + 1];
        for (e, l) in m.links.iter().enumerate() {
            m.at[l.u].push(e);
            m.at[l.v].push(e);
            m.weight[l.u] += l.price;
            m.weight[l.v] += l.price;
        }
        m.relevant = (0..ground).filter(|&p| m.weight[p] > 0).collect();
        m
    }

    /// Disjoint contradictory cycles. Around a cycle the cheaper sides ask for
    /// states whose XOR must vanish. When it does not, every assignment pays
    /// the dearer side of at least one link on the cycle. Each cycle takes its
    /// smallest remaining price from all of its links, so no link is charged
    /// beyond its price and the amounts add to a lower bound on the excess
    /// over the floor.
    fn pack(&self, want: u64) -> Packing {
        let ground = self.who.len();
        let mut out = Packing {
            total: 0,
            spare: self.links.iter().map(|l| l.price).collect(),
            member: vec![vec![]; self.links.len()],
            cycles: 0,
        };
        let same = |e: usize| self.links[e].bad ^ 1;
        let across = |e: usize, u: usize| self.links[e].u ^ self.links[e].v ^ u;
        let mut visits = 0;
        let mut label = vec![0u8; ground + 1];
        let mut depth = vec![usize::MAX; ground + 1];
        let mut up = vec![usize::MAX; ground + 1];
        while out.total < want && visits < MAX_TERM_VISITS {
            visits += self.links.len() + ground + 1;
            depth.fill(usize::MAX);
            let mut tree = vec![false; self.links.len()];
            for root in (0..=ground).rev() {
                if depth[root] != usize::MAX {
                    continue;
                }
                depth[root] = 0;
                label[root] = 0;
                let mut queue = vec![root];
                let mut head = 0;
                while head < queue.len() {
                    let u = queue[head];
                    head += 1;
                    for &e in &self.at[u] {
                        let v = across(e, u);
                        if out.spare[e] > 0 && depth[v] == usize::MAX {
                            depth[v] = depth[u] + 1;
                            label[v] = label[u] ^ same(e);
                            up[v] = e;
                            tree[e] = true;
                            queue.push(v);
                        }
                    }
                }
            }
            let walk = |e: usize, mut visit: Option<&mut Vec<usize>>| {
                let (mut x, mut y, mut len) = (self.links[e].u, self.links[e].v, 1usize);
                while x != y {
                    if depth[x] < depth[y] {
                        std::mem::swap(&mut x, &mut y);
                    }
                    if let Some(list) = visit.as_deref_mut() {
                        list.push(up[x]);
                    }
                    x = across(up[x], x);
                    len += 1;
                }
                len
            };
            // Shortest fundamental cycles first: they spend the least price.
            let mut odd: Vec<(usize, usize)> = (0..self.links.len())
                .filter(|&e| {
                    out.spare[e] > 0
                        && !tree[e]
                        && label[self.links[e].u] ^ label[self.links[e].v] != same(e)
                })
                .map(|e| (walk(e, None), e))
                .collect();
            if odd.is_empty() {
                break;
            }
            odd.sort_unstable();
            for (len, e) in odd {
                visits += len;
                let mut cycle = vec![e];
                walk(e, Some(&mut cycle));
                let least = cycle.iter().map(|&i| out.spare[i]).min().unwrap();
                if least > 0 {
                    for i in cycle {
                        out.spare[i] -= least;
                        out.member[i].push((out.cycles, least));
                    }
                    out.total += least;
                    out.cycles += 1;
                }
            }
        }
        out
    }
}

/// Exact chain over whole column orders of one piece, when it fits the budget.
fn chain(piece: &Piece, budget: usize) -> Option<(Order, u64, usize)> {
    let mut sizes = vec![];
    for col in &piece.nodes {
        let mut k = 1usize;
        for i in 2..=col.len() {
            k = k.checked_mul(i)?;
            if k > budget.min(5040) {
                return None;
            }
        }
        sizes.push(k)
    }
    let steps = sizes
        .windows(2)
        .try_fold(sizes[0], |sum, p| sum.checked_add(p[0].checked_mul(p[1])?))?;
    let visits = sizes
        .windows(2)
        .zip(&piece.links)
        .try_fold(0usize, |sum, (p, t)| {
            sum.checked_add(p[0].checked_mul(p[1])?.checked_mul(1 + t.len())?)
        })?;
    if steps > budget || visits > MAX_TERM_VISITS {
        return None;
    }
    let states: Vec<Vec<Vec<usize>>> = piece
        .nodes
        .iter()
        .map(|col| {
            let mut orders = vec![];
            let mut seed: Vec<usize> = (0..col.len()).collect();
            super::arrangements(&mut seed, 0, &mut orders);
            orders
        })
        .collect();
    let places = |order: &Vec<usize>| {
        let mut pos = vec![0; order.len()];
        for (i, &v) in order.iter().enumerate() {
            pos[v] = i;
        }
        pos
    };
    let mut prev: Vec<u64> = states[0]
        .iter()
        .map(|o| pair_price(&piece.unary[0], o))
        .collect();
    let mut back = vec![];
    for j in 1..states.len() {
        let mut row = vec![u64::MAX; sizes[j]];
        let mut parent = vec![0; sizes[j]];
        let left: Vec<Vec<usize>> = states[j - 1].iter().map(places).collect();
        for (s, col) in states[j].iter().enumerate() {
            let pos = places(col);
            let own = pair_price(&piece.unary[j], col);
            for (k, lpos) in left.iter().enumerate() {
                let cost = prev[k]
                    + own
                    + piece.links[j - 1]
                        .iter()
                        .filter(|t| (lpos[t.a] < lpos[t.b]) != (pos[t.c] < pos[t.d]))
                        .map(|t| t.price)
                        .sum::<u64>();
                if cost < row[s] {
                    row[s] = cost;
                    parent[s] = k;
                }
            }
        }
        back.push(parent);
        prev = row;
    }
    let (mut state, &best) = prev.iter().enumerate().min_by_key(|&(_, v)| v)?;
    let mut order = vec![];
    for j in (0..states.len()).rev() {
        order.push(states[j][state].clone());
        if j > 0 {
            state = back[j - 1][state];
        }
    }
    order.reverse();
    Some((order, best, steps))
}

const UNKNOWN: u8 = 2;
/// Depth-first search over pair states with a rising price threshold.
///
/// Two lower bounds hold at every node, and the larger one prunes.
///
/// The first reads full prices. `g` is the price of every link whose two ends
/// are decided. `rest` sums, over undecided pairs, the cheaper of its two
/// prices against the ends already decided. A link between two undecided
/// pairs is bounded by zero. So `floor + g + rest` never exceeds a completion.
///
/// The second reads the packing. A link price is its spare plus what each
/// cycle through it took. Every cycle has at least one paid link in every
/// assignment. So a completion costs at least the floor, plus the packed
/// total, plus the spare of every paid link, plus a cycle's amount again for
/// each paid link on it after the first. `paid` holds the last two for decided
/// links, and `rest_spare` is `rest` computed on spares.
///
/// Transitivity inside a column is closed after every decision. A state with
/// every relevant pair decided and no cyclic triple extends to a total order
/// at the same price.
struct Search<'a> {
    m: &'a Pairs,
    pack: &'a Packing,
    state: Vec<u8>,
    price: Vec<[u64; 2]>,
    spare: Vec<[u64; 2]>,
    g: u64,
    rest: u64,
    paid: u64,
    rest_spare: u64,
    hits: Vec<u32>,
    trail: Vec<usize>,
    /// `(regret, weight, pair)` for every undecided relevant pair, plus stale
    /// entries that `select` discards. An entry is pushed whenever a regret
    /// changes or a pair becomes undecided again.
    heap: BinaryHeap<(u64, u64, Reverse<usize>)>,
    steps: usize,
    visits: usize,
}
enum Round {
    Solved,
    /// No order at or under the threshold. The value is the next threshold.
    Raised(u64),
    Stopped,
}
fn least(pair: &[u64; 2]) -> u64 {
    pair[0].min(pair[1])
}
impl<'a> Search<'a> {
    fn new(m: &'a Pairs, pack: &'a Packing) -> Self {
        let ground = m.who.len();
        let mut state = vec![UNKNOWN; ground + 1];
        state[ground] = 0;
        let mut price = vec![[0; 2]; ground + 1];
        let mut spare = vec![[0; 2]; ground + 1];
        for (e, l) in m.links.iter().enumerate() {
            if l.v == ground {
                price[l.u][l.bad as usize] += l.price;
                spare[l.u][l.bad as usize] += pack.spare[e];
            }
        }
        Search {
            m,
            pack,
            state,
            price,
            spare,
            g: 0,
            rest: 0,
            paid: 0,
            rest_spare: 0,
            hits: vec![0; pack.cycles],
            trail: vec![],
            heap: BinaryHeap::new(),
            steps: 0,
            visits: 0,
        }
    }
    fn bounds(&self) -> (u64, u64) {
        (
            self.m.floor + self.g + self.rest,
            self.m.floor + self.pack.total + self.paid + self.rest_spare,
        )
    }
    fn bound(&self) -> u64 {
        let (full, packed) = self.bounds();
        full.max(packed)
    }
    /// A decided link is paid: charge its spare and repeated cycle amounts.
    fn pay(&mut self, e: usize, on: bool) {
        let pack = self.pack;
        if on {
            self.paid += pack.spare[e];
            for &(cycle, amount) in &pack.member[e] {
                self.hits[cycle] += 1;
                if self.hits[cycle] > 1 {
                    self.paid += amount;
                }
            }
        } else {
            for &(cycle, amount) in pack.member[e].iter().rev() {
                if self.hits[cycle] > 1 {
                    self.paid -= amount;
                }
                self.hits[cycle] -= 1;
            }
            self.paid -= pack.spare[e];
        }
    }
    /// Move the prices of one link onto or off the undecided end `q`.
    fn lean(&mut self, q: usize, side: usize, e: usize, on: bool) {
        self.rest -= least(&self.price[q]);
        self.rest_spare -= least(&self.spare[q]);
        if on {
            self.price[q][side] += self.m.links[e].price;
            self.spare[q][side] += self.pack.spare[e];
        } else {
            self.price[q][side] -= self.m.links[e].price;
            self.spare[q][side] -= self.pack.spare[e];
        }
        self.rest += least(&self.price[q]);
        self.rest_spare += least(&self.spare[q]);
        self.offer(q);
    }
    fn set(&mut self, p: usize, x: u8) {
        let m = self.m;
        self.state[p] = x;
        self.trail.push(p);
        self.steps += 1;
        self.g += self.price[p][x as usize];
        self.rest -= least(&self.price[p]);
        self.rest_spare -= least(&self.spare[p]);
        for &e in &m.at[p] {
            let l = &m.links[e];
            let q = l.u ^ l.v ^ p;
            if self.state[q] == UNKNOWN {
                self.lean(q, (x ^ l.bad) as usize, e, true);
            } else if x ^ self.state[q] == l.bad {
                self.pay(e, true);
            }
        }
    }
    fn undo_to(&mut self, len: usize) {
        let m = self.m;
        while self.trail.len() > len {
            let p = self.trail.pop().unwrap();
            let x = self.state[p];
            for &e in m.at[p].iter().rev() {
                let l = &m.links[e];
                let q = l.u ^ l.v ^ p;
                if self.state[q] == UNKNOWN {
                    self.lean(q, (x ^ l.bad) as usize, e, false);
                } else if x ^ self.state[q] == l.bad {
                    self.pay(e, false);
                }
            }
            self.state[p] = UNKNOWN;
            self.rest_spare += least(&self.spare[p]);
            self.rest += least(&self.price[p]);
            self.g -= self.price[p][x as usize];
            self.offer(p);
        }
    }
    fn regret(&self, p: usize) -> u64 {
        self.price[p][0].abs_diff(self.price[p][1])
    }
    fn offer(&mut self, p: usize) {
        if self.m.weight[p] > 0 {
            self.heap
                .push((self.regret(p), self.m.weight[p], Reverse(p)));
        }
    }
    fn refill(&mut self) {
        self.heap.clear();
        for i in 0..self.m.relevant.len() {
            let p = self.m.relevant[i];
            if self.state[p] == UNKNOWN {
                self.offer(p);
            }
        }
    }
    /// Is x known to be above y in column j?
    fn above(&self, j: usize, x: usize, y: usize) -> bool {
        let s = self.state[self.m.id(j, x, y)];
        s != UNKNOWN && (s == 0) == (x < y)
    }
    /// Decide a pair and close transitivity. False on a cyclic triple.
    fn decide(&mut self, p: usize, x: u8) -> bool {
        let mut queue = vec![(p, x)];
        while let Some((p, x)) = queue.pop() {
            if self.state[p] == x {
                continue;
            }
            if self.state[p] != UNKNOWN {
                return false;
            }
            self.set(p, x);
            let (j, lo, hi) = self.m.who[p];
            let (top, bottom) = if x == 0 { (lo, hi) } else { (hi, lo) };
            for z in 0..self.m.width[j] {
                if z == top || z == bottom {
                    continue;
                }
                if self.above(j, bottom, z) {
                    queue.push((self.m.id(j, top, z), u8::from(top > z)));
                }
                if self.above(j, z, top) {
                    queue.push((self.m.id(j, z, bottom), u8::from(z > bottom)));
                }
            }
        }
        true
    }
    /// The undecided pair with the largest regret, then the largest weight.
    /// `None` means every relevant pair is decided.
    fn select(&mut self) -> Option<usize> {
        if self.heap.len() > 8 * self.m.relevant.len() + 64 {
            self.visits += self.m.relevant.len();
            self.refill();
        }
        while let Some(&(regret, _, Reverse(p))) = self.heap.peek() {
            self.visits += 1;
            if self.state[p] == UNKNOWN && regret == self.regret(p) {
                return Some(p);
            }
            self.heap.pop();
        }
        None
    }
    fn round(&mut self, threshold: u64, budget: usize) -> Round {
        // Each frame is an open decision: the pair, the trail length before
        // it, and the other state while that is still untried.
        let mut frames: Vec<(usize, usize, Option<u8>)> = vec![];
        let mut next = u64::MAX;
        let mut first = true;
        self.refill();
        loop {
            if self.steps >= budget || self.visits >= MAX_TERM_VISITS {
                self.undo_to(0);
                return Round::Stopped;
            }
            let mut alive = self.bound() <= threshold;
            if !alive {
                next = next.min(self.bound());
            } else {
                let Some(p) = self.select() else {
                    return Round::Solved;
                };
                let cheap = u8::from(self.price[p][1] < self.price[p][0]);
                let (full, packed) = self.bounds();
                // Cycle packing can reverse the cheaper side. Price the actual
                // alternative independently in both relaxations before pruning it.
                let alternate = usize::from(cheap ^ 1);
                let other = (full + (self.price[p][alternate] - least(&self.price[p])))
                    .max(packed + (self.spare[p][alternate] - least(&self.spare[p])));
                if other > threshold {
                    // The dearer side alone passes the threshold: a forced step.
                    next = next.min(other);
                } else if !(first && self.m.symmetric) {
                    // Reversing every column preserves a price with no unary
                    // preference, so one side of the first decision covers both.
                    frames.push((p, self.trail.len(), Some(cheap ^ 1)));
                }
                first = false;
                alive = self.decide(p, cheap);
            }
            if alive {
                continue;
            }
            // Back up to the latest decision with an untried side.
            loop {
                let Some((p, len, alt)) = frames.pop() else {
                    self.undo_to(0);
                    return Round::Raised(next);
                };
                self.undo_to(len);
                if let Some(x) = alt {
                    frames.push((p, len, None));
                    if self.decide(p, x) {
                        break;
                    }
                }
            }
        }
    }
    /// A total order that extends the decided relations of each column.
    fn order(&self) -> Order {
        (0..self.m.width.len())
            .map(|j| {
                let k = self.m.width[j];
                let mut col: Vec<usize> = (0..k).collect();
                let over: Vec<usize> = (0..k)
                    .map(|x| (0..k).filter(|&z| z != x && self.above(j, z, x)).count())
                    .collect();
                // In a transitive relation a node has strictly more nodes above
                // it than anything above it has. Ties are free pairs.
                crate::sort_by_key(&mut col, |&x| (over[x], x));
                col
            })
            .collect()
    }
}

struct Solved {
    order: Order,
    cost: u64,
    lower: u64,
    packing: Option<Packing>,
}

/// Inputs shared by the proper solver and the proper part of a skip drawing.
pub(super) struct Layered<'a> {
    pub blocks: &'a [Vec<usize>],
    pub fixed: &'a [bool],
    pub strips: &'a [Vec<Crossing>],
    /// Authored row of every node.
    pub auth: &'a [usize],
    /// Pair prices of each free column against its fixed neighbors and authored order.
    pub unary: &'a [Prices],
}
pub(super) struct Outcome {
    pub order: Vec<Vec<usize>>,
    pub lower: u64,
    pub stats: Refinement,
}

pub(super) fn proper(
    input: &Layered<'_>,
    start: &[Vec<usize>],
    budget: usize,
    search: bool,
) -> Outcome {
    let Layered {
        blocks,
        fixed,
        strips,
        auth,
        unary,
    } = *input;
    let n = auth.len();
    let levels = blocks.len();
    // Nodes that share a priced decision belong to one piece.
    let mut root: Vec<usize> = (0..n).collect();
    fn find(root: &mut [usize], mut v: usize) -> usize {
        while root[v] != v {
            root[v] = root[root[v]];
            v = root[v];
        }
        v
    }
    let join = |root: &mut Vec<usize>, a: usize, b: usize| {
        let (a, b) = (find(root, a), find(root, b));
        if a != b {
            root[a.max(b)] = a.min(b);
        }
    };
    let mut constant = 0;
    for i in 0..levels - 1 {
        match (fixed[i], fixed[i + 1]) {
            (true, true) => {
                constant += strips[i]
                    .iter()
                    .filter(|t| t.crosses(auth))
                    .map(|t| t.price)
                    .sum::<u64>()
            }
            (false, false) => {
                for t in &strips[i] {
                    join(&mut root, t.a, t.c);
                    join(&mut root, t.b, t.d);
                }
            }
            _ => {}
        }
    }
    for i in (0..levels).filter(|&i| !fixed[i]) {
        for (x, &u) in blocks[i].iter().enumerate() {
            for (y, &v) in blocks[i].iter().enumerate().skip(x + 1) {
                if unary[i][x][y] != unary[i][y][x] {
                    join(&mut root, u, v);
                }
            }
        }
    }
    let piece_of: Vec<usize> = (0..n).map(|v| find(&mut root, v)).collect();
    // Pairs split across pieces cost the same either way.
    for i in (0..levels).filter(|&i| !fixed[i]) {
        for (x, &u) in blocks[i].iter().enumerate() {
            for (y, &v) in blocks[i].iter().enumerate().skip(x + 1) {
                if piece_of[u] != piece_of[v] {
                    constant += unary[i][x][y];
                }
            }
        }
    }
    let mut ids: Vec<usize> = (0..levels)
        .filter(|&i| !fixed[i])
        .flat_map(|i| blocks[i].iter().map(|&v| piece_of[v]))
        .collect();
    ids.sort_unstable();
    ids.dedup();
    let start_row = super::rows(start, n);
    let mut stats = Refinement::default();
    let mut pieces = vec![];
    let mut solved: Vec<Solved> = vec![];
    for &id in &ids {
        let mut piece = Piece {
            nodes: vec![],
            level: vec![],
            unary: vec![],
            links: vec![],
        };
        let mut local = vec![usize::MAX; n];
        for i in (0..levels).filter(|&i| !fixed[i]) {
            let col: Vec<usize> = blocks[i]
                .iter()
                .copied()
                .filter(|&v| piece_of[v] == id)
                .collect();
            if col.is_empty() {
                continue;
            }
            for (x, &v) in col.iter().enumerate() {
                local[v] = x;
            }
            piece.unary.push(
                col.iter()
                    .map(|&u| col.iter().map(|&v| unary[i][auth[u]][auth[v]]).collect())
                    .collect(),
            );
            piece.level.push(i);
            piece.nodes.push(col);
        }
        for j in 0..piece.level.len() - 1 {
            let i = piece.level[j];
            let terms = if piece.level[j + 1] == i + 1 {
                strips[i]
                    .iter()
                    .filter(|t| piece_of[t.a] == id && piece_of[t.b] == id)
                    .map(|t| Term {
                        a: local[t.a],
                        b: local[t.b],
                        c: local[t.c],
                        d: local[t.d],
                        price: t.price,
                    })
                    .collect()
            } else {
                vec![]
            };
            piece.links.push(terms);
        }
        // Begin from the order the first pass already found.
        let mut order: Order = piece
            .nodes
            .iter()
            .map(|col| {
                let mut seq: Vec<usize> = (0..col.len()).collect();
                crate::sort_by_key(&mut seq, |&x| start_row[col[x]]);
                seq
            })
            .collect();
        let pairs = Pairs::build(&piece);
        let mut cost = piece.cost(&order);
        let mut lower = pairs.floor;
        if !pairs.who.is_empty() {
            stats.components += 1;
            if lower < cost {
                stats.sweeps += improve(&piece, &mut order, &mut cost, lower);
            }
        }
        let packing = (lower < cost).then(|| pairs.pack(cost - lower));
        if let Some(packed) = &packing {
            debug_assert!(
                lower + packed.total <= cost,
                "cycle bound passed a drawn price"
            );
            stats.cycle_bound += packed.total;
            lower = (lower + packed.total).min(cost);
        }
        solved.push(Solved {
            order,
            cost,
            lower,
            packing,
        });
        pieces.push((piece, pairs));
    }
    // Exact stages share what is left of the budget evenly among open pieces.
    let mut left = if search { budget } else { 0 };
    let mut open: Vec<usize> = (0..pieces.len())
        .filter(|&i| solved[i].lower < solved[i].cost)
        .collect();
    crate::sort_by_key(&mut open, |&i| (solved[i].cost - solved[i].lower, i));
    for (rank, &i) in open.iter().enumerate() {
        let share = left / (open.len() - rank);
        if share == 0 {
            break;
        }
        let (piece, pairs) = &pieces[i];
        let s = &mut solved[i];
        if let Some((order, exact, steps)) = chain(piece, share) {
            left -= steps;
            stats.column_transitions += steps;
            s.order = order;
            s.cost = exact;
            s.lower = exact;
            continue;
        }
        let Some(packing) = &s.packing else { continue };
        let mut hunt = Search::new(pairs, packing);
        // A proof needs a round for each unit of gap, and rounds grow. When
        // the gap passes twice the logarithm of the budget, one short round at
        // the bound still catches a drawing that propagation alone can find.
        let unit = pairs.links.iter().map(|l| l.price).min().unwrap_or(1);
        let far = (s.cost - s.lower).div_ceil(unit) > 2 * u64::from(budget.ilog2());
        let allowance = if far { share / 16 } else { share };
        while s.lower < s.cost {
            stats.search_rounds += 1;
            match hunt.round(s.lower, allowance) {
                Round::Solved => {
                    let order = hunt.order();
                    // Keep the bound only when the drawn price confirms it.
                    if piece.cost(&order) == s.lower {
                        s.cost = s.lower;
                        s.order = order;
                    }
                    break;
                }
                Round::Raised(next) => {
                    s.lower = next.min(s.cost);
                    if far {
                        break;
                    }
                }
                Round::Stopped => break,
            }
        }
        left -= hunt.steps.min(left);
        stats.search_steps += hunt.steps;
    }
    stats.proved_components =
        solved.iter().filter(|s| s.lower == s.cost).count() - (solved.len() - stats.components);
    // Stack the pieces. No link joins two pieces, so none of them can cross.
    let mut order: Vec<Vec<usize>> = blocks.to_vec();
    for i in (0..levels).filter(|&i| !fixed[i]) {
        order[i].clear();
    }
    for ((piece, _), s) in pieces.iter().zip(&solved) {
        for (j, &i) in piece.level.iter().enumerate() {
            order[i].extend(s.order[j].iter().map(|&x| piece.nodes[j][x]));
        }
    }
    Outcome {
        order,
        lower: constant + solved.iter().map(|s| s.lower).sum::<u64>(),
        stats,
    }
}

/// Sift single nodes of a drawing with skip links, scored on the true segments.
///
/// A node walks to the top of its column and then to the bottom, one neighbor
/// swap at a time. A swap moves two rows, so only the segment pairs at those
/// two nodes are scored again. The node settles where the running change is
/// smallest, and stays home unless that is a strict reduction. Returns the
/// number of nodes moved.
pub(super) fn polish(
    order: &mut [Vec<usize>],
    fixed: &[bool],
    terms: &[SegmentPair],
    prices: &[u64],
    keep: u64,
    n: usize,
) -> usize {
    let mut row = super::rows(order, n);
    let mut at = vec![vec![]; n];
    for (t, s) in terms.iter().enumerate() {
        for &v in &s.nodes {
            at[v].push(t);
        }
    }
    let mut crossing: Vec<bool> = terms.iter().map(|s| s.crosses(&row)).collect();
    let mut visits = terms.len();
    let mut moves = 0;
    // Exchange rows r and r + 1 of one column and return the change in price.
    let mut swap = |col: &mut Vec<usize>, row: &mut Vec<usize>, r: usize, visits: &mut usize| {
        let (u, w) = (col[r], col[r + 1]);
        col.swap(r, r + 1);
        row[u] = r + 1;
        row[w] = r;
        let mut change = keep as i64 * (i64::from(w > u) - i64::from(u > w));
        for &t in at[u].iter().chain(&at[w]) {
            let now = terms[t].crosses(row);
            if now != crossing[t] {
                change += if now {
                    prices[t] as i64
                } else {
                    -(prices[t] as i64)
                };
                crossing[t] = now;
            }
        }
        *visits += at[u].len() + at[w].len();
        change
    };
    loop {
        let mut improved = false;
        for i in (0..order.len()).filter(|&i| !fixed[i]) {
            let mut members = order[i].clone();
            members.sort_unstable();
            let last = members.len() - 1;
            for v in members {
                if visits >= MAX_TERM_VISITS / 8 {
                    return moves;
                }
                let home = row[v];
                let mut change = 0i64;
                let mut best = (0i64, home);
                for r in (0..home).rev() {
                    change += swap(&mut order[i], &mut row, r, &mut visits);
                    if change < best.0 {
                        best = (change, r);
                    }
                }
                for r in 0..last {
                    change += swap(&mut order[i], &mut row, r, &mut visits);
                    if r + 1 > home && change < best.0 {
                        best = (change, r + 1);
                    }
                }
                for r in (best.1..last).rev() {
                    change += swap(&mut order[i], &mut row, r, &mut visits);
                }
                debug_assert_eq!(change, best.0);
                if best.0 < 0 {
                    improved = true;
                    moves += 1;
                }
            }
        }
        if !improved {
            return moves;
        }
    }
}
