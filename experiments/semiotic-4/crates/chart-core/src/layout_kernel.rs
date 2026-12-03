//! Internal contract shared by the shipping layout solvers. The geometry type
//! belongs to its solver. Costs are nonnegative and smaller is better.
use std::cmp::Ordering;
use std::num::NonZeroU64;

pub trait LayoutKernel {
    type Geometry;
    type Error;
    fn layout(self) -> Result<LayoutResult<Self::Geometry>, Self::Error>;
}

pub type LayoutResult<G> = (G, InvariantStatus, OptimalityTelemetry);

/// Exact rational costs preserve the ordering of aspect ratios and disk scales.
#[derive(Clone, Copy, Debug)]
pub struct Cost {
    pub numerator: u128,
    pub denominator: NonZeroU64,
}

impl Cost {
    pub const fn integer(numerator: u128) -> Self {
        Self {
            numerator,
            denominator: NonZeroU64::MIN,
        }
    }

    pub fn ratio(numerator: u64, denominator: u64) -> Self {
        Self {
            numerator: u128::from(numerator),
            denominator: NonZeroU64::new(denominator).expect("positive cost denominator"),
        }
    }
}

impl From<u64> for Cost {
    fn from(n: u64) -> Self {
        Self::ratio(n, 1)
    }
}

impl Ord for Cost {
    fn cmp(&self, other: &Self) -> Ordering {
        let d = u128::from(self.denominator.get());
        let other_d = u128::from(other.denominator.get());
        (self.numerator / d)
            .cmp(&(other.numerator / other_d))
            .then_with(|| {
                // Each remainder is smaller than its u64 denominator.
                ((self.numerator % d) * other_d).cmp(&((other.numerator % other_d) * d))
            })
    }
}
impl PartialOrd for Cost {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}
impl PartialEq for Cost {
    fn eq(&self, other: &Self) -> bool {
        self.cmp(other).is_eq()
    }
}
impl Eq for Cost {}

#[derive(Clone, Copy, Debug, Default)]
pub struct InvariantStatus {
    #[cfg(any(debug_assertions, feature = "layout-telemetry"))]
    pub hard_violations: usize,
}

#[derive(Clone, Copy, Debug, Default)]
pub struct OptimalityTelemetry {
    /// None means no feasible incumbent exists in the solver's search space.
    #[cfg(any(debug_assertions, feature = "layout-telemetry"))]
    pub objective_cost: Option<Cost>,
    #[cfg(any(debug_assertions, feature = "layout-telemetry"))]
    pub certified_lower_bound: Cost,
    #[cfg(any(debug_assertions, feature = "layout-telemetry"))]
    pub iterations_used: usize,
}

impl Default for Cost {
    fn default() -> Self {
        0.into()
    }
}

/// Compute diagnostics lazily. A release build without the benchmark feature
/// instantiates no inspection code and stores only the original geometry.
#[inline(always)]
pub fn finish<G>(
    geometry: G,
    inspect: impl FnOnce(&G) -> (usize, Option<Cost>, Cost, usize),
) -> LayoutResult<G> {
    #[cfg(any(debug_assertions, feature = "layout-telemetry"))]
    {
        let (hard_violations, objective_cost, certified_lower_bound, iterations_used) =
            inspect(&geometry);
        debug_assert!(objective_cost.is_none_or(|cost| certified_lower_bound <= cost));
        (
            geometry,
            InvariantStatus { hard_violations },
            OptimalityTelemetry {
                objective_cost,
                certified_lower_bound,
                iterations_used,
            },
        )
    }
    #[cfg(not(any(debug_assertions, feature = "layout-telemetry")))]
    {
        let _ = inspect;
        (geometry, InvariantStatus {}, OptimalityTelemetry {})
    }
}

#[cfg(not(any(debug_assertions, feature = "layout-telemetry")))]
const _: () = {
    assert!(std::mem::size_of::<InvariantStatus>() == 0);
    assert!(std::mem::size_of::<OptimalityTelemetry>() == 0);
    assert!(std::mem::size_of::<LayoutResult<[u64; 3]>>() == std::mem::size_of::<[u64; 3]>());
};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rational_costs_compare_exactly_across_full_width_products() {
        assert_eq!(Cost::ratio(2, 4), Cost::ratio(1, 2));
        assert!(Cost::ratio(u64::MAX, u64::MAX - 1) > Cost::from(1));
    }

    #[test]
    fn inspection_follows_the_build_profile() {
        let mut inspected = false;
        let result = finish(23, |_| {
            inspected = true;
            (0, Some(2.into()), 1.into(), 3)
        });
        assert_eq!(result.0, 23);
        assert_eq!(
            inspected,
            cfg!(any(debug_assertions, feature = "layout-telemetry"))
        );
        #[cfg(any(debug_assertions, feature = "layout-telemetry"))]
        assert_eq!(result.2.iterations_used, 3);
    }
}
