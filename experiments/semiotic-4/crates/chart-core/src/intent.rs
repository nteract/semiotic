//! Intent: what a chart is for, which readings matter most, and who reads it.
//!
//! An aim is a reading from the frame vocabulary or a condition from the
//! intent vocabulary. A chart owner lists the levers it already has and the
//! aims each one serves. [`ladder`] or [`first`] chooses their values from the
//! stated order, and [`receipt`] reports what was chosen and what it bought.
//! Nothing in this module solves a layout.
mod lower;
mod model;
mod receipt;
#[cfg(feature = "recommend")]
pub mod recommend;

pub use lower::{first, ladder, rung, Lever, Lowered};
pub use model::{
    Audience, Direction, From, Intent, IntentError, Priority, Purpose, PurposeIntent, StatedAim,
    Target, MAX_AUDIENCE_ENTRIES, MAX_INTENTS, MAX_KEY_BYTES, MAX_TEXT_BYTES, MAX_USES,
};
pub use receipt::{receipt, Entry, Measure, Status};

pub const VOCABULARY_JSON: &str = include_str!("../../../contracts/intent-vocabulary.json");

/// An analytical task, the act it usually performs, and the readings it leans
/// on, most important first. Readings are indexes into the aims.
#[derive(Debug)]
pub struct Task {
    pub id: &'static str,
    pub act: &'static str,
    pub readings: &'static [usize],
}

#[derive(Debug)]
pub struct Vocabulary {
    pub version: u32,
    /// The readings, in frame-vocabulary order, then the conditions.
    pub aims: &'static [&'static str],
    /// How many of the aims are readings.
    pub readings: usize,
    pub acts: &'static [&'static str],
    pub strengths: &'static [&'static str],
    pub sources: &'static [&'static str],
    pub stakes: &'static [&'static str],
    pub modalities: &'static [&'static str],
    pub tasks: &'static [Task],
}

pub fn vocabulary() -> &'static Vocabulary {
    static VOCABULARY: Vocabulary = include!(concat!(env!("OUT_DIR"), "/intent-vocabulary.rs"));
    &VOCABULARY
}

/// Something a reader must be able to do: a reading, or a condition of reading.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Aim(usize);

impl Aim {
    pub fn named(id: &str) -> Option<Self> {
        vocabulary()
            .aims
            .iter()
            .position(|aim| *aim == id)
            .map(Self)
    }

    pub fn id(self) -> &'static str {
        vocabulary().aims[self.0]
    }

    /// A reading can be witnessed by a layer. A condition cannot.
    pub fn is_reading(self) -> bool {
        self.0 < vocabulary().readings
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_table_matches_the_published_vocabulary() {
        let published: serde_json::Value = serde_json::from_str(VOCABULARY_JSON).unwrap();
        let vocab = vocabulary();
        assert_eq!(published["version"], vocab.version);
        let tasks = published["tasks"].as_array().unwrap();
        assert_eq!(tasks.len(), vocab.tasks.len());
        for (task, compiled) in tasks.iter().zip(vocab.tasks) {
            assert_eq!(task["id"], compiled.id);
            assert_eq!(task["act"], compiled.act);
            let readings: Vec<_> = compiled
                .readings
                .iter()
                .map(|&index| vocab.aims[index])
                .collect();
            assert_eq!(task["readings"], serde_json::json!(readings));
        }
        assert_eq!(vocab.aims.len(), vocab.readings + 1);
        assert_eq!(Aim::named("separation").unwrap().id(), "separation");
        assert!(!Aim::named("separation").unwrap().is_reading());
        assert!(Aim::named("groups").unwrap().is_reading());
        assert_eq!(Aim::named("edges"), None);
    }

    #[cfg(feature = "frames")]
    #[test]
    fn every_reading_is_a_frame() {
        let frames = crate::frames::vocabulary().frames;
        let vocab = vocabulary();
        assert_eq!(frames.len(), vocab.readings);
        for (frame, aim) in frames.iter().zip(vocab.aims) {
            assert_eq!(frame.id, *aim);
        }
    }
}
