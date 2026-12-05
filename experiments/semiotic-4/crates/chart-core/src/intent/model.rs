//! The authored intent. It is read from parsed JSON by the small readers in
//! this file rather than by generated deserializers, so a refusal names the
//! member that was wrong and a chart module carries one reader per kind of
//! value.
use super::{vocabulary, Aim, Task};
use serde::de::{Deserialize, Deserializer, Error as _};
use serde_json::{Map, Value};
use std::fmt;

/// Analytical intents in one purpose.
pub const MAX_INTENTS: usize = 8;
/// UTF-8 bytes in a rationale, reason, act, decision context or use.
pub const MAX_TEXT_BYTES: usize = 512;
/// UTF-8 bytes in an intent ID, a chart name or an audience name.
pub const MAX_KEY_BYTES: usize = 128;
/// Entries in `allowedUses` and in `prohibitedUses`.
pub const MAX_USES: usize = 16;
/// Charts named in `familiarity` and in `targets`.
pub const MAX_AUDIENCE_ENTRIES: usize = 64;

/// Why an intent was refused: a stable code, the member, and what was expected.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct IntentError {
    pub code: &'static str,
    pub path: String,
    pub detail: String,
}

impl IntentError {
    pub(super) fn new(
        code: &'static str,
        path: impl Into<String>,
        detail: impl Into<String>,
    ) -> Self {
        Self {
            code,
            path: path.into(),
            detail: detail.into(),
        }
    }
}

impl fmt::Display for IntentError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} at {}: {}", self.code, self.path, self.detail)
    }
}

/// One analytical intent of ADR 0001. The ID is an open vocabulary.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct PurposeIntent {
    pub id: String,
    pub strength: Option<&'static str>,
    pub source: Option<&'static str>,
    pub rationale: Option<String>,
}

impl PurposeIntent {
    /// The task this ID names in the vocabulary. An ID it does not know is
    /// carried and drives nothing.
    pub fn task(&self) -> Option<&'static Task> {
        vocabulary().tasks.iter().find(|task| task.id == self.id)
    }

    pub fn primary(&self) -> bool {
        self.strength == Some("primary")
    }
}

/// What the chart is for. The members are those of the ADR 0001 purpose.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Purpose {
    pub intents: Vec<PurposeIntent>,
    pub communicative_act: Option<String>,
    pub decision_context: Option<String>,
    pub stakes: Option<&'static str>,
    pub allowed_uses: Vec<String>,
    pub prohibited_uses: Vec<String>,
}

/// One stated priority.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Priority {
    pub aim: Aim,
    pub rationale: Option<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Direction {
    Increase,
    Decrease,
}

/// A chart the audience's organisation wants to use more or less.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Target {
    pub direction: Direction,
    pub weight: u8,
    pub reason: Option<String>,
}

/// Who reads the chart. The members are those of the portable audience profile.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Audience {
    pub name: Option<String>,
    /// By chart, in key order. A list and not a map: a chart module that
    /// reads an intent should not carry a map for at most 64 entries.
    pub familiarity: Vec<(String, u8)>,
    pub targets: Vec<(String, Target)>,
    pub exposure_level: Option<u8>,
    pub reception_modality: Option<&'static str>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Intent {
    pub purpose: Option<Purpose>,
    pub priorities: Vec<Priority>,
    pub audience: Option<Audience>,
}

/// Where an aim came from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum From {
    /// The author listed it in `priorities`.
    Stated,
    /// A stated task leans on this reading.
    Task(&'static str),
}

/// An aim in the order the chart should honor it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct StatedAim {
    pub aim: Aim,
    pub from: From,
    pub rationale: Option<String>,
}

impl Intent {
    /// Read an intent from parsed JSON. `path` names the member it sits at.
    pub fn read(value: &Value, path: &str) -> Result<Self, IntentError> {
        let members = fields(value, path, &["purpose", "priorities", "audience"])?;
        Ok(Self {
            purpose: member(members, path, "purpose", purpose)?,
            priorities: member(members, path, "priorities", priorities)?.unwrap_or_default(),
            audience: member(members, path, "audience", audience)?,
        })
    }

    /// The recognised tasks, primary ones first, each group in authored order.
    pub fn tasks(&self) -> Vec<(&'static Task, &PurposeIntent)> {
        let stated = || self.purpose.iter().flat_map(|purpose| &purpose.intents);
        // Two passes in place of a sort: a chart module that reads an intent
        // should not carry a sorting routine for it.
        [true, false]
            .into_iter()
            .flat_map(|primary| stated().filter(move |intent| intent.primary() == primary))
            .filter_map(|intent| Some((intent.task()?, intent)))
            .collect()
    }

    /// The stated priorities, then the readings the stated tasks lean on.
    /// Each aim appears once, at its first place.
    pub fn aims(&self) -> Vec<StatedAim> {
        let mut aims: Vec<StatedAim> = self
            .priorities
            .iter()
            .map(|priority| StatedAim {
                aim: priority.aim,
                from: From::Stated,
                rationale: priority.rationale.clone(),
            })
            .collect();
        for (task, _) in self.tasks() {
            for &reading in task.readings {
                let aim = Aim(reading);
                if aims.iter().all(|stated| stated.aim != aim) {
                    aims.push(StatedAim {
                        aim,
                        from: From::Task(task.id),
                        rationale: None,
                    });
                }
            }
        }
        aims
    }

    /// The communicative act and whether the author stated it. With no stated
    /// act, the first recognised task supplies one.
    pub fn act(&self) -> Option<(&str, bool)> {
        let stated = self.purpose.as_ref()?.communicative_act.as_deref();
        stated
            .map(|act| (act, true))
            .or_else(|| self.tasks().first().map(|(task, _)| (task.act, false)))
    }
}

impl<'de> Deserialize<'de> for Intent {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let value = Value::deserialize(deserializer)?;
        Self::read(&value, "intent").map_err(D::Error::custom)
    }
}

fn join(path: &str, key: &str) -> String {
    if path.is_empty() {
        key.to_owned()
    } else {
        format!("{path}.{key}")
    }
}

fn wrong<T>(path: &str, expected: &str) -> Result<T, IntentError> {
    Err(IntentError::new("invalidField", path, expected))
}

fn fields<'a>(
    value: &'a Value,
    path: &str,
    known: &[&str],
) -> Result<&'a Map<String, Value>, IntentError> {
    let Value::Object(members) = value else {
        return wrong(path, "expected an object");
    };
    match members.keys().find(|key| !known.contains(&key.as_str())) {
        Some(key) => Err(IntentError::new(
            "unknownField",
            join(path, key),
            "not part of the version 1 intent",
        )),
        None => Ok(members),
    }
}

fn member<T>(
    members: &Map<String, Value>,
    path: &str,
    key: &str,
    read: impl FnOnce(&Value, &str) -> Result<T, IntentError>,
) -> Result<Option<T>, IntentError> {
    members
        .get(key)
        .map(|value| read(value, &join(path, key)))
        .transpose()
}

fn bounded(value: &Value, path: &str, limit: usize) -> Result<String, IntentError> {
    let Value::String(text) = value else {
        return wrong(path, "expected text");
    };
    if text.trim().is_empty() || text.chars().any(char::is_control) {
        return wrong(
            path,
            "expected text that is not blank and has no control characters",
        );
    }
    if text.len() > limit {
        return Err(IntentError::new(
            "tooLong",
            path,
            format!("expected at most {limit} UTF-8 bytes"),
        ));
    }
    Ok(text.clone())
}

fn text(value: &Value, path: &str) -> Result<String, IntentError> {
    bounded(value, path, MAX_TEXT_BYTES)
}

fn key(text: &str, path: &str) -> Result<(), IntentError> {
    bounded(&Value::String(text.to_owned()), path, MAX_KEY_BYTES).map(drop)
}

fn choice(
    value: &Value,
    path: &str,
    options: &'static [&'static str],
) -> Result<&'static str, IntentError> {
    let found = value
        .as_str()
        .and_then(|text| options.iter().find(|option| **option == text));
    found.copied().ok_or_else(|| {
        IntentError::new(
            "unknownValue",
            path,
            format!("expected one of {}", options.join(", ")),
        )
    })
}

fn items<'a>(value: &'a Value, path: &str, limit: usize) -> Result<&'a [Value], IntentError> {
    let Value::Array(items) = value else {
        return wrong(path, "expected a list");
    };
    if items.len() > limit {
        return Err(IntentError::new(
            "tooMany",
            path,
            format!("expected at most {limit} entries"),
        ));
    }
    Ok(items)
}

fn integer(value: &Value, path: &str, low: u64, high: u64) -> Result<u8, IntentError> {
    match value.as_u64() {
        Some(number) if (low..=high).contains(&number) => Ok(number as u8),
        _ => wrong(
            path,
            &format!("expected a whole number from {low} to {high}"),
        ),
    }
}

fn entries<'a>(value: &'a Value, path: &str) -> Result<&'a Map<String, Value>, IntentError> {
    let Value::Object(entries) = value else {
        return wrong(path, "expected an object keyed by chart");
    };
    if entries.len() > MAX_AUDIENCE_ENTRIES {
        return Err(IntentError::new(
            "tooMany",
            path,
            format!("expected at most {MAX_AUDIENCE_ENTRIES} charts"),
        ));
    }
    for chart in entries.keys() {
        key(chart, &join(path, chart))?;
    }
    Ok(entries)
}

fn uses(value: &Value, path: &str) -> Result<Vec<String>, IntentError> {
    items(value, path, MAX_USES)?
        .iter()
        .enumerate()
        .map(|(index, entry)| text(entry, &format!("{path}[{index}]")))
        .collect()
}

fn purpose(value: &Value, path: &str) -> Result<Purpose, IntentError> {
    let vocab = vocabulary();
    let members = fields(
        value,
        path,
        &[
            "intents",
            "communicativeAct",
            "decisionContext",
            "stakes",
            "allowedUses",
            "prohibitedUses",
        ],
    )?;
    let list = join(path, "intents");
    let Some(stated) = members.get("intents") else {
        return Err(IntentError::new(
            "missingField",
            list,
            "a purpose lists its intents; an empty list records that none is known",
        ));
    };
    let mut intents: Vec<PurposeIntent> = Vec::new();
    for (index, entry) in items(stated, &list, MAX_INTENTS)?.iter().enumerate() {
        let at = format!("{list}[{index}]");
        let members = fields(entry, &at, &["id", "strength", "source", "rationale"])?;
        let id_path = join(&at, "id");
        let Some(id) = members.get("id") else {
            return Err(IntentError::new(
                "missingField",
                id_path,
                "expected an intent ID",
            ));
        };
        let id = bounded(id, &id_path, MAX_KEY_BYTES)?;
        if intents.iter().any(|other| other.id == id) {
            return Err(IntentError::new(
                "duplicateIntent",
                id_path,
                "an intent is stated once",
            ));
        }
        intents.push(PurposeIntent {
            id,
            strength: member(members, &at, "strength", |v, p| {
                choice(v, p, vocab.strengths)
            })?,
            source: member(members, &at, "source", |v, p| choice(v, p, vocab.sources))?,
            rationale: member(members, &at, "rationale", text)?,
        });
    }
    Ok(Purpose {
        intents,
        communicative_act: member(members, path, "communicativeAct", text)?,
        decision_context: member(members, path, "decisionContext", text)?,
        stakes: member(members, path, "stakes", |v, p| choice(v, p, vocab.stakes))?,
        allowed_uses: member(members, path, "allowedUses", uses)?.unwrap_or_default(),
        prohibited_uses: member(members, path, "prohibitedUses", uses)?.unwrap_or_default(),
    })
}

fn priorities(value: &Value, path: &str) -> Result<Vec<Priority>, IntentError> {
    let known = vocabulary().aims;
    let mut stated: Vec<Priority> = Vec::new();
    for (index, entry) in items(value, path, known.len())?.iter().enumerate() {
        let at = format!("{path}[{index}]");
        let (id, id_path, rationale) = match entry {
            Value::String(id) => (id.as_str(), at.clone(), None),
            entry => {
                let members = fields(entry, &at, &["aim", "rationale"])?;
                let id_path = join(&at, "aim");
                let Some(Value::String(id)) = members.get("aim") else {
                    return Err(IntentError::new("missingField", id_path, "expected an aim"));
                };
                (
                    id.as_str(),
                    id_path,
                    member(members, &at, "rationale", text)?,
                )
            }
        };
        let Some(aim) = Aim::named(id) else {
            return Err(IntentError::new(
                "unknownAim",
                id_path,
                format!("expected one of {}", known.join(", ")),
            ));
        };
        if stated.iter().any(|other| other.aim == aim) {
            return Err(IntentError::new(
                "duplicateAim",
                id_path,
                "an aim has one place in the order",
            ));
        }
        stated.push(Priority { aim, rationale });
    }
    Ok(stated)
}

fn audience(value: &Value, path: &str) -> Result<Audience, IntentError> {
    let members = fields(
        value,
        path,
        &[
            "name",
            "familiarity",
            "targets",
            "exposureLevel",
            "receptionModality",
        ],
    )?;
    // A JSON object's members arrive in key order with no key twice.
    let familiarity = member(members, path, "familiarity", |value, path| {
        let mut levels = Vec::new();
        for (chart, level) in entries(value, path)? {
            levels.push((chart.clone(), integer(level, &join(path, chart), 1, 5)?));
        }
        Ok(levels)
    })?;
    let targets = member(members, path, "targets", |value, path| {
        let mut targets = Vec::new();
        for (chart, target) in entries(value, path)? {
            targets.push((chart.clone(), self::target(target, &join(path, chart))?));
        }
        Ok(targets)
    })?;
    Ok(Audience {
        name: member(members, path, "name", |v, p| bounded(v, p, MAX_KEY_BYTES))?,
        familiarity: familiarity.unwrap_or_default(),
        targets: targets.unwrap_or_default(),
        exposure_level: member(members, path, "exposureLevel", |v, p| integer(v, p, 0, 2))?,
        reception_modality: member(members, path, "receptionModality", |v, p| {
            choice(v, p, vocabulary().modalities)
        })?,
    })
}

fn target(value: &Value, path: &str) -> Result<Target, IntentError> {
    let members = fields(value, path, &["direction", "weight", "reason"])?;
    let direction = match members.get("direction").and_then(Value::as_str) {
        Some("increase") => Direction::Increase,
        Some("decrease") => Direction::Decrease,
        _ => {
            return Err(IntentError::new(
                "unknownValue",
                join(path, "direction"),
                "expected increase or decrease",
            ))
        }
    };
    Ok(Target {
        direction,
        weight: member(members, path, "weight", |v, p| integer(v, p, 1, 3))?.unwrap_or(1),
        reason: member(members, path, "reason", text)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn read(value: Value) -> Result<Intent, IntentError> {
        Intent::read(&value, "intent")
    }

    fn refused(value: Value) -> (&'static str, String) {
        let error = read(value).unwrap_err();
        (error.code, error.path)
    }

    fn ids(intent: &Intent) -> Vec<(&'static str, From)> {
        intent
            .aims()
            .iter()
            .map(|stated| (stated.aim.id(), stated.from))
            .collect()
    }

    #[test]
    fn an_empty_intent_states_nothing() {
        let intent = read(json!({})).unwrap();
        assert_eq!(intent, Intent::default());
        assert!(intent.aims().is_empty());
        assert_eq!(intent.act(), None);
    }

    #[test]
    fn stated_priorities_come_first_then_the_readings_of_the_tasks() {
        let intent = read(json!({
            "purpose": { "intents": [
                { "id": "trend", "strength": "secondary" },
                { "id": "flow", "strength": "primary", "source": "author", "rationale": "Handoffs." },
                { "id": "team-health" }
            ] },
            "priorities": ["groups", { "aim": "flows", "rationale": "Volume matters." }]
        }))
        .unwrap();
        assert_eq!(
            ids(&intent),
            [
                ("groups", From::Stated),
                ("flows", From::Stated),
                ("connections", From::Task("flow")),
                ("sequences", From::Task("trend")),
                ("measurements", From::Task("trend")),
            ]
        );
        assert_eq!(
            intent.aims()[1].rationale.as_deref(),
            Some("Volume matters.")
        );
        // The primary task supplies the act. The unknown ID is carried.
        assert_eq!(intent.act(), Some(("tracing", false)));
        let purpose = intent.purpose.as_ref().unwrap();
        assert_eq!(purpose.intents[2].id, "team-health");
        assert!(purpose.intents[2].task().is_none());
    }

    #[test]
    fn a_stated_act_is_kept_as_written() {
        let intent = read(json!({ "purpose": {
            "intents": [{ "id": "trend" }], "communicativeAct": "Ask for a hiring freeze",
            "stakes": "high", "decisionContext": "Quarterly plan",
            "allowedUses": ["Board review"], "prohibitedUses": ["Individual appraisal"]
        } }))
        .unwrap();
        assert_eq!(intent.act(), Some(("Ask for a hiring freeze", true)));
        let purpose = intent.purpose.unwrap();
        assert_eq!(purpose.stakes, Some("high"));
        assert_eq!(purpose.allowed_uses, ["Board review"]);
        assert_eq!(purpose.prohibited_uses, ["Individual appraisal"]);
    }

    #[test]
    fn an_empty_purpose_is_valid_and_unknown() {
        let intent = read(json!({ "purpose": { "intents": [] } })).unwrap();
        assert!(intent.purpose.unwrap().intents.is_empty());
    }

    #[test]
    fn an_audience_uses_the_portable_profile_members() {
        let intent = read(json!({ "audience": {
            "name": "Operations leads", "receptionModality": "screen-reader", "exposureLevel": 2,
            "familiarity": { "sankey": 2 },
            "targets": { "sankey": { "direction": "increase", "weight": 3, "reason": "Learning flows." },
                         "pie": { "direction": "decrease" } }
        } }))
        .unwrap();
        let audience = intent.audience.unwrap();
        assert_eq!(audience.reception_modality, Some("screen-reader"));
        assert_eq!(audience.exposure_level, Some(2));
        assert_eq!(audience.familiarity, [("sankey".to_owned(), 2)]);
        let [(pie, less), (sankey, more)] = &audience.targets[..] else {
            panic!("two targets in key order")
        };
        assert_eq!(
            (pie.as_str(), less.direction, less.weight),
            ("pie", Direction::Decrease, 1)
        );
        assert_eq!(
            (sankey.as_str(), more.direction, more.weight),
            ("sankey", Direction::Increase, 3)
        );
    }

    #[test]
    fn refusals_name_the_member() {
        let long = "x".repeat(MAX_TEXT_BYTES + 1);
        for (value, code, path) in [
            (json!([]), "invalidField", "intent"),
            (json!({ "goal": 1 }), "unknownField", "intent.goal"),
            (
                json!({ "purpose": {} }),
                "missingField",
                "intent.purpose.intents",
            ),
            (
                json!({ "purpose": { "intents": [{}] } }),
                "missingField",
                "intent.purpose.intents[0].id",
            ),
            (
                json!({ "purpose": { "intents": [{ "id": " " }] } }),
                "invalidField",
                "intent.purpose.intents[0].id",
            ),
            (
                json!({ "purpose": { "intents": [{ "id": "trend" }, { "id": "trend" }] } }),
                "duplicateIntent",
                "intent.purpose.intents[1].id",
            ),
            (
                json!({ "purpose": { "intents": [{ "id": "trend", "strength": "main" }] } }),
                "unknownValue",
                "intent.purpose.intents[0].strength",
            ),
            (
                json!({ "purpose": { "intents": [{ "id": "trend", "weight": 2 }] } }),
                "unknownField",
                "intent.purpose.intents[0].weight",
            ),
            (
                json!({ "purpose": { "intents": [], "stakes": "critical" } }),
                "unknownValue",
                "intent.purpose.stakes",
            ),
            (
                json!({ "purpose": { "intents": [], "decisionContext": long } }),
                "tooLong",
                "intent.purpose.decisionContext",
            ),
            (
                json!({ "purpose": { "intents": [], "communicativeAct": "a\u{7}b" } }),
                "invalidField",
                "intent.purpose.communicativeAct",
            ),
            (
                json!({ "purpose": { "intents": vec![json!({ "id": "x" }); MAX_INTENTS + 1] } }),
                "tooMany",
                "intent.purpose.intents",
            ),
            (
                json!({ "priorities": "groups" }),
                "invalidField",
                "intent.priorities",
            ),
            (
                json!({ "priorities": ["edges"] }),
                "unknownAim",
                "intent.priorities[0]",
            ),
            (
                json!({ "priorities": [{ "aim": "edges" }] }),
                "unknownAim",
                "intent.priorities[0].aim",
            ),
            (
                json!({ "priorities": [{ "rationale": "x" }] }),
                "missingField",
                "intent.priorities[0].aim",
            ),
            (
                json!({ "priorities": ["groups", "groups"] }),
                "duplicateAim",
                "intent.priorities[1]",
            ),
            (
                json!({ "priorities": [{ "aim": "groups", "weight": 2 }] }),
                "unknownField",
                "intent.priorities[0].weight",
            ),
            (
                json!({ "audience": { "modality": "visual" } }),
                "unknownField",
                "intent.audience.modality",
            ),
            (
                json!({ "audience": { "receptionModality": "print" } }),
                "unknownValue",
                "intent.audience.receptionModality",
            ),
            (
                json!({ "audience": { "exposureLevel": 3 } }),
                "invalidField",
                "intent.audience.exposureLevel",
            ),
            (
                json!({ "audience": { "familiarity": { "line": 6 } } }),
                "invalidField",
                "intent.audience.familiarity.line",
            ),
            (
                json!({ "audience": { "targets": { "line": { "weight": 2 } } } }),
                "unknownValue",
                "intent.audience.targets.line.direction",
            ),
            (
                json!({ "audience": { "targets": { "line": { "direction": "increase", "weight": 4 } } } }),
                "invalidField",
                "intent.audience.targets.line.weight",
            ),
        ] {
            assert_eq!(refused(value.clone()), (code, path.to_owned()), "{value}");
        }
    }

    #[test]
    fn a_request_member_reads_through_serde() {
        let intent: Intent = serde_json::from_str(r#"{"priorities":["separation"]}"#).unwrap();
        assert_eq!(ids(&intent), [("separation", From::Stated)]);
        let error = serde_json::from_str::<Intent>(r#"{"priorities":["edges"]}"#).unwrap_err();
        assert!(error.to_string().starts_with(
            "unknownAim at intent.priorities[0]: expected one of measurements, groups"
        ));
    }
}
