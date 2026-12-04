//! What a chart did with an intent: the purpose as stated, and for each aim
//! the levers that were set and the measure they bought.
use super::model::{Audience, Direction, From, Intent, Purpose, StatedAim};
use super::Aim;
use serde_json::{json, Map, Value};

/// What happened to one aim.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    /// Intent chose the value of at least one lever.
    Set,
    /// The request set the lever itself. The author's value stands.
    Overridden,
    /// A lever that takes one value serves this aim, and an earlier aim
    /// chose a different value for it.
    Yielded,
    /// A setting serves this aim and intent does not choose it on this
    /// chart. The value in force is shown, and the author can set it.
    Manual,
    /// The chart shows this reading and has no setting that trades it.
    Fixed,
    /// The view has no evidence for this reading.
    Absent,
}

impl Status {
    fn id(self) -> &'static str {
        match self {
            Self::Set => "set",
            Self::Overridden => "overridden",
            Self::Yielded => "yielded",
            Self::Manual => "manual",
            Self::Fixed => "fixed",
            Self::Absent => "absent",
        }
    }
}

/// A measure of the chosen drawing beside the best value known for it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Measure {
    pub measure: String,
    pub value: u64,
    /// The best value among the drawings compared, or a proved minimum.
    /// `None` when nothing bounds this measure by itself.
    pub best: Option<u64>,
    /// The worst value among the drawings compared.
    pub worst: Option<u64>,
    /// `best` is a bound that holds for every drawing, not only those compared.
    pub proved: bool,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Entry {
    pub aim: Aim,
    pub from: From,
    pub rationale: Option<String>,
    pub status: Status,
    pub reason: Option<String>,
    pub levers: Vec<(String, Value)>,
    pub measures: Vec<Measure>,
}

impl Entry {
    pub fn new(stated: &StatedAim, status: Status) -> Self {
        Self {
            aim: stated.aim,
            from: stated.from,
            rationale: stated.rationale.clone(),
            status,
            reason: None,
            levers: Vec::new(),
            measures: Vec::new(),
        }
    }

    /// An aim that no setting of the chart serves. A reading the chart shows
    /// is fixed, one it does not show is absent for the reason in `missing`,
    /// and a condition is fixed because it is no layer's to show.
    pub fn unserved(stated: &StatedAim, witnessed: bool, missing: &str) -> Self {
        if witnessed {
            Self::new(stated, Status::Fixed)
                .because("The chart shows this reading and has no setting that trades it.")
        } else if stated.aim.is_reading() {
            Self::new(stated, Status::Absent).because(missing)
        } else {
            Self::new(stated, Status::Fixed).because("The chart has no setting for this condition.")
        }
    }

    pub fn because(mut self, reason: impl Into<String>) -> Self {
        self.reason = Some(reason.into());
        self
    }

    /// `best` when every measure of this aim is at the best value known.
    /// Nothing is said when a measure has no best value of its own.
    pub fn outcome(&self) -> Option<&'static str> {
        if self.measures.is_empty() {
            return None;
        }
        let mut best = true;
        for measure in &self.measures {
            best &= measure.value <= measure.best?;
        }
        Some(if best { "best" } else { "traded" })
    }

    fn json(&self) -> Value {
        let mut entry = Map::new();
        entry.insert("aim".into(), self.aim.id().into());
        match self.from {
            From::Stated => entry.insert("from".into(), "stated".into()),
            From::Task(task) => {
                entry.insert("task".into(), task.into());
                entry.insert("from".into(), "task".into())
            }
        };
        entry.insert("status".into(), self.status.id().into());
        set(&mut entry, "rationale", self.rationale.as_deref());
        set(&mut entry, "reason", self.reason.as_deref());
        if !self.levers.is_empty() {
            let levers = self.levers.iter();
            entry.insert(
                "levers".into(),
                levers
                    .map(|(setting, value)| json!({ "setting": setting, "value": value }))
                    .collect(),
            );
        }
        if !self.measures.is_empty() {
            let measures = self.measures.iter().map(|m| {
                let mut measure = Map::new();
                measure.insert("measure".into(), m.measure.as_str().into());
                measure.insert("value".into(), m.value.into());
                if let Some(best) = m.best {
                    measure.insert("best".into(), best.into());
                }
                if let Some(worst) = m.worst {
                    measure.insert("worst".into(), worst.into());
                }
                if m.proved {
                    measure.insert("proved".into(), true.into());
                }
                Value::Object(measure)
            });
            entry.insert("measures".into(), measures.collect());
        }
        set(&mut entry, "outcome", self.outcome());
        Value::Object(entry)
    }
}

fn set(object: &mut Map<String, Value>, key: &str, value: Option<&str>) {
    if let Some(value) = value {
        object.insert(key.into(), value.into());
    }
}

fn list(object: &mut Map<String, Value>, key: &str, values: &[String]) {
    if !values.is_empty() {
        object.insert(key.into(), values.iter().map(String::as_str).collect());
    }
}

fn purpose(stated: Option<&Purpose>) -> Value {
    let mut purpose = Map::new();
    let intents = stated.map_or(&[][..], |purpose| &purpose.intents);
    let intents = intents.iter().map(|intent| {
        let mut entry = Map::new();
        entry.insert("id".into(), intent.id.as_str().into());
        set(&mut entry, "strength", intent.strength);
        set(&mut entry, "source", intent.source);
        set(&mut entry, "rationale", intent.rationale.as_deref());
        Value::Object(entry)
    });
    purpose.insert("intents".into(), intents.collect());
    if let Some(stated) = stated {
        set(
            &mut purpose,
            "communicativeAct",
            stated.communicative_act.as_deref(),
        );
        set(
            &mut purpose,
            "decisionContext",
            stated.decision_context.as_deref(),
        );
        set(&mut purpose, "stakes", stated.stakes);
        list(&mut purpose, "allowedUses", &stated.allowed_uses);
        list(&mut purpose, "prohibitedUses", &stated.prohibited_uses);
    }
    Value::Object(purpose)
}

fn audience(stated: &Audience) -> Value {
    let mut audience = Map::new();
    set(&mut audience, "name", stated.name.as_deref());
    set(
        &mut audience,
        "receptionModality",
        stated.reception_modality,
    );
    if let Some(level) = stated.exposure_level {
        audience.insert("exposureLevel".into(), level.into());
    }
    // The maps are filled by insertion. Collecting into a map sorts first,
    // and a chart module should not carry a sorting routine for a receipt.
    if !stated.familiarity.is_empty() {
        let mut familiarity = Map::new();
        for (chart, level) in &stated.familiarity {
            familiarity.insert(chart.clone(), Value::from(*level));
        }
        audience.insert("familiarity".into(), familiarity.into());
    }
    if !stated.targets.is_empty() {
        let mut targets = Map::new();
        for (chart, target) in &stated.targets {
            let mut entry = Map::new();
            let direction = match target.direction {
                Direction::Increase => "increase",
                Direction::Decrease => "decrease",
            };
            entry.insert("direction".into(), direction.into());
            entry.insert("weight".into(), target.weight.into());
            set(&mut entry, "reason", target.reason.as_deref());
            targets.insert(chart.clone(), Value::Object(entry));
        }
        audience.insert("targets".into(), targets.into());
    }
    Value::Object(audience)
}

/// The receipt a chart returns beside its result.
///
/// `purpose` and `audience` repeat what the author stated. When no intent was
/// stated the purpose is recorded as unknown, as ADR 0001 requires: the engine
/// does not invent one. Intent IDs the vocabulary does not know are listed, so
/// a caller can see they were carried and drove nothing.
pub fn receipt(intent: &Intent, entries: &[Entry]) -> Value {
    let mut receipt = Map::new();
    receipt.insert("version".into(), super::vocabulary().version.into());
    receipt.insert("purpose".into(), purpose(intent.purpose.as_ref()));
    let stated = intent.purpose.as_ref().map_or(&[][..], |p| &p.intents);
    if stated.is_empty() {
        receipt.insert(
            "fieldStatus".into(),
            json!({ "purpose.intents": { "status": "unknown" } }),
        );
    }
    let unrecognised: Vec<&str> = stated
        .iter()
        .filter(|intent| intent.task().is_none())
        .map(|intent| intent.id.as_str())
        .collect();
    if !unrecognised.is_empty() {
        receipt.insert("unrecognised".into(), unrecognised.into());
    }
    if let Some((act, authored)) = intent.act() {
        let source = if authored { "stated" } else { "derived" };
        receipt.insert("act".into(), json!({ "value": act, "source": source }));
    }
    receipt.insert("aims".into(), entries.iter().map(Entry::json).collect());
    if let Some(stated) = &intent.audience {
        receipt.insert("audience".into(), audience(stated));
    }
    Value::Object(receipt)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn intent(value: Value) -> Intent {
        Intent::read(&value, "intent").unwrap()
    }

    #[test]
    fn an_unstated_purpose_is_recorded_as_unknown() {
        let stated = intent(json!({ "priorities": ["groups"] }));
        let aims = stated.aims();
        let entry = Entry::new(&aims[0], Status::Absent).because("No node names a group.");
        assert_eq!(
            receipt(&stated, &[entry]),
            json!({
                "version": 1,
                "purpose": { "intents": [] },
                "fieldStatus": { "purpose.intents": { "status": "unknown" } },
                "aims": [{ "aim": "groups", "from": "stated", "status": "absent",
                           "reason": "No node names a group." }]
            })
        );
    }

    #[test]
    fn a_receipt_repeats_what_was_stated_and_reports_each_aim() {
        let stated = intent(json!({
            "purpose": { "intents": [
                { "id": "flow", "strength": "primary", "source": "author", "rationale": "Handoffs." },
                { "id": "team-health" }
            ], "stakes": "operational", "allowedUses": ["Weekly review"] },
            "priorities": [{ "aim": "groups", "rationale": "Ownership first." }],
            "audience": { "name": "Leads", "receptionModality": "visual", "exposureLevel": 1,
                          "familiarity": { "force": 2 },
                          "targets": { "sankey": { "direction": "increase", "reason": "Learning." } } }
        }));
        let aims = stated.aims();
        let mut groups = Entry::new(&aims[0], Status::Set);
        groups
            .levers
            .push(("goals.keepGroupsTogether".into(), 100.into()));
        groups.measures.push(Measure {
            measure: "keepGroupsTogether".into(),
            value: 412,
            best: Some(380),
            worst: Some(2210),
            proved: false,
        });
        let mut flows = Entry::new(&aims[1], Status::Overridden);
        flows.measures.push(Measure {
            measure: "avoidCrossings".into(),
            value: 3,
            best: Some(3),
            worst: None,
            proved: true,
        });
        let connections = Entry::new(&aims[2], Status::Fixed);
        assert_eq!(
            receipt(&stated, &[groups, flows, connections]),
            json!({
                "version": 1,
                "purpose": {
                    "intents": [
                        { "id": "flow", "strength": "primary", "source": "author", "rationale": "Handoffs." },
                        { "id": "team-health" }
                    ],
                    "stakes": "operational",
                    "allowedUses": ["Weekly review"]
                },
                "unrecognised": ["team-health"],
                "act": { "value": "tracing", "source": "derived" },
                "aims": [
                    { "aim": "groups", "from": "stated", "status": "set", "rationale": "Ownership first.",
                      "levers": [{ "setting": "goals.keepGroupsTogether", "value": 100 }],
                      "measures": [{ "measure": "keepGroupsTogether", "value": 412, "best": 380, "worst": 2210 }],
                      "outcome": "traded" },
                    { "aim": "flows", "from": "task", "task": "flow", "status": "overridden",
                      "measures": [{ "measure": "avoidCrossings", "value": 3, "best": 3, "proved": true }],
                      "outcome": "best" },
                    { "aim": "connections", "from": "task", "task": "flow", "status": "fixed" }
                ],
                "audience": {
                    "name": "Leads", "receptionModality": "visual", "exposureLevel": 1,
                    "familiarity": { "force": 2 },
                    "targets": { "sankey": { "direction": "increase", "weight": 1, "reason": "Learning." } }
                }
            })
        );
    }

    #[test]
    fn a_stated_act_is_reported_as_stated() {
        let stated =
            intent(json!({ "purpose": { "intents": [], "communicativeAct": "Ask for budget" } }));
        let report = receipt(&stated, &[]);
        assert_eq!(
            report["act"],
            json!({ "value": "Ask for budget", "source": "stated" })
        );
        assert_eq!(report["purpose"]["communicativeAct"], "Ask for budget");
        assert_eq!(
            report["fieldStatus"]["purpose.intents"]["status"],
            "unknown"
        );
    }

    #[test]
    fn a_measure_with_no_bound_of_its_own_claims_no_outcome() {
        let stated = intent(json!({ "priorities": ["connections"] }));
        let aims = stated.aims();
        let mut entry = Entry::new(&aims[0], Status::Manual);
        entry.levers.push(("costs.avoidCrossings".into(), 2.into()));
        entry.measures.push(Measure {
            measure: "crossings".into(),
            value: 13,
            best: None,
            worst: None,
            proved: false,
        });
        assert_eq!(entry.outcome(), None);
        assert_eq!(
            receipt(&stated, &[entry])["aims"][0],
            json!({ "aim": "connections", "from": "stated", "status": "manual",
                    "levers": [{ "setting": "costs.avoidCrossings", "value": 2 }],
                    "measures": [{ "measure": "crossings", "value": 13 }] })
        );
    }
}
