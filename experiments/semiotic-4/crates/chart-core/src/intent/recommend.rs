//! Which chart to draw, from a declared data shape and an intent.
//!
//! The registry in `contracts/chart-capabilities.json` is data: what each
//! chart needs, which readings it carries and how well it serves each task.
//! This module evaluates it in whole numbers. It can check supplied contributor
//! identities without inspecting measurements or inferring intent. A caller that states no task gets a ranking by
//! the shape of its data, labelled as such.
//!
//! Scores are hundredths of a point on the registry's 0 to 5 scale.
use super::{rung, vocabulary, Aim, Audience, Direction, Intent, IntentError};
use serde_json::{json, Map, Value};
use std::collections::BTreeMap;
use std::sync::OnceLock;

pub const CAPABILITIES_JSON: &str = include_str!("../../../../contracts/chart-capabilities.json");

/// Bytes in one recommendation request.
pub const MAX_INPUT_BYTES: usize = 64 * 1024;
/// Charts one answer lists under `recommendations`.
pub const MAX_RECOMMENDATIONS: usize = 16;
const USUAL_RECOMMENDATIONS: usize = 5;
/// Charts one answer lists under `stretch`.
pub const MAX_STRETCH: usize = 5;
// A JSON number is an exact whole number up to here.
const EXACT: u64 = 1 << 53;

#[derive(Clone, Debug, PartialEq)]
enum Fact {
    Count(u64),
    Choice(String),
    Flag(bool),
}

enum FactKind {
    Count,
    Choice(Vec<String>),
    Flag,
}

struct FactRule {
    id: String,
    kind: FactKind,
    optional: bool,
}

enum Condition {
    Min(String, u64),
    Max(String, u64),
    In(String, Vec<String>),
    Is(String, bool),
    Any(Vec<Condition>),
    All(Vec<Condition>),
}

struct Case {
    when: Option<Condition>,
    score: i64,
}

struct Note {
    when: Option<Condition>,
    text: String,
}

struct Chart {
    id: String,
    label: String,
    data: String,
    owner: String,
    component: Option<String>,
    familiarity: u8,
    accuracy: u8,
    precision: u8,
    readings: Vec<Aim>,
    requires: Vec<Note>,
    tasks: Vec<(String, Vec<Case>)>,
    caveats: Vec<Note>,
}

type Weights = Vec<(String, i64)>;

struct Unstated {
    when: Condition,
    weights: Weights,
    also: Vec<(Condition, Weights)>,
}

struct Registry {
    version: u64,
    data: BTreeMap<String, (Vec<FactRule>, Vec<String>)>,
    unstated: BTreeMap<String, Vec<Unstated>>,
    charts: Vec<Chart>,
    familiarity_step: i64,
    target_step: i64,
    familiar: u8,
    ceiling: u8,
    ceiling_at_full_exposure: u8,
    tolerance: i64,
    fit: i64,
}

// The registry is compiled in, so a fault in it is a fault in this build. The
// tests load it, and these readers stop at the first member that is wrong.
fn text(value: &Value, what: &str) -> String {
    match value.as_str() {
        Some(text) if !text.is_empty() => text.to_owned(),
        _ => panic!("chart-capabilities.json: {what} is not text"),
    }
}

fn whole(value: &Value, what: &str) -> i64 {
    value
        .as_i64()
        .unwrap_or_else(|| panic!("chart-capabilities.json: {what} is not a whole number"))
}

fn list<'a>(value: &'a Value, what: &str) -> &'a [Value] {
    value
        .as_array()
        .unwrap_or_else(|| panic!("chart-capabilities.json: {what} is not a list"))
}

fn names(value: &Value, what: &str) -> Vec<String> {
    list(value, what)
        .iter()
        .map(|name| text(name, what))
        .collect()
}

fn condition(value: &Value, known: &[&str], what: &str) -> Condition {
    let group = |key: &str| {
        value.get(key).map(|parts| {
            let parts = list(parts, what).iter();
            parts.map(|part| condition(part, known, what)).collect()
        })
    };
    if let Some(parts) = group("any") {
        return Condition::Any(parts);
    }
    if let Some(parts) = group("all") {
        return Condition::All(parts);
    }
    let fact = text(&value["fact"], what);
    assert!(
        known.contains(&fact.as_str()),
        "chart-capabilities.json: {what} names the unknown fact {fact}"
    );
    let bound = |key: &str| value.get(key).map(|bound| whole(bound, what) as u64);
    match (bound("min"), bound("max"), value.get("in"), value.get("is")) {
        (Some(min), None, None, None) => Condition::Min(fact, min),
        (None, Some(max), None, None) => Condition::Max(fact, max),
        (None, None, Some(values), None) => Condition::In(fact, names(values, what)),
        (None, None, None, Some(Value::Bool(flag))) => Condition::Is(fact, *flag),
        _ => panic!("chart-capabilities.json: {what} needs exactly one of min, max, in and is"),
    }
}

fn notes(value: Option<&Value>, known: &[&str], key: &str, what: &str) -> Vec<Note> {
    let entries = value.map_or(&[][..], |entries| list(entries, what));
    entries
        .iter()
        .map(|entry| Note {
            // A requirement is its own condition. A caveat may hold always.
            when: match key {
                "reason" => Some(condition(entry, known, what)),
                _ => entry.get("when").map(|when| condition(when, known, what)),
            },
            text: text(&entry[key], what),
        })
        .collect()
}

fn weights(value: &Value, what: &str) -> Weights {
    let entries = value
        .as_object()
        .unwrap_or_else(|| panic!("chart-capabilities.json: {what} has no weights"));
    entries
        .iter()
        .map(|(task, weight)| (known_task(task, what), whole(weight, what)))
        .collect()
}

fn known_task(id: &str, what: &str) -> String {
    assert!(
        vocabulary().tasks.iter().any(|task| task.id == id),
        "chart-capabilities.json: {what} names the unknown task {id}"
    );
    id.to_owned()
}

fn load() -> Registry {
    let root: Value = serde_json::from_str(CAPABILITIES_JSON).expect("chart-capabilities.json");
    let mut data = BTreeMap::new();
    for (kind, entry) in root["data"].as_object().expect("data kinds") {
        let facts = list(&entry["facts"], kind).iter();
        let rules: Vec<FactRule> = facts
            .map(|fact| FactRule {
                id: text(&fact["id"], kind),
                kind: match fact["type"].as_str() {
                    Some("count") => FactKind::Count,
                    Some("flag") => FactKind::Flag,
                    Some("choice") => FactKind::Choice(names(&fact["values"], kind)),
                    _ => panic!("chart-capabilities.json: a fact of {kind} has no known type"),
                },
                optional: fact["optional"] == true,
            })
            .collect();
        let derived = entry
            .get("derived")
            .map_or(&[][..], |list_| list(list_, kind));
        let derived = derived.iter().map(|fact| text(&fact["id"], kind)).collect();
        data.insert(kind.clone(), (rules, derived));
    }
    let known = |kind: &str| -> Vec<&str> {
        let (rules, derived): &(Vec<FactRule>, Vec<String>) = data
            .get(kind)
            .unwrap_or_else(|| panic!("chart-capabilities.json: no data kind {kind}"));
        let rules = rules.iter().map(|rule| rule.id.as_str());
        rules.chain(derived.iter().map(String::as_str)).collect()
    };
    let mut unstated = BTreeMap::new();
    for (kind, cases) in root["unstatedPurpose"]
        .as_object()
        .expect("unstatedPurpose")
    {
        if kind == "description" {
            continue;
        }
        let known = known(kind);
        let cases = list(cases, kind).iter();
        let cases: Vec<Unstated> = cases
            .map(|case| Unstated {
                when: condition(&case["when"], &known, kind),
                weights: weights(&case["weights"], kind),
                also: case
                    .get("also")
                    .map_or(&[][..], |also| list(also, kind))
                    .iter()
                    .map(|more| {
                        (
                            condition(&more["when"], &known, kind),
                            weights(&more["weights"], kind),
                        )
                    })
                    .collect(),
            })
            .collect();
        unstated.insert(kind.clone(), cases);
    }
    let mut charts: Vec<Chart> = Vec::new();
    for chart in list(&root["charts"], "charts") {
        let id = text(&chart["id"], "a chart id");
        assert!(
            charts.iter().all(|other| other.id != id),
            "chart-capabilities.json: {id} is listed twice"
        );
        let kind = text(&chart["data"], &id);
        let known = known(&kind);
        let rubric = |key: &str| match whole(&chart["rubric"][key], &id) {
            level @ 1..=5 => level as u8,
            _ => panic!("chart-capabilities.json: {id} has a rubric outside 1 to 5"),
        };
        let tasks = chart["tasks"].as_object().expect("tasks").iter();
        let tasks = tasks
            .map(|(task, scores)| {
                let score = |value: &Value| match whole(value, &id) {
                    score @ 0..=5 => score,
                    _ => panic!("chart-capabilities.json: {id} scores {task} outside 0 to 5"),
                };
                let cases = match scores {
                    Value::Array(cases) => cases
                        .iter()
                        .map(|case| Case {
                            when: case.get("when").map(|when| condition(when, &known, &id)),
                            score: score(&case["score"]),
                        })
                        .collect(),
                    constant => vec![Case {
                        when: None,
                        score: score(constant),
                    }],
                };
                (known_task(task, &id), cases)
            })
            .collect();
        charts.push(Chart {
            label: text(&chart["label"], &id),
            owner: text(&chart["owner"], &id),
            component: chart["source"].get("component").map(|name| text(name, &id)),
            familiarity: rubric("familiarity"),
            accuracy: rubric("accuracy"),
            precision: rubric("precision"),
            readings: names(&chart["readings"], &id)
                .iter()
                .map(|reading| match Aim::named(reading) {
                    Some(aim) if aim.is_reading() => aim,
                    _ => panic!(
                        "chart-capabilities.json: {id} carries the unknown reading {reading}"
                    ),
                })
                .collect(),
            requires: notes(chart.get("requires"), &known, "reason", &id),
            caveats: notes(chart.get("caveats"), &known, "text", &id),
            tasks,
            data: kind,
            id,
        });
    }
    let audience = &root["audience"];
    let level = |key: &str| whole(&audience[key], key) as u8;
    Registry {
        version: root["version"].as_u64().expect("version"),
        familiarity_step: whole(&audience["familiarityStep"], "familiarityStep"),
        target_step: whole(&audience["targetStep"], "targetStep"),
        familiar: level("familiar"),
        ceiling: level("stretchCeiling"),
        ceiling_at_full_exposure: level("stretchCeilingAtFullExposure"),
        tolerance: whole(&audience["stretchTolerance"], "stretchTolerance"),
        fit: whole(&root["priorities"]["fit"], "priorities.fit"),
        data,
        unstated,
        charts,
    }
}

fn registry() -> &'static Registry {
    static REGISTRY: OnceLock<Registry> = OnceLock::new();
    REGISTRY.get_or_init(load)
}

/// The data a caller declares: its kind and the facts of that kind.
struct Shape {
    kind: String,
    facts: BTreeMap<String, Fact>,
}

fn refuse<T>(
    code: &'static str,
    path: impl Into<String>,
    detail: impl Into<String>,
) -> Result<T, IntentError> {
    Err(IntentError::new(code, path, detail))
}

fn members<'a>(value: &'a Value, path: &str) -> Result<&'a Map<String, Value>, IntentError> {
    match value {
        Value::Object(members) => Ok(members),
        _ => refuse("invalidField", path, "expected an object"),
    }
}

fn shape(value: &Value, registry: &Registry) -> Result<Shape, IntentError> {
    let stated = members(value, "data")?;
    let kinds = || registry.data.keys().cloned().collect::<Vec<_>>().join(", ");
    let Some(kind) = stated.get("kind") else {
        return refuse(
            "missingField",
            "data.kind",
            format!("expected one of {}", kinds()),
        );
    };
    let Some((kind, (rules, _))) = kind
        .as_str()
        .and_then(|kind| registry.data.get_key_value(kind))
    else {
        return refuse(
            "unknownValue",
            "data.kind",
            format!("expected one of {}", kinds()),
        );
    };
    if let Some(key) = stated
        .keys()
        .find(|key| *key != "kind" && rules.iter().all(|rule| rule.id != **key))
    {
        return refuse(
            "unknownFact",
            format!("data.{key}"),
            format!("not a fact of {kind} data"),
        );
    }
    let mut facts = BTreeMap::new();
    for rule in rules {
        let path = format!("data.{}", rule.id);
        let fact = match (&rule.kind, stated.get(&rule.id)) {
            (FactKind::Count, None) if rule.optional => continue,
            (FactKind::Count, None) => Fact::Count(0),
            (FactKind::Flag, None) => Fact::Flag(false),
            (FactKind::Choice(values), None) => Fact::Choice(values[0].clone()),
            (FactKind::Count, Some(value)) => match value.as_u64() {
                Some(count) if count <= EXACT => Fact::Count(count),
                _ => {
                    return refuse(
                        "invalidFact",
                        path,
                        "expected a whole number that is not negative",
                    )
                }
            },
            (FactKind::Flag, Some(Value::Bool(flag))) => Fact::Flag(*flag),
            (FactKind::Flag, Some(_)) => {
                return refuse("invalidFact", path, "expected true or false")
            }
            (FactKind::Choice(values), Some(value)) => match value.as_str() {
                Some(choice) if values.iter().any(|value| value == choice) => {
                    Fact::Choice(choice.to_owned())
                }
                _ => {
                    return refuse(
                        "invalidFact",
                        path,
                        format!("expected one of {}", values.join(", ")),
                    )
                }
            },
        };
        facts.insert(rule.id.clone(), fact);
    }
    // The one derived fact. It is undeclared where there is nothing to divide by.
    if let (Some(Fact::Count(rows)), Some(Fact::Count(categories))) =
        (facts.get("rows"), facts.get("categories"))
    {
        if *categories > 0 {
            facts.insert("rowsPerCategory".into(), Fact::Count(rows / categories));
        }
    }
    Ok(Shape {
        kind: kind.clone(),
        facts,
    })
}

/// Whether a condition holds. `None` when it rests on an undeclared fact.
fn holds(condition: &Condition, shape: &Shape) -> Option<bool> {
    let count = |fact: &str| match shape.facts.get(fact) {
        Some(Fact::Count(count)) => Some(*count),
        _ => None,
    };
    match condition {
        Condition::Min(fact, min) => count(fact).map(|count| count >= *min),
        Condition::Max(fact, max) => count(fact).map(|count| count <= *max),
        Condition::In(fact, values) => match shape.facts.get(fact) {
            Some(Fact::Choice(choice)) => Some(values.contains(choice)),
            _ => None,
        },
        Condition::Is(fact, flag) => match shape.facts.get(fact) {
            Some(Fact::Flag(stated)) => Some(stated == flag),
            _ => None,
        },
        Condition::All(parts) => {
            let parts: Vec<_> = parts.iter().map(|part| holds(part, shape)).collect();
            if parts.contains(&Some(false)) {
                Some(false)
            } else if parts.contains(&None) {
                None
            } else {
                Some(true)
            }
        }
        Condition::Any(parts) => {
            let parts: Vec<_> = parts.iter().map(|part| holds(part, shape)).collect();
            if parts.contains(&Some(true)) {
                Some(true)
            } else if parts.contains(&None) {
                None
            } else {
                Some(false)
            }
        }
    }
}

fn applies(when: &Option<Condition>, shape: &Shape) -> bool {
    when.as_ref()
        .is_none_or(|when| holds(when, shape) == Some(true))
}

impl Chart {
    /// Why this chart cannot draw the data. Empty when it can.
    fn refusals(&self, shape: &Shape) -> Vec<&str> {
        if self.data != shape.kind {
            return vec!["The chart draws another kind of data."];
        }
        let unmet = self.requires.iter().filter(|need| {
            // A requirement on an undeclared fact is met: the caller did not say.
            need.when
                .as_ref()
                .is_some_and(|when| holds(when, shape) == Some(false))
        });
        unmet.map(|need| need.text.as_str()).collect()
    }

    fn scores(&self, shape: &Shape) -> Vec<(&str, i64)> {
        let tasks = self.tasks.iter();
        tasks
            .map(|(task, cases)| {
                let case = cases.iter().find(|case| applies(&case.when, shape));
                (task.as_str(), case.map_or(0, |case| case.score))
            })
            .collect()
    }

    fn caveats(&self, shape: &Shape) -> Vec<&str> {
        let caveats = self
            .caveats
            .iter()
            .filter(|caveat| applies(&caveat.when, shape));
        caveats.map(|caveat| caveat.text.as_str()).collect()
    }

    /// What an audience says about this chart: by its ID here, or by the name
    /// of the Semiotic 3 component, which portable profiles are keyed by.
    fn stated<'a, T>(&self, entries: &'a [(String, T)]) -> Option<&'a T> {
        let named = |name: &String| {
            entries
                .iter()
                .find(|(key, _)| key == name)
                .map(|(_, value)| value)
        };
        named(&self.id).or_else(|| self.component.as_ref().and_then(named))
    }
}

/// The task weights a ranking uses and where they came from.
struct Basis {
    weights: Vec<(String, i64)>,
    from: &'static str,
}

fn basis(intent: &Intent, shape: &Shape, registry: &Registry) -> Basis {
    let tasks = intent.tasks();
    if !tasks.is_empty() {
        let weight = |primary| if primary { 2 } else { 1 };
        let weights = tasks
            .iter()
            .map(|(task, stated)| (task.id.to_owned(), weight(stated.primary())));
        return Basis {
            weights: weights.collect(),
            from: "tasks",
        };
    }
    let cases = registry
        .unstated
        .get(&shape.kind)
        .map_or(&[][..], Vec::as_slice);
    match cases
        .iter()
        .find(|case| holds(&case.when, shape) == Some(true))
    {
        Some(case) => {
            let mut weights = case.weights.clone();
            for (when, more) in &case.also {
                if holds(when, shape) == Some(true) {
                    weights.extend(more.iter().cloned());
                }
            }
            Basis {
                weights,
                from: "data-shape",
            }
        }
        None => Basis {
            weights: Vec::new(),
            from: "task-scores",
        },
    }
}

fn rounded(numerator: i64, denominator: i64) -> i64 {
    (numerator + denominator / 2) / denominator
}

/// The weighted mean of a chart's task scores, in hundredths. With no
/// weights, the mean of its nonzero scores.
fn task_score(scores: &[(&str, i64)], weights: &[(String, i64)]) -> i64 {
    let score = |task: &str| {
        scores
            .iter()
            .find(|(id, _)| *id == task)
            .map_or(0, |(_, score)| *score)
    };
    if weights.is_empty() {
        let nonzero: Vec<i64> = scores
            .iter()
            .map(|(_, score)| *score)
            .filter(|score| *score > 0)
            .collect();
        return match nonzero.len() {
            0 => 0,
            count => rounded(nonzero.iter().sum::<i64>() * 100, count as i64),
        };
    }
    let total: i64 = weights.iter().map(|(_, weight)| weight).sum();
    let sum: i64 = weights
        .iter()
        .map(|(task, weight)| score(task) * weight)
        .sum();
    rounded(sum * 100, total)
}

struct Scored<'a> {
    chart: &'a Chart,
    scores: Vec<(&'a str, i64)>,
    tasks: i64,
    priorities: i64,
    audience: i64,
    familiarity: u8,
    reasons: Vec<String>,
}

impl Scored<'_> {
    fn total(&self) -> i64 {
        self.tasks + self.priorities + self.audience
    }

    /// The total an audience has not moved: what stretch picks compare.
    fn unbiased(&self) -> i64 {
        self.tasks + self.priorities
    }
}

fn phrase(ids: &[&str]) -> String {
    match ids {
        [] => String::new(),
        [one] => (*one).to_owned(),
        [most @ .., last] => format!("{} and {last}", most.join(", ")),
    }
}

fn score<'a>(
    chart: &'a Chart,
    shape: &Shape,
    intent: &Intent,
    basis: &Basis,
    registry: &Registry,
) -> Scored<'a> {
    let scores = chart.scores(shape);
    let mut reasons = Vec::new();
    if basis.from == "tasks" {
        for (task, _) in &basis.weights {
            if let Some((_, score @ 1..)) = scores.iter().find(|(id, _)| id == task) {
                reasons.push(format!("Serves {task} at {score} of 5."));
            }
        }
    }
    // Only a reading can be carried by a chart. A condition moves no score.
    let wanted: Vec<Aim> = intent
        .priorities
        .iter()
        .map(|priority| priority.aim)
        .filter(|aim| aim.is_reading())
        .collect();
    let ladder: i64 = (0..wanted.len()).map(|step| i64::from(rung(step))).sum();
    let carried = |aim: &Aim| chart.readings.contains(aim);
    let reached: i64 = wanted
        .iter()
        .enumerate()
        .filter(|(_, aim)| carried(aim))
        .map(|(step, _)| i64::from(rung(step)))
        .sum();
    let priorities = if ladder == 0 {
        0
    } else {
        rounded(reached * registry.fit, ladder)
    };
    let ids = |keep: bool| -> Vec<&str> {
        wanted
            .iter()
            .filter(|aim| carried(aim) == keep)
            .map(|aim| aim.id())
            .collect()
    };
    if !ids(true).is_empty() {
        reasons.push(format!("Carries {}.", phrase(&ids(true))));
    }
    if !ids(false).is_empty() {
        reasons.push(format!("Does not carry {}.", phrase(&ids(false))));
    }
    let mut audience = 0;
    let mut familiarity = chart.familiarity;
    if let Some(stated) = &intent.audience {
        let who = stated.name.as_deref();
        if let Some(&level) = chart.stated(&stated.familiarity) {
            familiarity = level;
            audience += (i64::from(level) - 3) * registry.familiarity_step;
            reasons.push(match who {
                Some(name) => format!("{name}: familiarity {level} of 5."),
                None => format!("The audience states familiarity {level} of 5."),
            });
        }
        if let Some(target) = chart.stated(&stated.targets) {
            let sign = if target.direction == Direction::Increase {
                1
            } else {
                -1
            };
            audience += sign * registry.target_step * i64::from(target.weight);
            reasons.push(target_reason(
                stated,
                target.direction,
                target.reason.as_deref(),
            ));
        }
    }
    Scored {
        chart,
        tasks: task_score(&scores, &basis.weights),
        scores,
        priorities,
        audience,
        familiarity,
        reasons,
    }
}

fn target_reason(audience: &Audience, direction: Direction, reason: Option<&str>) -> String {
    let more = if direction == Direction::Increase {
        "more"
    } else {
        "less"
    };
    match (audience.name.as_deref(), reason) {
        (Some(name), Some(reason)) => format!("{name}: {reason}"),
        (None, Some(reason)) => reason.to_owned(),
        (Some(name), None) => format!("{name} wants to use this chart {more}."),
        (None, None) => format!("The audience wants to use this chart {more}."),
    }
}

fn scores_json(scores: &[(&str, i64)]) -> Value {
    let mut object = Map::new();
    for (task, score) in scores {
        object.insert((*task).to_owned(), (*score).into());
    }
    Value::Object(object)
}

// Progressive recommendation. A task is a possible primary purpose, never a
// probability. All candidates and modifiers stay fixed throughout a decision.
const MAX_QUESTIONS: usize = 4;

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Decision {
    possible_tasks: Option<Vec<String>>,
    #[serde(default = "one_question")]
    questions: usize,
    continuity: Option<Preserve>,
}
fn one_question() -> usize {
    1
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Preserve {
    pin: Pin,
    views: BTreeMap<String, View>,
    alongside: Option<View>,
}

#[derive(serde::Deserialize, PartialEq, Eq, PartialOrd, Ord)]
#[serde(untagged)]
enum Identity {
    Text(String),
    Number(i64),
}

impl Identity {
    fn valid(&self) -> bool {
        match self {
            Self::Text(id) => !id.is_empty(),
            Self::Number(id) => id.unsigned_abs() < EXACT,
        }
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Pin {
    id: Identity,
    members: Vec<Identity>,
    scope: String,
    generation: u64,
    source_revision: u64,
    origin: Origin,
}
#[derive(serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "lowercase")]
enum Origin {
    Retained,
    Declared,
}
#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct Mark {
    id: Identity,
    members: Vec<Identity>,
}
#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct View {
    marks: Vec<Mark>,
    scope: String,
    generation: u64,
    source_revision: u64,
    origin: Origin,
}

impl View {
    fn encode<'a>(
        &'a self,
        pin: &Pin,
        ids: &mut BTreeMap<&'a Identity, u32>,
    ) -> Result<Vec<Vec<u32>>, String> {
        if self.scope != pin.scope
            || self.generation != pin.generation
            || self.source_revision >= EXACT
        {
            return Err(
                "invalidField: decision.continuity has a mismatched source or revision".into(),
            );
        }
        let mut names = std::collections::BTreeSet::new();
        let mut marks = Vec::new();
        for mark in &self.marks {
            if !mark.id.valid()
                || !names.insert(&mark.id)
                || !mark.members.iter().all(Identity::valid)
            {
                return Err(
                    "invalidField: invalid contributors or duplicate mark in decision.continuity"
                        .into(),
                );
            }
            marks.push(
                mark.members
                    .iter()
                    .map(|id| {
                        let next = ids.len() as u32;
                        *ids.entry(id).or_insert(next)
                    })
                    .collect(),
            );
        }
        Ok(marks)
    }
}

impl Preserve {
    // Recompute membership from source evidence. In a paired decision
    // the proposed view must still contain every pinned observation.
    fn coverage(&self, registry: &Registry) -> Result<BTreeMap<String, Value>, String> {
        use crate::interaction::ContinuityIndex;
        let pin = &self.pin;
        if pin.scope.trim().is_empty()
            || pin.generation >= EXACT
            || pin.source_revision >= EXACT
            || !pin.id.valid()
            || pin.members.is_empty()
            || !pin.members.iter().all(Identity::valid)
            || pin
                .members
                .iter()
                .collect::<std::collections::BTreeSet<_>>()
                .len()
                != pin.members.len()
        {
            return Err("invalidField: decision.continuity.pin requires distinct source identities and a valid stamp".into());
        }
        let mut evidence = BTreeMap::new();
        let mut ids: BTreeMap<_, _> = pin
            .members
            .iter()
            .enumerate()
            .map(|(i, id)| (id, i as u32))
            .collect();
        let pinned: Vec<_> = (0..pin.members.len() as u32).collect();
        let current = self
            .alongside
            .as_ref()
            .map(|v| v.encode(pin, &mut ids))
            .transpose()?;
        for (chart, view) in &self.views {
            if !registry.charts.iter().any(|c| &c.id == chart) {
                return Err(format!(
                    "unknownValue: decision.continuity.views.{chart} is not registered"
                ));
            }
            let mut marks = view.encode(pin, &mut ids)?;
            let trace = ContinuityIndex::new(&marks)?.trace(&pinned)?;
            let mut receipt = json!({
                "exact": trace.covered == pinned.len(), "covered": trace.covered, "total": pinned.len(),
                "blocked": trace.blocked.len(), "missing": trace.missing.len(),
                "origin": view.origin, "sourceRevision": view.source_revision,
                "pinOrigin": pin.origin, "pinRevision": pin.source_revision, "generation": pin.generation
            });
            if let (Some(existing), Some(context)) = (&current, &self.alongside) {
                marks.extend_from_slice(existing);
                let plan = ContinuityIndex::filter(&marks, &pinned)?;
                let combined = pinned.len() - plan.inseparable.len() - plan.missing.len();
                receipt["exact"] = json!(trace.missing.is_empty() && combined == pinned.len());
                receipt["combined"] = json!({
                    "covered": combined, "rescued": plan.rescued.len(),
                    "inseparable": plan.inseparable.len(), "missing": plan.missing.len(),
                    "alongsideRevision": context.source_revision, "alongsideOrigin": context.origin
                });
            }
            evidence.insert(chart.clone(), receipt);
        }
        Ok(evidence)
    }
}

struct Risk {
    chart: String,
    // Loss relative to the best eligible chart for each possible task.
    losses: Vec<i64>,
}
impl Risk {
    fn worst(&self) -> i64 {
        self.losses.iter().copied().max().unwrap_or(0)
    }
}

// For a fixed tolerance, one bit per task that a chart covers. Solve set
// cover exactly by removing the first uncovered task and all the others the
// same chart covers. The remaining mask is strictly smaller. Only 14 tasks.
fn cover(risks: &[Risk], tolerance: i64) -> Vec<usize> {
    let masks: Vec<usize> = risks
        .iter()
        .map(|risk| {
            risk.losses.iter().enumerate().fold(0, |mask, (i, &loss)| {
                if loss <= tolerance {
                    mask | (1 << i)
                } else {
                    mask
                }
            })
        })
        .collect();
    let all = (1 << risks[0].losses.len()) - 1;
    let mut size = vec![usize::MAX; all + 1];
    let mut choice = vec![0; all + 1];
    size[0] = 0;
    for left in 1..=all {
        let first = left & left.wrapping_neg();
        for (i, &mask) in masks.iter().enumerate() {
            if mask & first == 0 {
                continue;
            }
            let needed = size[left & !mask] + 1;
            if needed < size[left] {
                size[left] = needed;
                choice[left] = i;
            }
        }
    }
    let mut result = Vec::new();
    let mut left = all;
    while left > 0 {
        let i = choice[left];
        result.push(i);
        left &= !masks[i];
    }
    result
}

// A depth-b yes/no policy has at most 2^b terminal charts. Conversely,
// assign each task to a covering chart and bisect those groups. Binary
// search only the losses in the matrix, with no floating-point thresholds.
fn clarify(tasks: &[String], risks: &[Risk], budget: usize) -> Value {
    let best = &risks[0];
    let exact = cover(risks, 0);
    let depth = exact.len().next_power_of_two().ilog2() as usize;
    let mut thresholds: Vec<_> = risks
        .iter()
        .flat_map(|risk| risk.losses.iter().copied())
        .filter(|&value| value <= best.worst())
        .collect();
    thresholds.sort_unstable();
    thresholds.dedup();
    let mut bounds = vec![best.worst()];
    let mut plan = vec![0];
    for questions in 1..=depth {
        let index = thresholds.partition_point(|&loss| cover(risks, loss).len() > (1 << questions));
        let threshold = thresholds[index];
        bounds.push(threshold);
        if questions <= budget {
            plan = cover(risks, threshold);
        }
    }
    let bound = bounds[budget.min(depth)];
    // If one question cannot improve the bound yet, start the shortest
    // zero-regret policy. The current best chart remains available on both sides.
    let split = if plan.len() == 1 { &exact } else { &plan };
    let question = if budget > 0 && split.len() > 1 {
        let mut yes = Vec::new();
        let mut no = Vec::new();
        for (t, name) in tasks.iter().enumerate() {
            let (group, _) = split
                .iter()
                .enumerate()
                .min_by_key(|(_, i)| risks[**i].losses[t])
                .unwrap();
            if group < split.len().div_ceil(2) {
                yes.push(name);
            } else {
                no.push(name);
            }
        }
        json!({"yes":yes, "no":no, "remainingQuestions":budget-1})
    } else {
        Value::Null
    };
    json!({
        "possibleTasks": tasks, "questions": budget, "bestNow":best.chart, "worstRegret":best.worst(),
        "guaranteedRegret":bound,"regretByQuestions":bounds,"questionsToZero":depth,
        "menu":plan.iter().map(|&i| &risks[i].chart).collect::<Vec<_>>(),
        "nextQuestion": question
    })
}

fn utility(scored: &Scored, task: &str) -> i64 {
    let value = scored
        .scores
        .iter()
        .find(|(id, _)| *id == task)
        .map_or(0, |(_, v)| *v);
    if value == 0 {
        0
    } else {
        (100 * value + scored.priorities + scored.audience).max(0)
    }
}

fn decide(
    decision: &Decision,
    fitting: &mut Vec<Scored>,
    refused: &mut Vec<Value>,
    registry: &Registry,
) -> Result<(Value, BTreeMap<String, Value>), String> {
    let evidence = decision
        .continuity
        .as_ref()
        .map(|c| c.coverage(registry))
        .transpose()?;
    if let Some(proofs) = &evidence {
        fitting.retain(|s| {
            let chart = &s.chart.id;
            let coverage = proofs.get(chart);
            if coverage.is_some_and(|e| e["exact"] == true) {
                return true;
            }
            let reason = match coverage {
                None => "No contributor evidence for this chart.",
                Some(c) if c["missing"] != 0 => "This view omits pinned observations.",
                Some(c) if c.get("combined").is_some() => {
                    "The two views cannot isolate the pinned group."
                }
                _ => "Whole marks cannot recover every pinned record.",
            };
            refused.push(json!({"chart":chart,"reasons":[reason],"continuity":coverage}));
            false
        });
    }
    let tasks = match &decision.possible_tasks {
        Some(tasks) => tasks.clone(),
        None => vocabulary()
            .tasks
            .iter()
            .filter(|t| fitting.iter().any(|s| utility(s, t.id) > 0))
            .map(|t| t.id.to_owned())
            .collect(),
    };
    if decision.possible_tasks.is_none() && tasks.is_empty() {
        return Err(
            "unavailableTask: no eligible chart serves a task under the supplied constraints"
                .into(),
        );
    }
    let mut names = std::collections::BTreeSet::new();
    if tasks.is_empty()
        || tasks.len() > 1 << MAX_QUESTIONS
        || tasks
            .iter()
            .any(|t| !vocabulary().tasks.iter().any(|known| known.id == t) || !names.insert(t))
    {
        return Err(
            "invalidField: decision.possibleTasks needs distinct, supported task IDs".into(),
        );
    }
    let mut optima = Vec::new();
    let mut witnesses = Vec::new();
    for task in &tasks {
        let best = fitting
            .iter()
            .enumerate()
            .max_by_key(|(i, s)| (utility(s, task), std::cmp::Reverse(*i)));
        let Some((_, winner)) = best.filter(|(_, s)| utility(s, task) > 0) else {
            return Err(format!("unavailableTask: no eligible chart serves {task}"));
        };
        optima.push(utility(winner, task));
        witnesses.push(json!({"task":task,"chart":winner.chart.id,"score":utility(winner,task)}));
    }
    let mut risks: Vec<Risk> = fitting
        .iter()
        .filter(|s| tasks.iter().any(|t| utility(s, t) > 0))
        .map(|s| Risk {
            chart: s.chart.id.clone(),
            losses: tasks
                .iter()
                .zip(&optima)
                .map(|(task, opt)| opt - utility(s, task))
                .collect(),
        })
        .collect();
    risks.sort_by_key(|r| (r.worst(), r.losses.iter().sum::<i64>()));
    let mut report = clarify(&tasks, &risks, decision.questions);
    report["optima"] = json!(witnesses);
    let mut details = BTreeMap::new();
    for risk in &risks {
        let worst = risk.losses.iter().position(|&v| v == risk.worst()).unwrap();
        let mut detail = json!({"losses":risk.losses, "worstRegret":risk.worst(),
            "worstTask":tasks[worst], "alternative":witnesses[worst]["chart"]});
        if let Some(proofs) = &evidence {
            detail["continuity"] = proofs[&risk.chart].clone();
        }
        details.insert(risk.chart.clone(), detail);
    }
    fitting.retain(|s| details.contains_key(&s.chart.id));
    fitting.sort_by_key(|s| risks.iter().position(|r| r.chart == s.chart.id).unwrap());
    Ok((report, details))
}

struct Request {
    decision: Option<Decision>,
    shape: Shape,
    intent: Option<Intent>,
    charts: Option<Vec<String>>,
    limit: usize,
}

fn request(bytes: &[u8], registry: &Registry) -> Result<Request, String> {
    if bytes.len() > MAX_INPUT_BYTES {
        return Err(format!(
            "inputTooLarge: expected at most {MAX_INPUT_BYTES} bytes"
        ));
    }
    let root: Value =
        serde_json::from_slice(bytes).map_err(|error| format!("invalidInput: {error}"))?;
    let read = || -> Result<Request, IntentError> {
        let stated = members(&root, "")?;
        if let Some(key) = stated.keys().find(|key| {
            !["version", "data", "intent", "charts", "limit", "decision"].contains(&key.as_str())
        }) {
            return refuse(
                "unknownField",
                key.as_str(),
                "not part of a version 1 recommendation request",
            );
        }
        if stated.get("version") != Some(&json!(1)) {
            return refuse("invalidField", "version", "expected 1");
        }
        let Some(data) = stated.get("data") else {
            return refuse("missingField", "data", "expected the shape of the data");
        };
        let charts = match stated.get("charts") {
            None => None,
            Some(Value::Array(ids)) if ids.len() <= registry.charts.len() => {
                let mut allowed = Vec::new();
                for (index, id) in ids.iter().enumerate() {
                    match id
                        .as_str()
                        .filter(|id| registry.charts.iter().any(|chart| chart.id == *id))
                    {
                        Some(id) => allowed.push(id.to_owned()),
                        None => {
                            return refuse(
                                "unknownValue",
                                format!("charts[{index}]"),
                                "expected a chart ID from the registry",
                            )
                        }
                    }
                }
                Some(allowed)
            }
            Some(_) => return refuse("invalidField", "charts", "expected a list of chart IDs"),
        };
        let limit = match stated.get("limit") {
            None => USUAL_RECOMMENDATIONS,
            Some(limit) => match limit.as_u64() {
                Some(limit @ 1..) if limit <= MAX_RECOMMENDATIONS as u64 => limit as usize,
                _ => {
                    return refuse(
                        "invalidField",
                        "limit",
                        format!("expected a whole number from 1 to {MAX_RECOMMENDATIONS}"),
                    )
                }
            },
        };
        let decision = stated
            .get("decision")
            .map(|value| {
                let spec: Decision = serde_json::from_value(value.clone())
                    .map_err(|e| IntentError::new("invalidField", "decision", e.to_string()))?;
                if spec.questions > MAX_QUESTIONS
                    || value.get("possibleTasks").is_some_and(Value::is_null)
                    || value.get("continuity").is_some_and(Value::is_null)
                {
                    return refuse(
                        "invalidField",
                        "decision",
                        "omit unknown values and use zero to four questions",
                    );
                }
                Ok(spec)
            })
            .transpose()?;
        Ok(Request {
            decision,
            shape: shape(data, registry)?,
            intent: stated
                .get("intent")
                .map(|intent| Intent::read(intent, "intent"))
                .transpose()?,
            charts,
            limit,
        })
    };
    read().map_err(|error| error.to_string())
}

/// Rank the charts that can draw the declared data for the stated intent.
pub fn recommend_json(bytes: &[u8]) -> Result<Value, String> {
    let registry = registry();
    let request = request(bytes, registry)?;
    let none = Intent::default();
    let intent = request.intent.as_ref().unwrap_or(&none);
    let basis = basis(intent, &request.shape, registry);
    let allowed = |chart: &&Chart| {
        request
            .charts
            .as_ref()
            .is_none_or(|ids| ids.contains(&chart.id))
    };
    let mut fitting = Vec::new();
    let mut refused = Vec::new();
    for chart in registry.charts.iter().filter(allowed) {
        let reasons = chart.refusals(&request.shape);
        if reasons.is_empty() {
            fitting.push(score(chart, &request.shape, intent, &basis, registry));
        } else {
            refused.push(json!({ "chart": chart.id, "reasons": reasons }));
        }
    }
    // Higher score first, then the more accurate chart, then the more
    // familiar one, then registry order. The sort is stable.
    fitting.sort_by(|a, b| {
        let key = |scored: &Scored| (scored.total(), scored.chart.accuracy, scored.familiarity);
        key(b).cmp(&key(a))
    });
    let mut details = BTreeMap::new();
    let mut decision_report = None;
    if let Some(decision) = &request.decision {
        if intent
            .purpose
            .as_ref()
            .is_some_and(|p| !p.intents.is_empty())
        {
            return Err("invalidField: use decision.possibleTasks for alternatives or purpose.intents for known simultaneous goals".into());
        }
        let (report, ranking) = decide(decision, &mut fitting, &mut refused, registry)?;
        decision_report = Some(report);
        details = ranking;
    }
    let recommendations: Vec<Value> = fitting
        .iter()
        // A chart that serves none of the tasks is not offered, whatever
        // else speaks for it. Priorities and audience order the ones that do.
        .filter(|scored| request.decision.is_some() || (scored.tasks > 0 && scored.total() > 0))
        .take(request.limit)
        .map(|scored| {
            let chart = scored.chart;
            let readings: Vec<&str> = chart.readings.iter().map(|aim| aim.id()).collect();
            let mut entry = json!({
                "chart": chart.id,
                "label": chart.label,
                "owner": chart.owner,
                "score": scored.total(),
                "parts": { "tasks": scored.tasks, "priorities": scored.priorities, "audience": scored.audience },
                "tasks": scores_json(&scored.scores),
                "rubric": { "familiarity": scored.familiarity, "accuracy": chart.accuracy, "precision": chart.precision },
                "readings": readings,
                "reasons": scored.reasons,
                "caveats": chart.caveats(&request.shape),
            });
            if let Some(detail) = details.get(&chart.id) {
                entry["decision"] = detail.clone();
                entry["reasons"].as_array_mut().unwrap().push(json!(format!(
                    "Worst loss against the best eligible chart is {} hundredths for {}.",
                    detail["worstRegret"], detail["worstTask"].as_str().unwrap())));
            }
            if let Some(component) = &chart.component {
                entry["source"] = json!(component);
            }
            entry
        })
        .collect();
    let wanted: Vec<&str> = intent
        .priorities
        .iter()
        .map(|priority| priority.aim.id())
        .collect();
    let mut answer = json!({
        "version": registry.version,
        "basis": {
            "purpose": if basis.from == "tasks" { "stated" } else { "unknown" },
            "from": basis.from,
            "tasks": basis.weights.iter().map(|(task, weight)| json!({ "id": task, "weight": weight })).collect::<Vec<_>>(),
            "priorities": wanted,
        },
        "recommendations": recommendations,
        "refused": refused,
    });
    if let Some(report) = decision_report {
        answer["basis"]["ranking"] = json!("minimax-regret");
        answer["decision"] = report;
    }
    if let Some(stated) = &request.intent {
        // The intent as stated, with what is unknown recorded as unknown.
        let mut receipt = super::receipt(stated, &[]);
        if let Some(receipt) = receipt.as_object_mut() {
            receipt.remove("aims");
        }
        answer["intent"] = receipt;
        if let Some(audience) = &stated.audience {
            if request.decision.is_none() {
                answer["stretch"] = stretch(&fitting, audience, registry).into();
            }
            if audience
                .reception_modality
                .is_some_and(|modality| modality != "visual")
            {
                answer["basis"]["receptionModality"] =
                    json!("Carried and reported. No chart is scored on how it is received yet.");
            }
        }
    }
    Ok(answer)
}

/// Charts worth trying that the audience does not know well: the audience
/// wants more of them, or they score close to the best chart it does know.
fn stretch(fitting: &[Scored], audience: &Audience, registry: &Registry) -> Vec<Value> {
    // At least one point before any audience adjustment.
    let baseline: Vec<&Scored> = fitting
        .iter()
        .filter(|scored| scored.tasks > 0 && scored.unbiased() >= 100)
        .collect();
    let familiar = baseline
        .iter()
        .filter(|scored| scored.familiarity >= registry.familiar)
        .max_by_key(|scored| scored.unbiased());
    let ceiling = match audience.exposure_level {
        Some(2) => registry.ceiling_at_full_exposure,
        _ => registry.ceiling,
    };
    let mut picks: Vec<&&Scored> = baseline
        .iter()
        .filter(|scored| scored.familiarity <= ceiling)
        .filter(|scored| {
            let wanted = scored
                .chart
                .stated(&audience.targets)
                .is_some_and(|target| target.direction == Direction::Increase);
            wanted
                || familiar.is_none_or(|familiar| {
                    familiar.unbiased() - scored.unbiased() <= registry.tolerance
                })
        })
        .collect();
    picks.sort_by_key(|scored| std::cmp::Reverse(scored.unbiased()));
    let picks = picks.into_iter().take(MAX_STRETCH);
    picks
        .map(|scored| {
            let chart = scored.chart;
            let target = chart.stated(&audience.targets);
            let rationale = match (target, familiar) {
                (Some(target), _)
                    if target.direction == Direction::Increase || target.reason.is_some() =>
                {
                    target_reason(audience, target.direction, target.reason.as_deref())
                }
                (_, Some(familiar)) => format!(
                    "{} fits this data and scores close to {}, which the audience knows well.",
                    chart.label, familiar.chart.label
                ),
                _ => format!(
                    "{} fits this data and would widen what the audience reads.",
                    chart.label
                ),
            };
            let mut pick = json!({
                "chart": chart.id,
                "label": chart.label,
                "score": scored.unbiased(),
                "familiarity": scored.familiarity,
                "rationale": rationale,
            });
            if let Some(familiar) = familiar {
                pick["replacing"] = json!(familiar.chart.id);
            }
            pick
        })
        .collect()
}

/// Every chart against one data shape: whether it fits, why not, and each
/// task score. This is the registry evaluated, with no intent and no ranking.
pub fn explain_json(bytes: &[u8]) -> Result<Value, String> {
    let registry = registry();
    let request = request(bytes, registry)?;
    if request.decision.is_some() {
        return Err("invalidField: decision requires recommend".into());
    }
    let shape = &request.shape;
    let charts: Vec<Value> = registry
        .charts
        .iter()
        .map(|chart| {
            let reasons = chart.refusals(shape);
            let mut entry = json!({ "chart": chart.id, "fits": reasons.is_empty() });
            if reasons.is_empty() {
                entry["tasks"] = scores_json(&chart.scores(shape));
                entry["caveats"] = chart.caveats(shape).into();
            } else {
                entry["reasons"] = reasons.into();
            }
            entry
        })
        .collect();
    let unstated = basis(&Intent::default(), shape, registry);
    Ok(json!({
        "version": registry.version,
        "charts": charts,
        "unstatedPurpose": {
            "from": unstated.from,
            "weights": unstated.weights.iter().map(|(task, weight)| json!({ "id": task, "weight": weight })).collect::<Vec<_>>(),
        },
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn recommend(request: Value) -> Value {
        recommend_json(request.to_string().as_bytes()).unwrap()
    }

    #[test]
    fn all_small_loss_matrices_agree_with_explicit_adaptive_questions() {
        // Each task awards a point to any nonempty subset of three charts.
        // Independently try every yes/no partition and both continuations.
        fn brute(risks: &[Risk], tasks: u32, depth: usize) -> i64 {
            let immediate = risks
                .iter()
                .map(|r| {
                    (0..3)
                        .filter(|t| tasks & (1 << t) != 0)
                        .map(|t| r.losses[t])
                        .max()
                        .unwrap_or(0)
                })
                .min()
                .unwrap();
            if depth == 0 || immediate == 0 {
                return immediate;
            }
            (1..tasks)
                .filter(|&part| part & tasks == part)
                .map(|part| {
                    brute(risks, part, depth - 1).max(brute(risks, tasks ^ part, depth - 1))
                })
                .min()
                .unwrap_or(immediate)
        }
        let tasks = ["0".into(), "1".into(), "2".into()];
        for a in 1..8 {
            for b in 1..8 {
                for c in 1..8 {
                    let mut risks: Vec<_> = (0..3)
                        .map(|i| Risk {
                            chart: i.to_string(),
                            losses: [a, b, c]
                                .iter()
                                .map(|m| if m & (1 << i) == 0 { 1 } else { 0 })
                                .collect(),
                        })
                        .collect();
                    risks.sort_by_key(Risk::worst);
                    for depth in 0..=2 {
                        let answer = clarify(&tasks, &risks, depth);
                        let bound = brute(&risks, 7, depth);
                        assert_eq!(answer["guaranteedRegret"], bound);
                        if depth > 0 && risks[0].worst() > 0 {
                            let q = &answer["nextQuestion"];
                            let mask = |key: &str| {
                                q[key].as_array().unwrap().iter().fold(0u32, |set, t| {
                                    set | (1 << t.as_str().unwrap().parse::<usize>().unwrap())
                                })
                            };
                            let (yes, no) = (mask("yes"), mask("no"));
                            assert!(yes > 0 && no > 0 && yes | no == 7 && yes & no == 0);
                            assert_eq!(
                                brute(&risks, yes, depth - 1).max(brute(&risks, no, depth - 1)),
                                bound
                            );
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn decisions_use_the_entire_feasible_registry_before_truncation() {
        let mut input = json!({"version":1,"limit":1,
          "data":{"kind":"table","rows":8,"x":"ordered","distinctX":8,"measures":2,"series":1},
          "charts":["line","scatter","connected-scatterplot"],
          "decision":{"possibleTasks":["trend","correlation","outlier-detection"]}});
        let first = recommend(input.clone());
        let d = &first["decision"];
        assert_eq!(d["regretByQuestions"], json!([300, 100, 0]));
        assert_eq!(order(&first), ["line"]);
        assert_eq!(d["menu"], json!(["line", "scatter"]));
        input["decision"]["possibleTasks"] = d["nextQuestion"]["no"].clone();
        let second = recommend(input.clone());
        assert_eq!(order(&second), ["scatter"]);
        assert_eq!(second["decision"]["worstRegret"], 100);
        input["decision"]["possibleTasks"] = json!(["correlation"]);
        let last = recommend(input.clone());
        assert_eq!(order(&last), ["connected-scatterplot"]);
        assert_eq!(last["decision"]["worstRegret"], 0);
        assert!(last["decision"]["nextQuestion"].is_null());
        for bad in [
            json!({"questions":5}),
            json!({"questions":-1}),
            json!({"possibleTasks":null}),
            json!({"possibleTasks":[]}),
            json!({"possibleTasks":["trend","trend"]}),
            json!({"possibleTasks":["flow"]}),
            json!({"possibleTasks":["unknown"]}),
            json!({"other":true}),
        ] {
            input["decision"] = bad;
            assert!(recommend_json(input.to_string().as_bytes()).is_err());
        }
    }

    #[test]
    fn a_safe_candidate_beats_a_better_rubric_with_mixed_contributors() {
        let mut input = json!({"version":1,"data":{"kind":"table","rows":12,"x":"ordered","distinctX":12,"measures":2},
        "charts":["line","scatter","histogram"],
        "decision":{"possibleTasks":["outlier-detection"],"continuity":{
          "pin":{"id":"start","members":[7,"7"],"scope":"tickets","generation":1,"sourceRevision":0,"origin":"retained"},
          "views":{
            "scatter":{"scope":"tickets","generation":1,"sourceRevision":1,"origin":"declared",
              "marks":[{"id":"mixed","members":[7,8]},{"id":"b","members":["7"]}]},
            "line":{"scope":"tickets","generation":1,"sourceRevision":2,"origin":"declared",
              "marks":[{"id":"a","members":[7]},{"id":"b","members":["7"]}]}
          }}}});
        let safe = recommend(input.clone());
        assert_eq!(order(&safe), ["line"]);
        assert_eq!(
            safe["recommendations"][0]["decision"]["continuity"]["covered"],
            2
        );
        assert_eq!(safe["refused"].as_array().unwrap().len(), 2);
        let refusal = safe["refused"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["chart"] == "scatter")
            .unwrap();
        assert_eq!(refusal["continuity"]["blocked"], 1);
        input["decision"]["continuity"]["views"]["scatter"]["generation"] = json!(2);
        assert!(recommend_json(input.to_string().as_bytes())
            .unwrap_err()
            .contains("mismatched source"));
    }

    #[test]
    fn the_next_chart_can_supply_exactly_the_missing_distinction() {
        let view = |ids: Value| {
            json!({"scope":"tickets","generation":0,"sourceRevision":1,
            "origin":"declared","marks":[{"id":"cell","members":ids}]})
        };
        let mut input = json!({"version":1,"data":{"kind":"table","rows":12,"x":"ordered","distinctX":12,"measures":2},
        "charts":["histogram","scatter","line"],
        "decision":{"possibleTasks":["outlier-detection"],"continuity":{
          "pin":{"id":"queue","members":["B"],"scope":"tickets","generation":0,"sourceRevision":0,"origin":"retained"},
          "alongside":view(json!(["B","E"])),
          "views":{"histogram":view(json!(["B","F"])),"scatter":view(json!(["B","E"])),
            "line":view(json!(["F"]))}
        }}});
        let pair = recommend(input.clone());
        assert_eq!(order(&pair), ["histogram"]);
        let receipt = &pair["recommendations"][0]["decision"]["continuity"];
        assert_eq!(receipt["covered"], 0);
        assert_eq!(receipt["combined"]["rescued"], 1);
        assert_eq!(receipt["exact"], true);
        input["decision"]["continuity"]["alongside"] = view(json!(["B"]));
        let still_visible = recommend(input);
        assert!(!order(&still_visible).contains(&"line"));
    }

    fn order(answer: &Value) -> Vec<&str> {
        let picks = answer["recommendations"].as_array().unwrap();
        picks
            .iter()
            .map(|pick| pick["chart"].as_str().unwrap())
            .collect()
    }

    fn series() -> Value {
        json!({ "kind": "table", "rows": 48, "x": "time", "distinctX": 12, "measures": 1, "series": 4 })
    }

    fn categories() -> Value {
        json!({ "kind": "table", "rows": 6, "measures": 1, "categoryFields": 1, "categories": 6 })
    }

    #[test]
    fn the_registry_loads_and_names_only_known_words() {
        let registry = registry();
        assert_eq!(registry.version, 1);
        assert!(registry.charts.len() >= 16);
        for chart in &registry.charts {
            assert!(registry.data.contains_key(&chart.data), "{}", chart.id);
            assert!(!chart.tasks.is_empty(), "{}", chart.id);
            assert!(!chart.readings.is_empty(), "{}", chart.id);
        }
    }

    #[test]
    fn a_stated_task_ranks_the_chart_that_serves_it() {
        let trend = recommend(json!({ "version": 1, "data": series(),
            "intent": { "purpose": { "intents": [{ "id": "trend" }] } } }));
        assert_eq!(order(&trend)[0], "line");
        assert_eq!(
            trend["basis"],
            json!({ "purpose": "stated", "from": "tasks",
            "tasks": [{ "id": "trend", "weight": 1 }], "priorities": [] })
        );
        assert_eq!(trend["recommendations"][0]["score"], 500);
        assert_eq!(
            trend["recommendations"][0]["reasons"],
            json!(["Serves trend at 5 of 5."])
        );
        let rank = recommend(json!({ "version": 1, "data": categories(),
            "intent": { "purpose": { "intents": [{ "id": "rank" }] } } }));
        // A dot plot ranks as well. The bar chart is the more familiar of the two.
        assert_eq!(order(&rank), ["bar", "dot", "radar", "word-cloud", "pie"]);
        let lookup = recommend(json!({ "version": 1, "data": categories(),
            "intent": { "purpose": { "intents": [{ "id": "lookup" }] } } }));
        assert_eq!(order(&lookup), ["table"]);
    }

    #[test]
    fn a_primary_task_counts_double() {
        let both = |first: &str, second: &str| {
            recommend(json!({ "version": 1,
                "data": { "kind": "table", "rows": 40, "x": "unordered", "measures": 1, "categoryFields": 1, "categories": 4 },
                "intent": { "purpose": { "intents": [
                    { "id": "correlation", "strength": first }, { "id": "rank", "strength": second }] } } }))
        };
        // Scatter serves correlation at 5 and rank at 1. Bar serves rank at 5.
        let relating = both("primary", "secondary");
        assert_eq!(order(&relating)[0], "scatter");
        assert_eq!(relating["recommendations"][0]["parts"]["tasks"], 367);
        assert_eq!(order(&both("secondary", "primary"))[0], "bar");
    }

    #[test]
    fn an_unstated_purpose_is_ranked_by_data_shape_and_called_unknown() {
        let answer = recommend(json!({ "version": 1, "data": series() }));
        assert_eq!(answer["basis"]["purpose"], "unknown");
        assert_eq!(answer["basis"]["from"], "data-shape");
        let weights = answer["basis"]["tasks"].as_array().unwrap();
        assert!(weights.contains(&json!({ "id": "trend", "weight": 6 })));
        assert!(weights.contains(&json!({ "id": "compare-series", "weight": 4 })));
        assert_eq!(order(&answer)[0], "line");
        assert!(answer.get("intent").is_none());
        let stated = recommend(json!({ "version": 1, "data": series(), "intent": {} }));
        assert_eq!(
            stated["intent"]["fieldStatus"]["purpose.intents"]["status"],
            "unknown"
        );
        assert_eq!(stated["recommendations"], answer["recommendations"]);
        // An intent ID outside the vocabulary drives nothing and is listed.
        let foreign = recommend(json!({ "version": 1, "data": series(),
            "intent": { "purpose": { "intents": [{ "id": "team-health" }] } } }));
        assert_eq!(foreign["basis"]["purpose"], "unknown");
        assert_eq!(foreign["intent"]["unrecognised"], json!(["team-health"]));
        assert_eq!(foreign["recommendations"], answer["recommendations"]);
        // A network has no shape weights: the mean of the nonzero scores ranks it.
        let network = recommend(
            json!({ "version": 1, "data": { "kind": "network", "nodes": 9, "links": 14 } }),
        );
        assert_eq!(network["basis"]["from"], "task-scores");
        assert_eq!(order(&network)[0], "sankey");
    }

    #[test]
    fn a_chart_the_data_cannot_support_is_refused_with_every_reason() {
        let answer = recommend(
            json!({ "version": 1, "data": { "kind": "table", "rows": 1, "measures": 1 } }),
        );
        let refused = answer["refused"].as_array().unwrap();
        let line = refused
            .iter()
            .find(|entry| entry["chart"] == "line")
            .unwrap();
        assert_eq!(line["reasons"].as_array().unwrap().len(), 2);
        let force = refused
            .iter()
            .find(|entry| entry["chart"] == "force")
            .unwrap();
        assert_eq!(
            force["reasons"],
            json!(["The chart draws another kind of data."])
        );
        assert_eq!(order(&answer), ["table", "gauge"]);
        // An undeclared optional fact refuses nothing. A declared one can.
        let bins = |distinct: Option<u64>| {
            let mut data = json!({ "kind": "table", "rows": 200, "measures": 1 });
            if let Some(distinct) = distinct {
                data["distinctValues"] = distinct.into();
            }
            let answer = recommend(json!({ "version": 1, "data": data, "charts": ["histogram"] }));
            order(&answer).len()
        };
        assert_eq!((bins(None), bins(Some(40)), bins(Some(3))), (1, 1, 0));
    }

    #[test]
    fn stated_priorities_favour_the_charts_that_carry_them() {
        let data = json!({ "kind": "hierarchy", "nodes": 30 });
        let plain = recommend(json!({ "version": 1, "data": data,
            "intent": { "purpose": { "intents": [{ "id": "hierarchy" }] } } }));
        assert_eq!(order(&plain)[0], "tree");
        let parts = recommend(json!({ "version": 1, "data": data,
            "intent": { "purpose": { "intents": [{ "id": "hierarchy" }] }, "priorities": ["parts", "separation"] } }));
        assert_eq!(order(&parts)[0], "treemap");
        let treemap = &parts["recommendations"][0];
        assert_eq!(
            treemap["parts"],
            json!({ "tasks": 400, "priorities": 200, "audience": 0 })
        );
        assert_eq!(
            treemap["reasons"],
            json!(["Serves hierarchy at 4 of 5.", "Carries parts."])
        );
        let tree = parts["recommendations"]
            .as_array()
            .unwrap()
            .iter()
            .find(|pick| pick["chart"] == "tree")
            .unwrap();
        assert_eq!(tree["reasons"][1], "Does not carry parts.");
        // The first priority weighs twice the second.
        let two = recommend(
            json!({ "version": 1, "data": data, "intent": { "priorities": ["connections", "parts"] } }),
        );
        let pick = |id: &str| {
            two["recommendations"]
                .as_array()
                .unwrap()
                .iter()
                .find(|pick| pick["chart"] == id)
                .unwrap()["parts"]["priorities"]
                .clone()
        };
        assert_eq!((pick("tree"), pick("treemap")), (json!(133), json!(67)));
    }

    #[test]
    fn an_audience_moves_scores_and_says_why() {
        let request = |audience: Value| {
            recommend(
                json!({ "version": 1, "data": { "kind": "network", "nodes": 9, "links": 14 },
                "intent": { "purpose": { "intents": [{ "id": "flow" }] }, "audience": audience } }),
            )
        };
        let plain = request(json!({}));
        assert_eq!(order(&plain), ["sankey", "chord", "force"]);
        let moved = request(
            json!({ "name": "Field operations", "familiarity": { "sankey": 1, "ChordDiagram": 5 },
            "targets": { "force": { "direction": "increase", "weight": 2, "reason": "The team is learning to read networks." } } }),
        );
        // Chord and force tie at 500. The chart the audience knows better comes first.
        assert_eq!(order(&moved), ["chord", "force", "sankey"]);
        let force = &moved["recommendations"][1];
        assert_eq!(
            force["parts"],
            json!({ "tasks": 300, "priorities": 0, "audience": 200 })
        );
        assert_eq!(
            force["reasons"][1],
            "Field operations: The team is learning to read networks."
        );
        // A portable profile keyed by the Semiotic 3 component name applies.
        let chord = &moved["recommendations"][0];
        assert_eq!(chord["parts"]["audience"], 100);
        assert_eq!(chord["rubric"]["familiarity"], 5);
        assert_eq!(chord["reasons"][1], "Field operations: familiarity 5 of 5.");
        assert_eq!(moved["recommendations"][2]["parts"]["audience"], -100);
    }

    #[test]
    fn stretch_picks_are_a_separate_list() {
        let request = |audience: Value| {
            recommend(
                json!({ "version": 1, "data": { "kind": "hierarchy", "nodes": 30 },
                "intent": { "purpose": { "intents": [{ "id": "hierarchy" }] }, "audience": audience } }),
            )
        };
        // Tree and treemap are well known. Circle pack is within reach of them.
        let answer = request(json!({}));
        let stretch = answer["stretch"].as_array().unwrap();
        assert_eq!(stretch.len(), 1);
        assert_eq!(stretch[0]["chart"], "circlepack");
        assert_eq!(stretch[0]["replacing"], "tree");
        assert_eq!(order(&answer), ["tree", "treemap", "circlepack", "orbit"]);
        // A chart the audience wants more of is offered even when it scores far below.
        let wanted = request(json!({ "targets": { "orbit": { "direction": "increase" } } }));
        let ids: Vec<_> = wanted["stretch"]
            .as_array()
            .unwrap()
            .iter()
            .map(|pick| pick["chart"].clone())
            .collect();
        assert_eq!(ids, [json!("circlepack"), json!("orbit")]);
        assert_eq!(
            wanted["stretch"][1]["rationale"],
            "The audience wants to use this chart more."
        );
        // No audience, no stretch list.
        let none = recommend(json!({ "version": 1, "data": { "kind": "hierarchy", "nodes": 30 } }));
        assert!(none.get("stretch").is_none());
    }

    #[test]
    fn the_answer_is_the_same_every_time_and_bounded() {
        let request = json!({ "version": 1, "data": series(), "limit": 2,
            "intent": { "priorities": ["groups"], "audience": { "receptionModality": "agent" } } });
        let first = recommend(request.clone());
        assert_eq!(first, recommend(request));
        assert_eq!(first["recommendations"].as_array().unwrap().len(), 2);
        assert!(first["basis"]["receptionModality"].is_string());
    }

    #[test]
    fn a_malformed_request_is_refused_at_the_member_that_is_wrong() {
        for (request, message) in [
            (json!({ "data": series() }), "invalidField at version"),
            (json!({ "version": 1 }), "missingField at data"),
            (
                json!({ "version": 1, "data": {} }),
                "missingField at data.kind",
            ),
            (
                json!({ "version": 1, "data": { "kind": "image" } }),
                "unknownValue at data.kind",
            ),
            (
                json!({ "version": 1, "data": { "kind": "table", "nodes": 3 } }),
                "unknownFact at data.nodes",
            ),
            (
                json!({ "version": 1, "data": { "kind": "table", "rows": -1 } }),
                "invalidFact at data.rows",
            ),
            (
                json!({ "version": 1, "data": { "kind": "table", "rows": 1.5 } }),
                "invalidFact at data.rows",
            ),
            (
                json!({ "version": 1, "data": { "kind": "table", "x": "sorted" } }),
                "invalidFact at data.x",
            ),
            (
                json!({ "version": 1, "data": { "kind": "table", "repeatedX": 1 } }),
                "invalidFact at data.repeatedX",
            ),
            (
                json!({ "version": 1, "data": series(), "charts": ["sunburst"] }),
                "unknownValue at charts[0]",
            ),
            (
                json!({ "version": 1, "data": series(), "limit": 0 }),
                "invalidField at limit",
            ),
            (
                json!({ "version": 1, "data": series(), "rows": [] }),
                "unknownField at rows",
            ),
            (
                json!({ "version": 1, "data": series(), "intent": { "priorities": ["edges"] } }),
                "unknownAim at intent.priorities[0]",
            ),
        ] {
            let error = recommend_json(request.to_string().as_bytes()).unwrap_err();
            assert!(error.starts_with(message), "{error}");
        }
        assert!(recommend_json(&vec![b' '; MAX_INPUT_BYTES + 1])
            .unwrap_err()
            .starts_with("inputTooLarge"));
        assert!(recommend_json(b"{")
            .unwrap_err()
            .starts_with("invalidInput"));
    }

    #[test]
    fn explain_reports_every_chart_against_the_shape() {
        let answer = explain_json(
            json!({ "version": 1, "data": series() })
                .to_string()
                .as_bytes(),
        )
        .unwrap();
        let charts = answer["charts"].as_array().unwrap();
        assert_eq!(charts.len(), registry().charts.len());
        let line = charts
            .iter()
            .find(|chart| chart["chart"] == "line")
            .unwrap();
        assert_eq!(
            line["tasks"],
            json!({ "change-detection": 4, "compare-series": 4, "correlation": 2, "outlier-detection": 2, "trend": 5 })
        );
        let bar = charts.iter().find(|chart| chart["chart"] == "bar").unwrap();
        assert_eq!(bar["fits"], false);
        assert_eq!(answer["unstatedPurpose"]["from"], "data-shape");
    }
}
