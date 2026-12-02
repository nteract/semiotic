use super::{config::*, geometry::Deadline};
use serde::Serialize;

#[derive(Default, Clone, Copy)]
pub struct Rank {
    pub rows: u32,
    pub oldest: u32,
}
pub fn age_opacity(
    age: Age,
    now: f64,
    born: f64,
    rank: Rank,
    reduced: bool,
    deadline: &mut Deadline,
) -> f64 {
    if age.min_opacity == 1.0 {
        return 1.0;
    }
    let t = match age.basis {
        Basis::Rank => {
            if let Some(half_life) = age.half_life_rows {
                let emphasis = (-f64::from(rank.rows) / half_life).exp2();
                return age.min_opacity + (1.0 - age.min_opacity) * emphasis;
            }
            if let Some(threshold) = age.step_after_rows {
                return if rank.rows < threshold {
                    1.0
                } else {
                    age.min_opacity
                };
            }
            f64::from(rank.rows) / f64::from(rank.oldest.max(1))
        }
        Basis::Time => {
            let duration = f64::from(age.duration_ms);
            let elapsed = now - born;
            if elapsed < duration {
                if reduced || matches!(age.curve, Curve::Step) {
                    deadline.wake(duration - elapsed);
                    return 1.0;
                }
                deadline.wake(0.0);
            }
            (elapsed / duration).clamp(0.0, 1.0)
        }
    };
    if t == 1.0 {
        return age.min_opacity;
    }
    let emphasis = match age.curve {
        Curve::Linear => 1.0 - t,
        Curve::Exponential => (4.0_f64.powf(1.0 - t) - 1.0) / 3.0,
        Curve::Step => {
            if matches!(age.basis, Basis::Rank) && t >= 0.5 {
                0.0
            } else {
                1.0
            }
        }
    };
    age.min_opacity + (1.0 - age.min_opacity) * emphasis
}

#[derive(Debug, PartialEq, Eq, Clone, Copy, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Status {
    Fresh,
    Aging,
    Stale,
    Expired,
    Settling,
    Stopped,
    Failed,
}
impl Status {
    pub fn is_stale(self) -> bool {
        matches!(self, Self::Stale | Self::Expired)
    }
}

pub fn freshness(config: Option<Stale>, elapsed: f64, deadline: &mut Deadline) -> (Status, f64) {
    let Some(s) = config else {
        return (Status::Fresh, 1.0);
    };
    let after = f64::from(s.after_ms);
    let bands = s.graded.bands();
    let state = match s.state {
        Liveness::Live => Status::Fresh,
        Liveness::Stale => Status::Stale,
        Liveness::Stopped => Status::Stopped,
        Liveness::Failed => Status::Failed,
        Liveness::Settling => Status::Settling,
        Liveness::Auto => {
            if let Some(b) = bands {
                let mut state = Status::Expired;
                for (edge, before) in [
                    (b.aging_at, Status::Fresh),
                    (b.stale_at, Status::Aging),
                    (b.expired_at, Status::Stale),
                ] {
                    let at = after * edge;
                    if elapsed < at {
                        deadline.wake(at - elapsed);
                        state = before;
                        break;
                    }
                }
                state
            } else if elapsed < after {
                deadline.wake(after - elapsed);
                Status::Fresh
            } else {
                Status::Stale
            }
        }
    };
    let [aging, stale, expired] = bands.unwrap_or_default().opacities(s.opacity);
    let opacity = match state {
        Status::Fresh | Status::Settling => 1.0,
        Status::Aging => aging,
        Status::Stale => stale,
        Status::Expired => expired,
        _ => s.opacity,
    };
    (state, opacity)
}
