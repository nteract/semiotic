//! Author preferences rank a fixed collection of admissible drawings.
use semiotic_chart_core::layout_kernel::{finish, LayoutKernel, LayoutResult};
use serde::de::{Error, MapAccess, Visitor};
use serde::{Deserialize, Deserializer, Serialize};
use std::{collections::BTreeMap, fmt};

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Goal {
    AvoidCrossings,
    KeepGroupsTogether,
    ShortenLinks,
    LeaveRoom,
    KeepOrder,
    BalanceShapes,
}
pub type Metrics = BTreeMap<Goal, u64>;

/// Missing `goals` uses the chart defaults; a supplied empty object turns all goals off.
#[derive(Debug, Default)]
pub struct Goals(Option<BTreeMap<Goal, u8>>);

impl Goals {
    pub(crate) fn weights_for(
        &self,
        available: impl Iterator<Item = Goal>,
        defaults: &[(Goal, u8)],
    ) -> Result<BTreeMap<Goal, u8>, String> {
        let mut weights: BTreeMap<_, _> = available.map(|goal| (goal, 0)).collect();
        let settings = self
            .0
            .clone()
            .unwrap_or_else(|| defaults.iter().copied().collect());
        for (goal, weight) in settings {
            *weights
                .get_mut(&goal)
                .ok_or_else(|| format!("unsupported goal for this chart: {goal:?}"))? = weight;
        }
        Ok(weights)
    }
}

#[derive(Deserialize)]
#[serde(untagged)]
enum Weight {
    Switch(bool),
    Weight(u8),
}

impl<'de> Deserialize<'de> for Goals {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        struct ReadGoals;
        impl<'de> Visitor<'de> for ReadGoals {
            type Value = Goals;
            fn expecting(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
                f.write_str("a map of goal names to booleans or integer weights from 0 to 100")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut values = BTreeMap::new();
                while let Some((goal, value)) = map.next_entry::<Goal, Weight>()? {
                    let weight = match value {
                        Weight::Switch(on) => {
                            if on {
                                100
                            } else {
                                0
                            }
                        }
                        Weight::Weight(w) if w <= 100 => w,
                        _ => return Err(A::Error::custom("goal weights must be in 0..100")),
                    };
                    if values.insert(goal, weight).is_some() {
                        return Err(A::Error::custom("duplicate goal"));
                    }
                }
                Ok(Goals(Some(values)))
            }
        }
        deserializer.deserialize_map(ReadGoals)
    }
}

#[derive(Debug, Serialize)]
pub struct Ranking {
    pub selected: usize,
    pub weights: BTreeMap<Goal, u8>,
    pub scores: Vec<u64>,
    pub ranges: BTreeMap<Goal, [u64; 2]>,
}

pub fn rank(
    goals: &Goals,
    metrics: &[Metrics],
    defaults: &[(Goal, u8)],
) -> Result<Ranking, String> {
    CandidateRanking {
        goals,
        metrics,
        defaults,
    }
    .layout()
    .map(|(ranking, _, _)| ranking)
}

struct CandidateRanking<'a> {
    goals: &'a Goals,
    metrics: &'a [Metrics],
    defaults: &'a [(Goal, u8)],
}

impl LayoutKernel for CandidateRanking<'_> {
    type Geometry = Ranking;
    type Error = String;

    fn layout(self) -> Result<LayoutResult<Ranking>, String> {
        let Self {
            goals,
            metrics,
            defaults,
        } = self;
        let first = metrics
            .first()
            .ok_or("expected at least one comparison drawing")?;
        let mut ranges: BTreeMap<_, _> = first.iter().map(|(&g, &v)| (g, [v, v])).collect();
        for row in metrics {
            if row.keys().ne(first.keys()) {
                return Err("candidate measures differ".into());
            }
            for (g, &v) in row {
                let bounds = ranges.get_mut(g).unwrap();
                bounds[0] = bounds[0].min(v);
                bounds[1] = bounds[1].max(v);
            }
        }
        let weights = goals.weights_for(first.keys().copied(), defaults)?;
        let scores: Vec<_> = metrics
            .iter()
            .map(|row| {
                row.iter()
                    .map(|(g, &v)| {
                        let [lo, hi] = ranges[g];
                        if hi == lo {
                            return 0;
                        }
                        let scaled = u128::from(v - lo) * 10_000 / u128::from(hi - lo);
                        scaled as u64 * u64::from(weights[g])
                    })
                    .sum::<u64>()
            })
            .collect();
        // Keep genuinely better raw values when integer normalization rounds to a tie.
        // A complete tie keeps the earliest candidate, normally the authored drawing.
        let active = weights.iter().filter(|(_, w)| **w > 0).map(|(g, _)| g);
        let selected = (0..metrics.len())
            .min_by(|&a, &b| {
                scores[a].cmp(&scores[b]).then_with(|| {
                    active
                        .clone()
                        .map(|g| metrics[a][g])
                        .cmp(active.clone().map(|g| metrics[b][g]))
                })
            })
            .unwrap();
        Ok(finish(
            Ranking {
                selected,
                weights,
                scores,
                ranges,
            },
            |r| {
                // Scores and ranges are local to this fixed candidate pool.
                let floor = r.scores.iter().copied().min().unwrap();
                let cost = r.scores[r.selected];
                (
                    usize::from(cost != floor),
                    Some(cost.into()),
                    floor.into(),
                    metrics.len(),
                )
            },
        ))
    }
}
