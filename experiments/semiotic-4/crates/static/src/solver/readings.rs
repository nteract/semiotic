//! Join plotted keys to the submitted values, without trying to invert pixel positions.
use super::*;
use ir::js_number;

pub(super) struct Sources<'a> {
    rows: &'a [Value],
    indices: HashMap<&'a str, usize>,
    columns: HashMap<&'a str, usize>,
    positions: Vec<f64>,
    samples: HashMap<(&'a str, &'a str), Value>,
    summaries: HashMap<&'a str, Value>,
    degrees: HashMap<&'a str, usize>,
    members: HashMap<(u64, &'a str), &'a Value>,
    prefixes: HashMap<String, Value>,
}

fn summary(samples: &[Value]) -> Value {
    let mut v: Vec<_> = samples.iter().map(|r| number(&r["value"])).collect();
    if v.is_empty() {
        return Value::Null;
    }
    v.sort_by(f64::total_cmp);
    let q = |p: f64| {
        let at = (v.len() - 1) as f64 * p;
        let a = v[at.floor() as usize];
        a + at.fract() * (v[at.ceil() as usize] - a)
    };
    let (q1, q3) = (q(0.25), q(0.75));
    let fence = (q3 - q1) * 1.5;
    let mut inliers = v
        .iter()
        .copied()
        .filter(|x| *x >= q1 - fence && *x <= q3 + fence);
    let lower = inliers.next().unwrap_or(v[0]);
    let upper = inliers.next_back().unwrap_or(lower);
    let range = |a, b| format!("{} to {}", js_number(a), js_number(b));
    json!({"lower":lower,"upper":upper,"median":q(0.5),"quartiles":range(q1,q3),
        "whisker":range(lower,upper),"density":v.len()})
}

impl<'a> Sources<'a> {
    pub fn new(d: &Drawing<'a>) -> Self {
        let data = d.data;
        let rows = if data.is_array() {
            list(data)
        } else if data["edges"].is_array() {
            list(&data["edges"])
        } else {
            list(&data["rows"])
        };
        let indices = rows
            .iter()
            .enumerate()
            .map(|(i, r)| (name(&r["id"]), i))
            .collect();
        let columns = list(&data["series"])
            .iter()
            .enumerate()
            .map(|(i, c)| (name(c), i))
            .collect();
        let mut positions = Vec::new();
        if let Some(x) = d.scale("x").filter(|_| d.chart == "stacked-area") {
            positions = rows
                .iter()
                .enumerate()
                .map(|(i, r)| frame::row_x(x, r, i))
                .collect();
        }
        let mut samples = HashMap::new();
        let mut summaries = HashMap::new();
        for group in list(&data["groups"]) {
            let id = name(&group["id"]);
            let values = list(&group["samples"]);
            summaries.insert(id, summary(values));
            for row in values {
                samples.insert((id, name(&row["id"])), row["value"].clone());
            }
        }
        let mut degrees = HashMap::new();
        for edge in list(&data["edges"]) {
            let (from, to) = (name(&edge["source"]), name(&edge["target"]));
            *degrees.entry(from).or_default() += 1;
            if from != to {
                *degrees.entry(to).or_default() += 1;
            }
        }
        let mut members = HashMap::new();
        let mut prefixes = HashMap::new();
        for r in &d.scene.readings {
            for node in list(&r["members"]) {
                members.insert((number(&r["threshold"]).to_bits(), name(node)), r);
            }
            if r["prefix"].is_array() {
                prefixes.insert(r["prefix"].to_string(), r["count"].clone());
            }
        }
        Self {
            rows,
            indices,
            columns,
            positions,
            samples,
            summaries,
            degrees,
            members,
            prefixes,
        }
    }

    pub(super) fn index(&self, id: &str) -> Result<usize> {
        self.indices.get(id).copied().ok_or("missingSource")
    }
    fn column(&self, id: &str) -> Result<usize> {
        self.columns.get(id).copied().ok_or("missingSource")
    }

    /// A path can carry many observations. Additional sign-crossing knots
    /// introduced by the stack solver have no corresponding source reading.
    fn path(&self, d: &Drawing, mark: &Mark, rows: &mut Vec<Row>) -> Result<usize> {
        let Shape::Path { points, closed } = &mark.shape else {
            return Err("missingSource");
        };
        let first = &mark.key[0];
        let col = self.column(first)?;
        let count = if *closed {
            points.len() / 2
        } else {
            points.len()
        };
        let epsilon = d.plot.width * f64::EPSILON * 8.;
        let mut cursor = self
            .positions
            .partition_point(|x| *x < points[0][0] - epsilon);
        let first_source = cursor;
        for &[x, y] in &points[..count] {
            if !self.positions.is_empty()
                && self
                    .positions
                    .get(cursor)
                    .is_none_or(|v| (v - x).abs() > epsilon)
            {
                continue;
            }
            let row = self.rows.get(cursor).ok_or("missingSource")?;
            cursor += 1;
            let value = &row["values"][col];
            let mut label = format!("{first} · {}", name(&row["id"]));
            if mark.role == "rank" {
                let rank = 1 + list(&row["values"])
                    .iter()
                    .filter(|v| number(v) > number(value))
                    .count();
                label.push_str(&format!(" · rank {rank}"));
            }
            rows.push(Row {
                id: json!([mark.role, mark.key, row["id"]]).to_string(),
                cells: [label.into(), value.clone()],
                shape: Some(ir::Shape::Point {
                    x,
                    y,
                    radius: d.size("point") * 2. / 3.,
                }),
                missing: vec![],
            });
        }
        Ok(first_source)
    }

    pub fn record(
        &self,
        d: &Drawing,
        m: &Mark,
        row: &Row,
        group: Option<&String>,
        source: Option<usize>,
    ) -> Value {
        let value = row.cells[1].as_f64();
        match d.chart {
            "bubble" | "quadrant" | "candlestick" => {
                let candle = d.chart == "candlestick";
                let mut record = style::record(
                    row,
                    if candle { "fill" } else { "point" },
                    (candle && !d.ranges).then_some(m.role),
                    if d.chart == "quadrant" { None } else { value },
                );
                let source = &self.rows[self.indices[row.id.as_str()]];
                record["x"] = source["x"].clone();
                if d.grouped {
                    record["category"] = source["category"].clone();
                }
                record["y"] = if d.ranges {
                    source["high"].clone()
                } else if candle {
                    source["close"].clone()
                } else {
                    source["y"].clone()
                };
                record
            }
            "radar" => style::record(row, "fill", Some(&row.id), None),
            "scatterplot-matrix" => {
                let category = group.filter(|_| d.grouped).unwrap_or(&m.key[2]);
                let mut r = style::record(row, "point", Some(category), None);
                r["x"] = row.cells[0].clone();
                r["y"] = row.cells[1].clone();
                r
            }
            _ => {
                let kind = match m.shape {
                    _ if m.role == "area" => "fill",
                    _ if matches!(row.shape, Some(ir::Shape::Point { .. })) => "point",
                    Shape::Path { closed: false, .. } => "line",
                    _ if m.role == "cost-ring" => "line",
                    _ => "fill",
                };
                let mut record = style::record(row, kind, group.map(String::as_str), value);
                if let Some(i) = source {
                    record["x"] = self.rows[i]["x"].as_f64().unwrap_or(i as f64).into();
                    if let Some(y) = value {
                        record["y"] = y.into();
                    }
                }
                if matches!(m.role, "rank" | "area" | "series") {
                    record["radius"] = d.size("point").into()
                }
                record
            }
        }
    }

    /// Return the group and, for a run of series readings, the first source
    /// row. Each appended reading advances that row exactly once.
    pub fn read(
        &self,
        d: &Drawing,
        m: &Mark,
        shape: Option<ir::Shape>,
        out: &mut Vec<Row>,
    ) -> Result<(String, Option<usize>)> {
        let mut source = None;
        let role = m.role;
        let key = &m.key;
        let first = &key[0];
        let second = key.get(1).map_or("", String::as_str);
        let mut group = first.clone();
        let mut id = json!([role, key]).to_string();
        let cells = match role {
            "quadrant" | "distribution" | "axis" | "wick" => return Ok((String::new(), None)),
            "observation" if d.chart == "scatterplot-matrix" => {
                let row = &self.rows[self.index(&key[2])?];
                if d.grouped {
                    group = name(&row["category"]).into();
                }
                let values = &row["values"];
                id = json!(key).to_string();
                [
                    values[self.column(first)?].clone(),
                    values[self.column(second)?].clone(),
                ]
            }
            "observation" | "rise" | "fall" | "range" | "series"
                if matches!(d.chart, "bubble" | "quadrant" | "candlestick" | "radar") =>
            {
                id = first.clone();
                let row = &self.rows[self.index(first)?];
                if d.grouped {
                    group = name(&row["category"]).into();
                }
                match d.chart {
                    "bubble" => [json!(first), row["size"].clone()],
                    "quadrant" => [row["x"].clone(), row["y"].clone()],
                    "candlestick" if d.ranges => [row["low"].clone(), row["high"].clone()],
                    "candlestick" => [row["open"].clone(), row["close"].clone()],
                    _ => [row["values"][0].clone(), row["values"][1].clone()],
                }
            }
            "rank" | "area" | "series" => {
                return Ok((group, Some(self.path(d, m, out)?)));
            }
            "bar" => {
                let i = self.index(first)?;
                source = Some(i);
                group = second.into();
                [
                    format!("{first} · {second}").into(),
                    self.rows[i]["values"][self.column(second)?].clone(),
                ]
            }
            "difference" => {
                group = second.into();
                let i = self.index(first)?;
                let a = &self.rows[i];
                let b = self.rows.get(i + 1).ok_or("missingSource")?;
                let detail = list(&d.data["series"])
                    .iter()
                    .enumerate()
                    .map(|(j, s)| {
                        format!(
                            "{} {} → {}",
                            name(s),
                            js_number(number(&a["values"][j])),
                            js_number(number(&b["values"][j]))
                        )
                    })
                    .collect::<Vec<_>>()
                    .join(", ");
                [
                    format!("{first} → {} · {second} higher", name(&b["id"])).into(),
                    detail.into(),
                ]
            }
            _ if d.data["groups"].is_array() => {
                if key.len() > 1 {
                    [
                        format!("{first} · {role} {second}").into(),
                        self.samples
                            .get(&(first, second))
                            .ok_or("missingSource")?
                            .clone(),
                    ]
                } else {
                    [
                        format!("{first} · {role}").into(),
                        self.summaries[first.as_str()][role].clone(),
                    ]
                }
            }
            "node" => {
                group = "nodes".into();
                [
                    json!(first),
                    json!(self
                        .degrees
                        .get(first.as_str())
                        .copied()
                        .unwrap_or_default()),
                ]
            }
            "member" | "membership" => {
                let node = key.last().unwrap();
                let threshold = first.parse::<f64>().map_err(|_| "missingSource")?;
                let r = self
                    .members
                    .get(&(threshold.to_bits(), node))
                    .ok_or("missingSource")?;
                group = name(&r["group"]).into();
                [
                    format!("{node} · group {group} at {first}").into(),
                    json!(list(&r["members"]).len()),
                ]
            }
            _ if d.data["nodes"].is_array() => {
                let edge = &self.rows[self.index(first)?];
                group = role.into();
                let (source, target) = (name(&edge["source"]), name(&edge["target"]));
                // An ID that only repeats the two ends adds nothing to read.
                let named = if first.starts_with('[')
                    && serde_json::to_string(&[source, target]).is_ok_and(|pair| pair == *first)
                {
                    String::new()
                } else {
                    format!("{first} · ")
                };
                let mut label = format!("{named}{source} → {target} · {role}");
                if key.len() > 1 {
                    label.push_str(&format!(" at {second}"));
                }
                [label.into(), edge["weight"].as_f64().unwrap_or(1.).into()]
            }
            "tile" => {
                let n = |i: usize| key[i].parse::<i64>().map_err(|_| "missingSource");
                group = ((n(1)? + n(2)?) % 2).to_string();
                [format!("Tile {}", key[..3].join("/")).into(), n(3)?.into()]
            }
            "cost-ring" => {
                group = role.into();
                let max = number(&d.scale("cost").ok_or("missingSource")?["domain"][1]);
                [
                    format!("Cost ring {first}").into(),
                    (max * first.parse::<f64>().map_err(|_| "missingSource")? / 4.).into(),
                ]
            }
            "prefix" => [
                key.join(" → ").into(),
                self.prefixes
                    .get(&json!(key).to_string())
                    .ok_or("missingSource")?
                    .clone(),
            ],
            _ => {
                let row = &self.rows[self.index(first)?];
                let pos = |a: &Value| {
                    list(a)
                        .iter()
                        .map(|n| js_number(number(n)))
                        .collect::<Vec<_>>()
                        .join(", ")
                };
                match role {
                    "track" | "reading" => {
                        group = role.into();
                        [format!("{first} · {role}").into(), row["value"].clone()]
                    }
                    "word" => [row["text"].clone(), row["weight"].clone()],
                    "route" => [
                        json!(first),
                        format!("{} → {}", pos(&row["from"]), pos(&row["to"])).into(),
                    ],
                    "trajectory" => [
                        json!(first),
                        list(&row["states"])
                            .iter()
                            .map(name)
                            .collect::<Vec<_>>()
                            .join(" → ")
                            .into(),
                    ],
                    _ => [json!(first), row["value"].clone()],
                }
            }
        };
        out.push(Row {
            id,
            cells,
            shape,
            missing: vec![],
        });
        Ok((group, source))
    }
}
