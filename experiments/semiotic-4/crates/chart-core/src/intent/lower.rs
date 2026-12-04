//! Turning an order of aims into values for the levers a chart already has.
//!
//! The functions here do arithmetic on weights. They do not rank drawings:
//! the chart's own solver does that with the values they return.
use super::Aim;

/// A setting a chart already has, the aims it serves, and the weight the
/// chart gives it when the author says nothing.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Lever<K> {
    pub key: K,
    pub serves: Vec<Aim>,
    pub default: u32,
}

/// The weight chosen for every lever, and for each aim the levers that serve
/// it with the weight they ended at.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Lowered<K> {
    pub weights: Vec<(K, u32)>,
    pub served: Vec<Vec<(K, u32)>>,
}

/// The weight of the aim at a step of the ladder: 100, 50, 25, 12, 6, 3, 1.
pub fn rung(step: usize) -> u32 {
    (100_u32 >> step.min(31)).max(1)
}

/// Give each lever of `group` its weight: `unit` is the default weight that
/// lands on `top`, and the others keep their proportion to it.
fn share<K>(
    chosen: &mut [Option<u32>],
    levers: &[Lever<K>],
    group: &[usize],
    top: u32,
    unit: u32,
    stated: bool,
) {
    let defaults = group.iter().map(|&index| levers[index].default);
    let smallest = defaults.filter(|&weight| weight > 0).min();
    let scaled = |weight: u32| (top * weight / unit).max(1);
    for &index in group {
        chosen[index] = Some(match (levers[index].default, smallest) {
            (0, _) if !stated => 0,
            // A stated aim counts even where the chart ignores it by default.
            (0, None) => top,
            (0, Some(weight)) => scaled(weight),
            (weight, _) => scaled(weight),
        });
    }
}

/// Weights for a chart that compares drawings under a weighted sum.
///
/// Each aim that has a lever takes the next rung. Levers under one aim keep
/// the proportions of the chart's defaults, the largest taking the rung. A
/// lever that serves two stated aims takes the earlier one. A lever no stated
/// aim serves keeps its default share of the chart's largest default, which is
/// placed one rung below the last stated aim. An aim nobody mentioned
/// therefore never gains on the aims that were.
///
/// `None` when no stated aim has a lever: the chart keeps its defaults.
pub fn ladder<K: Copy>(aims: &[Aim], levers: &[Lever<K>]) -> Option<Lowered<K>> {
    let largest = |group: &[usize]| group.iter().map(|&index| levers[index].default).max();
    let mut chosen = vec![None; levers.len()];
    let mut step = 0;
    for aim in aims {
        let free: Vec<usize> = (0..levers.len())
            .filter(|&index| chosen[index].is_none() && levers[index].serves.contains(aim))
            .collect();
        if let Some(unit) = largest(&free) {
            share(&mut chosen, levers, &free, rung(step), unit.max(1), true);
            step += 1;
        }
    }
    if step == 0 {
        return None;
    }
    let all: Vec<usize> = (0..levers.len()).collect();
    let rest: Vec<usize> = (0..levers.len())
        .filter(|&index| chosen[index].is_none())
        .collect();
    let unit = largest(&all).unwrap_or(0).max(1);
    share(&mut chosen, levers, &rest, rung(step), unit, false);
    let weights: Vec<(K, u32)> = levers
        .iter()
        .zip(&chosen)
        .map(|(lever, weight)| (lever.key, weight.unwrap_or(0)))
        .collect();
    let served = aims
        .iter()
        .map(|aim| {
            levers
                .iter()
                .zip(&weights)
                .filter(|(lever, _)| lever.serves.contains(aim))
                .map(|(_, &weight)| weight)
                .collect()
        })
        .collect();
    Some(Lowered { weights, served })
}

/// For a lever that takes a single value: the first aim in the order that
/// names one, as its position and the value.
pub fn first<K: Copy>(aims: &[Aim], values: &[(Aim, K)]) -> Option<(usize, K)> {
    aims.iter().enumerate().find_map(|(position, aim)| {
        values
            .iter()
            .find(|(serves, _)| serves == aim)
            .map(|&(_, value)| (position, value))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn aim(id: &str) -> Aim {
        Aim::named(id).unwrap()
    }

    fn lever(key: &'static str, serves: &[&str], default: u32) -> Lever<&'static str> {
        Lever {
            key,
            serves: serves.iter().map(|id| aim(id)).collect(),
            default,
        }
    }

    // The defaults of a force layout.
    fn force() -> Vec<Lever<&'static str>> {
        vec![
            lever(
                "avoidCrossings",
                &["connections", "flows", "hierarchies"],
                60,
            ),
            lever("keepGroupsTogether", &["groups"], 25),
            lever("shortenLinks", &["connections", "flows", "hierarchies"], 40),
            lever("leaveRoom", &["separation"], 65),
            lever("keepOrder", &["sequences"], 10),
        ]
    }

    fn weights(aims: &[&str], levers: &[Lever<&'static str>]) -> Vec<(&'static str, u32)> {
        let aims: Vec<_> = aims.iter().map(|id| aim(id)).collect();
        ladder(&aims, levers).unwrap().weights
    }

    #[test]
    fn the_ladder_halves() {
        let rungs: Vec<_> = (0..9).map(rung).collect();
        assert_eq!(rungs, [100, 50, 25, 12, 6, 3, 1, 1, 1]);
        assert_eq!(rung(usize::MAX), 1);
    }

    #[test]
    fn groups_over_connections_and_the_reverse() {
        assert_eq!(
            weights(&["groups", "connections"], &force()),
            [
                ("avoidCrossings", 50),
                ("keepGroupsTogether", 100),
                ("shortenLinks", 33),
                ("leaveRoom", 25),
                ("keepOrder", 3),
            ]
        );
        assert_eq!(
            weights(&["connections", "groups"], &force()),
            [
                ("avoidCrossings", 100),
                ("keepGroupsTogether", 50),
                ("shortenLinks", 66),
                ("leaveRoom", 25),
                ("keepOrder", 3),
            ]
        );
    }

    #[test]
    fn an_aim_without_a_lever_takes_no_rung() {
        let lowered = ladder(&[aim("places"), aim("groups")], &force()).unwrap();
        assert_eq!(lowered.weights[1], ("keepGroupsTogether", 100));
        assert!(lowered.served[0].is_empty());
        assert_eq!(lowered.served[1], [("keepGroupsTogether", 100)]);
    }

    #[test]
    fn a_lever_shared_by_two_aims_takes_the_earlier_rung() {
        let lowered = ladder(&[aim("flows"), aim("connections"), aim("groups")], &force()).unwrap();
        assert_eq!(lowered.weights[0], ("avoidCrossings", 100));
        // Connections found no free lever, so groups is the second rung.
        assert_eq!(lowered.weights[1], ("keepGroupsTogether", 50));
        assert_eq!(
            lowered.served[1],
            [("avoidCrossings", 100), ("shortenLinks", 66)]
        );
    }

    #[test]
    fn nothing_is_lowered_when_no_stated_aim_has_a_lever() {
        assert_eq!(ladder(&[aim("places")], &force()), None);
        assert_eq!(ladder::<&str>(&[], &force()), None);
    }

    #[test]
    fn a_stated_aim_counts_where_the_default_ignores_it() {
        // A flow chart ranks crossings and link length by default and nothing else.
        let flow = vec![
            lever("avoidCrossings", &["connections", "flows"], 100),
            lever("keepGroupsTogether", &["groups"], 0),
            lever("shortenLinks", &["connections", "flows"], 25),
            lever("keepOrder", &["sequences"], 0),
        ];
        assert_eq!(
            weights(&["groups"], &flow),
            [
                ("avoidCrossings", 50),
                ("keepGroupsTogether", 100),
                ("shortenLinks", 12),
                ("keepOrder", 0),
            ]
        );
    }

    #[test]
    fn an_unstated_lever_does_not_gain_on_the_stated_ones() {
        // A chord diagram: order is a minor default, an eighth of crossings.
        let chord = vec![
            lever("avoidCrossings", &["connections", "flows"], 80),
            lever("keepGroupsTogether", &["groups"], 25),
            lever("shortenLinks", &["connections", "flows"], 40),
            lever("keepOrder", &["sequences"], 10),
        ];
        assert_eq!(
            weights(&["groups", "connections"], &chord),
            [
                ("avoidCrossings", 50),
                ("keepGroupsTogether", 100),
                ("shortenLinks", 25),
                ("keepOrder", 3),
            ]
        );
        // Stated alone, the unstated levers sit one rung down in proportion.
        assert_eq!(
            weights(&["sequences"], &chord),
            [
                ("avoidCrossings", 50),
                ("keepGroupsTogether", 15),
                ("shortenLinks", 25),
                ("keepOrder", 100),
            ]
        );
    }

    #[test]
    fn every_weight_fits_the_goal_scale_and_follows_the_order() {
        let levers = force();
        let all = ["separation", "sequences", "groups", "connections", "parts"];
        for count in 1..=all.len() {
            let lowered = ladder(
                &all[..count].iter().map(|id| aim(id)).collect::<Vec<_>>(),
                &levers,
            )
            .unwrap();
            assert!(lowered.weights.iter().all(|&(_, weight)| weight <= 100));
            let tops: Vec<u32> = lowered
                .served
                .iter()
                .filter_map(|served| served.iter().map(|&(_, weight)| weight).max())
                .collect();
            assert!(tops.windows(2).all(|pair| pair[0] > pair[1]), "{tops:?}");
        }
    }

    #[test]
    fn a_single_valued_lever_follows_the_first_aim_that_names_one() {
        let values = [(aim("groups"), "groups"), (aim("separation"), "clearance")];
        assert_eq!(
            first(&[aim("places"), aim("separation"), aim("groups")], &values),
            Some((1, "clearance"))
        );
        assert_eq!(first(&[aim("places")], &values), None);
    }
}
