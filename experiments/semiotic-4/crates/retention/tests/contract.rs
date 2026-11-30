use semiotic_retention::{Command, Rejection, Retention};
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Corpus {
    version: u32,
    traces: Vec<Trace>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Trace {
    name: String,
    initial_capacity: u32,
    steps: Vec<Step>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Step {
    command: Input,
    outcome: Outcome,
    state: Snapshot,
}

#[derive(Deserialize)]
struct Input {
    #[serde(rename = "expectedRevision")]
    expected_revision: u32,
    #[serde(flatten)]
    op: Op,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", deny_unknown_fields)]
enum Op {
    Append {
        id: u32,
    },
    Resize {
        capacity: u32,
    },
    Select {
        #[serde(deserialize_with = "Option::deserialize")]
        id: Option<u32>,
    },
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum Outcome {
    Accepted,
    InvalidCapacity,
    StaleRevision,
    DuplicateId,
    MissingId,
    RevisionOverflow,
}

#[derive(Deserialize, Debug, PartialEq)]
#[serde(deny_unknown_fields)]
struct Snapshot {
    revision: u32,
    capacity: u32,
    ids: Vec<u32>,
    #[serde(deserialize_with = "Option::deserialize")]
    selected: Option<u32>,
}

#[test]
fn nullable_fields_must_be_present_in_the_fixture() {
    assert!(serde_json::from_str::<Input>(r#"{"op":"select","expectedRevision":0}"#).is_err());
    assert!(serde_json::from_str::<Snapshot>(r#"{"revision":0,"capacity":1,"ids":[]}"#).is_err());
}

#[test]
fn replay_shared_retention_traces() {
    let corpus: Corpus =
        serde_json::from_str(include_str!("../../../fixtures/retention-v1.json")).unwrap();
    assert_eq!(corpus.version, 1);
    assert!(!corpus.traces.is_empty());
    for trace in corpus.traces {
        let mut state = Retention::new(trace.initial_capacity).unwrap();
        assert!(!trace.steps.is_empty(), "empty trace {}", trace.name);
        for (index, step) in trace.steps.into_iter().enumerate() {
            let command = match step.command.op {
                Op::Append { id } => Command::Append(id),
                Op::Resize { capacity } => Command::Resize(capacity),
                Op::Select { id } => Command::Select(id),
            };
            let expected = match step.outcome {
                Outcome::Accepted => Ok(step.state.revision),
                Outcome::InvalidCapacity => Err(Rejection::InvalidCapacity),
                Outcome::StaleRevision => Err(Rejection::StaleRevision),
                Outcome::DuplicateId => Err(Rejection::DuplicateId),
                Outcome::MissingId => Err(Rejection::MissingId),
                Outcome::RevisionOverflow => Err(Rejection::RevisionOverflow),
            };
            let receipt = state.step(step.command.expected_revision, command);
            assert_eq!(receipt, expected, "{} at step {}", trace.name, index + 1);
            let snapshot = Snapshot {
                revision: state.revision(),
                capacity: state.capacity(),
                ids: state.ids().to_vec(),
                selected: state.selected(),
            };
            assert_eq!(snapshot, step.state, "{} at step {}", trace.name, index + 1);
        }
    }
}
