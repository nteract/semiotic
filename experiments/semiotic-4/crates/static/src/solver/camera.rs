//! Geographic camera in normalized world coordinates. Each disconnected
//! part stays with its owner through wrap, projection and viewport clipping.
use super::*;
use std::f64::consts::PI;
pub type Point = [f64; 2];
// Latitude whose Mercator ordinate reaches the edge of the square world.
pub const MERCATOR_LATITUDE: f64 = 85.0511287798066;
pub const MAX_VERTICES: usize = 262_144;
pub const MAX_MARKS: usize = 65_536;

pub fn position(p: Point) -> Result<Point> {
    if p[0].abs() > 180. || p[1].abs() > 90. {
        Err("invalidInput")
    } else {
        Ok(p)
    }
}

pub struct Piece {
    pub owner: Option<usize>,
    pub role: &'static str,
    pub shape: Shape,
    pub stroke: f64,
}

#[derive(Deserialize, Clone, Copy)]
#[serde(deny_unknown_fields)]
pub struct View {
    pub center: Point,
    pub zoom: f64,
}

fn latitude(y: f64) -> f64 {
    ((1. - 2. * y) * PI).sinh().atan().to_degrees()
}
fn wrap(x: f64) -> f64 {
    x - x.floor()
}

pub struct World {
    pub owner: usize,
    pub role: &'static str,
    paths: Vec<Vec<Point>>,
    radius: f64,
    stroke: f64,
    left: f64,
    top: f64,
    right: f64,
    bottom: f64,
}

impl World {
    pub fn new(m: Mark, owner: usize, flat: bool, radius: f64, stroke: f64) -> Result<Self> {
        let mut paths = match m.shape {
            Shape::Point { x, y, .. } => vec![vec![[x, y]]],
            Shape::Polygon { rings } => rings,
            Shape::Path { points, .. } => vec![points],
            _ => return Err("invalidInput"),
        };
        let (mut left, mut top, mut right, mut bottom) = (1f64, 1f64, 0f64, 0f64);
        for [x, y] in paths.iter_mut().flatten() {
            if flat && m.role == "route" {
                if *y < 1e-9 || *y > 256. - 1e-9 {
                    return Err("invalidInput");
                }
                *y = 0.5 - latitude(*y / 256.) / 360.;
            } else {
                *y /= 256.;
            }
            *x /= 256.;
            left = left.min(*x);
            right = right.max(*x);
            top = top.min(*y);
            bottom = bottom.max(*y);
        }
        Ok(Self {
            owner,
            role: m.role,
            paths,
            radius,
            stroke,
            left,
            right,
            top,
            bottom,
        })
    }
}

// Find the largest gap *between intervals*. Looking only at vertices can put
// the cut through the interior of a region.
pub fn fit(plot: Size, world: &[World], padding: f64, flat: bool, tiles: bool) -> Result<View> {
    if !(0.0..0.5).contains(&padding) {
        return Err("invalidInput");
    }
    let mut ordered: Vec<_> = world.iter().collect();
    ordered.sort_by(|a, b| a.left.total_cmp(&b.left));
    let (mut x, mut dx, mut lo, mut hi) = (0.5, 1., 0., 1.);
    if let Some(first) = ordered.first() {
        let (mut end, mut gap) = (first.right, -1.);
        lo = first.top;
        hi = first.bottom;
        for (i, p) in ordered.iter().enumerate() {
            end = end.max(p.right);
            lo = lo.min(p.top);
            hi = hi.max(p.bottom);
            let next = ordered.get(i + 1).map_or(first.left + 1., |n| n.left);
            if next - end > gap {
                gap = next - end;
                dx = 1. - gap;
                x = wrap(next + dx / 2.);
            }
        }
    }
    let scale = if dx < 1e-14 && hi - lo < 1e-14 {
        1024.
    } else {
        (plot.width / dx.max(1e-14)).min(plot.height / (hi - lo).max(1e-14)) * (1. - 2. * padding)
    };
    let y = (lo + hi) / 2.;
    Ok(View {
        center: [
            wrap(x) * 360. - 180.,
            if flat {
                ((0.5 - y) * 360.).clamp(-90., 90.)
            } else {
                latitude(y.clamp(0., 1.))
            },
        ],
        zoom: (scale / 256.)
            .log2()
            .clamp(if tiles { 0. } else { -8. }, 22.),
    })
}

pub fn place(
    plot: Size,
    world: Vec<World>,
    view: View,
    flat: bool,
    tiles: bool,
) -> Result<Vec<Piece>> {
    let [lon, lat] = position(view.center)?;
    if !(-8.0..=22.).contains(&view.zoom) || tiles && view.zoom < 0. {
        return Err("invalidInput");
    }
    let cx = (lon + 180.) / 360.;
    let cy = if flat {
        0.5 - lat / 360.
    } else {
        ((1. - lat
            .clamp(-MERCATOR_LATITUDE, MERCATOR_LATITUDE)
            .to_radians()
            .tan()
            .asinh()
            / PI)
            / 2.)
            .clamp(0., 1.)
    };
    let scale = 256. * view.zoom.exp2();
    let screen = |[u, v]: Point, copy: f64| {
        [
            plot.width / 2. + (u + copy - cx) * scale,
            plot.height / 2. + (v - cy) * scale,
        ]
    };
    let mut output = Projection::new(plot);
    for m in world {
        let [l, t] = screen([m.left, m.top], 0.);
        let [r, b] = screen([m.right, m.bottom], 0.);
        if t - m.radius > plot.height || b + m.radius < 0. {
            continue;
        }
        let mut start = ((-r - m.radius) / scale).ceil();
        let mut end = ((plot.width - l + m.radius) / scale).floor();
        if !tiles && scale < plot.width {
            let nearest = ((plot.width - l - r) / (2. * scale) + 0.5).floor();
            start = start.max(nearest);
            end = end.min(nearest)
        }
        if end - start > 66. {
            return Err("invalidInput");
        }
        for copy in start as i64..=end as i64 {
            let projected = |p: &Point| screen(*p, copy as f64);
            match m.role {
                "symbol" => output.point(m.owner, projected(&m.paths[0][0]), m.radius)?,
                "region" => output.polygon(
                    m.owner,
                    m.paths
                        .iter()
                        .map(|r| r.iter().map(projected).collect())
                        .collect(),
                )?,
                "route" => output.path(
                    m.owner,
                    "route",
                    m.paths[0].iter().map(projected).collect(),
                    m.stroke,
                )?,
                _ => return Err("invalidInput"),
            }
        }
    }
    Ok(output.marks)
}

pub fn segment([x, y]: Point, [r, b]: Point, plot: Size) -> Option<[Point; 2]> {
    let (dx, dy) = (r - x, b - y);
    let (mut low, mut high) = (0f64, 1f64);
    for (d, n) in [
        (-dx, x),
        (dx, plot.width - x),
        (-dy, y),
        (dy, plot.height - y),
    ] {
        if d == 0. && n < 0. {
            return None;
        }
        if d < 0. {
            low = low.max(n / d)
        }
        if d > 0. {
            high = high.min(n / d)
        }
    }
    (low < high && (dx != 0. || dy != 0.))
        .then_some([[x + low * dx, y + low * dy], [x + high * dx, y + high * dy]])
}

fn clip(mut ring: Vec<Point>, plot: Size) -> Vec<Point> {
    for (axis, edge, side) in [
        (0, 0., 1.),
        (1, 0., 1.),
        (0, plot.width, -1.),
        (1, plot.height, -1.),
    ] {
        let Some(mut a) = ring.last().copied() else {
            break;
        };
        let mut next = Vec::new();
        let inside = |p: Point| (p[axis] - edge) * side >= 0.;
        for b in ring {
            if inside(a) != inside(b) {
                let t = (edge - a[axis]) / (b[axis] - a[axis]);
                let mut point = [edge; 2];
                let j = 1 - axis;
                point[j] = a[j] + (b[j] - a[j]) * t;
                next.push(point);
            }
            if inside(b) {
                next.push(b)
            }
            a = b;
        }
        ring = next;
    }
    ring
}
fn area(ring: &Vec<Point>) -> f64 {
    let Some(mut a) = ring.last() else { return 0. };
    let mut sum = 0.;
    for b in ring {
        sum += a[0] * b[1] - a[1] * b[0];
        a = b
    }
    sum.abs() / 2.
}

pub struct Projection {
    plot: Size,
    pub marks: Vec<Piece>,
    vertices: usize,
}

impl Projection {
    pub fn new(plot: Size) -> Self {
        Self {
            plot,
            marks: vec![],
            vertices: 0,
        }
    }
    fn add(
        &mut self,
        owner: usize,
        role: &'static str,
        shape: Shape,
        stroke: f64,
        n: usize,
    ) -> Result<()> {
        self.vertices += n;
        if self.vertices > MAX_VERTICES || self.marks.len() >= MAX_MARKS {
            return Err("invalidInput");
        }
        self.marks.push(Piece {
            owner: Some(owner),
            role,
            shape,
            stroke,
        });
        Ok(())
    }
    pub fn point(&mut self, owner: usize, [x, y]: Point, radius: f64) -> Result<()> {
        if radius > 0.
            && x + radius > 0.
            && y + radius > 0.
            && x - radius < self.plot.width
            && y - radius < self.plot.height
        {
            self.add(owner, "symbol", Shape::Point { x, y, radius }, 1., 1)?;
        }
        Ok(())
    }
    pub fn polygon(&mut self, owner: usize, paths: Vec<Vec<Point>>) -> Result<()> {
        let mut rings: Vec<_> = paths.into_iter().map(|r| clip(r, self.plot)).collect();
        if area(&rings[0]) > rings[1..].iter().map(area).sum() {
            let n = rings.iter().map(Vec::len).sum();
            rings.retain(|r| r.len() >= 3);
            self.add(owner, "region", Shape::Polygon { rings }, 1., n)?;
        }
        Ok(())
    }
    pub fn path(
        &mut self,
        owner: usize,
        role: &'static str,
        path: Vec<Point>,
        stroke: f64,
    ) -> Result<()> {
        if stroke == 0. {
            return Ok(());
        }
        let mut points = vec![];
        for (i, pair) in path.windows(2).enumerate() {
            let part = segment(pair[0], pair[1], self.plot);
            if let Some([a, b]) = part {
                if points.is_empty() {
                    points.push(a)
                }
                points.push(b)
            }
            let [x, y] = pair[1];
            if points.len() > 1
                && (part.is_none()
                    || x < 0.
                    || x > self.plot.width
                    || y < 0.
                    || y > self.plot.height
                    || i + 2 == path.len())
            {
                let n = points.len();
                self.add(
                    owner,
                    role,
                    Shape::Path {
                        points: std::mem::take(&mut points),
                        closed: false,
                    },
                    stroke,
                    n,
                )?
            }
        }
        Ok(())
    }
}
