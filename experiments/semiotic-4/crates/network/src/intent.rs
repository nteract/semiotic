//! Reader priorities for network charts.
//!
//! An author can say which readings matter most in place of setting goal
//! weights. For the charts that compare drawings this module chooses the
//! weights of goals the chart already has and reports what they bought. The
//! ranking itself is unchanged, and a `goals` member in the request always
//! stands. A version 1 layout takes its `priority` the same way.
//!
//! An exact profile proves its result for the prices in its request. Intent
//! chooses no price there. The receipt shows each aim the prices in force,
//! their measures and the bound the profile proved.
use crate::goals::{Goal, Goals, Metrics, Ranking};
use crate::{Kind, Layout, Priority};
use semiotic_chart_core::frames::{describe_layers, Layer, Origin, Report};
use semiotic_chart_core::intent::{
    ladder, receipt, Aim, Entry, Intent, Lever, Measure, StatedAim, Status,
};
use serde::de::IgnoredAny;
use serde::Deserialize;
use serde_json::{json, Value};

/// The aims a goal serves, and whether the chart must witness the reading.
///
/// Link goals serve whichever readings the chart's links carry. Authored order
/// is the order a reader knows, and room is a condition of every reading, so
/// those two need no witness.
fn serves(goal: Goal) -> (&'static [&'static str], bool) {
    use Goal::*;
    match goal {
        AvoidCrossings | ShortenLinks => (&["connections", "flows", "hierarchies"], true),
        KeepGroupsTogether => (&["groups"], true),
        LeaveRoom => (&["separation"], false),
        KeepOrder => (&["sequences"], false),
        BalanceShapes => (&["measurements", "parts"], true),
    }
}

fn name(goal: Goal) -> String {
    match serde_json::to_value(goal) {
        Ok(Value::String(name)) => name,
        _ => unreachable!("a goal is a named unit variant"),
    }
}

/// Whether the request sets `goals` itself.
fn states_goals(bytes: &[u8]) -> Result<bool, String> {
    #[derive(Deserialize)]
    struct Stated {
        #[serde(default)]
        goals: Option<serde::de::IgnoredAny>,
    }
    serde_json::from_slice::<Stated>(bytes)
        .map(|stated| stated.goals.is_some())
        .map_err(|e| e.to_string())
}

/// What an intent asks of one chart: its aims in order and the goals of this
/// chart that serve each.
pub(crate) struct Plan<'a> {
    intent: &'a Intent,
    aims: Vec<StatedAim>,
    levers: Vec<Vec<Goal>>,
    witnessed: Vec<bool>,
    explicit: bool,
}

/// Choose goal weights for a chart from its request.
///
/// `available` lists every goal the chart measures with the weight it uses
/// when the author says nothing. The goals are `None` when the authored ones
/// stand: without an intent, when the request sets `goals` itself, and when no
/// stated aim has a goal on this chart.
pub(crate) fn choose<'a>(
    intent: Option<&'a Intent>,
    bytes: &[u8],
    available: &[(Goal, u8)],
    frames: &Report,
) -> Result<(Option<Goals>, Option<Plan<'a>>), String> {
    let Some(intent) = intent else {
        return Ok((None, None));
    };
    let witnesses = |aim: Aim| frames.matches.iter().any(|found| found.frame == aim.id());
    let serving = |goal: Goal| -> Vec<Aim> {
        let (aims, needs_witness) = serves(goal);
        aims.iter()
            .filter_map(|id| Aim::named(id))
            .filter(|&aim| !needs_witness || witnesses(aim))
            .collect()
    };
    let aims = intent.aims();
    let levers: Vec<Lever<Goal>> = available
        .iter()
        .map(|&(goal, default)| Lever {
            key: goal,
            serves: serving(goal),
            default: default.into(),
        })
        .collect();
    let explicit = states_goals(bytes)?;
    let order: Vec<Aim> = aims.iter().map(|stated| stated.aim).collect();
    let goals = match ladder(&order, &levers) {
        Some(lowered) if !explicit => {
            // The weights go through the reader an authored `goals` member
            // uses, so they meet the same bounds.
            let members: Vec<String> = lowered
                .weights
                .iter()
                .map(|&(goal, weight)| format!("\"{}\":{weight}", name(goal)))
                .collect();
            let goals = format!("{{{}}}", members.join(","));
            Some(serde_json::from_slice(goals.as_bytes()).map_err(|e| e.to_string())?)
        }
        _ => None,
    };
    let plan = Plan {
        intent,
        levers: order
            .iter()
            .map(|aim| {
                let serving = levers.iter().filter(|lever| lever.serves.contains(aim));
                serving.map(|lever| lever.key).collect()
            })
            .collect(),
        witnessed: order.iter().map(|&aim| witnesses(aim)).collect(),
        aims,
        explicit,
    };
    Ok((goals, Some(plan)))
}

impl Plan<'_> {
    /// The receipt for the drawing a ranking chose. `chosen` holds its
    /// measures, and the ranking holds the weights used and the range of each
    /// measure over every drawing compared.
    pub(crate) fn receipt(&self, ranking: &Ranking, chosen: &Metrics) -> Value {
        let entries: Vec<Entry> = self
            .aims
            .iter()
            .zip(&self.levers)
            .zip(&self.witnessed)
            .enumerate()
            .map(|(place, ((stated, goals), &witnessed))| {
                if goals.is_empty() {
                    return self.unserved(stated, witnessed);
                }
                let status = if self.explicit {
                    Status::Overridden
                } else {
                    Status::Set
                };
                let mut entry = Entry::new(stated, status);
                // A goal has one weight. An earlier aim that shares it chose it.
                let earlier = self.levers[..place]
                    .iter()
                    .position(|chosen| chosen.iter().any(|goal| goals.contains(goal)));
                if self.explicit {
                    entry =
                        entry.because("The request sets goals itself, and those weights stand.");
                } else if let Some(earlier) = earlier {
                    entry = entry.because(format!(
                        "These settings also serve {}, which comes first and chose them.",
                        self.aims[earlier].aim.id()
                    ));
                }
                for goal in goals {
                    let name = name(*goal);
                    let [best, worst] = ranking.ranges[goal];
                    entry
                        .levers
                        .push((format!("goals.{name}"), json!(ranking.weights[goal])));
                    entry.measures.push(Measure {
                        measure: name,
                        value: chosen[goal],
                        best: Some(best),
                        worst: Some(worst),
                        proved: false,
                    });
                }
                entry
            })
            .collect();
        receipt(self.intent, &entries)
    }

    fn unserved(&self, stated: &StatedAim, witnessed: bool) -> Entry {
        unserved(stated, witnessed)
    }
}

fn unserved(stated: &StatedAim, witnessed: bool) -> Entry {
    let missing = if stated.aim.id() == "groups" {
        "No node names a group."
    } else {
        "No layer of this chart carries this reading."
    };
    Entry::unserved(stated, witnessed, missing)
}

fn witnesses(frames: &Report, aim: Aim) -> bool {
    frames.matches.iter().any(|found| found.frame == aim.id())
}

/// The `intent` member of a request whose other members another reader owns.
pub(crate) fn stated(bytes: &[u8]) -> Result<Option<Intent>, String> {
    #[derive(Deserialize)]
    struct Stated {
        #[serde(default, deserialize_with = "crate::present")]
        intent: Option<Intent>,
    }
    serde_json::from_slice::<Stated>(bytes)
        .map(|stated| stated.intent)
        .map_err(|e| e.to_string())
}

/// The prices an exact profile takes: each name in `costs` and the measure
/// in `metrics` that it multiplies. The proved total is their sum of products.
fn prices(profile: &str) -> &'static [(&'static str, &'static str)] {
    match profile {
        "dag-optimal" | "sankey-optimal" => &[
            ("avoidCrossings", "crossings"),
            ("protectHeavyLinks", "crossingFlow"),
            ("keepOrder", "reversedPairs"),
        ],
        "process-optimal" => &[
            ("avoidCrossings", "crossings"),
            ("shortenLinks", "flowTravel"),
            ("keepGroupsTogether", "groupGaps"),
            ("leaveRoom", "bandOverlaps"),
            ("keepOrder", "authoredDisplacement"),
        ],
        "arc-optimal" | "radial-optimal" | "chord-optimal" | "matrix-optimal" => &[
            ("avoidCrossings", "avoidCrossings"),
            ("shortenLinks", "shortenLinks"),
            ("keepGroupsTogether", "keepGroupsTogether"),
            ("keepOrder", "keepOrder"),
        ],
        "tree-optimal" | "cluster-optimal" | "partition-optimal" => &[
            ("keepGroupsTogether", "groupChanges"),
            ("keepOrder", "reversedSiblings"),
        ],
        _ => &[],
    }
}

/// The goal a price stands for. A price on heavy links is a price on crossings.
fn priced_goal(price: &str) -> Goal {
    match price {
        "shortenLinks" => Goal::ShortenLinks,
        "keepGroupsTogether" => Goal::KeepGroupsTogether,
        "leaveRoom" => Goal::LeaveRoom,
        "keepOrder" => Goal::KeepOrder,
        _ => Goal::AvoidCrossings,
    }
}

/// The layer facts of the chart an exact profile arranges, from the facts a
/// drawing of the same data states. A profile's request names its chart.
fn profile_frames(profile: &str, bytes: &[u8]) -> Result<Report, String> {
    #[derive(Deserialize)]
    struct Shape {
        #[serde(default)]
        nodes: Vec<Member>,
        #[serde(default)]
        edges: Vec<IgnoredAny>,
    }
    #[derive(Deserialize)]
    struct Member {
        #[serde(default)]
        group: Option<IgnoredAny>,
        #[serde(default)]
        parent: Option<IgnoredAny>,
    }
    let shape: Shape = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    let groups = shape.nodes.iter().any(|node| node.group.is_some());
    let links = !shape.edges.is_empty();
    let family = profile.trim_end_matches("-optimal");
    match family {
        "dag" | "sankey" => crate::network_frames(Kind::Dag, groups, links, family == "sankey"),
        "process" => crate::network_frames(Kind::Process, groups, links, false),
        "circular" => crate::network_frames(Kind::Circular, groups, links, false),
        // The shelf profile packs leaves by value. It reads no parent.
        "circlepack" => {
            let mut facts = vec![];
            if groups {
                facts.push("categoryMembership");
            }
            if !shape.nodes.is_empty() {
                facts.push("encodedValue");
            }
            describe_layers(Origin::Network, vec![Layer::new("disks", &facts)])
        }
        _ => crate::families::profile_frames(
            family,
            groups,
            links || shape.nodes.iter().any(|node| node.parent.is_some()),
            shape.nodes.len() > 1,
        ),
    }
}

/// The receipt of an exact profile. `output` is the profile's own result:
/// the prices in force, the measures and the bounds are read from it.
pub(crate) fn exact_receipt(
    intent: &Intent,
    profile: &str,
    bytes: &[u8],
    output: &Value,
) -> Result<Value, String> {
    #[derive(Deserialize)]
    struct Stated {
        #[serde(default)]
        costs: Option<IgnoredAny>,
    }
    let authored = serde_json::from_slice::<Stated>(bytes)
        .map_err(|e| e.to_string())?
        .costs
        .is_some();
    let frames = profile_frames(profile, bytes)?;
    let in_force: Vec<(&str, &str, u64)> = prices(profile)
        .iter()
        .filter_map(|&(price, measure)| Some((price, measure, output["costs"][price].as_u64()?)))
        .collect();
    let charged = in_force.iter().filter(|(_, _, units)| *units > 0).count();
    let bound = output["lowerBound"].as_u64();
    let entries: Vec<Entry> = intent
        .aims()
        .iter()
        .map(|stated| {
            let witnessed = witnesses(&frames, stated.aim);
            let serving: Vec<_> = in_force
                .iter()
                .filter(|(price, _, _)| {
                    let (aims, needs_witness) = serves(priced_goal(price));
                    aims.contains(&stated.aim.id()) && (!needs_witness || witnessed)
                })
                .collect();
            if serving.is_empty() {
                return unserved(stated, witnessed);
            }
            let mut entry = Entry::new(stated, Status::Manual).because(if authored {
                "The request sets costs, and those prices stand."
            } else {
                "The profile's own prices are in force. Intent chooses no price on an exact profile."
            });
            for &(price, measure, units) in serving {
                entry.levers.push((format!("costs.{price}"), json!(units)));
                let Some(value) = output["metrics"][measure].as_u64() else {
                    continue;
                };
                // The bound is proved for the priced total. With one price
                // charged it is a bound on that price's measure too.
                let best = bound
                    .filter(|_| charged == 1 && units > 0)
                    .map(|total| total.div_ceil(units));
                entry.measures.push(Measure {
                    measure: measure.into(),
                    value,
                    best,
                    worst: None,
                    proved: best.is_some(),
                });
            }
            entry
        })
        .collect();
    let mut receipt = receipt(intent, &entries);
    receipt["objective"] = json!({
        "value": output["upperBound"],
        "bound": output["lowerBound"],
        "proved": output["optimal"],
    });
    Ok(receipt)
}

/// The priority a version 1 layout orders its measures by, for one aim.
/// Only a DAG measures clearance, so only there does separation have one.
fn priority_for(aim: Aim, kind: Kind, frames: &Report) -> Option<Priority> {
    match aim.id() {
        "connections" | "flows" if witnesses(frames, aim) => Some(Priority::Crossings),
        "groups" if witnesses(frames, aim) => Some(Priority::Groups),
        "separation" if kind == Kind::Dag => Some(Priority::Clearance),
        _ => None,
    }
}

/// The priority the first stated aim with one asks for.
pub(crate) fn priority(intent: &Intent, kind: Kind, frames: &Report) -> Option<Priority> {
    let aims = intent.aims();
    aims.iter()
        .find_map(|stated| priority_for(stated.aim, kind, frames))
}

/// The receipt of a version 1 layout. `authored` says the request set
/// `priority` itself.
pub(crate) fn priority_receipt(
    intent: &Intent,
    frames: &Report,
    authored: bool,
    layout: &Layout,
) -> Value {
    let aims = intent.aims();
    let chooser = aims
        .iter()
        .position(|stated| priority_for(stated.aim, layout.kind, frames).is_some());
    let score = layout.optimized.score;
    let entries: Vec<Entry> = aims
        .iter()
        .enumerate()
        .map(|(place, stated)| {
            let Some(wanted) = priority_for(stated.aim, layout.kind, frames) else {
                // Room between marks is a condition of reading, not a reading
                // the layers witness. Here the layout has no measure of it.
                if stated.aim.id() == "separation" {
                    return Entry::new(stated, Status::Fixed)
                        .because("Only a DAG layout measures clearance.");
                }
                return unserved(stated, witnesses(frames, stated.aim));
            };
            let mut entry = if authored {
                Entry::new(stated, Status::Overridden)
                    .because("The request sets priority itself, and that value stands.")
            } else if Some(place) == chooser {
                Entry::new(stated, Status::Set)
            } else {
                Entry::new(stated, Status::Yielded).because(format!(
                    "The priority follows {}, which comes first.",
                    chooser.map_or("an earlier aim", |first| aims[first].aim.id())
                ))
            };
            entry
                .levers
                .push(("priority".into(), json!(layout.priority)));
            let (measure, value) = match wanted {
                Priority::Crossings => ("crossings", score.crossings),
                Priority::Groups => ("grouping", score.grouping),
                Priority::Clearance => ("obstructions", score.obstructions),
            };
            // An exhaustive search proves the first measure of its priority.
            let proved = layout.status == "exhaustive" && wanted == layout.priority;
            entry.measures.push(Measure {
                measure: measure.into(),
                value,
                best: proved.then_some(value),
                worst: None,
                proved,
            });
            entry
        })
        .collect();
    receipt(intent, &entries)
}
