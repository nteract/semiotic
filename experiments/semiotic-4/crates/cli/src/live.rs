//! Version 2 transports bounded command sequences through a single engine owner.
use super::{chart, coordinate, object, scene_json, PlotInput, MAX_ROWS};
use semiotic_chart_core::frames::{describe_layers, Layer, Origin};
use semiotic_chart_core::intent::{self, Entry, Intent};
use semiotic_chart_core::theme::{self, ResolvedTheme};
use semiotic_chart_core::{BoundedOutput, MAX_OUTPUT_BYTES};
use semiotic_scatter::engine::{Command, Engine, Rejection};
use semiotic_scatter::{Row, Scene};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{json, value::RawValue, Value};
use std::collections::BTreeMap;

const MAX_COMMANDS: usize = 4096;
const MAX_SOURCE_IDS: usize = 50_000;

fn invalid() -> Value {
    json!({"error":"invalidInput"})
}

#[derive(Clone, Copy, Default)]
enum IdType {
    #[default]
    U32,
    String,
}

impl<'de> Deserialize<'de> for IdType {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        match String::deserialize(deserializer)?.as_str() {
            "u32" => Ok(Self::U32),
            "string" => Ok(Self::String),
            other => Err(serde::de::Error::unknown_variant(other, &["u32", "string"])),
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Request<'a> {
    #[serde(rename = "version")]
    _version: u32,
    capacity: u32,
    #[serde(borrow, deserialize_with = "object::object")]
    plot: PlotInput<'a>,
    #[serde(default)]
    id_type: IdType,
    #[serde(default, deserialize_with = "object::object")]
    labels: chart::Labels,
    #[serde(borrow)]
    commands: Vec<&'a RawValue>,
    #[serde(default, deserialize_with = "object::object")]
    points: chart::PointStyle,
    #[serde(default, borrow)]
    theme: Option<&'a RawValue>,
    #[serde(default, borrow)]
    intent: Option<&'a RawValue>,
    #[serde(default, deserialize_with = "chart::present")]
    axes: Option<chart::AxesInput>,
    #[serde(default, deserialize_with = "chart::present")]
    legend: Option<bool>,
    #[serde(default, rename = "drawTitle", deserialize_with = "chart::present")]
    draw_title: Option<bool>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct InputPoint<'a> {
    #[serde(borrow)]
    id: &'a RawValue,
    #[serde(default, borrow)]
    x: Option<&'a RawValue>,
    #[serde(default, borrow)]
    y: Option<&'a RawValue>,
    #[serde(default, borrow, deserialize_with = "present")]
    size: Option<&'a RawValue>,
    category: Option<String>,
}

struct Attributes {
    category: Option<String>,
    size: Option<f64>,
}

struct Sources {
    kind: IdType,
    names: Vec<String>,
    handles: BTreeMap<String, u32>,
    identity_limit_reached: bool,
    size_domain: Option<[f64; 2]>,
    pending_attributes: BTreeMap<u32, Attributes>,
}

impl Sources {
    fn handle(&mut self, raw: &RawValue) -> Result<u32, Value> {
        if matches!(self.kind, IdType::U32) {
            return serde_json::from_str(raw.get()).map_err(|_| invalid());
        }
        let name: String = serde_json::from_str(raw.get()).map_err(|_| invalid())?;
        if name.is_empty() || name.len() > 256 || !name.chars().all(xml_char) {
            return Err(invalid());
        }
        if let Some(id) = self.handles.get(&name) {
            return Ok(*id);
        }
        if self.names.len() == MAX_SOURCE_IDS {
            // Finish checking every row's shape before reporting the limit.
            // The placeholder never reaches the engine.
            self.identity_limit_reached = true;
            return Ok(0);
        }
        let id = self.names.len() as u32;
        self.names.push(name.clone());
        self.handles.insert(name, id);
        Ok(id)
    }

    fn rollback(&mut self, checkpoint: usize) {
        for name in self.names.drain(checkpoint..) {
            self.handles.remove(&name);
        }
    }

    fn source(&self, id: u32) -> Value {
        match self.kind {
            IdType::U32 => json!(id),
            IdType::String => json!(self.names[id as usize]),
        }
    }

    fn label(&self, id: u32) -> String {
        match self.kind {
            IdType::U32 => id.to_string(),
            IdType::String => self.names[id as usize].clone(),
        }
    }

    fn rejection(&self, error: Rejection) -> Value {
        match error {
            Rejection::InvalidCapacity => json!({"error":"invalidCapacity"}),
            Rejection::InvalidPlot => json!({"error":"invalidPlot"}),
            Rejection::StaleRevision => json!({"error":"staleRevision"}),
            Rejection::RevisionOverflow => json!({"error":"revisionOverflow"}),
            Rejection::DuplicateId(id) => json!({"error":"duplicateId","id":self.source(id)}),
            Rejection::MissingId(id) => json!({"error":"missingId","id":self.source(id)}),
            Rejection::InvalidCoordinate { id, field } => {
                json!({"error":"invalidCoordinate","id":self.source(id),"field":field})
            }
        }
    }

    fn row(&mut self, row: InputPoint<'_>) -> Result<Row, Value> {
        let id = self.handle(row.id)?;
        let size = match (self.size_domain, row.size) {
            (_, None) => None,
            (None, Some(_)) => return Err(invalid()),
            (Some(_), Some(raw)) if raw.get() == "null" => None,
            (Some([lo, hi]), Some(raw)) => Some(
                serde_json::from_str::<f64>(raw.get())
                    .ok()
                    .filter(|v| (lo..=hi).contains(v))
                    .ok_or_else(
                        || json!({"error":"invalidSize","id":self.source(id),"field":"size"}),
                    )?,
            ),
        };
        if row.category.is_some() || size.is_some() {
            self.pending_attributes.insert(
                id,
                Attributes {
                    category: row.category,
                    size,
                },
            );
        } else {
            self.pending_attributes.remove(&id);
        }
        Ok(Row {
            id,
            x: coordinate(row.x),
            y: coordinate(row.y),
        })
    }
}

fn xml_char(c: char) -> bool {
    matches!(c, '\t' | '\n' | '\r' | ' '..='\u{d7ff}' | '\u{e000}'..='\u{fffd}' | '\u{10000}'..='\u{10ffff}')
}

// Distinguish explicit JSON null from absent fields in commands and sized rows.
fn present<'de, D: Deserializer<'de>>(d: D) -> Result<Option<&'de RawValue>, D::Error> {
    <&RawValue>::deserialize(d).map(Some)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Envelope<'a> {
    op: String,
    expected_revision: u32,
    #[serde(borrow, default, deserialize_with = "present")]
    row: Option<&'a RawValue>,
    #[serde(borrow, default, deserialize_with = "present")]
    rows: Option<&'a RawValue>,
    #[serde(borrow, default, deserialize_with = "present")]
    id: Option<&'a RawValue>,
    #[serde(borrow, default, deserialize_with = "present")]
    capacity: Option<&'a RawValue>,
    #[serde(borrow, default, deserialize_with = "present")]
    plot: Option<&'a RawValue>,
}

fn parse<'a, T: Deserialize<'a>>(raw: &'a RawValue) -> Result<T, Value> {
    serde_json::from_str(raw.get()).map_err(|_| invalid())
}

fn parse_object<'a, T: Deserialize<'a>>(raw: &'a RawValue) -> Result<T, Value> {
    parse::<object::Object<T>>(raw).map(|record| record.0)
}

impl Envelope<'_> {
    fn command(self, sources: &mut Sources, row_count: &mut usize) -> Result<Command, Value> {
        let arity = [self.row, self.rows, self.id, self.capacity, self.plot]
            .into_iter()
            .flatten()
            .count();
        if arity != usize::from(!matches!(self.op.as_str(), "clear" | "retainSelected")) {
            return Err(invalid());
        }
        Ok(match self.op.as_str() {
            "append" | "update" => {
                let raw = self.row.ok_or_else(invalid)?;
                *row_count += 1;
                let row = sources.row(parse_object(raw)?)?;
                if self.op == "append" {
                    Command::Append(row)
                } else {
                    Command::Update(row)
                }
            }
            "appendBatch" | "replace" => {
                let batch: Vec<&RawValue> = parse(self.rows.ok_or_else(invalid)?)?;
                *row_count += batch.len();
                if *row_count > MAX_ROWS {
                    return Err(json!({"error":"tooManyRows"}));
                }
                let rows = batch
                    .into_iter()
                    .map(|raw| sources.row(parse_object(raw)?))
                    .collect::<Result<_, _>>()?;
                if self.op == "appendBatch" {
                    Command::AppendBatch(rows)
                } else {
                    Command::Replace(rows)
                }
            }
            "remove" => Command::Remove(sources.handle(self.id.ok_or_else(invalid)?)?),
            "select" => {
                let id = self.id.ok_or_else(invalid)?;
                Command::Select(if id.get() == "null" {
                    None
                } else {
                    Some(sources.handle(id)?)
                })
            }
            "clear" => Command::Clear,
            "retainSelected" => Command::RetainSelected,
            "setCapacity" => Command::SetCapacity(parse(self.capacity.ok_or_else(invalid)?)?),
            "resizeViewport" => Command::ResizeViewport(
                parse_object::<PlotInput>(self.plot.ok_or_else(invalid)?)?.plot(),
            ),
            _ => return Err(invalid()),
        })
    }
}

fn output_limit() -> Value {
    json!({"error":"outputTooLarge"})
}

fn append_json(out: &mut Vec<u8>, value: &impl Serialize) -> Result<(), Value> {
    serde_json::to_writer(BoundedOutput(out), value).map_err(|_| output_limit())
}

/// One persistent, synchronously committed owner. Identity and row admission
/// are shared with the standalone CLI; only the browser's capacity is capped.
pub struct Session {
    hit_index: Option<(u32, semiotic_chart_core::interaction::SpatialIndex)>,
    engine: Engine,
    sources: Sources,
    labels: chart::Labels,
    /// What is drawn around the plot.
    chrome: chart::Chrome,
    capacity_limit: u32,
    points: chart::PointStyle,
    paint: chart::PointPaint,
    /// Present when the request names a theme, with its wire report.
    theme: Option<(ResolvedTheme, Value)>,
    /// What the chart did with the request's intent. It chooses no setting
    /// here, and the report rests on the request alone, so it holds for every
    /// revision.
    intent: Option<Value>,
    attributes: BTreeMap<u32, Attributes>,
}

/// How each stated aim stands on a scatterplot. It has no setting an aim
/// chooses: a reading its points carry is fixed and the rest are absent. The
/// points show groups when the request gives a category a color of its own;
/// without one every point is drawn alike, whatever categories the rows name.
fn intent_receipt(intent: &Intent, points: &chart::PointStyle) -> Value {
    let mut facts = vec!["encodedValue"];
    if !points.colors.is_empty() {
        facts.push("categoryMembership");
    }
    let report = describe_layers(Origin::Static, vec![Layer::new("points", &facts)]);
    let entries: Vec<Entry> = intent
        .aims()
        .iter()
        .map(|stated| {
            let matches = report.as_ref().map(|report| report.matches.as_slice());
            let witnessed =
                matches.is_ok_and(|found| found.iter().any(|m| m.frame == stated.aim.id()));
            let missing = if stated.aim.id() == "groups" {
                "No category has a color of its own."
            } else {
                "No layer of this chart carries this reading."
            };
            Entry::unserved(stated, witnessed, missing)
        })
        .collect();
    intent::receipt(intent, &entries)
}

impl Session {
    fn start(input: &[u8], capacity_limit: u32) -> Result<(Self, Vec<&RawValue>), Value> {
        let object::Object(req): object::Object<Request> =
            serde_json::from_slice(input).map_err(|_| invalid())?;
        if req.commands.len() > MAX_COMMANDS {
            return Err(json!({"error":"tooManyCommands"}));
        }
        if req.capacity > capacity_limit {
            return Err(json!({"error":"capacityLimit"}));
        }
        let refuse = |error: &'static str, reason: theme::ThemeError| json!({"error": error, "code": reason.code, "path": reason.path, "detail": reason.detail});
        let intent = req
            .intent
            .map(|raw| {
                // A raw value is valid JSON, so the fallback is never taken.
                let value = serde_json::from_str(raw.get()).unwrap_or(Value::Null);
                Intent::read(&value, "intent")
            })
            .transpose()
            .map_err(|reason| json!({"error": "invalidIntent", "code": reason.code, "path": reason.path, "detail": reason.detail}))?;
        let mut points = req.points;
        let mut resolved = req
            .theme
            .map(|raw| theme::parse(raw.get()).and_then(|value| theme::resolve(&value)))
            .transpose()
            .map_err(|reason| refuse("invalidTheme", reason))?;
        // Without a theme, point colors keep their original hex-only grammar.
        let paint = match &mut resolved {
            Some(theme) if points.valid_numbers() => {
                let t = &theme.typography;
                if [t.title_size, t.label_size, t.tick_size, t.legend_size]
                    != [18.0, 12.0, 11.0, 12.0]
                {
                    theme.diagnostics.push(theme::Diagnostic {
                        level: theme::Level::Info,
                        code: "fixedTypeScale",
                        path: "typography".into(),
                        detail: "the scatterplot keeps its built-in type sizes; families, weights and colors apply".into(),
                    });
                }
                points
                    .resolve(theme)
                    .map_err(|reason| refuse("invalidPointStyle", reason))?
            }
            None if points.valid() => points.paint(),
            _ => return Err(json!({"error":"invalidPointStyle"})),
        };
        let theme = resolved.map(|theme| {
            let report = theme.report();
            (theme, report)
        });
        let sources = Sources {
            kind: req.id_type,
            names: Vec::new(),
            handles: BTreeMap::new(),
            identity_limit_reached: false,
            size_domain: points.size.as_ref().map(|scale| scale.domain),
            pending_attributes: BTreeMap::new(),
        };
        let intent = intent.map(|intent| intent_receipt(&intent, &points));
        let engine =
            Engine::new(req.capacity, req.plot.plot()).map_err(|e| sources.rejection(e))?;
        chart::validate_labels(&req.labels)
            .map_err(|field| json!({"error":"invalidLabel","field":field}))?;
        Ok((
            Self {
                hit_index: None,
                engine,
                sources,
                labels: req.labels,
                chrome: chart::Chrome::read(req.axes, req.legend, req.draw_title),
                capacity_limit,
                points,
                paint,
                theme,
                intent,
                attributes: BTreeMap::new(),
            },
            req.commands,
        ))
    }

    /// Open atomically, including all commands supplied by the initial request.
    pub fn open(input: &[u8]) -> Result<Self, Value> {
        if super::input_version(input)? != 2 {
            return Err(json!({"error":"unsupportedVersion"}));
        }
        let (mut session, commands) = Self::start(input, MAX_ROWS as u32)?;
        let mut row_count = 0;
        for raw in commands {
            session.apply(raw, &mut row_count)?;
        }
        Ok(session)
    }

    pub fn revision(&self) -> u32 {
        self.engine.revision()
    }

    /// Resolve a pointer against the displayed revision. An outer None means the
    /// caller is presenting older geometry; the inner None is a genuine miss.
    pub fn hit(&mut self, revision: u32, x: f64, y: f64) -> Option<Option<u32>> {
        use semiotic_chart_core::interaction::{HitShape, SpatialIndex};
        if self.revision() != revision {
            return None;
        }
        if self.hit_index.as_ref().is_none_or(|(r, _)| *r != revision) {
            let selected = self.engine.selected();
            let scene = self.scene();
            // A point is hit where it is drawn: at the radius the request states, or the one fitted to the plot.
            let (point, ring) =
                chart::point_sizes(scene.plot.width, scene.plot.height, self.theme());
            let fixed = self.points.radius.unwrap_or(point.size);
            let hits = scene.marks.into_iter().map(|(id, x, y)| {
                let radius = self
                    .points
                    .size
                    .as_ref()
                    .and_then(|scale| self.size(id).map(|value| scale.radius(value)))
                    .unwrap_or(fixed);
                let halo = if selected == Some(id) {
                    ring.size / 2.0
                } else {
                    0.0
                };
                (
                    id,
                    HitShape::Point {
                        x,
                        y,
                        radius: radius + halo,
                    },
                )
            });
            self.hit_index = Some((revision, SpatialIndex::new(hits)));
        }
        Some(self.hit_index.as_ref()?.1.hit(x, y))
    }

    pub fn dispatch(&mut self, input: &[u8]) -> Result<u32, Value> {
        if input.len() > super::MAX_INPUT_BYTES {
            return Err(json!({"error":"inputTooLarge"}));
        }
        let raw = serde_json::from_slice(input).map_err(|_| invalid())?;
        self.apply(raw, &mut 0)
    }

    fn apply(&mut self, raw: &RawValue, row_count: &mut usize) -> Result<u32, Value> {
        let checkpoint = self.sources.names.len();
        let envelope = parse_object::<Envelope>(raw)?;
        let expected = envelope.expected_revision;
        self.sources.identity_limit_reached = false;
        self.sources.pending_attributes.clear();
        let decoded = envelope.command(&mut self.sources, row_count);
        let result = if *row_count > MAX_ROWS {
            Err(json!({"error":"tooManyRows"}))
        } else {
            decoded.and_then(|command| {
                if self.sources.identity_limit_reached {
                    return Err(json!({"error":"identityLimit"}));
                }
                if expected == self.revision()
                    && matches!(command, Command::SetCapacity(n) if n > self.capacity_limit)
                {
                    return Err(json!({"error":"capacityLimit"}));
                }
                // Track only point metadata that survives a successful Rust retention edit.
                let ids = self.engine.ids();
                let drops = match &command {
                    Command::Append(_) => {
                        (ids.len() + 1).saturating_sub(self.engine.capacity() as usize)
                    }
                    Command::AppendBatch(rows) => (ids.len() + rows.len())
                        .saturating_sub(self.engine.capacity() as usize)
                        .min(ids.len()),
                    Command::SetCapacity(n) => ids.len().saturating_sub(*n as usize),
                    _ => 0,
                };
                let mut removed = Vec::new();
                if !self.attributes.is_empty() {
                    match &command {
                        Command::Remove(id) => removed.push(*id),
                        Command::Update(row) => removed.push(row.id),
                        Command::RetainSelected => removed.extend(
                            self.attributes
                                .keys()
                                .filter(|id| Some(**id) != self.engine.selected())
                                .copied(),
                        ),
                        Command::Clear | Command::Replace(_) => {
                            removed.extend(self.attributes.keys().copied())
                        }
                        _ => removed.extend_from_slice(&ids[..drops]),
                    }
                }
                let revision = self
                    .engine
                    .apply(expected, command)
                    .map_err(|e| self.sources.rejection(e))?;
                for id in removed {
                    self.attributes.remove(&id);
                }
                for (id, attrs) in std::mem::take(&mut self.sources.pending_attributes) {
                    if self.engine.contains(id) {
                        self.attributes.insert(id, attrs);
                    }
                }
                Ok(revision)
            })
        };
        if result.is_err() {
            self.sources.rollback(checkpoint);
        }
        result
    }

    fn theme(&self) -> &ResolvedTheme {
        self.theme
            .as_ref()
            .map_or_else(|| theme::default_theme(), |(theme, _)| theme)
    }

    fn size(&self, id: u32) -> Option<f64> {
        self.attributes.get(&id).and_then(|a| a.size)
    }

    fn category(&self, id: u32) -> Option<&str> {
        self.attributes.get(&id)?.category.as_deref()
    }

    // Size is an optional channel on the live chart. Leave the engine's
    // retained XY pairs and domains intact, including rows awaiting a size.
    fn scene(&self) -> Scene {
        let mut scene = self.engine.snapshot();
        if self.points.size.is_some() {
            scene.marks.retain(|m| self.size(m.0).is_some());
            scene.omissions.clear();
            for row in &scene.rows {
                let mut fields = Vec::new();
                if row.x.is_none() {
                    fields.push("x");
                }
                if row.y.is_none() {
                    fields.push("y");
                }
                if self.size(row.id).is_none() {
                    fields.push("size");
                }
                if !fields.is_empty() {
                    scene.omissions.push((row.id, fields));
                }
            }
        }
        scene
    }

    fn presentation(&self, scene: &Scene) -> chart::Presentation {
        let mut p = chart::presentation(
            scene,
            self.engine.selected(),
            &self.labels,
            self.theme(),
            self.chrome,
            self.points.size.as_ref(),
        );
        p.style_points(&self.points);
        if let Some(scale) = &self.points.size {
            // Count exact data pairs, including signed zero. Pixel rounding
            // and resizing must never change which transactions coincide.
            let bits = |v: f64| if v == 0.0 { 0 } else { v.to_bits() };
            let pair = |row: &semiotic_scatter::SemanticRow| Some((bits(row.x?), bits(row.y?)));
            let mut counts = BTreeMap::new();
            for row in &scene.rows {
                if let (Some(key), Some(_)) = (pair(row), self.size(row.id)) {
                    *counts.entry(key).or_insert(0usize) += 1;
                }
            }
            for row in &scene.rows {
                let size = self.size(row.id);
                let coincident = size.and_then(|_| pair(row)).map(|key| counts[&key] - 1);
                p.readings.insert(
                    row.id,
                    chart::PointReading {
                        size,
                        coincident,
                        radius: size.map(|v| scale.radius(v)),
                    },
                );
            }
            p.size_points(scale);
        }
        p
    }

    fn add_attributes(&self, output: &mut Value, chart: Option<&chart::Presentation>) {
        if self.attributes.is_empty() && self.points.size.is_none() {
            return;
        }
        if let Some(rows) = output["rows"].as_array_mut() {
            for row in rows {
                let id = row["id"].as_u64().expect("native row id") as u32;
                if let Some(reading) = chart.and_then(|p| p.readings.get(&id)) {
                    row["size"] = json!(reading.size);
                    row["radius"] = json!(reading.radius);
                    row["coincident"] = json!(reading.coincident);
                }
                if let Some(category) = self.category(id) {
                    row["category"] = json!(category);
                    if let Some(fill) = self.points.colors.get(category) {
                        row["fill"] = json!(fill);
                        // Cascade paint writes a different SVG attribute than
                        // the color; a host that appends marks needs both.
                        let paint = self.paint.colors.get(category);
                        if let Some(paint) = paint.filter(|paint| *paint != fill) {
                            row["paint"] = json!(paint);
                        }
                    }
                }
            }
        }
    }

    fn projection(&self, scene: &Scene, chart: &chart::Presentation) -> Value {
        let mut out = scene_json(scene);
        self.add_attributes(&mut out, Some(chart));
        out["version"] = json!(2);
        out["sceneRevision"] = json!(scene.source_revision);
        out["capacity"] = json!(self.engine.capacity());
        out["selected"] = json!(self.engine.selected());
        out["sourceMap"] = json!(self
            .engine
            .ids()
            .iter()
            .map(|&id| (id, self.sources.source(id)))
            .collect::<Vec<_>>());
        out["presentation"] = json!(chart);
        if let Some((_, report)) = &self.theme {
            out["presentation"]["theme"] = report.clone();
        }
        if let Some(receipt) = &self.intent {
            out["intent"] = receipt.clone();
        }
        out
    }

    fn snapshot(&self) -> Value {
        let scene = self.scene();
        let chart = self.presentation(&scene);
        self.projection(&scene, &chart)
    }

    pub fn semantic_page(
        &self,
        offset: usize,
        limit: usize,
        evidence: bool,
    ) -> Result<Vec<u8>, Value> {
        let scene = self.scene();
        let chart = self.presentation(&scene);
        let svg = if evidence {
            Some(String::from_utf8(self.svg(&scene, &chart)?).expect("SVG is UTF8"))
        } else {
            None
        };
        super::semantic::query(
            &scene,
            Some(&chart),
            |id| self.sources.source(id),
            |id| self.category(id),
            offset,
            limit,
            svg.as_deref(),
        )
    }

    pub fn scene_json(&self) -> Result<Vec<u8>, Value> {
        let mut output = Vec::new();
        append_json(&mut output, &self.snapshot())?;
        Ok(output)
    }

    /// Repeated reads at the same base revision are safe. A different base
    /// or a non-append edit requests full resynchronization via JSON null.
    fn patch(&self, base_revision: u32) -> Value {
        // A new or evicted point can change a retained row's coincidence count.
        if self.points.size.is_some() {
            return Value::Null;
        }
        let Some(change) = self.engine.patch_since(base_revision) else {
            return Value::Null;
        };
        let suffix = self.engine.suffix_scene(change.appended);
        let mut patch = json!({
            "baseRevision": base_revision,
            "revision": self.engine.revision(),
            "dropRows": change.drop_rows,
            "dropMarks": change.drop_marks,
            "dropOmissions": change.drop_rows - change.drop_marks,
            "rows": super::table_json(&suffix.rows),
            "marks": suffix.marks,
            "omissions": suffix.omissions,
            "selected": self.engine.selected(),
            "sourceMap": suffix.rows.iter().map(|row| (row.id, self.sources.source(row.id))).collect::<Vec<_>>()
        });
        self.add_attributes(&mut patch, None);
        if change.geometry_changed {
            let empty = self.engine.suffix_scene(0);
            let chart = self.presentation(&empty);
            patch["geometry"] = chart.geometry(&empty);
        }
        patch
    }

    pub fn delta(&self, base_revision: u32) -> Result<Vec<u8>, Value> {
        let mut bytes = Vec::new();
        append_json(&mut bytes, &self.patch(base_revision))?;
        Ok(bytes)
    }

    /// SVG hosts can update native axis and legend chrome without requesting
    /// the retained point array or rebuilding the Rust accessibility table.
    pub fn chrome(&self) -> Result<Vec<u8>, Value> {
        let empty = self.engine.suffix_scene(0);
        let mut chart = self.presentation(&empty);
        let drawn = if self.points.size.is_some() {
            self.scene().marks.len()
        } else {
            self.engine.drawn()
        };
        chart.set_evidence(self.engine.ids().len(), drawn);
        let svg = String::from_utf8(self.svg(&empty, &chart)?).expect("SVG writer emits UTF-8");
        let mut bytes = Vec::new();
        append_json(&mut bytes, &json!({ "svg": svg }))?;
        Ok(bytes)
    }

    fn svg(&self, scene: &Scene, chart: &chart::Presentation) -> Result<Vec<u8>, Value> {
        let mut output = Vec::new();
        let theme = self.theme();
        let series = self
            .paint
            .fill
            .clone()
            .unwrap_or_else(|| theme.series().attr(theme.paint));
        chart::write_svg(
            &mut BoundedOutput(&mut output),
            scene,
            chart,
            theme,
            &series,
            |id| self.sources.label(id),
            |id| {
                self.category(id)
                    .and_then(|c| self.paint.colors.get(c))
                    .map(String::as_str)
            },
        )
        .map_err(|_| output_limit())?;
        Ok(output)
    }

    /// Build both views from a single prepared scene and one presentation.
    pub fn frame(&self) -> Result<Vec<u8>, Value> {
        #[derive(Serialize)]
        struct Frame {
            scene: Value,
            svg: String,
        }

        let scene = self.scene();
        let chart = self.presentation(&scene);
        let svg = String::from_utf8(self.svg(&scene, &chart)?).expect("SVG writer emits UTF-8");
        let frame = Frame {
            scene: self.projection(&scene, &chart),
            svg,
        };
        let mut output = Vec::new();
        append_json(&mut output, &frame)?;
        Ok(output)
    }
}

pub(super) fn render(input: &[u8], mode: super::RenderMode) -> Result<Vec<u8>, Value> {
    let (mut session, commands) = Session::start(input, u32::MAX)?;
    let tracing = matches!(
        mode,
        super::RenderMode::Trace | super::RenderMode::DeltaTrace
    );
    let mut out = Vec::new();
    if tracing {
        out.extend_from_slice(br#"{"version":2,"initial":"#);
        append_json(&mut out, &session.snapshot())?;
        out.extend_from_slice(br#","steps":["#);
    }
    let mut row_count = 0;
    for (index, raw) in commands.into_iter().enumerate() {
        let base_revision = session.revision();
        let result = session.apply(raw, &mut row_count);
        if row_count > MAX_ROWS {
            return Err(json!({"error":"tooManyRows"}));
        }
        if tracing {
            let delta = if mode == super::RenderMode::DeltaTrace && result.is_ok() {
                session.patch(base_revision)
            } else {
                Value::Null
            };
            let receipt = match result {
                Ok(revision) => json!({"revision":revision}),
                Err(error) => error,
            };
            if index > 0 {
                out.push(b',');
            }
            let mut step = json!({"result":receipt,"snapshot":session.snapshot()});
            if mode == super::RenderMode::DeltaTrace {
                step["delta"] = delta;
            }
            append_json(&mut out, &step)?;
        } else {
            result?;
        }
    }
    if tracing {
        out.extend_from_slice(b"]}");
    } else if let super::RenderMode::Semantics { offset, limit } = mode {
        return session.semantic_page(offset, limit, false);
    } else if mode == super::RenderMode::Evidence {
        return session.semantic_page(0, 100, true);
    } else if mode == super::RenderMode::Svg {
        let scene = session.scene();
        let chart = session.presentation(&scene);
        return session.svg(&scene, &chart);
    } else {
        append_json(&mut out, &session.snapshot())?;
    }
    if out.len() > MAX_OUTPUT_BYTES {
        return Err(output_limit());
    }
    Ok(out)
}
