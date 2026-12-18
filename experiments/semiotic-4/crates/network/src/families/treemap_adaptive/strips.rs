//! Ordered strips at arbitrary nested physical spans. The focused endpoint's
//! u64 ratios and cross products are too small for these dimensions.
use super::{
    grid::{Rect, OVERFLOW},
    mass, Graph, Result, Viewport,
};
use std::cmp::Ordering;

#[derive(Clone, Copy, Debug)]
struct Ratio(u128, u128);

impl Ratio {
    // Positive denominators. Equal integral parts leave only the remainders
    // to compare. Taking reciprocals reverses the sense of the comparison.
    fn less(self, other: Self) -> bool {
        let (mut a, mut b, mut c, mut d) = (self.0, self.1, other.0, other.1);
        loop {
            match (a / b).cmp(&(c / d)) {
                Ordering::Less => return true,
                Ordering::Greater => return false,
                Ordering::Equal => {}
            }
            let (r, s) = (a % b, c % d);
            if r == 0 || s == 0 {
                return r < s;
            }
            (a, b, c, d) = (d, s, b, r);
        }
    }
    fn max(self, other: Self) -> Self {
        if self.less(other) {
            other
        } else {
            self
        }
    }
}

fn breaks(weights: &[u128], u: u128, v: u128, total: u128) -> Result<Vec<usize>> {
    let across = u.checked_mul(total).ok_or(OVERFLOW)?;
    let worst = |sum: u128, min: u128, max: u128| -> Result<Ratio> {
        let deep = v
            .checked_mul(sum)
            .and_then(|x| x.checked_mul(sum))
            .ok_or(OVERFLOW)?;
        Ok(Ratio(across.checked_mul(max).ok_or(OVERFLOW)?, deep)
            .max(Ratio(deep, across.checked_mul(min).ok_or(OVERFLOW)?)))
    };
    let n = weights.len();
    let unit = weights[0];
    if weights.iter().all(|&x| x == unit) {
        let mut best = None;
        for k in 1..=n {
            let score = worst((n / k) as u128 * unit, unit, unit)?.max(worst(
                n.div_ceil(k) as u128 * unit,
                unit,
                unit,
            )?);
            if best.is_none_or(|(_, price)| score.less(price)) {
                best = Some((k, score));
            }
        }
        let k = best.ok_or("missing strips")?.0;
        return Ok((1..=k).map(|i| i * (n / k) + i.min(n % k)).collect());
    }
    let mut cost = vec![Ratio(1, 1); n + 1];
    let mut previous = vec![0; n + 1];
    for end in 1..=n {
        let (mut sum, mut min, mut max) = (0, u128::MAX, 0);
        for start in (0..end).rev() {
            let w = weights[start];
            sum += w;
            min = min.min(w);
            max = max.max(w);
            let price = cost[start].max(worst(sum, min, max)?);
            if start == end - 1 || price.less(cost[end]) {
                cost[end] = price;
                previous[end] = start;
            }
        }
    }
    let mut ends = Vec::new();
    let mut end = n;
    while end > 0 {
        ends.push(end);
        end = previous[end];
    }
    ends.reverse();
    Ok(ends)
}

pub(super) fn tile(
    g: &Graph,
    ids: &[usize],
    area: Rect,
    plot: Viewport,
    vertical: bool,
    out: &mut [Rect],
) -> Result<()> {
    let weights = ids
        .iter()
        .map(|&i| u128::from(g.values[i]))
        .collect::<Vec<_>>();
    let total = mass(g, ids);
    let (w, h) = area.physical(plot);
    let (u, v) = if vertical { (h, w) } else { (w, h) };
    let orient = |r: Rect| if vertical { r.flip() } else { r };
    let frame = orient(area);
    let (mut start, mut cumulative, mut y0) = (0, 0, frame.y0);
    for end in breaks(&weights, u, v, total)? {
        let sum = mass(g, &ids[start..end]);
        cumulative += sum;
        let y1 = frame.flip().x(cumulative, total)?;
        let (mut x0, mut run) = (frame.x0, 0);
        for &i in &ids[start..end] {
            run += u128::from(g.values[i]);
            let x1 = frame.x(run, sum)?;
            out[i] = orient(Rect { x0, x1, y0, y1 }.valid()?);
            x0 = x1;
        }
        y0 = y1;
        start = end;
    }
    Ok(())
}

#[test]
fn compare_without_cross_products() {
    let m = u128::MAX;
    assert!(Ratio(m, m - 1).less(Ratio(m - 1, m - 2)));
    assert!(!Ratio(m - 1, m - 2).less(Ratio(m, m - 1)));
    assert!(!Ratio(m, m).less(Ratio(1, 1)));
    for a in 1..16 {
        for b in 1..16 {
            for c in 1..16 {
                for d in 1..16 {
                    assert_eq!(Ratio(a, b).less(Ratio(c, d)), a * d < c * b);
                }
            }
        }
    }
}
