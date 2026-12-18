use super::{
    binary,
    grid::{Rect, OVERFLOW},
    mass, Graph, Result, Viewport,
};

const Q: u128 = 1 << 36;

fn product(a: u128, b: u128) -> Result<u128> {
    a.checked_mul(b).ok_or(OVERFLOW)
}

// Factor the sign test before multiplying. In [L,R] both terms are
// nonnegative, so checked unsigned factors also catch an invalid bracket.
fn regions(area: Rect, [a, b, c, d, e]: [u128; 5]) -> Result<[Rect; 5]> {
    let total = [a, b, c, d, e]
        .into_iter()
        .try_fold(0u128, u128::checked_add)
        .ok_or(OVERFLOW)?;
    if [a, b, c, d, e].contains(&0) {
        return Err("empty region");
    }
    let aq = product(a, Q)?;
    let bq = product(b, Q)?;
    let sign = |k| -> Result<i128> {
        let x = product(total, k)?.checked_sub(aq).ok_or("bracket")?;
        let y = product(total - c, Q - k)?
            .checked_sub(bq)
            .ok_or("bracket")?;
        let z = product(total, Q - k)?.checked_sub(bq).ok_or("bracket")?;
        let lhs = i128::try_from(product(x, y)?).map_err(|_| OVERFLOW)?;
        let rhs = i128::try_from(product(product(k, d)?, z)?).map_err(|_| OVERFLOW)?;
        lhs.checked_sub(rhs).ok_or(OVERFLOW)
    };
    let mut lo = product(total - b - c, Q)?.div_ceil(total);
    let mut hi = product(total - c - b, Q)? / (total - c);
    if lo >= hi || sign(lo)? < 0 || sign(hi)? > 0 {
        return Err("bracket");
    }
    for _ in 0..36 {
        if hi - lo <= 1 {
            break;
        }
        let mid = (lo + hi) / 2;
        if sign(mid)? > 0 {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let k = if sign(lo)?.unsigned_abs() <= sign(hi)?.unsigned_abs() {
        lo
    } else {
        hi
    };
    let x = area.x(k, Q)?;
    let l = area.x(
        product(d, k)?,
        product(total, k)?.checked_sub(aq).ok_or("bracket")?,
    )?;
    let t = area.flip().x(aq, product(total, k)?)?;
    let bottom = area.flip().x(bq, product(total, Q - k)?)?;
    Ok([
        Rect {
            x1: x,
            y1: t,
            ..area
        }
        .valid()?,
        Rect {
            x0: x,
            y1: bottom,
            ..area
        }
        .valid()?,
        Rect {
            x0: l,
            y0: bottom,
            ..area
        }
        .valid()?,
        Rect {
            x1: l,
            y0: t,
            ..area
        }
        .valid()?,
        Rect {
            x0: l,
            y0: t,
            x1: x,
            y1: bottom,
        }
        .valid()?,
    ])
}

pub(super) fn tile(
    g: &Graph,
    siblings: &mut Vec<usize>,
    area: Rect,
    plot: Viewport,
    center: usize,
    shift: usize,
    out: &mut [Rect],
) -> Result<()> {
    siblings.retain(|&i| i != center);
    let total = mass(g, siblings);
    let mut prefix = vec![0];
    for &i in siblings.iter() {
        prefix.push(prefix.last().unwrap() + u128::from(g.values[i]));
    }
    let mut ends = [0, 0, 0, 0, siblings.len()];
    for j in 1..4 {
        ends[j] = (ends[j - 1] + 1..=siblings.len() - (4 - j))
            .min_by_key(|&p| (4 * prefix[p]).abs_diff(j as u128 * total))
            .ok_or("empty arm")?;
    }
    let runs: [&[usize]; 4] = std::array::from_fn(|i| {
        let arm = (i + shift) % 4;
        &siblings[ends[arm]..ends[arm + 1]]
    });
    let [a, b, c, d] = runs.map(|run| mass(g, run));
    let cells = regions(area, [a, b, c, d, u128::from(g.values[center])])?;
    for (run, cell) in runs.into_iter().zip(cells) {
        binary(g, run, cell, plot, out)?;
    }
    out[center] = cells[4];
    siblings.rotate_left(ends[shift]);
    siblings.push(center);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn arithmetic_probe() {
        for (domain, expected) in [(8u128, [32768, 0, 0]), (2, [13, 13, 6])] {
            let mut counts = [0; 3];
            for mut i in 0..domain.pow(5u32) {
                let weights = std::array::from_fn(|_| {
                    let digit = i % domain;
                    i /= domain;
                    if domain == 2 && digit == 1 {
                        1_000_000
                    } else {
                        digit + 1
                    }
                });
                let result = regions(Rect::ROOT, weights).and_then(|cells| {
                    for (r, w) in cells.into_iter().zip(weights) {
                        r.check_share(w, weights.iter().sum())?;
                    }
                    Ok(())
                });
                counts[match result {
                    Ok(()) => 0,
                    Err("bracket") => 1,
                    Err("root share error") => 2,
                    Err(other) => panic!("{weights:?}: {other}"),
                }] += 1;
            }
            assert_eq!(counts, expected);
        }
        assert_eq!(regions(Rect::ROOT, [u128::MAX; 5]), Err(OVERFLOW));
    }
}
