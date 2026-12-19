use super::*;
use std::collections::{BTreeSet, HashMap};

record!(Task {
    id: String,
    lane: String,
    done: bool,
    depends_on: Vec<String>
});
record!(Chain {
    #[serde(deserialize_with = "objects")]
    data: Vec<Task>
});
record!(Project {
    id: String,
    negatives: Vec<String>
});
record!(Gates {
    #[serde(deserialize_with = "objects")]
    data: Vec<Project>,
    remove: Vec<String>
});
record!(Ingredient {
    id: String,
    amount: u32
});
record!(Combine {
    product: String,
    sources: Vec<String>,
    loss: u32
});
record!(Crucible {
    #[serde(deserialize_with = "objects")]
    data: Vec<Ingredient>,
    #[serde(deserialize_with = "objects")]
    combines: Vec<Combine>
});

pub(super) fn chain(s: Chain, p: &mut Projection) -> Result<(), Refusal> {
    distinct(s.data.iter().map(|d| d.id.as_str()))?;
    some(!s.data.is_empty(), "expected 1..64 tasks")?;
    require(s.data.len() <= MAX_BODIES, "expected 1..64 tasks")?;
    let lanes = names(s.data.iter().map(|d| d.lane.as_str()))?;
    require(lanes.len() <= 4, "expected up to four task lanes")?;
    let by_id: HashMap<_, _> = s
        .data
        .iter()
        .enumerate()
        .map(|(i, d)| (d.id.as_str(), i))
        .collect();
    let mut incoming = vec![0; s.data.len()];
    let mut next = vec![Vec::new(); s.data.len()];
    for (i, d) in s.data.iter().enumerate() {
        distinct(d.depends_on.iter().map(String::as_str))?;
        for src in &d.depends_on {
            let &a = by_id.get(src.as_str()).ok_or("missing prerequisite")?;
            incoming[i] += 1;
            next[a].push(i);
        }
    }
    let mut queue: std::collections::VecDeque<_> =
        (0..s.data.len()).filter(|&i| incoming[i] == 0).collect();
    let mut depth = vec![0; s.data.len()];
    let mut seen = 0;
    while let Some(i) = queue.pop_front() {
        seen += 1;
        for &j in &next[i] {
            depth[j] = depth[j].max(depth[i] + 1);
            incoming[j] -= 1;
            if incoming[j] == 0 {
                queue.push_back(j);
            }
        }
    }
    require(seen == s.data.len(), "dependency cycle")?;
    let n = depth.iter().max().copied().unwrap() + 1;
    require(n <= 8, "expected up to eight dependency levels")?;
    p.request.gravity = pt(0, 0);
    let mut centers = Vec::new();
    for (i, d) in s.data.iter().enumerate() {
        let col = partition(depth[i], n, true);
        let row = partition(slot(&lanes, &d.lane)?, lanes.len(), false);
        let cell = Rect {
            top: row.top,
            bottom: row.bottom,
            ..col
        };
        let target = pt((cell.left + cell.right) / 2, (cell.top + cell.bottom) / 2);
        centers.push(target);
        let ready = d.depends_on.iter().all(|a| s.data[by_id[a.as_str()]].done);
        let state = if d.done {
            "done"
        } else if ready {
            "ready"
        } else {
            "waiting"
        };
        let offset = [-2 * R, 2 * R]
            .into_iter()
            .map(|dy| pt(target.x, target.y + dy))
            .filter(|q| q.y >= cell.top + R && q.y <= cell.bottom - R)
            .collect();
        let body = Body {
            id: d.id.clone(),
            radius: R,
            position: target,
            velocity: pt(0, 0),
            target,
            alternatives: offset,
            region: Some(cell),
            fixed: false,
        };
        let reading = json!({
            "id": d.id, "lane": d.lane, "depth": depth[i], "state": state, "prerequisites": d.depends_on
        });
        p.add(body, format!("{} · {} · {state}", d.id, d.lane), reading)?;
    }
    for (i, targets) in next.iter().enumerate() {
        for &j in targets {
            p.paths.push(json!({"label":format!("{} → {}",s.data[i].id,s.data[j].id),"points":[centers[i],centers[j]]}));
        }
    }
    for (i, lane) in lanes.iter().enumerate() {
        p.zone(lane, partition(i, lanes.len(), false));
    }
    Ok(())
}

pub(super) fn gauntlet(s: Gates, p: &mut Projection) -> Result<(), Refusal> {
    distinct(s.data.iter().map(|d| d.id.as_str()))?;
    require(
        s.remove.iter().all(|id| valid_id(id)),
        "invalid negative property",
    )?;
    let labels = vec![
        "No remaining load".to_string(),
        "Remaining load".to_string(),
    ];
    p.columns(&labels)?;
    for d in s.data {
        require(
            d.negatives.iter().all(|id| valid_id(id))
                && d.negatives.len() <= 64
                && s.remove.len() <= 64,
            "invalid property inventory",
        )?;
        let mut active = d.negatives.clone();
        // A pop removes one matching attachment, even if the project owns duplicates.
        for id in &s.remove {
            if let Some(i) = active.iter().rposition(|x| x == id) {
                active.remove(i);
            }
        }
        let index = usize::from(!active.is_empty());
        let viability = (75 - 8 * active.len() as i32).clamp(0, 100);
        p.drop(
            d.id.clone(),
            &labels[index],
            partition(index, 2, true),
            R,
            json!({"id":d.id,"remaining":active,"viability":viability}),
        )?;
    }
    Ok(())
}

/// The shape of a combine list before any ingredient exists to check it
/// against: a bounded list of new products, each from two or more sources.
pub(super) fn declared_combines(s: &Crucible) -> Result<(), Refusal> {
    require(
        s.combines.len() <= 64,
        "expected bounded ingredient and event lists",
    )?;
    let mut products = BTreeSet::new();
    for event in &s.combines {
        let mut seen = BTreeSet::new();
        require(
            valid_id(&event.product)
                && products.insert(event.product.as_str())
                && event.sources.len() >= 2
                && event
                    .sources
                    .iter()
                    .all(|source| valid_id(source) && seen.insert(source.as_str())),
            "invalid pending combine",
        )?;
    }
    Ok(())
}

/// The properties to remove are a bounded list whether or not a project exists.
pub(super) fn declared_removals(s: &Gates) -> Result<(), Refusal> {
    require(s.remove.len() <= 64, "invalid property inventory")
}

pub(super) fn crucible(s: Crucible, p: &mut Projection) -> Result<(), Refusal> {
    distinct(s.data.iter().map(|d| d.id.as_str()))?;
    let mut reserved: BTreeSet<_> = s.data.iter().map(|d| d.id.clone()).collect();
    let mut active: BTreeMap<_, _> = s
        .data
        .into_iter()
        .map(|d| (d.id, (u64::from(d.amount), false)))
        .collect();
    some(
        !active.is_empty(),
        "expected bounded ingredient and event lists",
    )?;
    require(
        active.len() <= 64 && s.combines.len() <= 64,
        "expected bounded ingredient and event lists",
    )?;
    let mut lost = 0u64;
    for event in s.combines {
        require(
            valid_id(&event.product) && reserved.insert(event.product.clone()),
            "new product ID required",
        )?;
        distinct(event.sources.iter().map(String::as_str))?;
        require(
            event.sources.len() >= 2,
            "combine needs at least two ingredients",
        )?;
        let mut amount = 0;
        for id in &event.sources {
            amount += active.remove(id).ok_or("consumed or unknown ingredient")?.0;
        }
        require(
            amount >= u64::from(event.loss),
            "declared loss exceeds source amount",
        )?;
        lost += u64::from(event.loss);
        active.insert(event.product, (amount - u64::from(event.loss), true));
    }
    let labels = vec!["Source".to_string(), "Product".to_string()];
    p.columns(&labels)?;
    for (id, (amount, product)) in active {
        let i = usize::from(product);
        p.drop(
            id.clone(),
            &labels[i],
            partition(i, 2, true),
            R,
            json!({"id":id,"amount":amount,"product":product,"totalLoss":lost}),
        )?;
    }
    Ok(())
}
