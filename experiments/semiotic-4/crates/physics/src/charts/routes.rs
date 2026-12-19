use super::*;
record!(Node {
    id: String,
    x: i32,
    y: i32
});
record!(Link {
    id: String,
    source: String,
    target: String,
    value: u32
});
record!(Flow {
    #[serde(deserialize_with = "objects")]
    nodes: Vec<Node>,
    #[serde(deserialize_with = "objects")]
    links: Vec<Link>,
    units_per_packet: u32
});
record!(Reading {
    id: String,
    queued: Option<u32>
});
record!(Pipe {
    id: String,
    source: String,
    target: String
});
record!(Circuit {
    #[serde(deserialize_with = "objects")]
    modules: Vec<Reading>,
    #[serde(deserialize_with = "objects")]
    pipes: Vec<Pipe>
});

/// A pipe names its two ends before either module has a reading.
pub(super) fn declared_pipes(s: &Circuit) -> Result<(), Refusal> {
    require(
        s.pipes
            .iter()
            .all(|pipe| valid_id(&pipe.source) && valid_id(&pipe.target)),
        "invalid pending pipe endpoint",
    )
}

pub(super) fn packets(s: Flow, p: &mut Projection) -> Result<(), Refusal> {
    require(
        s.links.len() <= MAX_SOURCE_ROWS,
        "expected at most 4096 packet routes",
    )?;
    distinct(s.nodes.iter().map(|n| n.id.as_str()))?;
    distinct(s.links.iter().map(|e| e.id.as_str()))?;
    require(
        s.units_per_packet > 0 && s.nodes.len() <= 64,
        "positive unitsPerPacket and bounded nodes required",
    )?;
    let lookup: BTreeMap<_, _> = s
        .nodes
        .iter()
        .map(|n| (n.id.as_str(), pt(n.x, n.y)))
        .collect();
    p.request.gravity = pt(0, 0);
    for node in &s.nodes {
        require(
            (12..=W - 12).contains(&node.x) && (14..=H - 14).contains(&node.y),
            "route endpoints must fit within the board",
        )?;
        p.pins
            .push(json!({"x":node.x,"y":node.y,"radius":4,"label":node.id}));
    }
    for e in &s.links {
        let a = *lookup
            .get(e.source.as_str())
            .ok_or("unknown route source")?;
        let b = *lookup
            .get(e.target.as_str())
            .ok_or("unknown route target")?;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        require(
            (dx == 0) != (dy == 0),
            "packet profile requires a nonzero horizontal or vertical route",
        )?;
        let length = dx.abs() + dy.abs();
        let at = |step: i32| pt(a.x + step * dx.signum(), a.y + step * dy.signum());
        p.paths.push(json!({"label":e.id,"points":[a,b]}));
        if e.value == 0 {
            continue;
        }
        let count = ((2 * u64::from(e.value) + u64::from(s.units_per_packet))
            / (2 * u64::from(s.units_per_packet)))
        .max(1);
        require(count <= 64, "packet budget exceeded")?;
        let radius = 5;
        for j in 0..count as i32 {
            let end = length * (2 * j + 1) / (2 * count as i32);
            let speed = (end / p.request.ticks as i32).min(2);
            let pos = at(end - speed * p.request.ticks as i32);
            let target = at(end);
            let region = Rect {
                left: a.x.min(b.x) - radius,
                right: a.x.max(b.x) + radius,
                top: a.y.min(b.y) - radius,
                bottom: a.y.max(b.y) + radius,
            };
            let id = format!("{}-packet-{j}", e.id);
            let sites = [(end - 2 * radius).max(0), (end + 2 * radius).min(length)]
                .into_iter()
                .map(at)
                .collect();
            let body = Body {
                id: id.clone(),
                radius,
                position: pos,
                velocity: pt(speed * dx.signum(), speed * dy.signum()),
                target,
                alternatives: sites,
                region: Some(region),
                fixed: false,
            };
            let reading = json!({
                "id": id, "route": e.id, "source": e.source, "target": e.target,
                "throughput": e.value, "packets": count
            });
            p.add(
                body,
                format!("{} → {} · packet {}", e.source, e.target, j + 1),
                reading,
            )?;
        }
    }
    Ok(())
}

pub(super) fn circuit(s: Circuit, p: &mut Projection) -> Result<(), Refusal> {
    distinct(s.modules.iter().map(|m| m.id.as_str()))?;
    distinct(s.pipes.iter().map(|e| e.id.as_str()))?;
    let modules: Vec<_> = s.modules.iter().map(|m| m.id.clone()).collect();
    p.columns(&modules)?;
    p.request.gravity = pt(0, 0);
    let center = |i| {
        let b = partition(i, modules.len(), true);
        pt((b.left + b.right) / 2, H / 2)
    };
    for (i, m) in s.modules.iter().enumerate() {
        let target = center(i);
        // One gauge per module. An absent queue reading is distinct from a measured zero.
        let r = if let Some(q) = m.queued {
            5 + (q as f64).sqrt().min(10.0) as i32
        } else {
            4
        };
        let label = m
            .queued
            .map_or_else(|| "unmeasured".into(), |v| v.to_string());
        p.add(
            Body {
                id: m.id.clone(),
                radius: r,
                position: target,
                velocity: pt(0, 0),
                target,
                alternatives: vec![],
                region: Some(partition(i, modules.len(), true)),
                fixed: true,
            },
            format!("{} · queue {label}", m.id),
            json!({"id":m.id,"queued":m.queued}),
        )?;
    }
    for e in s.pipes {
        let src = slot(&modules, &e.source)?;
        let dst = slot(&modules, &e.target)?;
        p.paths
            .push(json!({"label":e.id,"points":[center(src),center(dst)]}));
    }
    Ok(())
}
