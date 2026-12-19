//! Score candidates measured by a chart that owns its layout or coordinate
//! system. Keep units/evidence shared across the comparison and preserve IDs.
use super::{identifier, Goal, Goals, Metrics};
use crate::goals::rank;
use crate::{present, Refusal, MAX_INPUT_BYTES};
use semiotic_chart_core::object::{objects, Object};
use serde::de::{Error, MapAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{json, Value};
use std::collections::{BTreeMap, BTreeSet};
use std::fmt;
use std::marker::PhantomData;

fn unique_map<'de, D: Deserializer<'de>, T: Deserialize<'de>>(
    d: D,
) -> Result<BTreeMap<Goal, T>, D::Error> {
    struct Unique<T>(PhantomData<T>);
    impl<'de, T: Deserialize<'de>> Visitor<'de> for Unique<T> {
        type Value = BTreeMap<Goal, T>;
        fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
            f.write_str("a map of unique reading goals")
        }
        fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
            let mut out = BTreeMap::new();
            while let Some((k, v)) = map.next_entry()? {
                if out.insert(k, v).is_some() {
                    return Err(A::Error::custom("duplicate goal in measures or metrics"));
                }
            }
            Ok(out)
        }
    }
    d.deserialize_map(Unique(PhantomData))
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct Input {
    kind: String,
    evidence_id: String,
    authored: String,
    #[serde(deserialize_with = "unique_map")]
    measures: BTreeMap<Goal, String>,
    #[serde(default)]
    goals: Goals,
    #[serde(deserialize_with = "objects")]
    candidates: Vec<Candidate>,
}
#[derive(Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
struct Candidate {
    id: String,
    name: String,
    #[serde(deserialize_with = "unique_map")]
    metrics: Metrics,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    order: Option<Vec<String>>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    scene: Option<Value>,
}
#[derive(PartialEq)]
struct Identity<'a> {
    order: Option<BTreeSet<&'a str>>,
    marks: Option<[BTreeMap<String, Value>; 2]>,
}
fn signatures(
    scene: &Value,
    field: &str,
    columns: &[&str],
) -> Result<BTreeMap<String, Value>, String> {
    let items = scene
        .get(field)
        .and_then(Value::as_array)
        .ok_or("each scene needs nodes and edges arrays")?;
    let mut set = BTreeMap::new();
    for item in items {
        let id = item
            .get("id")
            .and_then(Value::as_str)
            .filter(|s| identifier(s))
            .ok_or("each scene mark needs a valid id")?;
        let mut record = serde_json::Map::new();
        for &col in columns {
            if let Some(v) = item.get(col) {
                record.insert(col.into(), v.clone());
            }
        }
        if set.insert(id.to_owned(), Value::Object(record)).is_some() {
            return Err("duplicate mark id in supplied scene".into());
        }
    }
    Ok(set)
}
fn identity(c: &Candidate) -> Result<Identity<'_>, String> {
    let order = if let Some(order) = &c.order {
        let s = order.iter().map(String::as_str).collect::<BTreeSet<_>>();
        if s.len() != order.len() || !s.iter().all(|id| identifier(id)) {
            return Err("supplied order needs unique IDs".into());
        }
        Some(s)
    } else {
        None
    };
    let marks = if let Some(s) = &c.scene {
        let nodes = signatures(
            s,
            "nodes",
            &[
                "label",
                "value",
                "parent",
                "group",
                "nodeValue",
                "incoming",
                "outgoing",
            ],
        )?;
        let edges = signatures(
            s,
            "edges",
            &[
                "source",
                "target",
                "value",
                "direction",
                "contributors",
                "records",
            ],
        )?;
        if order
            .as_ref()
            .is_some_and(|ids| ids.iter().copied().ne(nodes.keys().map(String::as_str)))
        {
            return Err("supplied order must cover the scene nodes".into());
        }
        for mark in edges.values() {
            for name in ["source", "target"] {
                if !mark[name].as_str().is_some_and(|id| nodes.contains_key(id)) {
                    return Err("supplied edge needs existing endpoints".into());
                }
            }
        }
        Some([nodes, edges])
    } else {
        None
    };
    Ok(Identity { order, marks })
}
pub fn compare_supplied_json(bytes: &[u8]) -> Result<Value, String> {
    compare_supplied(bytes).map_err(String::from)
}

pub(crate) fn compare_supplied(bytes: &[u8]) -> Result<Value, Refusal> {
    if bytes.len() > MAX_INPUT_BYTES {
        return Err("input exceeds 512 KiB".into());
    }
    let Object(input): Object<Input> = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    if !identifier(&input.kind) || !identifier(&input.evidence_id) {
        return Err("supply a chart kind and a shared evidenceId".into());
    }
    const FIRST: &str = "the first of 1..128 candidates must match authored";
    if input.candidates.len() > 128
        || input
            .candidates
            .first()
            .is_some_and(|c| c.id != input.authored)
    {
        return Err(FIRST.into());
    }
    if input.measures.is_empty()
        || input
            .measures
            .values()
            .any(|s| s.trim().is_empty() || s.len() > 512 || s.chars().any(char::is_control))
    {
        return Err("define the shared units and meaning of each measure".into());
    }
    let Some(first) = input.candidates.first() else {
        if !identifier(&input.authored) {
            return Err("expected authored candidate ID".into());
        }
        input
            .goals
            .weights_for(input.measures.keys().copied(), &[])?;
        return Err(Refusal::Empty(FIRST));
    };
    let baseline = identity(first)?;
    let mut seen = BTreeSet::new();
    for (index, c) in input.candidates.iter().enumerate() {
        if !identifier(&c.id) || !identifier(&c.name) || !seen.insert(&c.id) {
            return Err("invalid or duplicate candidate name or id".into());
        }
        if c.metrics.keys().ne(input.measures.keys())
            || c.metrics.values().any(|&v| v > crate::MAX_SAFE_INTEGER)
        {
            return Err(
                "candidates must use exactly the declared measures with nonnegative safe integers"
                    .into(),
            );
        }
        if index != 0 && identity(c)? != baseline {
            return Err(
                "candidate changes the supplied node, link, value, or provenance evidence".into(),
            );
        }
    }
    let metrics = input
        .candidates
        .iter()
        .map(|c| c.metrics.clone())
        .collect::<Vec<_>>();
    let equal = input.measures.keys().map(|&g| (g, 100)).collect::<Vec<_>>();
    let ranking = rank(&input.goals, &metrics, &equal)?;
    Ok(
        json!({"kind":input.kind,"authored":input.authored,"evidenceId":input.evidence_id,"scope":"supplied-measurements","candidates":input.candidates,"ranking":ranking,"measures":input.measures}),
    )
}
