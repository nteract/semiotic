//! Hit tests use plot-local CSS pixels. Reading comparisons use record
//! identity and signed contributions, independent of placement and paint order.
use std::collections::BTreeMap;

#[derive(Clone, Copy, Debug)]
pub enum HitShape {
    Point {
        x: f64,
        y: f64,
        radius: f64,
    },
    Rect {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
    },
    Segment {
        x1: f64,
        y1: f64,
        x2: f64,
        y2: f64,
        width: f64,
    },
}

#[derive(Clone, Copy, Debug)]
struct Bounds {
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
}
impl Bounds {
    fn contains(self, x: f64, y: f64) -> bool {
        self.left <= x && x <= self.right && self.top <= y && y <= self.bottom
    }
    fn union(self, other: Self) -> Self {
        Self {
            left: self.left.min(other.left),
            top: self.top.min(other.top),
            right: self.right.max(other.right),
            bottom: self.bottom.max(other.bottom),
        }
    }
}
impl HitShape {
    fn bounds(self) -> Option<Bounds> {
        let (left, top, right, bottom) = match self {
            Self::Point { x, y, radius } if radius > 0.0 => {
                (x - radius, y - radius, x + radius, y + radius)
            }
            Self::Rect {
                x,
                y,
                width,
                height,
            } if width > 0.0 && height > 0.0 => (x, y, x + width, y + height),
            Self::Segment {
                x1,
                y1,
                x2,
                y2,
                width,
            } if width > 0.0 && (x2 - x1).hypot(y2 - y1).is_finite() => {
                let r = width / 2.0;
                (
                    x1.min(x2) - r,
                    y1.min(y2) - r,
                    x1.max(x2) + r,
                    y1.max(y2) + r,
                )
            }
            _ => return None,
        };
        [left, top, right, bottom]
            .iter()
            .all(|v| v.is_finite())
            .then_some(Bounds {
                left,
                top,
                right,
                bottom,
            })
    }
    fn contains(self, x: f64, y: f64) -> bool {
        match self {
            Self::Point {
                x: cx,
                y: cy,
                radius,
            } => (x - cx).hypot(y - cy) <= radius,
            Self::Rect { .. } => self.bounds().is_some_and(|b| b.contains(x, y)),
            Self::Segment {
                x1,
                y1,
                x2,
                y2,
                width,
            } => {
                let (dx, dy) = (x2 - x1, y2 - y1);
                let length = dx.hypot(dy);
                if length == 0.0 {
                    return (x - x1).hypot(y - y1) <= width / 2.0;
                }
                let (ux, uy) = (dx / length, dy / length);
                let along = ((x - x1) * ux + (y - y1) * uy).clamp(0.0, length);
                (x - x1 - along * ux).hypot(y - y1 - along * uy) <= width / 2.0
            }
        }
    }
}
#[derive(Debug)]
struct Item {
    bounds: Bounds,
    shape: HitShape,
    id: u32,
    order: usize,
}
#[derive(Debug)]
enum Children {
    Leaf(std::ops::Range<usize>),
    Split(usize, usize),
}
#[derive(Debug)]
struct Node {
    bounds: Bounds,
    topmost: usize,
    children: Children,
}

/// A packed, balanced bounding-volume hierarchy. An exact shape check resolves
/// the broad phase; coincident and nested marks respect original painter order.
#[derive(Debug, Default)]
pub struct SpatialIndex {
    items: Vec<Item>,
    nodes: Vec<Node>,
}
impl SpatialIndex {
    pub fn new(marks: impl IntoIterator<Item = (u32, HitShape)>) -> Self {
        let mut items: Vec<_> = marks
            .into_iter()
            .enumerate()
            .filter_map(|(order, (id, shape))| {
                Some(Item {
                    bounds: shape.bounds()?,
                    shape,
                    id,
                    order,
                })
            })
            .collect();
        let mut nodes = Vec::new();
        if !items.is_empty() {
            Self::partition(&mut items, 0, &mut nodes);
        }
        Self { items, nodes }
    }

    fn partition(items: &mut [Item], start: usize, nodes: &mut Vec<Node>) -> usize {
        let bounds = items.iter().fold(items[0].bounds, |b, m| b.union(m.bounds));
        let topmost = items.iter().map(|m| m.order).max().unwrap();
        let idx = nodes.len();
        nodes.push(Node {
            bounds,
            topmost,
            children: Children::Leaf(start..start + items.len()),
        });
        if items.len() > 8 {
            let horizontal = bounds.right - bounds.left >= bounds.bottom - bounds.top;
            let midpoint = |b: Bounds| {
                if horizontal {
                    b.left / 2.0 + b.right / 2.0
                } else {
                    b.top / 2.0 + b.bottom / 2.0
                }
            };
            let mid = items.len() / 2;
            items.select_nth_unstable_by(mid, |a, b| {
                midpoint(a.bounds).total_cmp(&midpoint(b.bounds))
            });
            let (a, b) = items.split_at_mut(mid);
            let a = Self::partition(a, start, nodes);
            let b = Self::partition(b, start + mid, nodes);
            nodes[idx].children = if nodes[a].topmost > nodes[b].topmost {
                Children::Split(a, b)
            } else {
                Children::Split(b, a)
            };
        }
        idx
    }

    pub fn hit(&self, x: f64, y: f64) -> Option<u32> {
        self.hit_where(x, y, |_, _| true)
    }

    /// Refine broad-phase candidates without losing a lower overlapping mark.
    pub fn hit_where(&self, x: f64, y: f64, accept: impl Fn(u32, HitShape) -> bool) -> Option<u32> {
        fn visit(
            index: &SpatialIndex,
            accept: &impl Fn(u32, HitShape) -> bool,
            node: usize,
            x: f64,
            y: f64,
            best: &mut Option<(usize, u32)>,
        ) {
            let n = &index.nodes[node];
            if best.is_some_and(|(order, _)| order >= n.topmost) || !n.bounds.contains(x, y) {
                return;
            }
            match &n.children {
                Children::Leaf(range) => {
                    for item in &index.items[range.clone()] {
                        if best.is_none_or(|(order, _)| order < item.order)
                            && item.bounds.contains(x, y)
                            && item.shape.contains(x, y)
                            && accept(item.id, item.shape)
                        {
                            *best = Some((item.order, item.id));
                        }
                    }
                }
                Children::Split(a, b) => {
                    visit(index, accept, *a, x, y, best);
                    visit(index, accept, *b, x, y, best);
                }
            }
        }
        let mut best = None;
        if !self.nodes.is_empty() {
            visit(self, &accept, 0, x, y, &mut best);
        }
        best.map(|(_, id)| id)
    }
}

/// Validated once per bin geometry. Reversed drags are normalized. The extent
/// snaps outward and clamps at the two visible end boundaries.
pub struct BinBoundaries(Vec<f64>);
impl BinBoundaries {
    pub fn new(edges: Vec<f64>) -> Option<Self> {
        (edges.len() >= 2
            && edges.iter().all(|v| v.is_finite())
            && edges.windows(2).all(|p| p[0] < p[1]))
        .then_some(Self(edges))
    }
    pub fn snap(&self, a: f64, b: f64) -> Option<[f64; 2]> {
        if !a.is_finite() || !b.is_finite() {
            return None;
        }
        let low = self.0.partition_point(|v| *v <= a.min(b)).saturating_sub(1);
        let high = self
            .0
            .partition_point(|v| *v < a.max(b))
            .min(self.0.len() - 1);
        Some([self.0[low], self.0[high]])
    }
}

/// Occupied geometry for a persistent network node or treemap leaf.
/// A point has width and height zero. Chart frames must use the same units.
#[derive(Clone, Copy, Debug)]
pub struct Footprint {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}
impl Footprint {
    fn center(self) -> Option<(f64, f64)> {
        let x = self.x + self.width / 2.0;
        let y = self.y + self.height / 2.0;
        (x.is_finite() && y.is_finite() && self.width >= 0.0 && self.height >= 0.0)
            .then_some((x, y))
    }
}
#[cfg_attr(
    feature = "wire",
    derive(serde::Serialize),
    serde(rename_all = "camelCase")
)]
#[derive(Default, Debug, PartialEq)]
pub struct Stability {
    pub matched: usize,
    pub entered: usize,
    pub exited: usize,
    pub total_displacement: f64,
    pub max_displacement: f64,
    pub total_area_change: f64,
}
/// Match stable source keys; report churn separately so entries/exits never
/// masquerade as stationary marks. Invalid or unrepresentable metrics reject.
pub fn stability<K: Ord>(
    before: &BTreeMap<K, Footprint>,
    after: &BTreeMap<K, Footprint>,
) -> Option<Stability> {
    let mut s = Stability::default();
    for b in after.values() {
        b.center()?;
    }
    for (key, a) in before {
        let (ax, ay) = a.center()?;
        let Some(b) = after.get(key) else {
            continue;
        };
        let (bx, by) = b.center()?;
        let d = (bx - ax).hypot(by - ay);
        s.total_displacement += d;
        s.max_displacement = s.max_displacement.max(d);
        s.total_area_change += (a.width * a.height - b.width * b.height).abs();
        s.matched += 1;
    }
    s.entered = after.len() - s.matched;
    s.exited = before.len() - s.matched;
    (s.total_displacement.is_finite() && s.total_area_change.is_finite()).then_some(s)
}

/// A frame-independent index of which original observations each mark represents.
/// Codes are opaque within one typed source namespace. An observation may be
/// present in several marks, for example along a hierarchy or on a route.
pub struct ContinuityIndex {
    sizes: Vec<usize>,
    postings: std::collections::HashMap<u32, Vec<usize>>,
}

#[derive(Debug, PartialEq, Eq)]
#[cfg_attr(feature = "wire", derive(serde::Serialize))]
pub struct Overlap {
    pub mark: usize,
    pub shared: usize,
    pub total: usize,
}

/// Positions in the query, never positions in a framebuffer. A blocked item
/// occurs only in mixed marks. A missing item has no displayed witness.
#[derive(Debug, PartialEq, Eq)]
#[cfg_attr(feature = "wire", derive(serde::Serialize))]
pub struct Continuity {
    pub overlaps: Vec<Overlap>,
    pub blocked: Vec<usize>,
    pub missing: Vec<usize>,
    pub covered: usize,
    pub incidences: usize,
}

/// Disjunction of conjunctions of mark positions. Every inseparable row
/// comes with an outsider whose set of incident marks contains its own.
#[derive(Debug, PartialEq, Eq)]
#[cfg_attr(feature = "wire", derive(serde::Serialize))]
pub struct ContinuityFilter {
    pub clauses: Vec<Vec<usize>>,
    pub rescued: Vec<usize>,
    pub inseparable: Vec<(usize, u32)>,
    pub missing: Vec<usize>,
}

const MAX_FILTER_WORK: usize = 4_000_000;

impl ContinuityIndex {
    /// Strongest possible recovery with positive mark tests (AND, OR).
    /// A positive expression true of r must be true of anyone in *all*
    /// marks containing r. Intersecting these marks attains that lower bound.
    pub fn filter(marks: &[Vec<u32>], pinned: &[u32]) -> Result<ContinuityFilter, &'static str> {
        Self::filter_bounded(marks, pinned, MAX_FILTER_WORK)
    }

    fn filter_bounded(
        marks: &[Vec<u32>],
        pinned: &[u32],
        mut budget: usize,
    ) -> Result<ContinuityFilter, &'static str> {
        let index = Self::new(marks)?;
        let trace = index.trace(pinned)?;
        let mut plan = ContinuityFilter {
            clauses: trace
                .overlaps
                .into_iter()
                .filter(|m| m.shared == m.total)
                .map(|m| vec![m.mark])
                .collect(),
            rescued: Vec::new(),
            inseparable: Vec::new(),
            missing: trace.missing,
        };
        let wanted: std::collections::HashSet<_> = pinned.iter().copied().collect();
        // Work only on occupied intersections. Cache equal memberships. Bound
        // adverse overlap explicitly rather than publishing a partial answer.
        let mut witnesses = std::collections::HashMap::<&[usize], Option<u32>>::new();
        for i in trace.blocked {
            let links = index.postings[&pinned[i]].as_slice();
            let outsider = if let Some(previous) = witnesses.get(links) {
                *previous
            } else {
                let smallest = links
                    .iter()
                    .map(|&j| &marks[j])
                    .min_by_key(|m| m.len())
                    .ok_or("emptyMembership")?;
                let mut witness = None;
                for id in smallest {
                    budget = budget.checked_sub(1).ok_or("filterWorkLimit")?;
                    if wanted.contains(id) {
                        continue;
                    }
                    let candidate = &index.postings[id];
                    budget = budget.checked_sub(links.len()).ok_or("filterWorkLimit")?;
                    if links.iter().all(|j| candidate.binary_search(j).is_ok()) {
                        witness = Some(*id);
                        break;
                    }
                }
                if witness.is_none() {
                    plan.clauses.push(links.to_vec());
                }
                witnesses.insert(links, witness);
                witness
            };
            match outsider {
                Some(id) => plan.inseparable.push((i, id)),
                None => plan.rescued.push(i),
            }
        }
        Ok(plan)
    }

    pub fn new(marks: &[Vec<u32>]) -> Result<Self, &'static str> {
        let mut postings = std::collections::HashMap::<u32, Vec<usize>>::new();
        let mut sizes = Vec::with_capacity(marks.len());
        for (index, members) in marks.iter().enumerate() {
            if members.is_empty() {
                return Err("emptyMembership");
            }
            for &id in members {
                let list = postings.entry(id).or_default();
                if list.last() == Some(&index) {
                    return Err("duplicateContributor");
                }
                list.push(index);
            }
            sizes.push(members.len());
        }
        Ok(Self { sizes, postings })
    }

    /// Largest subset of the original selection representable by whole marks
    /// without adding any outsider. Each such mark must be a subset of the
    /// selection. Their union is attainable even for non-disjoint marks.
    pub fn trace(&self, pinned: &[u32]) -> Result<Continuity, &'static str> {
        if pinned.is_empty() {
            return Err("emptySelection");
        }
        let mut seen = std::collections::HashSet::new();
        let mut hits = BTreeMap::new();
        let mut incidences = 0;
        for id in pinned {
            if !seen.insert(id) {
                return Err("duplicateContributor");
            }
            if let Some(links) = self.postings.get(id) {
                incidences += links.len();
                for &index in links {
                    *hits.entry(index).or_insert(0) += 1;
                }
            }
        }
        let mut result = Continuity {
            overlaps: Vec::with_capacity(hits.len()),
            covered: 0,
            blocked: Vec::new(),
            missing: Vec::new(),
            incidences,
        };
        // Count distinct observations, not the sum of the mark counts.
        for (position, id) in pinned.iter().enumerate() {
            match self.postings.get(id) {
                None => result.missing.push(position),
                Some(links) if links.iter().any(|i| hits[i] == self.sizes[*i]) => {
                    result.covered += 1
                }
                Some(_) => result.blocked.push(position),
            }
        }
        for (mark, shared) in hits {
            result.overlaps.push(Overlap {
                mark,
                shared,
                total: self.sizes[mark],
            });
        }
        Ok(result)
    }
}

#[cfg(test)]
mod continuity_tests {
    use super::ContinuityIndex;

    fn ids(mask: u32) -> Vec<u32> {
        (0..3).filter(|id| mask & (1 << id) != 0).collect()
    }

    #[test]
    fn all_three_mark_relations_agree_with_search_over_every_selection() {
        // Repeated, overlapping, nested and disjoint marks are all legal.
        for a in 1..8 {
            for b in 1..8 {
                for c in 1..8 {
                    let masks = [a, b, c];
                    let index = ContinuityIndex::new(&masks.map(ids)).unwrap();
                    for p in 1..8 {
                        let pinned = ids(p);
                        let result = index.trace(&pinned).unwrap();
                        let mut minimum = u32::MAX;
                        let mut best = 0;
                        for choice in 0..8 {
                            let union = ids(choice).iter().fold(0, |u, i| u | masks[*i as usize]);
                            if union & !p == 0 {
                                minimum = minimum.min((p & !union).count_ones());
                                best |= union;
                            }
                        }
                        let recover = |positions: &[usize]| {
                            positions.iter().map(|&i| pinned[i]).collect::<Vec<_>>()
                        };
                        assert_eq!(result.covered, ids(best).len());
                        assert_eq!(
                            result.blocked.len() + result.missing.len(),
                            minimum as usize
                        );
                        assert_eq!(recover(&result.missing), ids(p & !(a | b | c)));
                        assert_eq!(recover(&result.blocked), ids(p & (a | b | c) & !best));
                        let selected = result
                            .overlaps
                            .iter()
                            .filter(|m| m.shared == m.total)
                            .fold(0, |u, m| u | masks[m.mark]);
                        assert_eq!(selected, best);
                        // Independently close these marks under every positive
                        // expression, including arbitrarily nested AND and OR.
                        let mut possible = std::collections::BTreeSet::from([0, a, b, c]);
                        loop {
                            let before = possible.clone();
                            for x in &before {
                                for y in &before {
                                    possible.insert(x | y);
                                    possible.insert(x & y);
                                }
                            }
                            if possible == before {
                                break;
                            }
                        }
                        let optimum = possible
                            .into_iter()
                            .filter(|m| m & !p == 0)
                            .fold(0, |u, m| u | m);
                        let plan = ContinuityIndex::filter(&masks.map(ids), &pinned).unwrap();
                        let applied = plan
                            .clauses
                            .iter()
                            .map(|clause| clause.iter().fold(7, |m, &i| m & masks[i]))
                            .fold(0, |u, m| u | m);
                        assert_eq!(applied, optimum);
                        assert_eq!(recover(&plan.rescued), ids(optimum & !best));
                        assert_eq!(recover(&plan.missing), ids(p & !(a | b | c)));
                        assert_eq!(
                            recover(&plan.inseparable.iter().map(|x| x.0).collect::<Vec<_>>()),
                            ids(p & (a | b | c) & !optimum)
                        );
                        for (i, outsider) in plan.inseparable {
                            assert!(!pinned.contains(&outsider));
                            assert!(masks
                                .iter()
                                .all(|m| m & (1 << pinned[i]) == 0 || m & (1 << outsider) != 0));
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn over_budget_refuses_the_plan_even_when_some_marks_are_safe() {
        let marks = [vec![1], vec![2, 3], vec![2, 4]];
        assert_eq!(
            ContinuityIndex::filter_bounded(&marks, &[1, 2], 2),
            Err("filterWorkLimit")
        );
        let plan = ContinuityIndex::filter_bounded(&marks, &[1, 2], 4).unwrap();
        assert_eq!(plan.clauses, vec![vec![0], vec![1, 2]]);
        assert_eq!(plan.rescued, vec![1]);
    }

    #[test]
    fn sparse_trace_touches_only_incident_marks_after_indexing() {
        let marks: Vec<_> = (0..50_000).map(|n| vec![n]).collect();
        let index = ContinuityIndex::new(&marks).unwrap();
        let result = index.trace(&[49_999, 55_000]).unwrap();
        assert_eq!(result.incidences, 1);
        assert_eq!(result.overlaps[0].mark, 49_999);
        assert_eq!(result.missing, vec![1]);
        assert!(index.trace(&[9, 9]).is_err());
        assert!(index.trace(&[]).is_err());
        assert!(ContinuityIndex::new(&[vec![1, 1]]).is_err());
    }
}

/// A witness belongs to one mark. Codes identify an exact binding tuple
/// within this request. Coefficients, when present, are aligned to the same
/// ordered list of records after the caller has checked set equality.
#[cfg(feature = "frames")]
#[derive(Debug, serde::Deserialize)]
#[serde(deny_unknown_fields)]
pub struct ReadingWitness {
    pub facts: Vec<(String, u32)>,
    pub coefficients: Option<Vec<i64>>,
}

#[cfg(feature = "frames")]
#[derive(Debug, serde::Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ReadingComparison {
    pub missing: Vec<&'static str>,
    pub changed: Vec<&'static str>,
    pub same_calculation: bool,
    pub first_difference: Option<usize>,
    pub compatible: bool,
}

/// Compare each candidate independently. Pooling evidence across candidates
/// would let the location of one mark justify a shipment on another.
#[cfg(feature = "frames")]
pub fn compare_readings(
    frames: &[String],
    source: &ReadingWitness,
    candidates: &[ReadingWitness],
) -> Result<Vec<ReadingComparison>, &'static str> {
    use crate::frames::vocabulary;
    let vocab = vocabulary();
    if frames.is_empty() {
        return Err("emptyReading");
    }
    let mut required = Vec::new();
    for (i, id) in frames.iter().enumerate() {
        let frame = vocab
            .frames
            .iter()
            .find(|f| f.id == id)
            .ok_or("unknownReading")?;
        if frames[..i].contains(id) {
            return Err("duplicateReading");
        }
        for &fact in frame.requires {
            if !required.contains(&fact) {
                required.push(fact);
            }
        }
    }
    fn resolve(w: &ReadingWitness) -> Result<BTreeMap<&str, u32>, &'static str> {
        let mut values = BTreeMap::new();
        for (fact, code) in &w.facts {
            if !vocabulary().facts.contains(&fact.as_str()) {
                return Err("unknownReadingFact");
            }
            if values.insert(fact.as_str(), *code).is_some() {
                return Err("duplicateReadingFact");
            }
        }
        if w.coefficients.as_ref().is_some_and(Vec::is_empty) {
            return Err("emptyCalculation");
        }
        Ok(values)
    }
    let baseline = resolve(source)?;
    if required.iter().any(|k| !baseline.contains_key(k)) {
        return Err("unsupportedSourceReading");
    }
    candidates
        .iter()
        .map(|candidate| {
            let facts = resolve(candidate)?;
            let mut missing = Vec::new();
            let mut changed = Vec::new();
            for &key in &required {
                match facts.get(key) {
                    None => missing.push(key),
                    Some(&v) if v != baseline[key] => changed.push(key),
                    Some(_) => {}
                }
            }
            let (same_calculation, first_difference) =
                match (&source.coefficients, &candidate.coefficients) {
                    (Some(a), Some(b)) => {
                        if a.len() != b.len() {
                            return Err("unalignedCalculation");
                        }
                        let first = a.iter().zip(b).position(|(x, y)| x != y);
                        (first.is_none(), first)
                    }
                    (None, None) => (true, None),
                    _ => (false, None),
                };
            Ok(ReadingComparison {
                compatible: same_calculation && missing.is_empty() && changed.is_empty(),
                missing,
                changed,
                same_calculation,
                first_difference,
            })
        })
        .collect()
}

#[cfg(all(test, feature = "frames"))]
mod reading_tests {
    use super::*;

    fn witness(facts: &[&str]) -> ReadingWitness {
        ReadingWitness {
            facts: facts.iter().map(|f| (f.to_string(), 1)).collect(),
            coefficients: None,
        }
    }

    #[test]
    fn each_registry_requirement_is_individually_necessary() {
        for frame in crate::frames::vocabulary().frames {
            let frames = vec![frame.id.to_owned()];
            let source = witness(frame.requires);
            assert!(!source.facts.is_empty());
            for (i, &key) in frame.requires.iter().enumerate() {
                let mut missing = witness(frame.requires);
                missing.facts.remove(i);
                let mut changed = witness(frame.requires);
                changed.facts[i].1 += 1;
                assert_eq!(
                    compare_readings(&frames, &missing, &[]),
                    Err("unsupportedSourceReading")
                );
                let result = compare_readings(
                    &frames,
                    &source,
                    &[missing, changed, witness(frame.requires)],
                )
                .unwrap();
                assert_eq!(result[0].missing, [key]);
                assert_eq!(result[1].changed, [key]);
                assert_eq!(
                    result.iter().map(|r| r.compatible).collect::<Vec<_>>(),
                    [false, false, true]
                );
            }
        }
    }

    #[test]
    fn all_nonempty_frame_subsets_require_one_complete_witness() {
        let vocab = crate::frames::vocabulary();
        let all = witness(vocab.facts);
        for mask in 1..(1 << vocab.frames.len()) {
            let frames: Vec<_> = vocab
                .frames
                .iter()
                .enumerate()
                .filter(|(i, _)| mask & (1 << i) != 0)
                .map(|(_, f)| f.id.to_string())
                .collect();
            let targets: Vec<_> = (0..vocab.facts.len())
                .map(|i| {
                    let mut m = witness(vocab.facts);
                    m.facts.remove(i);
                    m
                })
                .collect();
            let results = compare_readings(&frames, &all, &targets).unwrap();
            for (target, result) in targets.iter().zip(results) {
                let facts: Vec<_> = target.facts.iter().map(|(f, _)| f.as_str()).collect();
                let report = crate::frames::describe_layers(
                    crate::frames::Origin::Declared,
                    vec![crate::frames::Layer::new("one", &facts)],
                )
                .unwrap();
                let names: Vec<_> = frames.iter().map(String::as_str).collect();
                assert_eq!(
                    result.compatible,
                    !report.shared_layers(&names).unwrap().is_empty()
                );
            }
        }
    }

    #[test]
    fn wire_rejects_vacuous_or_ambiguous_evidence() {
        assert!(query_json(
            br#"{"op":"compareReadings","frames":["groups"],"source":[[],null],"candidates":[]}"#
        )
        .is_err());
        let mut a = witness(&["encodedValue"]);
        a.coefficients = Some(vec![-1, 1]);
        let mut b = witness(&["encodedValue"]);
        b.coefficients = Some(vec![1]);
        assert_eq!(
            compare_readings(&["measurements".into()], &a, &[b]),
            Err("unalignedCalculation")
        );
        let src = witness(&["encodedValue"]);
        assert_eq!(compare_readings(&[], &src, &[]), Err("emptyReading"));
        assert_eq!(
            compare_readings(&["unknown".into()], &src, &[]),
            Err("unknownReading")
        );
        assert_eq!(
            compare_readings(&["groups".into(), "groups".into()], &src, &[]),
            Err("duplicateReading")
        );
        for (facts, error) in [
            (vec!["encodedValue", "encodedValue"], "duplicateReadingFact"),
            (vec!["wrong"], "unknownReadingFact"),
        ] {
            assert_eq!(
                compare_readings(&["measurements".into()], &src, &[witness(&facts)]),
                Err(error)
            );
        }
    }
}

// Compare many readings together. A question can be recoverable from
// several marks even when no single mark has the same calculation.
#[cfg(feature = "frames")]
type ViewResult<T> = Result<T, &'static str>;
#[cfg(feature = "frames")]
type ReadingRow = Vec<i64>;
#[cfg(feature = "frames")]
const SAFE_COEFFICIENT: i128 = (1 << 53) - 1;

#[cfg(feature = "frames")]
fn safe_coefficient(x: i128) -> ViewResult<i64> {
    if x.abs() > SAFE_COEFFICIENT {
        Err("analogyOverflow")
    } else {
        Ok(x as i64)
    }
}
#[cfg(feature = "frames")]
fn coefficient_gcd(mut a: i128, mut b: i128) -> i128 {
    while b != 0 {
        (a, b) = (b, a % b);
    }
    a.abs()
}

// Each stored term fits in 53 bits. A difference of two products fits in
// 107 bits. Reduce BEFORE narrowing so an ordinary fraction stays exact.
#[cfg(feature = "frames")]
fn eliminate_coefficient(row: &mut [i64], pivot: usize, basis: &[i64]) -> ViewResult<()> {
    if row[pivot] == 0 {
        return Ok(());
    }
    let a = i128::from(basis[pivot]);
    let b = i128::from(row[pivot]);
    let value = |x: i64, y: i64| a * i128::from(x) - b * i128::from(y);
    let d = row
        .iter()
        .zip(basis)
        .fold(0, |g, (&x, &y)| coefficient_gcd(g, value(x, y)));
    if d == 0 {
        row.fill(0);
        return Ok(());
    }
    for (x, &y) in row.iter_mut().zip(basis) {
        *x = safe_coefficient(value(*x, y) / d)?;
    }
    Ok(())
}

#[cfg(feature = "frames")]
#[derive(Debug, serde::Serialize, Clone)]
#[serde(tag = "status", rename_all = "camelCase")]
enum ViewAnswer {
    Recoverable {
        weights: ReadingRow,
        divisor: i64,
    },
    Ambiguous {
        exchange: ReadingRow,
        difference: i64,
    },
}

#[cfg(feature = "frames")]
#[derive(Debug, serde::Serialize)]
struct ViewBridge {
    annotations: Vec<usize>,
    answers: Vec<ViewAnswer>,
}

#[cfg(feature = "frames")]
#[derive(Debug, serde::Serialize)]
struct ViewObstruction {
    question: usize,
    exchange: ReadingRow,
    breaks: Vec<usize>,
}

#[cfg(feature = "frames")]
#[derive(Debug, serde::Serialize)]
struct ViewComparison {
    answers: Vec<ViewAnswer>,
    bridge: Option<ViewBridge>,
    obstructions: Vec<ViewObstruction>,
}

#[cfg(feature = "frames")]
fn reading_dot(row: &[i64], delta: &[i64]) -> i128 {
    row.iter()
        .zip(delta)
        .map(|(&x, &y)| i128::from(x) * i128::from(y))
        .sum()
}

// Reduced rows have a private pivot each. The extra columns track a recipe
// in the original marks, with the last column reserved for the question.
#[cfg(feature = "frames")]
fn resolve_questions(
    shown: &[&ReadingRow],
    questions: &[ReadingRow],
) -> ViewResult<Vec<ViewAnswer>> {
    let n = questions[0].len();
    let extend = |values: &[i64], index: usize| {
        let mut row = values.to_vec();
        row.resize(n + shown.len() + 1, 0);
        row[n + index] = 1;
        row
    };
    let mut rows: Vec<(usize, ReadingRow)> = Vec::new();
    for (i, mark) in shown.iter().enumerate() {
        let mut row = extend(mark, i);
        for (p, basis) in &rows {
            eliminate_coefficient(&mut row, *p, basis)?;
        }
        if let Some(p) = row[..n].iter().position(|&x| x != 0) {
            for (_, basis) in &mut rows {
                eliminate_coefficient(basis, p, &row)?;
            }
            rows.push((p, row));
        }
    }
    questions
        .iter()
        .map(|q| {
            let mut row = extend(q, shown.len());
            for (p, basis) in &rows {
                eliminate_coefficient(&mut row, *p, basis)?;
            }
            if let Some(k) = row[..n].iter().position(|&x| x != 0) {
                // Change one free record and compensate at every pivot. The
                // least common denominator makes the exchange integral.
                let mut exchange = vec![0; n];
                let mut step = 1i128;
                for (p, basis) in &rows {
                    let a = i128::from(basis[*p]).abs();
                    let denom = a / coefficient_gcd(a, i128::from(basis[k]));
                    step *= denom / coefficient_gcd(step, denom);
                    safe_coefficient(step)?;
                }
                exchange[k] = safe_coefficient(step)?;
                for (p, basis) in &rows {
                    exchange[*p] =
                        safe_coefficient(-step * i128::from(basis[k]) / i128::from(basis[*p]))?;
                }
                let difference = safe_coefficient(reading_dot(q, &exchange))?;
                debug_assert!(
                    difference != 0 && shown.iter().all(|r| reading_dot(r, &exchange) == 0)
                );
                Ok(ViewAnswer::Ambiguous {
                    exchange,
                    difference,
                })
            } else {
                let d = row.pop().unwrap();
                let weights = row[n..].iter().map(|&v| -d.signum() * v).collect();
                Ok(ViewAnswer::Recoverable {
                    weights,
                    divisor: d.abs(),
                })
            }
        })
        .collect()
}

/// Recover each requested calculation or exhibit an invisible exchange.
/// Search only the offered annotations, first by count, then by mask.
#[cfg(feature = "frames")]
fn compare_views(
    shown: &[ReadingRow],
    questions: &[ReadingRow],
    annotations: &[ReadingRow],
) -> ViewResult<ViewComparison> {
    if questions.is_empty() || questions.len() > 16 || shown.len() > 24 || annotations.len() > 6 {
        return Err("invalidAnalogySize");
    }
    let n = questions[0].len();
    if !(1..=64).contains(&n)
        || shown
            .iter()
            .chain(questions)
            .chain(annotations)
            .any(|r| r.len() != n || r.iter().any(|&x| i128::from(x).abs() > SAFE_COEFFICIENT))
    {
        return Err("invalidAnalogyRow");
    }
    let mut report = ViewComparison {
        answers: vec![],
        bridge: None,
        obstructions: vec![],
    };
    let mut masks: Vec<usize> = (0..1 << annotations.len()).collect();
    masks.sort_by_key(|m| m.count_ones());
    for mask in masks {
        // A subset that cannot distinguish a previously found pair of
        // tables cannot possibly answer every question.
        if report
            .obstructions
            .iter()
            .any(|o| !o.breaks.iter().any(|i| mask & (1 << i) != 0))
        {
            continue;
        }
        let chosen: Vec<usize> = (0..annotations.len())
            .filter(|i| mask & (1 << i) != 0)
            .collect();
        let visible: Vec<_> = shown
            .iter()
            .chain(chosen.iter().map(|&i| &annotations[i]))
            .collect();
        let answers = resolve_questions(&visible, questions)?;
        if mask == 0 {
            report.answers = answers.clone();
        }
        if let Some((question, exchange)) = answers.iter().enumerate().find_map(|(i, a)| match a {
            ViewAnswer::Ambiguous { exchange, .. } => Some((i, exchange.clone())),
            _ => None,
        }) {
            let breaks = annotations
                .iter()
                .enumerate()
                .filter_map(|(i, r)| (reading_dot(r, &exchange) != 0).then_some(i))
                .collect();
            report.obstructions.push(ViewObstruction {
                question,
                exchange,
                breaks,
            });
        } else {
            report.bridge = Some(ViewBridge {
                annotations: chosen,
                answers,
            });
            break;
        }
    }
    Ok(report)
}

#[cfg(all(test, feature = "frames"))]
mod analogy_tests {
    use super::*;

    fn verify(shown: &[ReadingRow], q: &ReadingRow, answer: &ViewAnswer) {
        match answer {
            ViewAnswer::Recoverable { weights, divisor } => {
                assert!(*divisor > 0);
                assert_eq!(weights.len(), shown.len());
                for (i, coefficient) in q.iter().enumerate() {
                    let col: ReadingRow = shown.iter().map(|row| row[i]).collect();
                    assert_eq!(
                        reading_dot(&col, weights),
                        i128::from(*coefficient) * i128::from(*divisor)
                    );
                }
            }
            ViewAnswer::Ambiguous {
                exchange,
                difference,
            } => {
                assert_eq!(exchange.len(), q.len());
                assert!(shown.iter().all(|r| reading_dot(r, exchange) == 0));
                assert_ne!(*difference, 0);
                assert_eq!(reading_dot(q, exchange), i128::from(*difference));
            }
        }
    }

    #[test]
    fn every_small_signed_pair_including_singular_and_negative_pivots() {
        let rows: Vec<ReadingRow> = (-1..=1)
            .flat_map(|x| (-1..=1).map(move |y| vec![x, y]))
            .collect();
        for a in &rows {
            for b in &rows {
                let shown = [a.clone(), b.clone()];
                let report = compare_views(&shown, &rows, &[]).unwrap();
                for (q, answer) in rows.iter().zip(&report.answers) {
                    verify(&shown, q, answer);
                }
                let full_rank = a[0] * b[1] != b[0] * a[1];
                assert_eq!(report.bridge.is_some(), full_rank);
            }
        }
    }

    #[test]
    fn three_by_three_flows_require_four_clues_and_rule_out_every_cheaper_menu() {
        let rows: Vec<ReadingRow> = (0..9)
            .map(|i| (0..9).map(|j| i64::from(i == j)).collect())
            .collect();
        let mut shown: Vec<ReadingRow> = vec![];
        for i in 0..3 {
            shown.push((0..9).map(|j| i64::from(i == j / 3)).collect());
            shown.push((0..9).map(|j| i64::from(i == j % 3)).collect());
        }
        let clues = [
            vec![1; 9],
            rows[0].clone(),
            rows[1].clone(),
            rows[3].clone(),
            rows[4].clone(),
            rows[8].clone(),
        ];
        let report = compare_views(&shown, &rows, &clues).unwrap();
        let bridge = report.bridge.unwrap();
        assert_eq!(bridge.annotations, [1, 2, 3, 4]);
        let mut visible = shown.clone();
        visible.extend(bridge.annotations.iter().map(|&i| clues[i].clone()));
        assert_eq!(bridge.answers.len(), rows.len());
        for (q, a) in rows.iter().zip(&bridge.answers) {
            assert!(matches!(a, ViewAnswer::Recoverable { .. }));
            verify(&visible, q, a);
        }
        for mask in 0usize..1 << clues.len() {
            if mask.count_ones() < 4 {
                assert!(report.obstructions.iter().any(|o| reading_dot(
                    &rows[o.question],
                    &o.exchange
                ) != 0
                    && shown.iter().all(|r| reading_dot(r, &o.exchange) == 0)
                    && clues
                        .iter()
                        .enumerate()
                        .all(|(i, r)| mask & (1 << i) == 0 || reading_dot(r, &o.exchange) == 0)));
            }
        }
    }

    #[test]
    fn malformed_and_inexact_requests_fail_closed() {
        assert_eq!(
            compare_views(&[], &[], &[]).unwrap_err(),
            "invalidAnalogySize"
        );
        assert_eq!(
            compare_views(&[vec![1]], &[vec![0, 1]], &[]).unwrap_err(),
            "invalidAnalogyRow"
        );
        assert_eq!(
            compare_views(
                &[vec![SAFE_COEFFICIENT as i64, 1]],
                &[vec![1, SAFE_COEFFICIENT as i64]],
                &[]
            )
            .unwrap_err(),
            "analogyOverflow"
        );
    }
}

/// A candidate is (utility, ink cost, conflict mask, already visible).
/// The caller assigns bits in a stable order. Enumerate independent subsets
/// exactly on the bounded shortlist, with at most 2^16 leaves. No floating
/// point score or dependence on the order of HashMap iteration.
#[cfg(feature = "wire")]
pub fn motion_selection(
    items: &[(u16, u32, u16, bool)],
    limit: u8,
    budget: u32,
) -> Result<u16, &'static str> {
    let all = motion_mask(items, limit)?;
    Ok(best_motion(items, all, limit, budget).3.reverse_bits())
}

#[cfg(feature = "wire")]
fn motion_mask(items: &[(u16, u32, u16, bool)], limit: u8) -> Result<u16, &'static str> {
    if items.len() > 16 || limit > 16 {
        return Err("invalidMotionBudget");
    }
    let all = ((1u32 << items.len()) - 1) as u16;
    for (i, &(weight, cost, conflicts, _)) in items.iter().enumerate() {
        if weight == 0
            || cost == 0
            || conflicts & (!all | (1 << i)) != 0
            || items
                .iter()
                .enumerate()
                .any(|(j, other)| (conflicts & (1 << j) != 0) != (other.2 & (1 << i) != 0))
        {
            return Err("invalidMotionConflict");
        }
    }
    Ok(all)
}

#[cfg(feature = "wire")]
// More evidence, then less churn, then less ink, then earlier ranked candidates.
// 'left' is remaining ink, so a larger value means a cheaper solution.
fn best_motion(
    items: &[(u16, u32, u16, bool)],
    free: u16,
    slots: u8,
    left: u32,
) -> (u32, u8, u32, u16) {
    if free == 0 || slots == 0 || left == 0 {
        return (0, 0, left, 0);
    }
    let i = free.trailing_zeros();
    let rest = free & (free - 1);
    let (weight, cost, conflicts, retained) = items[i as usize];
    let skip = best_motion(items, rest, slots, left);
    if cost > left {
        return skip;
    }
    let (score, kept, remaining, bits) =
        best_motion(items, rest & !conflicts, slots - 1, left - cost);
    skip.max((
        score + u32::from(weight),
        kept + u8::from(retained),
        remaining,
        bits | (0x8000 >> i),
    ))
}

#[cfg(feature = "wire")]
type MotionTask = (u16, Vec<u16>);

#[cfg(feature = "wire")]
#[derive(serde::Serialize)]
struct MotionPlan {
    frontier: Vec<(u32, u16, u16)>,
    selected: u16,
}

/// A task earns its weight once, when every required subject has a
/// sufficient glyph. Each clause is a disjunction of equivalent glyphs.
/// Keep the cheapest witness per score, then remove dominated scores.
#[cfg(feature = "wire")]
fn motion_frontier(
    items: &[(u16, u32, u16, bool)],
    tasks: &[MotionTask],
    limit: u8,
    cells: &[u32],
    budget: u32,
) -> Result<MotionPlan, &'static str> {
    let all = motion_mask(items, limit)?;
    if cells.len() != items.len()
        || cells.iter().any(|&n| n > 257 * 257)
        || tasks.is_empty()
        || tasks.len() > 32
        || tasks.iter().any(|(w, clauses)| {
            !(1..=255).contains(w)
                || clauses.is_empty()
                || clauses.len() > 16
                || clauses.iter().any(|c| c & !all != 0)
        })
        || items.iter().any(|item| item.1 > 1_000_000)
    {
        return Err("invalidMotionTask");
    }
    // At most 8,161 slots, independent of plot size and ink budget.
    let total = tasks.iter().map(|t| t.0).sum::<u16>();
    let mut best = vec![None; usize::from(total) + 1];
    let mut selected = None;
    for mask in 0..=all {
        if mask.count_ones() > u32::from(limit) {
            continue;
        }
        let mut cost = 0;
        let mut footprint = 0;
        let mut kept = 0u8;
        let mut left = mask;
        while left != 0 {
            let i = left.trailing_zeros() as usize;
            let (_, price, conflicts, retained) = items[i];
            // Jointly feasible strokes have disjoint cells. Protected cells
            // were already occupied, and are excluded from each charge.
            footprint += cells[i];
            if conflicts & mask != 0 {
                break;
            }
            left &= left - 1;
            cost += price;
            kept += u8::from(retained);
        }
        if left != 0 {
            continue;
        }
        let score: u16 = tasks
            .iter()
            .filter(|(_, clauses)| clauses.iter().all(|c| c & mask != 0))
            .map(|t| t.0)
            .sum();
        if cost <= budget {
            let rank = (
                score,
                !footprint,
                !cost,
                !mask.count_ones(),
                kept,
                mask.reverse_bits(),
            );
            if selected.is_none_or(|old| rank > old) {
                selected = Some(rank);
            }
        }
        // Preserve the minimum stroke budget for each achievable gain,
        // even when more ink would buy a smaller footprint.
        let rank = (
            cost,
            footprint,
            mask.count_ones(),
            !kept,
            !mask.reverse_bits(),
        );
        let slot = &mut best[usize::from(score)];
        if slot.is_none_or(|old| rank < old) {
            *slot = Some(rank);
        }
    }
    let mut ceiling = u32::MAX;
    let mut out = Vec::new();
    for (score, entry) in best.into_iter().enumerate().rev() {
        if let Some((cost, _, _, _, inverted)) = entry {
            if cost < ceiling {
                out.push((cost, score as u16, (!inverted).reverse_bits()));
                ceiling = cost;
            }
        }
    }
    out.reverse();
    Ok(MotionPlan {
        frontier: out,
        selected: selected.map_or(0, |s| s.5.reverse_bits()),
    })
}

/// Compile the complete information available at every disclosure mask.
/// The columns contain equality-class IDs, never raw row values. A pair can
/// only be confused if every visible signal agrees. Record it once at its
/// largest such mask, then propagate failures to all less informative masks.
#[cfg(feature = "wire")]
fn view_evidence(
    signals: &[Vec<u16>],
    questions: &[Vec<u16>],
    current: Option<usize>,
) -> Result<Vec<u16>, &'static str> {
    let n = signals.first().map_or(0, Vec::len);
    if !(2..=512).contains(&n)
        || signals.len() > 12
        || !(1..=12).contains(&questions.len())
        || signals.iter().chain(questions).any(|col| col.len() != n)
        || current.is_some_and(|i| i >= n)
    {
        return Err("invalidViewEvidence");
    }
    let mut lost = vec![0u16; 1 << signals.len()];
    let differing = |columns: &[Vec<u16>], a: usize, b: usize| {
        columns.iter().enumerate().fold(0u16, |mask, (i, col)| {
            mask | (u16::from(col[a] != col[b]) << i)
        })
    };
    let all = lost.len() - 1;
    for i in 0..n {
        if current.is_some_and(|x| x != i) {
            continue;
        }
        for j in if current.is_some() { 0..n } else { i + 1..n } {
            let answers = differing(questions, i, j);
            if answers != 0 {
                lost[all ^ usize::from(differing(signals, i, j))] |= answers;
            }
        }
    }
    for bit in 0..signals.len() {
        for mask in 0..=all {
            if mask & (1 << bit) == 0 {
                lost[mask] |= lost[mask | (1 << bit)];
            }
        }
    }
    Ok(lost)
}

/// Finite JSON source identities retain their type through a comparison.
#[cfg(feature = "wire")]
pub fn query_json(input: &[u8]) -> Result<Vec<u8>, &'static str> {
    use serde::Deserialize;
    #[derive(Deserialize, PartialEq, Eq, PartialOrd, Ord)]
    #[serde(untagged)]
    enum Id {
        Numeric(u32),
        Text(String),
    }
    #[derive(Deserialize)]
    #[serde(deny_unknown_fields)]
    struct Mark {
        id: Id,
        x: f64,
        y: f64,
        #[serde(default)]
        width: f64,
        #[serde(default)]
        height: f64,
    }
    #[derive(Deserialize)]
    #[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
    enum Request {
        #[cfg(feature = "frames")]
        CompareViews {
            shown: Vec<Vec<i64>>,
            questions: Vec<Vec<i64>>,
            annotations: Vec<Vec<i64>>,
        },
        #[cfg(feature = "frames")]
        CompareReadings {
            frames: Vec<String>,
            #[serde(deserialize_with = "crate::object::object")]
            source: ReadingWitness,
            #[serde(deserialize_with = "crate::object::objects")]
            candidates: Vec<ReadingWitness>,
        },
        ViewEvidence {
            signals: Vec<Vec<u16>>,
            questions: Vec<Vec<u16>>,
            current: Option<usize>,
        },
        MotionFrontier {
            items: Vec<(u16, u32, u16, bool)>,
            tasks: Vec<MotionTask>,
            limit: u8,
            cells: Vec<u32>,
            budget: u32,
        },
        MotionSelection {
            items: Vec<(u16, u32, u16, bool)>,
            limit: u8,
            budget: u32,
        },
        SnapBins {
            edges: Vec<f64>,
            start: f64,
            end: f64,
        },
        Stability {
            before: Vec<Mark>,
            after: Vec<Mark>,
        },
    }
    fn marks(input: Vec<Mark>) -> Result<BTreeMap<Id, Footprint>, &'static str> {
        let mut output = BTreeMap::new();
        for m in input {
            if output
                .insert(
                    m.id,
                    Footprint {
                        x: m.x,
                        y: m.y,
                        width: m.width,
                        height: m.height,
                    },
                )
                .is_some()
            {
                return Err("duplicateInteractionId");
            }
        }
        Ok(output)
    }
    let result = match serde_json::from_slice(input).map_err(|_| "invalidInteraction")? {
        #[cfg(feature = "frames")]
        Request::CompareViews {
            shown,
            questions,
            annotations,
        } => {
            let report = compare_views(&shown, &questions, &annotations)?;
            let mut output = Vec::new();
            serde_json::to_writer(crate::BoundedOutput(&mut output), &report)
                .map_err(|_| "outputTooLarge")?;
            return Ok(output);
        }
        #[cfg(feature = "frames")]
        Request::CompareReadings {
            frames,
            source,
            candidates,
        } => {
            let decisions = compare_readings(&frames, &source, &candidates)?;
            let mut output = Vec::new();
            serde_json::to_writer(crate::BoundedOutput(&mut output), &decisions)
                .map_err(|_| "outputTooLarge")?;
            return Ok(output);
        }
        Request::ViewEvidence {
            signals,
            questions,
            current,
        } => serde_json::to_vec(&view_evidence(&signals, &questions, current)?),
        Request::MotionFrontier {
            items,
            tasks,
            limit,
            cells,
            budget,
        } => serde_json::to_vec(&motion_frontier(&items, &tasks, limit, &cells, budget)?),
        Request::MotionSelection {
            items,
            limit,
            budget,
        } => serde_json::to_vec(&motion_selection(&items, limit, budget)?),
        Request::SnapBins { edges, start, end } => serde_json::to_vec(
            &BinBoundaries::new(edges)
                .and_then(|b| b.snap(start, end))
                .ok_or("invalidBinBoundaries")?,
        ),
        Request::Stability { before, after } => serde_json::to_vec(
            &stability(&marks(before)?, &marks(after)?).ok_or("invalidInteractionGeometry")?,
        ),
    };
    result.map_err(|_| "invalidInteraction")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(feature = "wire")]
    #[test]
    fn every_disclosure_mask_matches_a_direct_ambiguity_check() {
        let signals = [vec![0, 0, 1, 1], vec![0, 1, 0, 1], vec![1, 0, 0, 1]];
        for code in 0..16u16 {
            let questions = [(0..4).map(|i| (code >> i) & 1).collect(), vec![2, 0, 1, 2]];
            for current in [None, Some(0), Some(1), Some(2), Some(3)] {
                let table = view_evidence(&signals, &questions, current).unwrap();
                for (mask, lost) in table.iter().enumerate() {
                    for (q, answer) in questions.iter().enumerate() {
                        let missed = (0..4).any(|i| {
                            current.is_none_or(|c| c == i)
                                && (0..4).any(|j| {
                                    answer[i] != answer[j]
                                        && signals.iter().enumerate().all(|(s, col)| {
                                            mask & (1 << s) == 0 || col[i] == col[j]
                                        })
                                })
                        });
                        assert_eq!(lost & (1 << q) != 0, missed);
                    }
                }
            }
        }
        assert!(view_evidence(&signals, &[vec![1, 2]], None).is_err());
        assert!(view_evidence(&signals, &signals, Some(4)).is_err());
        assert!(view_evidence(&vec![vec![1, 2]; 13], &[vec![1, 2]], None).is_err());
    }

    #[cfg(feature = "wire")]
    #[test]
    fn motion_frontier_is_minimal_at_every_budget() {
        // Bits 0/1 and 2/3 are two different ways to draw each subject.
        // All four may conflict independently. Neither subject alone
        // answers the joint question. Extra detail requires specific bits.
        let tasks = [(5, vec![3, 12]), (2, vec![2]), (4, vec![10, 4])];
        for graph in 0u8..64 {
            let mut items = [
                (1, 1, 0u16, false),
                (1, 3, 0, true),
                (1, 2, 0, true),
                (1, 4, 0, false),
            ];
            let mut bit = 1;
            for i in 0..4 {
                for j in i + 1..4 {
                    if graph & bit != 0 {
                        items[i].2 |= 1 << j;
                        items[j].2 |= 1 << i;
                    }
                    bit <<= 1;
                }
            }
            for limit in 0..=4 {
                let front = motion_frontier(&items, &tasks, limit, &[0; 4], 10)
                    .unwrap()
                    .frontier;
                assert!(front.windows(2).all(|p| p[0].0 < p[1].0 && p[0].1 < p[1].1));
                for budget in 0..=10 {
                    let expected = (0u16..16)
                        .filter_map(|mask| {
                            let has = |bit| mask & (1u16 << bit) != 0u16;
                            let mut cost = 0;
                            let mut retained = 0;
                            for (i, item) in items.iter().enumerate() {
                                if has(i) {
                                    if item.2 & mask != 0 {
                                        return None;
                                    }
                                    cost += item.1;
                                    retained += u8::from(item.3);
                                }
                            }
                            if cost > budget || mask.count_ones() > u32::from(limit) {
                                return None;
                            }
                            let score = 5 * u16::from((has(0) || has(1)) && (has(2) || has(3)))
                                + 2 * u16::from(has(1))
                                + 4 * u16::from((has(1) || has(3)) && has(2));
                            Some((
                                score,
                                budget - cost,
                                4 - mask.count_ones(),
                                retained,
                                mask.reverse_bits(),
                            ))
                        })
                        .max()
                        .unwrap();
                    // A different physical cost can favor a longer stroke.
                    let cells = [7, 2, 3, 1];
                    let by_space = motion_frontier(&items, &tasks, limit, &cells, budget).unwrap();
                    let cheapest = (0u16..16)
                        .filter_map(|m| {
                            let mut area = 0;
                            let mut cost = 0;
                            for (i, item) in items.iter().enumerate() {
                                if m & (1 << i) == 0 {
                                    continue;
                                }
                                if item.2 & m != 0 {
                                    return None;
                                }
                                area += cells[i];
                                cost += item.1;
                            }
                            let weight: u16 = tasks
                                .iter()
                                .filter(|(_, groups)| groups.iter().all(|g| g & m != 0))
                                .map(|t| t.0)
                                .sum();
                            (m.count_ones() <= u32::from(limit)
                                && weight == expected.0
                                && cost <= budget)
                                .then_some((area, cost))
                        })
                        .min()
                        .unwrap();
                    let pick = by_space.selected;
                    let measured = items
                        .iter()
                        .enumerate()
                        .filter(|(i, _)| pick & (1 << i) != 0)
                        .fold((0, 0), |(a, c), (i, t)| (a + cells[i], c + t.1));
                    assert_eq!(measured, cheapest);
                    let &(ink, score, mask) = front.iter().rfind(|p| p.0 <= budget).unwrap();
                    assert_eq!(
                        (score, ink, mask),
                        (expected.0, budget - expected.1, expected.4.reverse_bits())
                    );
                }
            }
        }
        let pair = [(5, 4, 0, false), (2, 3, 0, false)];
        assert_eq!(
            motion_frontier(&pair, &[(5, vec![1, 2])], 1, &[0; 2], 10)
                .unwrap()
                .frontier,
            [(0, 0, 0)]
        );
        assert!(motion_frontier(&pair, &[(1, vec![4])], 2, &[0; 2], 10).is_err());
        assert!(motion_frontier(&pair, &[(0, vec![1])], 2, &[0; 2], 10).is_err());
        assert!(motion_frontier(&pair, &[(1, vec![])], 2, &[0; 2], 10).is_err());
        assert_eq!(
            motion_frontier(
                &[(1, 1, 0, false); 16],
                &[(1, vec![0x8000])],
                16,
                &[0; 16],
                16
            )
            .unwrap()
            .frontier,
            [(0, 0, 0), (1, 1, 0x8000)]
        );
    }

    #[cfg(feature = "wire")]
    #[test]
    fn motion_plan_matches_an_independent_search_of_every_four_glyph_graph() {
        for graph in 0u8..64 {
            let mut items = [
                (5, 4, 0u16, false),
                (3, 2, 0, false),
                (3, 3, 0, true),
                (2, 1, 0, true),
            ];
            let mut bit = 1;
            for a in 0..4 {
                for b in a + 1..4 {
                    if graph & bit != 0 {
                        items[a].2 |= 1 << b;
                        items[b].2 |= 1 << a;
                    }
                    bit <<= 1;
                }
            }
            for limit in 0..=4 {
                for budget in 0..=10 {
                    let actual = motion_selection(&items, limit, budget).unwrap();
                    let expected = (0u16..16)
                        .filter_map(|mask| {
                            let mut score = 0;
                            let mut kept = 0;
                            let mut cost = 0;
                            for (i, &(w, c, blocked, old)) in items.iter().enumerate() {
                                if mask & (1 << i) == 0 {
                                    continue;
                                }
                                if blocked & mask != 0 {
                                    return None;
                                }
                                score += w;
                                cost += c;
                                kept += usize::from(old);
                            }
                            (mask.count_ones() <= u32::from(limit) && cost <= budget).then_some((
                                (score, kept, std::cmp::Reverse(cost), mask.reverse_bits()),
                                mask,
                            ))
                        })
                        .max()
                        .unwrap()
                        .1;
                    assert_eq!(actual, expected);
                }
            }
        }
        assert_eq!(
            motion_selection(&[(1, 1, 0, false); 16], 16, 16),
            Ok(u16::MAX)
        );
        assert!(motion_selection(&[(1, 1, 0, false); 17], 16, 16).is_err());
        assert!(motion_selection(&[(1, 1, 2, false), (1, 1, 0, false)], 2, 2).is_err());
        assert!(motion_selection(&[(1, 1, 1, false)], 1, 1).is_err());
        assert!(motion_selection(&[(1, 1, 2, false)], 1, 1).is_err());
    }

    #[test]
    fn index_matches_exact_reverse_paint_scan() {
        let mut shapes = vec![];
        for i in 0..70 {
            shapes.push((
                100 - i,
                HitShape::Point {
                    x: (i % 10) as f64 * 3.0,
                    y: (i / 10) as f64 * 3.0,
                    radius: 2.5,
                },
            ));
        }
        shapes.push((
            101,
            HitShape::Rect {
                x: 5.,
                y: 2.,
                width: 5.,
                height: 6.,
            },
        ));
        shapes.push((
            102,
            HitShape::Segment {
                x1: 1.,
                y1: 7.,
                x2: 25.,
                y2: 3.,
                width: 1.5,
            },
        ));
        shapes.push((
            103,
            HitShape::Point {
                x: 0.0,
                y: f64::NAN,
                radius: 3.,
            },
        ));
        let index = SpatialIndex::new(shapes.iter().copied());
        for x in -2..32 {
            for y in -2..24 {
                let (x, y) = (f64::from(x), f64::from(y));
                assert_eq!(
                    index.hit(x, y),
                    shapes
                        .iter()
                        .rev()
                        .find(|(_, s)| s.contains(x, y))
                        .map(|v| v.0)
                );
            }
        }
    }

    #[test]
    fn circular_and_round_capped_hits_exclude_bounding_box_corners() {
        let index = SpatialIndex::new([
            (
                3,
                HitShape::Point {
                    x: 0.,
                    y: 0.,
                    radius: 5.,
                },
            ),
            (
                2,
                HitShape::Segment {
                    x1: 2.,
                    y1: 8.,
                    x2: 6.,
                    y2: 8.,
                    width: 2.,
                },
            ),
            (
                1,
                HitShape::Rect {
                    x: 1.,
                    y: 7.,
                    width: 0.,
                    height: 1.,
                },
            ),
        ]);
        assert_eq!(index.hit(3., 4.), Some(3));
        assert_eq!(index.hit(4., 4.), None);
        assert_eq!(index.hit(1., 7.), None);
        assert_eq!(index.hit(1., 8.), Some(2));
        assert_eq!(index.hit(6., 9.), Some(2));
        assert_eq!(index.hit(f64::NAN, 4.), None);
    }

    #[test]
    fn snap_reversed_irregular_and_outside_ranges() {
        let edges = BinBoundaries::new(vec![-2., 1., 7., 12.]).unwrap();
        assert_eq!(edges.snap(8., 0.), Some([-2., 12.]));
        assert_eq!(edges.snap(-9., -5.), Some([-2., -2.]));
        assert_eq!(edges.snap(1., 7.), Some([1., 7.]));
        assert!(BinBoundaries::new(vec![0., 0.]).is_none());
        assert!(edges.snap(f64::INFINITY, 1.).is_none());
    }

    #[test]
    fn stability_matches_source_identity_including_churn_and_resizing() {
        let a = Footprint {
            x: 0.,
            y: 0.,
            width: 4.,
            height: 2.,
        };
        let b = Footprint {
            x: 5.,
            y: 4.,
            width: 0.,
            height: 0.,
        };
        let s = stability(
            &BTreeMap::from([("a", a), ("gone", a)]),
            &BTreeMap::from([("new", a), ("a", b)]),
        )
        .unwrap();
        assert_eq!(
            s,
            Stability {
                matched: 1,
                entered: 1,
                exited: 1,
                total_displacement: 3f64.hypot(3.),
                max_displacement: 3f64.hypot(3.),
                total_area_change: 8.
            }
        );
    }
}
