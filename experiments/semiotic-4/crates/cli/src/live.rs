//! Version 2 transports bounded command sequences through a single engine owner.
use super::{chart, coordinate, object, scene_json, PlotInput, RowInput, MAX_ROWS};
use semiotic_scatter::engine::{Command, Engine, Rejection};
use semiotic_scatter::Row;
use serde::{Deserialize, Deserializer};
use serde_json::{json, value::RawValue, Value};
use std::collections::BTreeMap;

const MAX_COMMANDS: usize = 4096;
const MAX_SOURCE_IDS: usize = 50_000;
const MAX_OUTPUT_BYTES: usize = 16 * 1024 * 1024;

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
}

struct Sources {
    kind: IdType,
    names: Vec<String>,
    handles: BTreeMap<String, u32>,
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
            return Err(json!({"error":"identityLimit"}));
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

    fn row(&mut self, row: RowInput<'_, &RawValue>) -> Result<Row, Value> {
        Ok(Row {
            id: self.handle(row.id)?,
            x: coordinate(row.x),
            y: coordinate(row.y),
        })
    }
}

fn xml_char(c: char) -> bool {
    matches!(c, '\t' | '\n' | '\r' | ' '..='\u{d7ff}' | '\u{e000}'..='\u{fffd}' | '\u{10000}'..='\u{10ffff}')
}

// Preserve explicit JSON null for the select command while distinguishing absent fields.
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
        if arity != usize::from(self.op != "clear") {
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
            "setCapacity" => Command::SetCapacity(parse(self.capacity.ok_or_else(invalid)?)?),
            "resizeViewport" => Command::ResizeViewport(
                parse_object::<PlotInput>(self.plot.ok_or_else(invalid)?)?.plot(),
            ),
            _ => return Err(invalid()),
        })
    }
}

fn snapshot(engine: &Engine, sources: &Sources, labels: &chart::Labels) -> Value {
    let scene = engine.snapshot();
    let mut out = scene_json(&scene);
    out["version"] = json!(2);
    out["sceneRevision"] = json!(scene.source_revision);
    out["capacity"] = json!(engine.capacity());
    out["selected"] = json!(engine.selected());
    out["sourceMap"] = json!(engine
        .ids()
        .iter()
        .map(|&id| (id, sources.source(id)))
        .collect::<Vec<_>>());
    out["presentation"] = json!(chart::presentation(&scene, engine.selected(), labels));
    out
}

fn append_json(out: &mut Vec<u8>, value: &Value) -> Result<(), Value> {
    serde_json::to_writer(&mut *out, value).map_err(|_| invalid())?;
    if out.len() > MAX_OUTPUT_BYTES {
        return Err(json!({"error":"outputTooLarge"}));
    }
    Ok(())
}

pub fn render(input: &[u8], mode: &str) -> Result<Vec<u8>, Value> {
    let req: Request = serde_json::from_slice(input).map_err(|_| invalid())?;
    if req.commands.len() > MAX_COMMANDS {
        return Err(json!({"error":"tooManyCommands"}));
    }
    let mut sources = Sources {
        kind: req.id_type,
        names: Vec::new(),
        handles: BTreeMap::new(),
    };
    let mut engine =
        Engine::new(req.capacity, req.plot.plot()).map_err(|e| sources.rejection(e))?;
    chart::validate_labels(&req.labels)
        .map_err(|field| json!({"error":"invalidLabel","field":field}))?;
    let tracing = mode == "trace";
    let mut out = Vec::new();
    if tracing {
        out.extend_from_slice(br#"{"version":2,"initial":"#);
        append_json(&mut out, &snapshot(&engine, &sources, &req.labels))?;
        out.extend_from_slice(br#","steps":["#);
    }
    let mut row_count = 0;
    for (index, raw) in req.commands.into_iter().enumerate() {
        let checkpoint = sources.names.len();
        let result = parse_object::<Envelope>(raw).and_then(|fields| {
            let revision = fields.expected_revision;
            let command = fields.command(&mut sources, &mut row_count)?;
            engine
                .apply(revision, command)
                .map_err(|e| sources.rejection(e))
        });
        if row_count > MAX_ROWS {
            return Err(json!({"error":"tooManyRows"}));
        }
        let receipt = match result {
            Ok(revision) => json!({"revision":revision}),
            Err(error) => {
                sources.rollback(checkpoint);
                if !tracing {
                    return Err(error);
                }
                error
            }
        };
        if tracing {
            if index > 0 {
                out.push(b',');
            }
            let state = snapshot(&engine, &sources, &req.labels);
            append_json(&mut out, &json!({"result":receipt,"snapshot":state}))?;
        }
    }
    if tracing {
        out.extend_from_slice(b"]}");
    } else if mode == "svg" {
        let scene = engine.snapshot();
        let presentation = chart::presentation(&scene, engine.selected(), &req.labels);
        out = chart::svg(&scene, &presentation, |id| sources.label(id)).into_bytes();
    } else {
        append_json(&mut out, &snapshot(&engine, &sources, &req.labels))?;
    }
    if out.len() > MAX_OUTPUT_BYTES {
        return Err(json!({"error":"outputTooLarge"}));
    }
    Ok(out)
}
