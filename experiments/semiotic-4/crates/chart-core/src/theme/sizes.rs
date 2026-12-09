//! Sizes that follow the box a chart is drawn in.
//!
//! A radius or a stroke that reads well in a chart of the usual size is too
//! heavy in one drawn 24 pixels tall. Each such size is one [`Role`]: a share
//! of the plot's short side, with a floor under which it stops reading. The
//! value a chart draws at its usual size is the ceiling, so a chart large
//! enough for it is drawn as it always was.
//!
//! No floor is taken on trust. A size is never more than [`CAP`] of the short
//! side, whatever its floor asks, and a size that depends on another is
//! computed from the room the other left: a ring's inner radius is its outer
//! radius less its thickness, so it cannot pass the outer one. A box too
//! small for a floor is drawn with what fits and said to be crowded.

/// The largest share of the short side a single size may take.
pub const CAP: f64 = 0.25;

/// One kind of size: the short side divided by `per`, and the least it is
/// drawn at while the box has room for that. A share is kept as its divisor
/// so that a whole number of pixels stays one.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Role {
    pub name: &'static str,
    pub per: f64,
    pub floor: f64,
}

/// The radius of a point that encodes nothing by its size.
pub const POINT: Role = Role {
    name: "point",
    per: 16.0,
    floor: 1.5,
};

/// The radius of the largest mark whose size encodes a value.
pub const MARK: Role = Role {
    name: "mark",
    per: 6.0,
    floor: 2.0,
};

/// The width of a line or of an edge.
pub const STROKE: Role = Role {
    name: "stroke",
    per: 20.0,
    floor: 1.0,
};

/// The width of the ring drawn around the cursor's mark or the selected one.
pub const EMPHASIS: Role = Role {
    name: "emphasis",
    per: 12.0,
    floor: 1.0,
};

/// The least thickness of a ring, while its outer radius has room for it.
pub const RING: f64 = 2.0;

/// A size as it is drawn, and whether the box cut it below its floor.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Fitted {
    pub size: f64,
    pub crowded: bool,
}

/// The short side of a plot, or zero for one that has no room at all.
pub fn short_side(width: f64, height: f64) -> f64 {
    // `f64::min` skips a side that is not a number, so each side is checked itself.
    if [width, height]
        .iter()
        .all(|side| side.is_finite() && *side > 0.0)
    {
        width.min(height)
    } else {
        0.0
    }
}

fn length(value: f64) -> f64 {
    if value.is_finite() && value > 0.0 {
        value
    } else {
        0.0
    }
}

impl Role {
    /// The size drawn in a plot whose short side is `short`, where a chart
    /// of the usual size draws `ceiling`.
    pub fn fit(self, short: f64, ceiling: f64) -> Fitted {
        self.fit_look(short, ceiling, ceiling)
    }

    /// The size drawn in a plot whose short side is `short`, for a look that
    /// draws `ceiling` at the usual size where the built-in look draws
    /// `usual`. The look keeps its proportion to the built-in one: a theme
    /// that draws twice as heavy takes twice the share of the short side, so
    /// both are drawn in full from the same plot, and a theme's 32-pixel
    /// point is not cut down in a plot that draws the built-in 3 in full.
    pub fn fit_look(self, short: f64, ceiling: f64, usual: f64) -> Fitted {
        let (short, ceiling, usual) = (length(short), length(ceiling), length(usual));
        // What the role asks for before the box is consulted.
        let least = self.floor.min(ceiling);
        let share = if usual > 0.0 && ceiling != usual {
            short * ceiling / (self.per * usual)
        } else {
            short / self.per
        };
        let size = share.max(least).min(ceiling).min(short * CAP);
        Fitted {
            size,
            crowded: size < least,
        }
    }

    /// The short side from which a chart draws `ceiling` itself. A plot at
    /// least this large is drawn exactly as it was before sizes followed it.
    pub fn settles(self, ceiling: f64) -> f64 {
        self.settles_look(ceiling, ceiling)
    }

    /// The short side from which a look that draws `ceiling` where the
    /// built-in look draws `usual` is drawn in full: where the built-in size
    /// is, unless the look is too heavy for a quarter of that side.
    pub fn settles_look(self, ceiling: f64, usual: f64) -> f64 {
        let (ceiling, usual) = (length(ceiling), length(usual));
        let reference = if usual > 0.0 { usual } else { ceiling };
        if self.floor >= ceiling {
            ceiling / CAP
        } else {
            (reference * self.per).max(ceiling / CAP)
        }
    }
}

/// The room a mark gives up at each edge so that a half-extent of
/// `half_extent` stays inside the plot. At most [`CAP`] of the short side,
/// so at least half of each side is left to draw in.
pub fn inset(half_extent: f64, short: f64) -> f64 {
    length(half_extent).min(length(short) * CAP)
}

/// A ring's radii: `[inner, outer]`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ring {
    pub inner: f64,
    pub outer: f64,
    /// The ring is thinner than [`RING`] because its outer radius is.
    pub crowded: bool,
}

/// The ring of outer radius `outer` whose hole is `ratio` of it, kept at
/// least [`RING`] thick while the outer radius has room. The inner radius is
/// what the thickness leaves, so it is never negative and is below the outer
/// one whenever there is a ring to draw. A ratio outside `[0, 1)` is read as
/// its nearest bound.
pub fn ring(outer: f64, ratio: f64) -> Ring {
    let outer = length(outer);
    let ratio = if ratio.is_finite() {
        ratio.clamp(0.0, 1.0)
    } else {
        0.0
    };
    let least = RING.min(outer);
    let thickness = (outer * (1.0 - ratio)).max(least).min(outer);
    Ring {
        inner: (outer - thickness).max(0.0),
        outer,
        crowded: outer < RING,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROLES: [(Role, &[f64]); 4] = [
        (POINT, &[2.0, 3.0]),
        (MARK, &[12.0, 16.0]),
        (STROKE, &[1.0, 1.75, 2.0]),
        (EMPHASIS, &[2.0, 3.0]),
    ];

    /// Short sides from half a pixel to two thousand, densest where they are small.
    fn boxes() -> Vec<f64> {
        let mut out = vec![0.5];
        let mut side = 1.0;
        while side <= 2000.0 {
            out.push(side);
            side += if side < 128.0 { 0.25 } else { 7.0 };
        }
        out
    }

    #[test]
    fn a_size_is_never_negative_and_never_takes_more_than_the_cap() {
        for (role, ceilings) in ROLES {
            for &ceiling in ceilings {
                for short in boxes() {
                    let Fitted { size, .. } = role.fit(short, ceiling);
                    assert!(size.is_finite() && size > 0.0, "{} at {short}", role.name);
                    assert!(size <= short * CAP + 1e-12, "{} at {short}", role.name);
                    assert!(size <= ceiling, "{} at {short}", role.name);
                }
            }
        }
    }

    #[test]
    fn a_size_never_shrinks_as_the_box_grows() {
        for (role, ceilings) in ROLES {
            for &ceiling in ceilings {
                let mut last = 0.0;
                for short in boxes() {
                    let Fitted { size, .. } = role.fit(short, ceiling);
                    assert!(size >= last, "{} at {short}", role.name);
                    last = size;
                }
            }
        }
    }

    #[test]
    fn a_chart_of_the_usual_size_is_drawn_as_it_was() {
        for (role, ceilings) in ROLES {
            for &ceiling in ceilings {
                let settles = role.settles(ceiling);
                for short in boxes() {
                    let fitted = role.fit(short, ceiling);
                    if short >= settles {
                        assert_eq!(
                            fitted,
                            Fitted {
                                size: ceiling,
                                crowded: false
                            },
                            "{} at {short}",
                            role.name
                        );
                    } else {
                        assert!(fitted.size < ceiling, "{} at {short}", role.name);
                    }
                }
            }
        }
    }

    #[test]
    fn a_theme_keeps_its_proportion_to_the_built_in_look() {
        for (role, ceilings) in ROLES {
            for &usual in ceilings {
                // The built-in look is the same whichever way it is asked for.
                for short in boxes() {
                    assert_eq!(role.fit_look(short, usual, usual), role.fit(short, usual));
                }
                assert_eq!(role.settles_look(usual, usual), role.settles(usual));
                for ceiling in [0.5, 1.0, 1.5, 2.0, 5.0, 12.0, 32.0] {
                    let settles = role.settles_look(ceiling, usual);
                    let mut last = 0.0;
                    for short in boxes() {
                        let Fitted { size, .. } = role.fit_look(short, ceiling, usual);
                        assert!(
                            size.is_finite() && size > 0.0,
                            "{} {ceiling} at {short}",
                            role.name
                        );
                        assert!(
                            size <= short * CAP + 1e-12,
                            "{} {ceiling} at {short}",
                            role.name
                        );
                        assert!(
                            size <= ceiling && size >= last,
                            "{} {ceiling} at {short}",
                            role.name
                        );
                        if short >= settles {
                            assert_eq!(size, ceiling, "{} {ceiling} at {short}", role.name);
                        }
                        last = size;
                    }
                }
            }
        }
        // A theme's large point is drawn in full where the built-in point is,
        // once a quarter of the short side has room for it.
        assert_eq!(POINT.fit_look(160.0, 32.0, 3.0).size, 32.0);
        assert_eq!(POINT.settles_look(32.0, 3.0), 128.0);
        assert_eq!(POINT.settles_look(5.0, 3.0), 48.0);
        // Below that it shrinks in the built-in look's proportion, and the box still wins.
        assert_eq!(POINT.fit_look(24.0, 6.0, 3.0).size, 3.0);
        assert_eq!(POINT.fit_look(24.0, 32.0, 3.0).size, 6.0);
        assert!(POINT.fit_look(3.0, 32.0, 3.0).crowded);
        // A lighter look shrinks with it, down to the floor.
        assert_eq!(EMPHASIS.fit_look(24.0, 1.5, 3.0).size, 1.0);
        assert_eq!(EMPHASIS.fit_look(24.0, 5.0, 3.0).size, 24.0 * 5.0 / 36.0);
    }

    #[test]
    fn a_floor_holds_until_the_box_cannot_give_it() {
        // A sparkline's 24 pixels.
        assert_eq!(POINT.fit(24.0, 3.0).size, 1.5);
        assert_eq!(MARK.fit(24.0, 12.0).size, 4.0);
        assert_eq!(STROKE.fit(24.0, 1.75).size, 1.2);
        assert_eq!(MARK.settles(16.0), 96.0);
        assert_eq!(STROKE.settles(1.0), 4.0);
        assert_eq!(EMPHASIS.fit(24.0, 3.0).size, 2.0);
        assert!(!POINT.fit(24.0, 3.0).crowded);
        // Eight pixels still hold every floor.
        assert_eq!(POINT.fit(8.0, 3.0).size, 1.5);
        assert_eq!(MARK.fit(8.0, 12.0).size, 2.0);
        assert!(!MARK.fit(8.0, 12.0).crowded);
        // Three do not: the box wins and says so.
        for (role, ceilings) in ROLES {
            let fitted = role.fit(3.0, ceilings[ceilings.len() - 1]);
            assert_eq!(fitted.size, 0.75, "{}", role.name);
            assert!(fitted.crowded, "{}", role.name);
        }
        // A ceiling under the floor is the chart's own choice, not crowding.
        assert_eq!(
            POINT.fit(240.0, 1.0),
            Fitted {
                size: 1.0,
                crowded: false
            }
        );
    }

    #[test]
    fn a_box_with_no_room_draws_nothing() {
        for short in [0.0, -4.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            assert_eq!(short_side(short, 10.0), 0.0);
            assert_eq!(short_side(10.0, short), 0.0);
            assert_eq!(POINT.fit(short_side(short, 10.0), 3.0).size, 0.0);
            assert_eq!(POINT.fit(short, 3.0).size, 0.0);
        }
        assert_eq!(POINT.fit(24.0, f64::NAN).size, 0.0);
        assert_eq!(POINT.fit(24.0, -3.0).size, 0.0);
        assert_eq!(short_side(120.0, 24.0), 24.0);
    }

    #[test]
    fn an_inset_leaves_at_least_half_of_each_side() {
        for short in boxes() {
            for half in [0.0, 0.5, 1.5, 3.0, 12.0, 400.0] {
                let edge = inset(half, short);
                assert!(edge >= 0.0 && edge <= half);
                assert!(
                    short - 2.0 * edge >= short / 2.0 - 1e-12,
                    "{half} in {short}"
                );
            }
        }
        assert_eq!(inset(f64::NAN, 24.0), 0.0);
        assert_eq!(inset(3.0, 0.0), 0.0);
    }

    #[test]
    fn a_ring_is_never_inverted() {
        for outer in boxes() {
            for step in 0..=100 {
                let ratio = f64::from(step) / 100.0;
                let Ring { inner, .. } = ring(outer, ratio);
                assert!(inner >= 0.0, "{ratio} of {outer}");
                assert!(inner < outer, "{ratio} of {outer}");
                // Asking for a larger hole never gives a smaller one.
                assert!(inner <= outer * ratio + 1e-12, "{ratio} of {outer}");
            }
        }
        // The hole closes as the box shrinks: a donut becomes a pie.
        assert_eq!(ring(12.0, 0.5).inner, 6.0);
        assert_eq!(ring(3.0, 0.5).inner, 1.0);
        assert_eq!(ring(1.5, 0.5).inner, 0.0);
        assert!(ring(1.5, 0.5).crowded);
        assert!(!ring(3.0, 0.5).crowded);
        // Nothing to draw is nothing, whatever the ratio says.
        for ratio in [0.5, 1.0, 7.0, -3.0, f64::NAN] {
            for outer in [0.0, -2.0, f64::NAN] {
                assert_eq!(ring(outer, ratio).inner, 0.0);
                assert_eq!(ring(outer, ratio).outer, 0.0);
            }
            let fitted = ring(10.0, ratio);
            assert!(fitted.inner >= 0.0 && fitted.inner < fitted.outer);
        }
    }
}
