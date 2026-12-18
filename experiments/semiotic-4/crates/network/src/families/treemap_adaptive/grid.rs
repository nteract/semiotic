//! Shared half-open edges on the root's integer lattice. No floating-point
//! decision is made before scene serialization.
use super::{Graph, Result, Viewport};
use crate::families::geometry::{Mark, Point};

pub(super) const G: u128 = 1 << 44;
pub(super) const SCALE: u128 = 100 * G;
pub(super) const OVERFLOW: &str = "arithmetic overflow";

pub(super) fn rounded(n: u128, d: u128) -> Result<u128> {
    n.checked_add(d / 2)
        .ok_or(OVERFLOW)?
        .checked_div(d)
        .ok_or("zero denominator")
}

#[derive(Clone, Copy, Default, Eq, PartialEq, Ord, PartialOrd, Debug)]
pub(super) struct Rect {
    pub x0: u128,
    pub y0: u128,
    pub x1: u128,
    pub y1: u128,
}

impl Rect {
    pub const ROOT: Self = Self {
        x0: 0,
        y0: 0,
        x1: G,
        y1: G,
    };

    pub fn valid(self) -> Result<Self> {
        if self.x0 < self.x1 && self.y0 < self.y1 && self.x1 <= G && self.y1 <= G {
            Ok(self)
        } else {
            Err("invalid grid extent")
        }
    }

    pub fn flip(self) -> Self {
        Self {
            x0: self.y0,
            x1: self.y1,
            y0: self.x0,
            y1: self.x1,
        }
    }

    pub fn x(self, part: u128, total: u128) -> Result<u128> {
        if part > total || total == 0 {
            return Err("invalid cut");
        }
        let span = (self.x1 - self.x0).checked_mul(part).ok_or(OVERFLOW)?;
        Ok(self.x0 + rounded(span, total)?)
    }

    pub fn physical(self, plot: Viewport) -> (u128, u128) {
        (
            94 * u128::from(plot.width) * (self.x1 - self.x0),
            91 * u128::from(plot.height) * (self.y1 - self.y0),
        )
    }

    // Round the physical center including the 18-unit logical inset.
    pub fn center(self, plot: Viewport) -> Result<(u128, u128)> {
        let x = 6 * G + 94 * (self.x0 + self.x1);
        let y = 9 * G + 91 * (self.y0 + self.y1);
        Ok((
            rounded(x * u128::from(plot.width) * 1024, 2 * SCALE)?,
            rounded(y * u128::from(plot.height) * 1024, 2 * SCALE)?,
        ))
    }

    pub fn mark(self) -> Mark {
        let x = |v| 18. + 564. * v as f64 / G as f64;
        let y = |v| 18. + 364. * v as f64 / G as f64;
        let (l, r, t, b) = (x(self.x0), x(self.x1), y(self.y0), y(self.y1));
        Mark::rect(Point::new((l + r) / 2., (t + b) / 2.), r - l, b - t)
    }

    fn area(self) -> u128 {
        (self.x1 - self.x0) * (self.y1 - self.y0)
    }

    pub fn check_share(self, mass: u128, total: u128) -> Result<()> {
        self.valid()?;
        let full = total.checked_mul(G * G).ok_or(OVERFLOW)?;
        let desired = mass.checked_mul(G * G).ok_or(OVERFLOW)?;
        let actual = total.checked_mul(self.area()).ok_or(OVERFLOW)?;
        if actual.abs_diff(desired) > (full / 1_000_000_000).min(desired / 100_000) {
            return Err("root share error");
        }
        Ok(())
    }
}

/// The graph has already established unique IDs and one rooted tree. Source
/// indices identify both the box array and the permutation used for traversal.
pub(super) fn check(g: &Graph, boxes: &[Rect], order: &[usize]) -> Result<()> {
    let root = g.root.ok_or("missing root")?;
    let n = g.nodes.len();
    if boxes.len() != n || order.len() != n || boxes[root] != Rect::ROOT {
        return Err("incomplete grid");
    }
    let mut seen = vec![false; n];
    for &i in order {
        if i >= n || seen[i] {
            return Err("invalid traversal");
        }
        seen[i] = true;
    }
    for (i, &r) in boxes.iter().enumerate() {
        r.check_share(g.values[i].into(), g.values[root].into())?;
        if g.children[i].is_empty() {
            continue;
        }
        let mut area = 0u128;
        let mut mass = 0u64;
        for (pos, &j) in g.children[i].iter().enumerate() {
            let c = boxes[j].valid()?;
            if c.x0 < r.x0 || c.x1 > r.x1 || c.y0 < r.y0 || c.y1 > r.y1 {
                return Err("outside parent");
            }
            for &k in &g.children[i][..pos] {
                let b = boxes[k];
                if c.x0 < b.x1 && b.x0 < c.x1 && c.y0 < b.y1 && b.y0 < c.y1 {
                    return Err("overlapping siblings");
                }
            }
            area = area.checked_add(c.area()).ok_or(OVERFLOW)?;
            mass = mass.checked_add(g.values[j]).ok_or(OVERFLOW)?;
        }
        if area != r.area() || mass != g.values[i] {
            return Err("incomplete partition");
        }
    }
    Ok(())
}

#[test]
fn reject_forged_grids() {
    let input = crate::families::parse_input(br#"{"kind":"treemap","nodes":[{"id":"root"},{"id":"a","parent":"root"},{"id":"b","parent":"root"}]}"#).unwrap();
    let g = Graph::from_input(&input).unwrap();
    let mut boxes = [
        Rect::ROOT,
        Rect {
            x1: G / 2,
            ..Rect::ROOT
        },
        Rect {
            x0: G / 2,
            ..Rect::ROOT
        },
    ];
    let order = [0, 1, 2];
    assert_eq!(check(&g, &boxes, &order), Ok(()));
    assert_eq!(check(&g, &boxes, &[0, 1, 1]), Err("invalid traversal"));
    boxes[1].x1 += 1;
    assert_eq!(check(&g, &boxes, &order), Err("overlapping siblings"));
    boxes[1].x1 -= 2;
    assert_eq!(check(&g, &boxes, &order), Err("incomplete partition"));
    boxes[1].x1 = G / 3;
    boxes[2].x0 = G / 3;
    assert_eq!(check(&g, &boxes, &order), Err("root share error"));
    boxes[2].x0 = G;
    assert_eq!(check(&g, &boxes, &order), Err("invalid grid extent"));
    assert_eq!(Rect::ROOT.check_share(u128::MAX, 1), Err(OVERFLOW));
}
