//! One retained cohort. Its two pair views share unordered keys and weights.
//! Intersections, paths and profiles count records, including identical paths.
use super::*;
use crate::svg::frame::label;
use ir::{js_number, Shape as Anchor};
use semiotic_chart_core::object;
use std::{collections::HashSet, fmt::Write};

pub fn owns(id: &str) -> bool {
    matches!(
        id,
        "intersections"
            | "weighted-matrix"
            | "weighted-network"
            | "parallel-coordinates"
            | "trajectories"
    )
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Dimension {
    name: String,
    domain: [f64; 2],
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Stage {
    name: String,
    categories: Vec<String>,
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Schema {
    #[serde(default)]
    sets: Vec<String>,
    #[serde(default, deserialize_with = "object::objects")]
    dimensions: Vec<Dimension>,
    #[serde(default, deserialize_with = "object::objects")]
    stages: Vec<Stage>,
    #[serde(default = "capacity", deserialize_with = "read_positive")]
    capacity: u64,
}
fn capacity() -> u64 {
    4096
}
fn one() -> u64 {
    1
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Record {
    id: Value,
    #[serde(default)]
    sets: Vec<String>,
    #[serde(default)]
    values: Vec<f64>,
    #[serde(default)]
    path: Vec<String>,
    #[serde(default = "one", deserialize_with = "read_positive")]
    weight: u64,
}

fn unique<'a>(names: impl Iterator<Item = &'a String>, max: usize) -> bool {
    let mut seen = HashSet::new();
    for s in names {
        if s.trim().is_empty() || !seen.insert(s) || seen.len() > max {
            return false;
        }
    }
    true
}

struct Group {
    id: String,
    mask: u16,
    key: Vec<String>,
    value: u64,
    count: usize,
    points: Vec<f64>,
}

impl Schema {
    fn project(&self, chart: &str, data: &Value) -> Result<Vec<Group>> {
        let parallel = chart == "parallel-coordinates";
        let route = chart == "trajectories";
        let pair = chart.starts_with("weighted");
        let fields = if parallel {
            self.dimensions.len()
        } else if route {
            self.stages.len()
        } else {
            self.sets.len()
        };
        if fields < if chart == "intersections" { 1 } else { 2 }
            || !unique(self.sets.iter(), 12)
            || !unique(self.dimensions.iter().map(|d| &d.name), 12)
            || !unique(self.stages.iter().map(|s| &s.name), 12)
            || self
                .stages
                .iter()
                .any(|s| s.categories.is_empty() || !unique(s.categories.iter(), 32))
            || self
                .dimensions
                .iter()
                .any(|d| d.domain[0] >= d.domain[1] || !(d.domain[1] - d.domain[0]).is_finite())
        {
            return Err("invalidInput");
        }
        let rows = data.as_array().ok_or("invalidInput")?;
        let mut groups: Vec<Group> = vec![];
        let mut slots = HashMap::new();
        let mut ids = HashSet::new();
        let mut total = 0;
        for (index, raw) in rows.iter().enumerate() {
            let row: Record = object::object(raw).map_err(|_| "invalidInput")?;
            let id = match &row.id {
                Value::Number(v)
                    if v.as_f64()
                        .is_some_and(|n| n.fract() == 0. && n.abs() <= SAFE as f64) =>
                {
                    js_number(number(&row.id))
                }
                Value::String(s) if !s.trim().is_empty() => row.id.to_string(),
                _ => return Err("invalidInput"),
            };
            if !ids.insert(id)
                || (!self.sets.is_empty() && raw.get("sets").is_none())
                || !unique(row.sets.iter(), self.sets.len())
                || row.sets.iter().any(|v| !self.sets.contains(v))
                || row.values.len() != self.dimensions.len()
                || row.path.len() != self.stages.len()
                || row
                    .values
                    .iter()
                    .zip(&self.dimensions)
                    .any(|(&v, d)| v < d.domain[0] || v > d.domain[1])
                || row
                    .path
                    .iter()
                    .zip(&self.stages)
                    .any(|(v, s)| !s.categories.contains(v))
            {
                return Err("invalidInput");
            }
            // Validate the entire batch first, even records evicted at this capacity.
            if (rows.len() - index) as u64 > self.capacity {
                continue;
            }
            total += row.weight;
            if total > SAFE {
                return Err("invalidInput");
            }
            let mut add = |key: Vec<String>| {
                let prefix = if pair { "pair" } else { chart };
                let mut id = format!("[\"{prefix}\"");
                for k in &key {
                    id.push(',');
                    if parallel {
                        id.push_str(k)
                    } else {
                        id.push_str(&json!(k).to_string())
                    }
                }
                id.push(']');
                let slot = *slots.entry(id.clone()).or_insert_with(|| {
                    let mask = self
                        .sets
                        .iter()
                        .fold(0, |code, s| code * 2 + u16::from(key.contains(s)));
                    let points = if parallel {
                        self.dimensions
                            .iter()
                            .zip(&row.values)
                            .map(|(d, v)| 1. - (v - d.domain[0]) / (d.domain[1] - d.domain[0]))
                            .collect()
                    } else if route {
                        self.stages
                            .iter()
                            .zip(&row.path)
                            .map(|(s, v)| {
                                (s.categories.iter().position(|c| c == v).unwrap() as f64 + 0.5)
                                    / s.categories.len() as f64
                            })
                            .collect()
                    } else {
                        vec![]
                    };
                    groups.push(Group {
                        id,
                        mask,
                        key,
                        points,
                        count: 0,
                        value: 0,
                    });
                    groups.len() - 1
                });
                groups[slot].count += 1;
                groups[slot].value += if pair { row.weight } else { 1 };
            };
            if parallel {
                add(row.values.iter().copied().map(js_number).collect())
            } else if route {
                add(row.path.clone())
            } else {
                let sets: Vec<_> = self
                    .sets
                    .iter()
                    .filter(|s| row.sets.contains(s))
                    .cloned()
                    .collect();
                if pair {
                    for (i, a) in sets.iter().enumerate() {
                        for b in &sets[i + 1..] {
                            add(vec![a.clone(), b.clone()])
                        }
                    }
                } else {
                    add(sets)
                }
            }
        }
        if !parallel && !route {
            groups.sort_by_key(|g| std::cmp::Reverse(g.mask))
        }
        Ok(groups)
    }
}

fn text(out: &mut String, x: f64, y: f64, v: &str, max: usize) {
    let fit = if v.encode_utf16().count() * 8 > max {
        format!(r#" lengthAdjust="spacingAndGlyphs" textLength="{max}""#)
    } else {
        String::new()
    };
    write!(
        out,
        r#"<text x="{x}" y="{y}" text-anchor="middle" font-size="14"{fit}>{}</text>"#,
        label(v)
    )
    .unwrap()
}

pub fn render(source: &Source, p: &Presentation, output: Output) -> Result<Vec<u8>> {
    if !source.plot.is_null() {
        return Err("invalidPlot");
    }
    let kind = source.chart.as_str();
    let (component, frame_type) = identity(kind)?;
    let title = source.title.as_deref().unwrap_or(component);
    let schema: Schema = serde_json::from_value(Value::Object(source.options.clone()))
        .map_err(|_| "invalidInput")?;
    let groups = schema.project(kind, &source.data)?;
    let matrix = kind == "weighted-matrix";
    let network = kind == "weighted-network";
    let parallel = kind == "parallel-coordinates";
    let paths = parallel || kind == "trajectories";
    let intersections = kind == "intersections";
    let sets = &schema.sets;
    let n = sets.len() as f64;
    let names: Vec<_> = if parallel {
        schema.dimensions.iter().map(|d| &d.name).collect()
    } else {
        schema.stages.iter().map(|s| &s.name).collect()
    };
    let width = 416f64.max(if matrix {
        100. + 76. * n
    } else if intersections {
        n * 72. + 155.
    } else if network {
        n * 65.
    } else {
        names.len() as f64 * 108.
    });
    let height = if matrix {
        46. + n * 52.
    } else if intersections {
        52. + groups.len().max(5) as f64 * 37.
    } else if network {
        282f64.max(width * 0.7)
    } else if parallel {
        276.
    } else {
        schema
            .stages
            .iter()
            .fold(276f64, |h, s| h.max(s.categories.len() as f64 * 50. + 80.))
    };
    check_size(width, height)?;
    let plot = Size { width, height };
    let layout = p.layout(json!({"plot":plot}))?;
    let look = &p.look;
    let color = |role, default| style::ink(look, role, default);
    let (paper, ink, guide, tint) = (
        color("surface", "white"),
        color("text", "#163f49"),
        color("grid", "#b6ccca"),
        color("grid", "#edf4f2"),
    );
    let family = look
        .theme()
        .map(|t| label(&t.typography.font_family.attr(t.paint)))
        .unwrap_or_else(|| "system-ui".into());
    let mut out = format!(
        r#"<rect width="{width}" height="{height}" fill="{paper}"/><g fill="{ink}" font-family="{family}">"#
    );
    let axis = |i: usize| 54. + (width - 108.) * i as f64 / (names.len() - 1) as f64;
    let level = |v: f64| 54. + (height - 88.) * v;
    let mut rows = vec![];
    let mut budget = semiotic_chart_core::MAX_OUTPUT_BYTES;
    for g in &groups {
        let reading = if matrix || network {
            format!("{} · weight {}", g.key.join(" + "), g.value)
        } else if paths {
            names
                .iter()
                .zip(&g.key)
                .map(|(name, v)| format!("{name} {v}"))
                .collect::<Vec<_>>()
                .join(" → ")
        } else if g.key.is_empty() {
            "None of the sets".into()
        } else {
            format!("Only {}", g.key.join(" + "))
        };
        let desc = format!(
            "{reading} · {} record{}",
            g.count,
            if g.count == 1 { "" } else { "s" }
        );
        budget = budget
            .checked_sub(desc.len() + g.id.len())
            .ok_or("outputTooLarge")?;
        rows.push(Row {
            id: g.id.clone(),
            cells: [desc.into(), g.value.into()],
            missing: vec![],
            shape: None,
        });
    }
    let rules = if p.rules {
        p.styles(
            plot,
            rows.iter()
                .map(|r| {
                    style::record(
                        r,
                        if matrix || intersections {
                            "fill"
                        } else {
                            "line"
                        },
                        r.cells[0].as_str(),
                        r.cells[1].as_f64(),
                    )
                })
                .collect(),
        )?
    } else {
        HashMap::new()
    };
    if paths {
        for (i, name) in names.iter().enumerate() {
            let x = axis(i);
            write!(
                out,
                r#"<path d="M{x} 54V{}" stroke="{guide}" stroke-width="2"/>"#,
                height - 34.
            )
            .unwrap();
            text(&mut out, x, 21., name, 100);
            if parallel {
                let [a, b] = schema.dimensions[i].domain;
                text(&mut out, x, level(1.) + 21., &js_number(a), 100);
                text(&mut out, x, 44., &js_number(b), 100);
            } else {
                let cats = &schema.stages[i].categories;
                for (j, v) in cats.iter().enumerate() {
                    text(
                        &mut out,
                        x,
                        level((j as f64 + 0.5) / cats.len() as f64) - 10.,
                        v,
                        100,
                    )
                }
            }
        }
    }
    let anchor = |i: usize| {
        let a = i as f64 * 2. * std::f64::consts::PI / n - std::f64::consts::FRAC_PI_2;
        [
            width / 2. + (width / 2. - 60.) * a.cos(),
            height / 2. + (height / 2. - 44.) * a.sin(),
        ]
    };
    for (i, s) in sets.iter().enumerate() {
        if intersections {
            text(&mut out, 36. + i as f64 * 72., 23., s, 65)
        }
        if matrix {
            text(&mut out, 128. + i as f64 * 76., 24., s, 70);
            text(&mut out, 44., 66. + i as f64 * 52., s, 81);
            for j in 0..sets.len() {
                let (x, y) = (92 + j * 76, 37 + i * 52);
                write!(
                    out,
                    r#"<rect x="{x}" y="{y}" width="72" height="48" fill="{tint}"/>"#
                )
                .unwrap();
                text(
                    &mut out,
                    (x + 36) as f64,
                    (y + 29) as f64,
                    if i == j { "—" } else { "0" },
                    70,
                )
            }
        }
    }
    let maximum = groups.iter().map(|g| g.value).max().unwrap_or(1) as f64;
    let default = color("series", "#136b71");
    for (index, (row, g)) in rows.iter_mut().zip(&groups).enumerate() {
        let rule = rules.get(&index);
        let normal = rule
            .and_then(|s| s.fill.as_ref().or(s.stroke.as_ref()))
            .unwrap_or(&default);
        let tile = rule.and_then(|s| {
            s.texture.as_ref().map(|pattern| {
                if intersections {
                    pattern.tile(s.fill_opacity).svg_in(
                        &mut out,
                        normal,
                        41. + index as f64 * 37.,
                        20.,
                    )
                } else {
                    pattern
                        .tile(s.fill_opacity)
                        .svg_in(&mut out, normal, 37., 52.)
                }
            })
        });
        let interior = tile.as_ref().unwrap_or(normal);
        let state = rule
            .filter(|s| s.state != semiotic_chart_core::theme::DataState::Settled)
            .map(|s| format!(r#" data-state="{}""#, s.state.as_str()))
            .unwrap_or_default();
        let opacity = rule.and_then(|s| s.opacity).unwrap_or(1.);
        let dash = rule.and_then(|s| s.dash.as_deref()).unwrap_or("none");
        write!(out,r#"<g data-source-id="{}"{state} opacity="{opacity}" stroke-dasharray="{dash}"><title>{}</title>"#,label(&row.id),label(name(&row.cells[0]))).unwrap();
        let value = g.value as f64;
        let number = g.value.to_string();
        let point = |x, y| Anchor::Point { x, y, radius: 5. };
        let slot = |k: usize| sets.iter().position(|s| s == &g.key[k]).unwrap();
        row.shape = Some(if intersections {
            let y = 51. + index as f64 * 37.;
            let x = n * 72. + 9.;
            let length = (width - x - 51.) * value / maximum;
            if index % 2 == 1 {
                write!(
                    out,
                    r#"<rect x="2" y="{}" width="{}" height="32" fill="{tint}"/>"#,
                    y - 16.,
                    width - 4.
                )
                .unwrap()
            }
            if g.key.len() > 1 {
                write!(
                    out,
                    r#"<path d="M{} {y}H{}" stroke="{normal}" stroke-width="3"/>"#,
                    36 + slot(0) * 72,
                    36 + slot(g.key.len() - 1) * 72
                )
                .unwrap()
            }
            for (i, s) in sets.iter().enumerate() {
                write!(
                    out,
                    r#"<circle cx="{}" cy="{y}" r="7" stroke="{normal}" fill="{}"/>"#,
                    36 + i * 72,
                    if g.key.contains(s) { normal } else { &paper }
                )
                .unwrap()
            }
            write!(
                out,
                r#"<rect x="{x}" y="{}" width="{length}" height="20" fill="{interior}"/>"#,
                y - 10.
            )
            .unwrap();
            text(&mut out, x + length + 24., y + 5., &number, 41);
            Anchor::Rect {
                x,
                y: y - 10.,
                width: length,
                height: 20.,
            }
        } else if matrix {
            let (i, j) = (slot(0), slot(1));
            let mut cell = |i: usize, j: usize| {
                let (x, y) = (92. + 76. * j as f64, 37. + 52. * i as f64);
                write!(out,r#"<rect x="{x}" y="{y}" width="72" height="48" fill="{paper}"/><rect x="{x}" y="{y}" width="72" height="48" fill="{interior}" opacity="{}"/><rect x="{x}" y="{}" width="{}" height="7" fill="{interior}"/>"#,0.09+0.26*value/maximum,y+41.,72.*value/maximum).unwrap();
                text(&mut out, x + 36., y + 26., &number, 65);
                Anchor::Rect {
                    x,
                    y,
                    width: 72.,
                    height: 48.,
                }
            };
            cell(j, i);
            cell(i, j)
        } else if network {
            let ([x, y], [a, b]) = (anchor(slot(0)), anchor(slot(1)));
            write!(
                out,
                r#"<path d="M{x} {y}L{a} {b}" stroke="{normal}" stroke-width="{}"/>"#,
                1. + 11. * value / maximum
            )
            .unwrap();
            point((x + a) / 2., (y + b) / 2.)
        } else {
            let points: Vec<_> = g
                .points
                .iter()
                .enumerate()
                .map(|(i, &v)| [axis(i), level(v)])
                .collect();
            write!(
                out,
                r#"<path stroke="{normal}" stroke-width="2.5" fill="none" d=""#
            )
            .unwrap();
            geometry::trace(&mut out, &points, false);
            out.push_str("\"/>");
            for [x, y] in &points {
                write!(out, r#"<circle cx="{x}" cy="{y}" r="4" fill="{normal}"/>"#).unwrap()
            }
            point(points[0][0], points[0][1])
        });
        out.push_str("</g>");
        if out.len() > semiotic_chart_core::MAX_OUTPUT_BYTES {
            return Err("outputTooLarge");
        }
    }
    if network {
        for (i, s) in sets.iter().enumerate() {
            let [x, y] = anchor(i);
            write!(out, r#"<circle cx="{x}" cy="{y}" r="10"/>"#).unwrap();
            text(
                &mut out,
                x,
                y + if y > height / 2. { 28. } else { -18. },
                s,
                90,
            )
        }
    }
    if groups.is_empty() && !matrix && !network {
        text(
            &mut out,
            width / 2.,
            height / 2.,
            "No records",
            width as usize,
        )
    }
    out.push_str("</g>");
    finish(
        output,
        &layout,
        look,
        Table {
            component,
            frame_type,
            title,
            labels: [
                "Reading",
                if matrix || network { "Weight" } else { "Count" },
            ],
            scope: "record groups",
            basis: "aggregate",
            bar_traces: &[],
            styles: &rules,
            rows,
        },
        &out,
    )
}
