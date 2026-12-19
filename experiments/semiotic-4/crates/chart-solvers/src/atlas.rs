use super::*;
use std::collections::{BTreeMap, VecDeque};
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Trajectory {
    id: String,
    states: Vec<String>,
}
fn braid(p: Plot, rows: Vec<Trajectory>, s: &mut Scene) -> Result<()> {
    names(rows.iter().map(|r| r.id.as_str()))?;
    let depth = rows.iter().map(|r| r.states.len()).max().unwrap_or(0);
    within(
        depth <= 64 && rows.iter().map(|r| r.states.len()).sum::<usize>() <= 8192,
        "braid budget exceeded",
    )?;
    // Repeated prefixes occupy the same lane until trajectories actually diverge.
    let mut levels: Vec<BTreeMap<&[String], Vec<&str>>> =
        (0..depth).map(|_| BTreeMap::new()).collect();
    for r in &rows {
        check(!r.states.is_empty(), "empty trajectory")?;
        for (i, state) in r.states.iter().enumerate() {
            check(!state.is_empty() && state.len() <= 256, "invalid state")?;
            levels[i].entry(&r.states[..=i]).or_default().push(&r.id);
        }
    }
    let mut positions = BTreeMap::new();
    for (i, level) in levels.iter().enumerate() {
        for (j, (&prefix, ids)) in level.iter().enumerate() {
            let x = p.width * (i as f64 + 0.5) / depth as f64;
            let y = p.height * (j as f64 + 0.5) / level.len() as f64;
            let key: Vec<_> = prefix.iter().map(String::as_str).collect();
            positions.insert(prefix, [x, y]);
            s.point("prefix", &key, [x, y], 3.)?;
            s.readings
                .push(json!({"prefix":prefix,"trajectories":ids,"count":ids.len()}));
        }
    }
    for r in &rows {
        s.path(
            "trajectory",
            &[&r.id],
            (0..r.states.len())
                .map(|i| positions[&r.states[..=i]])
                .collect(),
            false,
        )?;
    }
    Ok(())
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Graph {
    nodes: Vec<String>,
    edges: Vec<Edge>,
    thresholds: Option<Vec<f64>>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Edge {
    id: String,
    source: String,
    target: String,
    weight: Option<f64>,
}
fn forest(p: Plot, g: &Graph, ends: &[(usize, usize)], s: &mut Scene) -> Result<()> {
    let n = g.nodes.len();
    let mut outgoing = vec![Vec::new(); n];
    let mut indegree = vec![0; n];
    for (i, &(a, b)) in ends.iter().enumerate() {
        outgoing[a].push((i, b));
        indegree[b] += 1;
    }
    for links in &mut outgoing {
        links.sort_by(|&(a, _), &(b, _)| {
            g.edges[b]
                .weight
                .unwrap_or(1.)
                .total_cmp(&g.edges[a].weight.unwrap_or(1.))
                .then(g.edges[a].id.cmp(&g.edges[b].id))
        });
    }
    let mut visited = vec![false; n];
    let mut backbone = vec![false; ends.len()];
    let mut levels: Vec<Vec<usize>> = Vec::new();
    let mut roots: Vec<_> = (0..n).collect();
    roots.sort_by_key(|&i| (indegree[i] != 0, &g.nodes[i]));
    for root in roots {
        if visited[root] {
            continue;
        }
        let mut queue = VecDeque::from([(root, 0)]);
        visited[root] = true;
        while let Some((node, depth)) = queue.pop_front() {
            if levels.len() == depth {
                levels.push(Vec::new())
            }
            levels[depth].push(node);
            for &(edge, b) in &outgoing[node] {
                if !visited[b] {
                    visited[b] = true;
                    backbone[edge] = true;
                    queue.push_back((b, depth + 1));
                }
            }
        }
    }
    let mut xy = vec![[0.; 2]; n];
    for (i, row) in levels.iter().enumerate() {
        for (j, &v) in row.iter().enumerate() {
            xy[v] = [
                p.width * (j as f64 + 0.5) / row.len() as f64,
                p.height * (i as f64 + 0.5) / levels.len() as f64,
            ];
        }
    }
    for (i, &(a, b)) in ends.iter().enumerate() {
        s.path(
            if backbone[i] { "backbone" } else { "residual" },
            &[&g.edges[i].id],
            vec![xy[a], xy[b]],
            false,
        )?;
    }
    for (i, pos) in xy.into_iter().enumerate() {
        s.point("node", &[&g.nodes[i]], pos, 3.)?;
    }
    Ok(())
}
struct Sets(Vec<usize>);
impl Sets {
    fn root(&mut self, mut i: usize) -> usize {
        while self.0[i] != i {
            self.0[i] = self.0[self.0[i]];
            i = self.0[i]
        }
        i
    }
    fn join(&mut self, a: usize, b: usize) {
        let ra = self.root(a);
        let rb = self.root(b);
        self.0[ra.max(rb)] = ra.min(rb);
    }
}
fn partitions(
    chart: &str,
    p: Plot,
    g: &Graph,
    ends: &[(usize, usize)],
    s: &mut Scene,
) -> Result<()> {
    let thresholds = g.thresholds.as_ref().ok_or("thresholds required")?;
    check(!thresholds.is_empty(), "expected 1 to 32 thresholds")?;
    within(thresholds.len() <= 32, "expected 1 to 32 thresholds")?;
    for &t in thresholds {
        number(t)?
    }
    check(
        thresholds.windows(2).all(|w| w[0] > w[1]),
        "thresholds must strictly decrease",
    )?;
    within(
        thresholds.len() * (g.nodes.len() + g.edges.len()) <= MAX_MARKS,
        "atlas panel budget exceeded",
    )?;
    let n = g.nodes.len();
    let mut last = vec![None; n];
    if chart == "boundary-loom" {
        for (i, &(a, b)) in ends.iter().enumerate() {
            let x = p.width * (i as f64 + 0.5) / ends.len() as f64;
            let y = |k: usize| p.height * (k as f64 + 0.5) / n as f64;
            s.path(
                "edge-column",
                &[&g.edges[i].id],
                vec![[x, y(a)], [x, y(b)]],
                false,
            )?;
            s.point("source", &[&g.edges[i].id], [x, y(a)], 3.)?;
            s.point("target", &[&g.edges[i].id], [x, y(b)], 3.)?;
        }
    }
    for (page, &t) in thresholds.iter().enumerate() {
        let mut sets = Sets((0..n).collect());
        for (e, &(a, b)) in g.edges.iter().zip(ends) {
            if e.weight.unwrap_or(1.) >= t {
                sets.join(a, b);
            }
        }
        let mut groups = BTreeMap::<usize, Vec<usize>>::new();
        for i in 0..n {
            let r = sets.root(i);
            groups.entry(r).or_default().push(i);
        }
        let mut count = vec![0usize; n];
        for (e, &(a, _)) in g.edges.iter().zip(ends) {
            if e.weight.unwrap_or(1.) >= t {
                count[sets.root(a)] += 1;
            }
        }
        let label = t.to_string();
        let mut ordered = 0;
        for (&root, members) in &groups {
            let group = members.iter().map(|&i| g.nodes[i].as_str()).min().unwrap();
            s.readings.push(json!({"threshold":t,"group":group,"members":members.iter().map(|&i|&g.nodes[i]).collect::<Vec<_>>(),"cycleRank":count[root]+1-members.len()}));
            if chart == "resolution-atlas" {
                for &v in members {
                    let here = [
                        p.width * (page as f64 + 0.5) / thresholds.len() as f64,
                        p.height * (ordered as f64 + 0.5) / n as f64,
                    ];
                    ordered += 1;
                    if let Some(prev) = last[v] {
                        s.path(
                            "membership",
                            &[&label, &g.nodes[v]],
                            vec![prev, here],
                            false,
                        )?;
                    }
                    s.point("member", &[&label, group, &g.nodes[v]], here, 3.)?;
                    last[v] = Some(here);
                }
            }
        }
        if chart == "boundary-loom" {
            for (i, &(a, b)) in ends.iter().enumerate() {
                let internal = sets.root(a) == sets.root(b);
                s.readings
                    .push(json!({"edge":g.edges[i].id,"threshold":t,"internal":internal}));
                let x = p.width * (i as f64 + (page as f64 + 0.5) / thresholds.len() as f64)
                    / ends.len() as f64;
                let y = p.height * ((a + b) as f64 / 2. + 0.5) / n as f64;
                s.point(
                    if internal { "internal" } else { "boundary" },
                    &[&g.edges[i].id, &label],
                    [x, y],
                    2.,
                )?;
            }
        }
    }
    Ok(())
}
pub fn solve(chart: &str, p: Plot, data: &RawValue, s: &mut Scene) -> Result<()> {
    if chart == "motif-braid" {
        return braid(p, decode(data)?, s);
    }
    let g: Graph = decode(data)?;
    within(
        g.nodes.len() <= MAX_ROWS && g.edges.len() <= 8192,
        "graph budget exceeded",
    )?;
    names(g.nodes.iter().map(String::as_str))?;
    names(g.edges.iter().map(|e| e.id.as_str()))?;
    let nodes: BTreeMap<_, _> = g.nodes.iter().enumerate().map(|(i, id)| (id, i)).collect();
    let mut ends = Vec::new();
    for e in &g.edges {
        number(e.weight.unwrap_or(1.))?;
        ends.push((
            *nodes.get(&e.source).ok_or("unknown source")?,
            *nodes.get(&e.target).ok_or("unknown target")?,
        ));
    }
    if chart == "dependency-forest" {
        check(g.thresholds.is_none(), "unexpected forest thresholds")?;
        forest(p, &g, &ends, s)
    } else {
        partitions(chart, p, &g, &ends, s)
    }
}
