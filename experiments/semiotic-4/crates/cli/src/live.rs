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
/// Handles one owner can assign to string IDs. A handle is never reused.
const MAX_SOURCE_HANDLES: u64 = 4_294_967_296;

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
    symbol: Option<Symbol>,
}

/// Unit coordinates in the point's existing radius box. Keep the contour
/// numeric through admission, painting and picking, including for custom ink.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
enum NamedSymbol {
    Circle,
    Square,
    Triangle,
    Diamond,
    Star,
    Cross,
    Wye,
    Chevron,
}
#[derive(Deserialize)]
#[serde(untagged, deny_unknown_fields)]
enum Symbol {
    Named(NamedSymbol),
    Custom { custom: Vec<[f64; 2]> },
}

impl Symbol {
    fn vertices(self) -> Result<Vec<[f64; 2]>, Value> {
        Ok(match self {
            Self::Named(NamedSymbol::Circle) => vec![],
            Self::Named(NamedSymbol::Square) => vec![[-1., -1.], [1., -1.], [1., 1.], [-1., 1.]],
            Self::Named(NamedSymbol::Triangle) => {
                vec![[0., -1.], [0.8660254, 0.5], [-0.8660254, 0.5]]
            }
            Self::Named(NamedSymbol::Diamond) => {
                vec![[0., -1.], [0.5773503, 0.], [0., 1.], [-0.5773503, 0.]]
            }
            Self::Named(NamedSymbol::Star) => vec![
                [0., -1.],
                [0.224514, -0.309017],
                [0.951057, -0.309017],
                [0.363271, 0.118034],
                [0.587785, 0.809017],
                [0., 0.381966],
                [-0.587785, 0.809017],
                [-0.363271, 0.118034],
                [-0.951057, -0.309017],
                [-0.224514, -0.309017],
            ],
            Self::Named(NamedSymbol::Cross) => {
                let t = 1. / 3.;
                vec![
                    [-t, -1.],
                    [t, -1.],
                    [t, -t],
                    [1., -t],
                    [1., t],
                    [t, t],
                    [t, 1.],
                    [-t, 1.],
                    [-t, t],
                    [-1., t],
                    [-1., -t],
                    [-t, -t],
                ]
            }
            Self::Named(NamedSymbol::Wye) => vec![
                [-0.3, -1.],
                [0.3, -1.],
                [0.3, -0.173205],
                [1., 0.23094],
                [0.7, 0.750555],
                [0., 0.34641],
                [-0.7, 0.750555],
                [-1., 0.23094],
                [-0.3, -0.173205],
            ],
            Self::Named(NamedSymbol::Chevron) => {
                vec![[0., -1.], [0.92, 0.78], [0., 0.28], [-0.92, 0.78]]
            }
            Self::Custom { custom: vertices } => {
                if !valid_contour(&vertices) {
                    return Err(invalid());
                }
                vertices
            }
        })
    }
}

fn valid_contour(v: &[[f64; 2]]) -> bool {
    fn side([x, y]: [f64; 2], [u, w]: [f64; 2], [a, b]: [f64; 2]) -> f64 {
        (u - x) * (b - y) - (w - y) * (a - x)
    }
    let n = v.len();
    if !(3..=32).contains(&n) || v.iter().flatten().any(|p| p.abs() > 1.) {
        return false;
    }
    // Require a simple perimeter so nonzero fill and crossing parity agree.
    for i in 0..n {
        let (a, b) = (v[i], v[(i + 1) % n]);
        if side(a, b, v[(i + 2) % n]).abs() < 1e-10 {
            return false;
        }
        for j in i + 2..n {
            if i == 0 && j == n - 1 {
                continue;
            }
            let (c, d) = (v[j], v[(j + 1) % n]);
            if side(a, b, c) * side(a, b, d) <= 0.
                && side(c, d, a) * side(c, d, b) <= 0.
                && (0..2)
                    .all(|k| a[k].max(b[k]) >= c[k].min(d[k]) && c[k].max(d[k]) >= a[k].min(b[k]))
            {
                return false;
            }
        }
    }
    true
}

fn contains_symbol(v: &[[f64; 2]], x: f64, y: f64, radius: f64, halo: f64) -> bool {
    let mut inside = false;
    let [mut ax, mut ay] = v[v.len() - 1].map(|p| p * radius);
    for &[u, w] in v {
        let (bx, by) = (u * radius, w * radius);
        let (dx, dy) = (bx - ax, by - ay);
        let t = (((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)).clamp(0., 1.);
        if (x - ax - t * dx).hypot(y - ay - t * dy) <= halo + 1e-9 {
            return true;
        }
        if (ay > y) != (by > y) && x < ax + (y - ay) * dx / dy {
            inside = !inside;
        }
        (ax, ay) = (bx, by);
    }
    inside
}

struct Attributes {
    vertices: Vec<[f64; 2]>,
    category: Option<String>,
    size: Option<f64>,
}

struct Sources {
    kind: IdType,
    /// The name of each record in the window, by handle. A name is held only
    /// while its record is, so the dictionary is bounded by the window.
    names: BTreeMap<u32, String>,
    handles: BTreeMap<String, u32>,
    /// The handle the next new name takes.
    next: u64,
    /// Handles the command in progress assigned, in order.
    fresh: Vec<u32>,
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
        if self.next == MAX_SOURCE_HANDLES {
            // Finish checking every row's shape before reporting the limit.
            // The placeholder never reaches the engine.
            self.identity_limit_reached = true;
            return Ok(0);
        }
        let id = self.next as u32;
        self.next += 1;
        self.fresh.push(id);
        self.names.insert(id, name.clone());
        self.handles.insert(name, id);
        Ok(id)
    }

    fn forget(&mut self, id: u32) {
        if let Some(name) = self.names.remove(&id) {
            self.handles.remove(&name);
        }
    }

    /// A refused command reserves no name and no handle.
    fn rollback(&mut self) {
        if let Some(first) = self.fresh.first() {
            self.next = u64::from(*first);
        }
        for id in std::mem::take(&mut self.fresh) {
            self.forget(id);
        }
    }

    fn source(&self, id: u32) -> Value {
        match self.kind {
            IdType::U32 => json!(id),
            IdType::String => json!(self.names[&id]),
        }
    }

    fn label(&self, id: u32) -> String {
        match self.kind {
            IdType::U32 => id.to_string(),
            IdType::String => self.names[&id].clone(),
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
        let vertices = row
            .symbol
            .map(Symbol::vertices)
            .transpose()?
            .unwrap_or_default();
        if row.category.is_some() || size.is_some() || !vertices.is_empty() {
            self.pending_attributes.insert(
                id,
                Attributes {
                    vertices,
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
    hit_index: Option<(u32, semiotic_chart_core::interaction::SpatialIndex, f64)>,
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
    symbol_count: usize,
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
            names: BTreeMap::new(),
            handles: BTreeMap::new(),
            next: 0,
            fresh: Vec::new(),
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
                symbol_count: 0,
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
        if self
            .hit_index
            .as_ref()
            .is_none_or(|(r, _, _)| *r != revision)
        {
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
                let r = radius + halo;
                (
                    id,
                    if self.vertices(id).is_some() {
                        HitShape::Rect {
                            x: x - r,
                            y: y - r,
                            width: 2. * r,
                            height: 2. * r,
                        }
                    } else {
                        HitShape::Point { x, y, radius: r }
                    },
                )
            });
            self.hit_index = Some((revision, SpatialIndex::new(hits), ring.size / 2.));
        }
        let (_, index, selection_halo) = self.hit_index.as_ref()?;
        if self.symbol_count == 0 {
            return Some(index.hit(x, y));
        }
        Some(index.hit_where(x, y, |id, shape| {
            let HitShape::Rect {
                x: left,
                y: top,
                width,
                ..
            } = shape
            else {
                return true;
            };
            let r = width / 2.;
            let halo = if self.engine.selected() == Some(id) {
                *selection_halo
            } else {
                0.
            };
            contains_symbol(
                self.vertices(id).unwrap(),
                x - left - r,
                y - top - r,
                r - halo,
                halo,
            )
        }))
    }

    pub fn dispatch(&mut self, input: &[u8]) -> Result<u32, Value> {
        if input.len() > super::MAX_INPUT_BYTES {
            return Err(json!({"error":"inputTooLarge"}));
        }
        let raw = serde_json::from_slice(input).map_err(|_| invalid())?;
        self.apply(raw, &mut 0)
    }

    fn apply(&mut self, raw: &RawValue, row_count: &mut usize) -> Result<u32, Value> {
        let envelope = parse_object::<Envelope>(raw)?;
        let expected = envelope.expected_revision;
        self.sources.fresh.clear();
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
                // The records this command can take out of the window. One
                // that stays is told apart below, once the engine has moved.
                let named = matches!(self.sources.kind, IdType::String);
                let mut removed = Vec::new();
                if named || !self.attributes.is_empty() {
                    match &command {
                        Command::Remove(id) => removed.push(*id),
                        Command::Update(row) => removed.push(row.id),
                        Command::RetainSelected => removed.extend(
                            ids.iter()
                                .filter(|id| Some(**id) != self.engine.selected())
                                .copied(),
                        ),
                        Command::Clear | Command::Replace(_) => removed.extend_from_slice(ids),
                        _ => removed.extend_from_slice(&ids[..drops]),
                    }
                }
                let revision = self
                    .engine
                    .apply(expected, command)
                    .map_err(|e| self.sources.rejection(e))?;
                for id in &removed {
                    if let Some(old) = self.attributes.remove(id) {
                        self.symbol_count -= usize::from(!old.vertices.is_empty());
                    }
                }
                for (id, attrs) in std::mem::take(&mut self.sources.pending_attributes) {
                    if self.engine.contains(id) {
                        self.symbol_count += usize::from(!attrs.vertices.is_empty());
                        self.attributes.insert(id, attrs);
                    }
                }
                // Forget the name of a record that left, and of one this
                // command introduced and evicted at once.
                removed.append(&mut self.sources.fresh);
                for id in removed {
                    if !self.engine.contains(id) {
                        self.sources.forget(id);
                    }
                }
                Ok(revision)
            })
        };
        if result.is_err() {
            self.sources.rollback();
        }
        result
    }

    fn theme(&self) -> &ResolvedTheme {
        self.theme
            .as_ref()
            .map_or_else(|| theme::default_theme(), |(theme, _)| theme)
    }

    fn vertices(&self, id: u32) -> Option<&[[f64; 2]]> {
        self.attributes
            .get(&id)
            .map(|a| a.vertices.as_slice())
            .filter(|v| !v.is_empty())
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
        if self.symbol_count > 0 {
            for &(id, _, _) in &scene.marks {
                if let Some(v) = self.vertices(id) {
                    p.symbols.insert(id, v.to_vec());
                }
            }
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
                if let Some(v) = self.vertices(id) {
                    row["vertices"] = json!(v);
                }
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
        // The compact DOM patcher creates circles only.
        if self.points.size.is_some() || self.symbol_count > 0 {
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

#[cfg(test)]
mod tests {
    use super::*;

    fn open(capacity: u32) -> Session {
        let request = json!({"version":2,"capacity":capacity,"idType":"string",
            "plot":{"width":20,"height":30},"commands":[]});
        Session::open(&serde_json::to_vec(&request).unwrap()).unwrap()
    }
    fn send(session: &mut Session, mut command: Value) -> Result<u32, Value> {
        command["expectedRevision"] = json!(session.revision());
        session.dispatch(&serde_json::to_vec(&command).unwrap())
    }
    fn append(session: &mut Session, id: &str) -> Result<u32, Value> {
        send(session, json!({"op":"append","row":{"id":id,"x":1,"y":2}}))
    }
    fn batch(session: &mut Session, ids: &[&str]) -> Result<u32, Value> {
        let rows: Vec<_> = ids.iter().map(|id| json!({"id":id,"x":1,"y":2})).collect();
        send(session, json!({"op":"appendBatch","rows":rows}))
    }
    fn names(session: &Session) -> Value {
        let scene: Value = serde_json::from_slice(&session.scene_json().unwrap()).unwrap();
        scene["sourceMap"].clone()
    }
    /// The dictionary names the records in the window and nothing else.
    fn held(session: &Session) -> Vec<(u32, String)> {
        let sources = &session.sources;
        assert_eq!(sources.names.len(), sources.handles.len());
        assert_eq!(sources.names.len(), session.engine.ids().len());
        for (id, name) in &sources.names {
            assert!(session.engine.contains(*id));
            assert_eq!(sources.handles[name], *id);
        }
        sources
            .names
            .iter()
            .map(|(id, name)| (*id, name.clone()))
            .collect()
    }

    #[test]
    fn a_name_is_held_only_while_its_record_is_in_the_window() {
        let mut s = open(2);
        batch(&mut s, &["a", "b"]).unwrap();
        assert_eq!(names(&s), json!([[0, "a"], [1, "b"]]));
        // Eviction forgets the oldest name. Its handle is not given out again.
        append(&mut s, "c").unwrap();
        assert_eq!(held(&s), [(1, "b".into()), (2, "c".into())]);
        // A name that returns is a new record with the next handle.
        append(&mut s, "a").unwrap();
        assert_eq!(names(&s), json!([[2, "c"], [3, "a"]]));
        send(&mut s, json!({"op":"remove","id":"c"})).unwrap();
        assert_eq!(held(&s), [(3, "a".into())]);
        // A replacement keeps the handle of a name it still carries.
        send(
            &mut s,
            json!({"op":"replace","rows":[{"id":"a","x":1,"y":1},{"id":"d","x":2,"y":2}]}),
        )
        .unwrap();
        assert_eq!(names(&s), json!([[3, "a"], [4, "d"]]));
        send(&mut s, json!({"op":"select","id":"d"})).unwrap();
        send(&mut s, json!({"op":"retainSelected"})).unwrap();
        assert_eq!(held(&s), [(4, "d".into())]);
        send(&mut s, json!({"op":"update","row":{"id":"d","x":5,"y":5}})).unwrap();
        assert_eq!(held(&s), [(4, "d".into())]);
        send(&mut s, json!({"op":"clear"})).unwrap();
        assert_eq!(held(&s), []);
        append(&mut s, "d").unwrap();
        assert_eq!(names(&s), json!([[5, "d"]]));
        send(&mut s, json!({"op":"setCapacity","capacity":1})).unwrap();
        assert_eq!(held(&s), [(5, "d".into())]);
    }

    #[test]
    fn rows_a_command_introduces_and_evicts_at_once_leave_no_name() {
        let mut s = open(2);
        batch(&mut s, &["a", "b", "c", "d", "e"]).unwrap();
        assert_eq!(held(&s), [(3, "d".into()), (4, "e".into())]);
        assert_eq!(s.sources.next, 5);
    }

    #[test]
    fn a_refused_command_reserves_no_name_and_no_handle() {
        let mut s = open(2);
        append(&mut s, "a").unwrap();
        for refused in [
            json!({"op":"remove","id":"missing"}),
            json!({"op":"appendBatch","rows":[{"id":"b","x":1,"y":1},{"id":"a","x":1,"y":1}]}),
            json!({"op":"appendBatch","rows":[{"id":"b","x":1,"y":1},{"id":7}]}),
            json!({"op":"select","id":"elsewhere"}),
        ] {
            assert!(send(&mut s, refused).is_err());
            assert_eq!(held(&s), [(0, "a".into())]);
            assert_eq!(s.sources.next, 1);
        }
        // A stale command names a new record and is refused for its revision.
        let stale = json!({"op":"append","expectedRevision":0,"row":{"id":"b","x":1,"y":1}});
        assert_eq!(
            s.dispatch(&serde_json::to_vec(&stale).unwrap()),
            Err(json!({"error":"staleRevision"}))
        );
        assert_eq!(s.sources.next, 1);
        append(&mut s, "b").unwrap();
        assert_eq!(names(&s), json!([[0, "a"], [1, "b"]]));
    }

    /// The window bounds the dictionary, so a stream of new names has no end.
    /// Fifty thousand names over the life of an owner was once the ceiling.
    #[test]
    fn a_long_stream_of_new_names_is_bounded_by_the_window() {
        let mut s = open(3);
        for i in 0..60_000 {
            append(&mut s, &format!("reading-{i}")).unwrap();
            assert!(s.sources.names.len() <= 3);
        }
        assert_eq!(
            names(&s),
            json!([
                [59_997, "reading-59997"],
                [59_998, "reading-59998"],
                [59_999, "reading-59999"]
            ])
        );
        held(&s);
    }

    #[test]
    fn the_last_handle_is_assigned_and_the_next_name_is_refused() {
        let mut s = open(2);
        append(&mut s, "kept").unwrap();
        s.sources.next = MAX_SOURCE_HANDLES - 1;
        append(&mut s, "last").unwrap();
        assert_eq!(names(&s), json!([[0, "kept"], [u32::MAX, "last"]]));
        // Shape is checked first, then identity, then revision.
        let malformed = json!({"op":"appendBatch","rows":[{"id":"new","x":1,"y":1},{"id":42}]});
        assert_eq!(send(&mut s, malformed), Err(invalid()));
        let stale = json!({"op":"select","expectedRevision":0,"id":"new"});
        assert_eq!(
            s.dispatch(&serde_json::to_vec(&stale).unwrap()),
            Err(json!({"error":"identityLimit"}))
        );
        assert_eq!(append(&mut s, "new"), Err(json!({"error":"identityLimit"})));
        assert_eq!(s.sources.next, MAX_SOURCE_HANDLES);
        // The names it holds stay usable.
        send(&mut s, json!({"op":"select","id":"last"})).unwrap();
        send(
            &mut s,
            json!({"op":"update","row":{"id":"kept","x":3,"y":3}}),
        )
        .unwrap();
        assert_eq!(held(&s), [(0, "kept".into()), (u32::MAX, "last".into())]);
    }
}
