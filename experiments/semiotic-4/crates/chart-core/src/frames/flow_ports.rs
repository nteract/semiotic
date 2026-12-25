//! Order nonoverlapping flow ports in separated node bands. Each endpoint
//! identifies a row in a column. Opposite-row order untangles every pair of
//! straight transfers between the same columns that shares a node. At both
//! ends of parallel transfers the original record index breaks ties.
use crate::layout_kernel::{finish, Cost, LayoutKernel, LayoutResult};
use serde::Serialize;

#[derive(Clone, Copy, Eq, PartialEq, Ord, PartialOrd)]
pub struct Endpoint {
    pub column: usize,
    pub row: usize,
}

#[derive(Clone, Copy, Eq, PartialEq, Ord, PartialOrd)]
pub enum Route {
    TopReturn,
    Forward,
    BottomReturn,
}

#[derive(Clone, Copy)]
pub struct Transfer {
    pub source: Endpoint,
    pub target: Endpoint,
    pub route: Route,
}

pub struct Placement {
    /// Indices of original transfers in port order, grouped by node.
    pub outgoing: Vec<usize>,
    pub incoming: Vec<usize>,
    pub quality: PortQuality,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortQuality {
    pub forward_links: usize,
    /// Proper straight centerline crossings between links that span the same
    /// two columns, with node ranks and transfer widths held fixed.
    pub input_order_crossings: u128,
    pub minimum_crossings: u128,
}

fn ports(transfers: &[Transfer], incoming: bool) -> Vec<usize> {
    let mut order: Vec<_> = (0..transfers.len()).collect();
    order.sort_unstable_by_key(|&i| {
        let e = transfers[i];
        let (node, other) = if incoming {
            (e.target, e.source)
        } else {
            (e.source, e.target)
        };
        // A return attaches on its routed side. Relative order on that side
        // stays in input order, including when a full return becomes a fade.
        let row = if e.route == Route::Forward {
            other.row
        } else {
            0
        };
        (node, e.route, row, i)
    });
    order
}

fn crossing_count(transfers: &[Transfer], forward: &[usize], ordered: bool) -> u128 {
    // Sort the right ends, then read their positions in left-end order.
    // Grouping by the column pair on both sides excludes all other strips.
    let key = |i: usize, incoming: bool| {
        let e = transfers[i];
        let (node, other) = if incoming {
            (e.target, e.source)
        } else {
            (e.source, e.target)
        };
        (
            e.source.column,
            e.target.column,
            node.row,
            if ordered { other.row } else { 0 },
            i,
        )
    };
    // One closure orders both ends, so the sort is compiled once and not twice.
    let sort =
        |edges: &mut [usize], incoming: bool| edges.sort_unstable_by_key(|&i| key(i, incoming));
    let mut edges = forward.to_owned();
    sort(&mut edges, true);
    let mut right = vec![0; transfers.len()];
    for (position, &i) in edges.iter().enumerate() {
        right[i] = position + 1;
    }
    sort(&mut edges, false);
    let mut counts = vec![0u64; forward.len() + 1];
    let mut inversions = 0;
    for (seen, i) in edges.into_iter().enumerate() {
        let mut p = right[i];
        let mut earlier_above = 0;
        while p > 0 {
            earlier_above += counts[p];
            p &= p - 1;
        }
        inversions += u128::from(seen as u64 - earlier_above);
        p = right[i];
        while p < counts.len() {
            counts[p] += 1;
            p += p & p.wrapping_neg();
        }
    }
    inversions
}

/// Widths may differ. The model requires positive-width, nonoverlapping ports
/// at each end and disjoint node bands in each column. Each forward link
/// must run left-to-right between distinct columns; top and bottom returns
/// share the port budget but do not enter the crossing objective.
pub fn place(transfers: &[Transfer]) -> Placement {
    transfers.layout().expect("infallible port ordering").0
}

impl LayoutKernel for &[Transfer] {
    type Geometry = Placement;
    type Error = std::convert::Infallible;

    fn layout(self) -> Result<LayoutResult<Placement>, Self::Error> {
        let transfers = self;
        let forward: Vec<_> = (0..transfers.len())
            .filter(|&i| transfers[i].route == Route::Forward)
            .collect();
        Ok(finish(
            Placement {
                outgoing: ports(transfers, false),
                incoming: ports(transfers, true),
                quality: PortQuality {
                    forward_links: forward.len(),
                    input_order_crossings: crossing_count(transfers, &forward, false),
                    minimum_crossings: crossing_count(transfers, &forward, true),
                },
            },
            |p| {
                let errors = transfers
                    .iter()
                    .filter(|e| e.route == Route::Forward && e.source.column >= e.target.column)
                    .count();
                let cost = Cost::integer(p.quality.minimum_crossings);
                (errors, Some(cost), cost, transfers.len())
            },
        ))
    }
}
