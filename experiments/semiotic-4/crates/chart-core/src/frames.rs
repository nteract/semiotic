//! Semantic frames describe the data relationships witnessed by individual layers.
pub mod branch_placement;
pub mod flow_ports;

use crate::object::{objects, Object};
use serde::{Deserialize, Deserializer, Serialize};

pub const MAX_INPUT_BYTES: usize = 512 * 1024;
pub const VOCABULARY_JSON: &str = include_str!("../../../contracts/frame-vocabulary.json");

#[derive(Debug)]
pub struct Frame {
    pub id: &'static str,
    pub requires: &'static [&'static str],
}

impl Frame {
    fn matches(&self, layer: &Layer) -> bool {
        self.requires
            .iter()
            .all(|required| layer.facts.iter().any(|fact| fact == required))
    }
}

#[derive(Debug)]
pub struct Vocabulary {
    pub version: u32,
    pub facts: &'static [&'static str],
    pub frames: &'static [Frame],
}

pub fn vocabulary() -> &'static Vocabulary {
    static VOCABULARY: Vocabulary = include!(concat!(env!("OUT_DIR"), "/frame-vocabulary.rs"));
    &VOCABULARY
}

#[derive(Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Layer {
    pub id: String,
    pub facts: Vec<String>,
}

impl Layer {
    pub fn new(id: &str, facts: &[&str]) -> Self {
        Self {
            id: id.into(),
            facts: facts.iter().map(|s| (*s).into()).collect(),
        }
    }
}

#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Origin {
    Declared,
    Static,
    Network,
    Physics,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct FrameMatch {
    pub frame: String,
    pub layers: Vec<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Report {
    pub version: u32,
    pub origin: Origin,
    pub layers: Vec<Layer>,
    pub matches: Vec<FrameMatch>,
    #[serde(rename = "sharedLayers", skip_serializing_if = "Option::is_none")]
    shared: Option<Vec<String>>,
}

/// Classify concrete layer evidence. An empty view, or a layer with no known
/// facts, is a valid description. Frame names follow the registry order.
pub fn describe_layers(origin: Origin, layers: Vec<Layer>) -> Result<Report, String> {
    let vocab = vocabulary();
    if layers.len() > 128 {
        return Err("a view can describe up to 128 layers".into());
    }
    for (index, layer) in layers.iter().enumerate() {
        if layer.id.trim().is_empty()
            || layer.id.len() > 128
            || layer.id.chars().any(char::is_control)
        {
            return Err("layer ID must be nonblank text of up to 128 UTF-8 bytes".into());
        }
        if layers[..index].iter().any(|other| other.id == layer.id) {
            return Err(format!("duplicate layer ID: {}", layer.id));
        }
        for (fact_index, fact) in layer.facts.iter().enumerate() {
            if !vocab.facts.contains(&fact.as_str()) {
                return Err(format!("unknown fact in layer {}: {fact}", layer.id));
            }
            if layer.facts[..fact_index].contains(fact) {
                return Err(format!("duplicate fact in layer {}: {fact}", layer.id));
            }
        }
    }
    let mut matches = Vec::new();
    for frame in vocab.frames {
        let witnesses: Vec<_> = layers
            .iter()
            .filter(|layer| frame.matches(layer))
            .map(|layer| layer.id.clone())
            .collect();
        if !witnesses.is_empty() {
            matches.push(FrameMatch {
                frame: frame.id.to_owned(),
                layers: witnesses,
            });
        }
    }
    Ok(Report {
        version: vocab.version,
        origin,
        layers,
        matches,
        shared: None,
    })
}

impl Report {
    /// Select the named layers on which all requested frames apply together.
    /// Input order is preserved. With no requested frames every layer qualifies.
    pub fn shared_layers(&self, frame_ids: &[&str]) -> Result<Vec<&str>, String> {
        let mut selected = Vec::with_capacity(frame_ids.len().min(vocabulary().frames.len()));
        for id in frame_ids {
            let frame = vocabulary()
                .frames
                .iter()
                .find(|f| f.id == *id)
                .ok_or_else(|| format!("unknown frame: {id}"))?;
            if selected.iter().any(|other: &&Frame| other.id == *id) {
                return Err(format!("duplicate frame: {id}"));
            }
            selected.push(frame);
        }
        Ok(self
            .layers
            .iter()
            .filter(|layer| selected.iter().all(|frame| frame.matches(layer)))
            .map(|layer| layer.id.as_str())
            .collect())
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Declaration {
    version: u32,
    #[serde(deserialize_with = "objects")]
    layers: Vec<Layer>,
    #[serde(default, deserialize_with = "selected_frames")]
    together: Option<Vec<String>>,
}

fn selected_frames<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Vec<String>>, D::Error> {
    Vec::<String>::deserialize(d).map(Some)
}

pub fn describe_json(input: &[u8]) -> Result<Report, String> {
    if input.len() > MAX_INPUT_BYTES {
        return Err("frame declaration exceeds 512 KiB".into());
    }
    let Object(request): Object<Declaration> =
        serde_json::from_slice(input).map_err(|e| e.to_string())?;
    if request.version != vocabulary().version {
        return Err("unsupported frame declaration version".into());
    }
    let mut report = describe_layers(Origin::Declared, request.layers)?;
    if let Some(ids) = request.together {
        let ids: Vec<_> = ids.iter().map(String::as_str).collect();
        report.shared = Some(
            report
                .shared_layers(&ids)?
                .into_iter()
                .map(str::to_owned)
                .collect(),
        );
    }
    Ok(report)
}
