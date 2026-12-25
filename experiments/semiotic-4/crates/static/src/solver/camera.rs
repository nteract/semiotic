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

pub fn segment(a: Point, b: Point, plot: Size) -> Option<[Point; 2]> {
    cut(a, b, [0., 0., plot.width, plot.height])
}

fn cut([x, y]: Point, [r, b]: Point, frame: [f64; 4]) -> Option<[Point; 2]> {
    let [left, top, right, bottom] = frame;
    let (dx, dy) = (r - x, b - y);
    let (mut low, mut high) = (0f64, 1f64);
    for (d, n) in [
        (-dx, x - left),
        (dx, right - x),
        (-dy, y - top),
        (dy, bottom - y),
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

fn clip(mut ring: Vec<Point>, [left, top, right, bottom]: [f64; 4]) -> Vec<Point> {
    for (axis, edge, side) in [
        (0, left, 1.),
        (1, top, 1.),
        (0, right, -1.),
        (1, bottom, -1.),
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
        owner: Option<usize>,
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
            owner,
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
            self.add(Some(owner), "symbol", Shape::Point { x, y, radius }, 1., 1)?;
        }
        Ok(())
    }
    pub fn polygon(&mut self, owner: usize, paths: Vec<Vec<Point>>) -> Result<()> {
        let frame = [0., 0., self.plot.width, self.plot.height];
        let mut rings: Vec<_> = paths.into_iter().map(|r| clip(r, frame)).collect();
        if area(&rings[0]) > rings[1..].iter().map(area).sum() {
            let n = rings.iter().map(Vec::len).sum();
            rings.retain(|r| r.len() >= 3);
            self.add(Some(owner), "region", Shape::Polygon { rings }, 1., n)?;
        }
        Ok(())
    }
    pub fn path(
        &mut self,
        owner: impl Into<Option<usize>>,
        role: &'static str,
        path: Vec<Point>,
        stroke: f64,
    ) -> Result<()> {
        let owner = owner.into();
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

// Projections with a curved outline, matching geo-projections.mjs. Plane
// units are world widths, so a zoom level means one scale on every map.
type Vector = [f64; 3];
const TURN: f64 = 2. * PI;
const STEP: f64 = 2.5;

#[derive(Clone, Copy)]
pub enum Surface {
    EqualEarth(f64),
    NaturalEarth(f64),
    Albers,
    Globe,
}

pub fn wrap_longitude(lon: f64) -> f64 {
    if lon.abs() <= 180. {
        lon
    } else {
        lon - 360. * ((lon + 180.) / 360.).floor()
    }
}
// Ties round up, as they do in the browser.
fn nearest(x: f64) -> f64 {
    (x + 0.5).floor()
}
// Match geo-projections.mjs. A round trip through the solver can put an
// exact multiple of STEP just above the boundary on one platform.
fn segments(degrees: f64) -> usize {
    ((degrees - 1e-10) / STEP).ceil().max(1.) as usize
}
fn steps(from: Point, to: Point) -> usize {
    segments((to[0] - from[0]).abs().max((to[1] - from[1]).abs()))
}
fn between(a: Point, b: Point, i: usize, n: usize) -> Point {
    let (i, n) = (i as f64, n as f64);
    [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n]
}
fn dense(points: &[Point], closed: bool, count: &mut usize) -> Result<Vec<Point>> {
    let mut out = vec![];
    let mut a = points[if closed { points.len() - 1 } else { 0 }];
    if !closed {
        out.push(a)
    }
    for &b in &points[usize::from(!closed)..] {
        let n = steps(a, b);
        *count += n;
        if *count > MAX_VERTICES {
            return Err("invalidInput");
        }
        out.extend((1..n).map(|i| between(a, b, i, n)));
        out.push(b);
        a = b;
    }
    Ok(out)
}

/// A coast around a pole has no far side in degrees. Close it along the pole,
/// starting where the ring never turns back, as near to the map edge as we can.
///
/// An outline and a hole that both go around the world close over the pole on
/// the hole's side, which the caller names, so the hole stays inside.
pub fn close_over_pole(ring: Vec<Point>, meridian: f64, chosen: Option<f64>) -> Vec<Point> {
    if ring.len() < 4 {
        return ring;
    }
    let n = ring.len() - 1;
    // An open ring is the solver's to refuse. Closing it here would drop its last place.
    if ring[0] != ring[n] {
        return ring;
    }
    let mut along = vec![ring[0][0]];
    for i in 1..=n {
        let d = ring[i][0] - ring[i - 1][0];
        along.push(along[i - 1] + d - 360. * nearest(d / 360.))
    }
    let turned = nearest((along[n] - along[0]) / 360.);
    if turned.abs() != 1. {
        return ring;
    }
    let ahead: Vec<_> = along[..n].iter().map(|x| x * turned).collect();
    let mut top = ahead.iter().fold(f64::NEG_INFINITY, |a, x| a.max(x - 360.));
    let mut low = ahead.iter().fold(f64::INFINITY, |a, x| a.min(x + 360.));
    let mut clean = vec![true; n];
    for i in 0..n {
        top = top.max(ahead[i]);
        clean[i] &= top == ahead[i];
        low = low.min(ahead[n - 1 - i]);
        clean[n - 1 - i] &= low == ahead[n - 1 - i];
    }
    let edge = |i: usize| 180. - wrap_longitude(ring[i][0] - meridian).abs();
    let mut start = None;
    for (i, _) in clean.iter().enumerate().filter(|(_, c)| **c) {
        if start.is_none_or(|s| edge(i) < edge(s)) {
            start = Some(i)
        }
    }
    let Some(start) = start else { return ring };
    let lon = ring[start][0];
    let pole = chosen.unwrap_or(if ring.iter().map(|p| p[1]).sum::<f64>() < 0. {
        -90.
    } else {
        90.
    });
    let mut out = ring[start..n].to_vec();
    out.extend_from_slice(&ring[..=start]);
    out.extend([0., 90., 180., 270.].map(|d| [wrap_longitude(lon - turned * d), pole]));
    out.extend([[lon, pole], ring[start]]);
    out
}

fn vector([lon, lat]: Point) -> Vector {
    let (a, b) = (lon.to_radians(), lat.to_radians());
    [a.cos() * b.cos(), a.sin() * b.cos(), b.sin()]
}
fn ground([x, y, z]: Vector) -> Point {
    [y.atan2(x).to_degrees(), z.atan2(x.hypot(y)).to_degrees()]
}
fn dot(a: Vector, b: Vector) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/// Follow the shortest way over the ground, poles included.
pub fn great_circle(from: Point, to: Point) -> Result<Vec<Point>> {
    let (a, b) = (vector(from), vector(to));
    let angle = dot(a, b).clamp(-1., 1.).acos();
    if PI - angle <= 1e-7 {
        return Err("invalidInput");
    }
    let n = segments(angle.to_degrees()) as f64;
    let mut path = vec![from];
    for i in 1..n as usize {
        let i = i as f64;
        let u = ((1. - i / n) * angle).sin() / angle.sin();
        let v = (i / n * angle).sin() / angle.sin();
        path.push(ground(std::array::from_fn(|j| u * a[j] + v * b[j])))
    }
    path.push(to);
    Ok(path)
}

/// Measure longitudes from the middle of a sheet and split a path at its edge.
pub fn split_at(path: &[Point], meridian: f64) -> Vec<Vec<Point>> {
    let mut parts = vec![];
    let mut run: Vec<Point> = vec![];
    for &[lon, lat] in path {
        let x = wrap_longitude(lon - meridian);
        if let Some(&[px, py]) = run.last().filter(|a| (x - a[0]).abs() > 180.) {
            let side = if px > 0. { 180. } else { -180. };
            let far = x + 2. * side;
            let t = if far == px {
                0.
            } else {
                (side - px) / (far - px)
            };
            let y = py + t * (lat - py);
            run.push([side, y]);
            parts.push(std::mem::replace(&mut run, vec![[-side, y]]));
        }
        run.push([x, lat])
    }
    parts.push(run);
    parts
}

// The three Albers maps of the usual U.S. composite, in radians around the
// middle of the lower 48. `reach` is the part of the world, in degrees from
// -96, that can land in the frame.
struct Inset {
    meridian: f64,
    center: Point,
    parallels: Point,
    scale: f64,
    shift: Point,
    frame: [f64; 4],
    reach: [f64; 4],
}
const USA: [Inset; 3] = [
    Inset {
        meridian: -96.,
        center: [-0.6, 38.7],
        parallels: [29.5, 45.5],
        scale: 1.,
        shift: [0., 0.],
        frame: [-0.455, -0.238, 0.455, 0.238],
        reach: [-60., 5., 60., 75.],
    },
    Inset {
        meridian: -154.,
        center: [-2., 58.5],
        parallels: [55., 65.],
        scale: 0.35,
        shift: [-0.307, 0.201],
        frame: [-0.425, 0.12, -0.214, 0.234],
        reach: [-118., 35., 2., 85.],
    },
    Inset {
        meridian: -157.,
        center: [-3., 19.9],
        parallels: [8., 18.],
        scale: 1.,
        shift: [-0.205, 0.212],
        frame: [-0.214, 0.166, -0.115, 0.234],
        reach: [-81., 5., -41., 35.],
    },
];
impl Inset {
    fn cone(&self) -> [f64; 3] {
        let low = self.parallels[0].to_radians().sin();
        let n = (low + self.parallels[1].to_radians().sin()) / 2.;
        let c = 1. + low * (2. * n - low);
        [n, c, c.sqrt() / n]
    }
    fn conic(&self, [lon, lat]: Point) -> Point {
        let [n, c, r0] = self.cone();
        let r = (c - 2. * n * lat.to_radians().sin()).max(0.).sqrt() / n;
        let a = lon.to_radians() * n;
        [r * a.sin(), r0 - r * a.cos()]
    }
    fn flat(&self, [lon, lat]: Point) -> Point {
        let [cx, cy] = self.conic(self.center);
        let [x, y] = self.conic([lon - (self.meridian + 96.), lat]);
        [
            self.shift[0] + self.scale * (x - cx),
            self.shift[1] - self.scale * (y - cy),
        ]
    }
    // Only the camera inverts, on the map of the lower 48.
    fn invert(&self, [x, y]: Point) -> Point {
        let [n, c, r0] = self.cone();
        let [cx, cy] = self.conic(self.center);
        let (x, down) = (
            (x - self.shift[0]) / self.scale + cx,
            r0 - (cy - (y - self.shift[1]) / self.scale),
        );
        let lat = ((c - (x * x + down * down) * n * n) / (2. * n))
            .clamp(-1., 1.)
            .asin();
        [
            wrap_longitude((x.atan2(down) / n).to_degrees() + self.meridian),
            lat.to_degrees(),
        ]
    }
}
fn within([x, y]: Point, [left, top, right, bottom]: [f64; 4]) -> bool {
    x >= left && x <= right && y >= top && y <= bottom
}
fn clip_path(points: &[Point], frame: [f64; 4]) -> Vec<Vec<Point>> {
    let mut paths = vec![];
    let mut run = vec![];
    for (i, pair) in points.windows(2).enumerate() {
        let part = cut(pair[0], pair[1], frame);
        if let Some([a, b]) = part {
            if run.is_empty() {
                run.push(a)
            }
            run.push(b)
        }
        if run.len() > 1 && (part.is_none() || !within(pair[1], frame) || i + 2 == points.len()) {
            paths.push(std::mem::take(&mut run))
        }
    }
    paths
}
fn shrink([x, y]: Point) -> Point {
    [x / TURN, y / TURN]
}

impl Surface {
    pub fn meridian(self) -> f64 {
        match self {
            Self::EqualEarth(m) | Self::NaturalEarth(m) => m,
            Self::Albers => -96.,
            Self::Globe => 0.,
        }
    }
    pub fn globe(self) -> bool {
        matches!(self, Self::Globe)
    }
    fn world(self) -> bool {
        matches!(self, Self::EqualEarth(_) | Self::NaturalEarth(_))
    }
    fn relative(self, [lon, lat]: Point) -> Point {
        [wrap_longitude(lon - self.meridian()), lat]
    }
    fn angle(self, phi: f64) -> f64 {
        match self {
            Self::EqualEarth(_) => (3f64.sqrt() / 2. * phi.sin()).asin(),
            _ => phi,
        }
    }
    // Each parallel's width and height, and how fast the height changes.
    fn curve(self, l: f64) -> [f64; 3] {
        let l2 = l * l;
        if let Self::EqualEarth(_) = self {
            const A: [f64; 4] = [1.340264, -0.081106, 0.000893, 0.003796];
            let l6 = l2 * l2 * l2;
            let slope = A[0] + 3. * A[1] * l2 + l6 * (7. * A[2] + 9. * A[3] * l2);
            return [
                l.cos() / (3f64.sqrt() / 2. * slope),
                l * (A[0] + A[1] * l2 + l6 * (A[2] + A[3] * l2)),
                slope,
            ];
        }
        let l4 = l2 * l2;
        [
            0.8707 - 0.131979 * l2 + l4 * (-0.013791 + l4 * (0.003971 * l2 - 0.001529 * l4)),
            l * (1.007226 + l2 * (0.015085 + l4 * (-0.044475 + 0.028874 * l2 - 0.005916 * l4))),
            1.007226 + l2 * (0.045255 + l4 * (-0.311325 + 0.259866 * l2 - 0.065076 * l4)),
        ]
    }
    fn unit(self) -> f64 {
        let widest = match self {
            Self::EqualEarth(_) => 1. / (3f64.sqrt() / 2. * 1.340264),
            _ => 0.8707,
        };
        1. / (TURN * widest)
    }
    fn top(self) -> f64 {
        self.curve(self.angle(PI / 2.))[1]
    }
    fn flat(self, [lon, lat]: Point) -> Point {
        let [stretch, rise, _] = self.curve(self.angle(lat.to_radians()));
        [
            lon.to_radians() * stretch * self.unit(),
            -rise * self.unit(),
        ]
    }
    fn point(self, p: Point) -> Option<Point> {
        let p = self.relative(p);
        if self.world() {
            return Some(self.flat(p));
        }
        USA.iter()
            .filter(|m| within(p, m.reach))
            .map(|m| (m.flat(p), m.frame))
            .find(|(at, frame)| within(*at, *frame))
            .map(|(at, _)| shrink(at))
    }
    fn center(self, p: Point) -> Point {
        match self {
            Self::Globe => [0., 0.],
            Self::Albers => shrink(USA[0].flat(self.relative(p))),
            _ => self.flat(self.relative(p)),
        }
    }
    // The nearest place on the sheet to any point of its plane.
    fn invert(self, [x, y]: Point) -> Point {
        if !self.world() {
            return USA[0].invert([x * TURN, y * TURN]);
        }
        let top = self.top();
        let goal = (-y / self.unit()).clamp(-top, top);
        let mut l = goal;
        for _ in 0..25 {
            let [_, rise, slope] = self.curve(l);
            let step = (rise - goal) / slope;
            l -= step;
            if step.abs() < 1e-14 {
                break;
            }
        }
        let lon = (x / self.unit() / self.curve(l)[0]).to_degrees();
        let lat = match self {
            Self::EqualEarth(_) => (l.sin() / (3f64.sqrt() / 2.)).clamp(-1., 1.).asin(),
            _ => l.clamp(-PI / 2., PI / 2.),
        };
        let edge = 180. - 1e-9;
        [
            wrap_longitude(lon.clamp(-edge, edge) + self.meridian()),
            lat.to_degrees(),
        ]
    }
    fn paths(self, points: &[Point], count: &mut usize) -> Result<Vec<Vec<Point>>> {
        if self.world() {
            let line = dense(points, false, count)?;
            return Ok(vec![line.into_iter().map(|p| self.flat(p)).collect()]);
        }
        let mut out = vec![];
        for map in &USA {
            for near in clip_path(points, map.reach) {
                let line: Vec<_> = dense(&near, false, count)?
                    .into_iter()
                    .map(|p| map.flat(p))
                    .collect();
                for path in clip_path(&line, map.frame) {
                    out.push(path.into_iter().map(shrink).collect())
                }
            }
        }
        Ok(out)
    }
    fn polygons(self, rings: &[Vec<Point>], count: &mut usize) -> Result<Vec<Vec<Vec<Point>>>> {
        if self.world() {
            let mut out = vec![];
            for ring in rings {
                let ring = dense(ring, true, count)?;
                out.push(ring.into_iter().map(|p| self.flat(p)).collect())
            }
            return Ok(vec![out]);
        }
        let mut out = vec![];
        for map in &USA {
            let mut parts = vec![];
            for ring in rings {
                let near = clip(ring.clone(), map.reach);
                if near.len() < 3 {
                    continue;
                }
                let line = dense(&near, true, count)?;
                let ring = clip(line.into_iter().map(|p| map.flat(p)).collect(), map.frame);
                if ring.len() > 2 {
                    parts.push(ring.into_iter().map(shrink).collect())
                }
            }
            if !parts.is_empty() {
                out.push(parts)
            }
        }
        Ok(out)
    }
}

fn unwrapped(ring: &[Point]) -> Vec<Point> {
    let mut last = ring[0][0];
    ring.iter()
        .map(|&[lon, lat]| {
            last = lon + 360. * nearest((last - lon) / 360.);
            [last, lat]
        })
        .collect()
}
fn longitudes(ring: &[Point]) -> Point {
    ring.iter()
        .fold([f64::INFINITY, f64::NEG_INFINITY], |[lo, hi], [x, _]| {
            [lo.min(*x), hi.max(*x)]
        })
}
fn contains(rings: &[Vec<Point>], [lon, at]: Point) -> bool {
    // A shape closed over a pole has an edge along it. Test just short of the pole.
    let lat = at.clamp(-90. + 1e-9, 90. - 1e-9);
    [-360., 0., 360.].iter().any(|turned| {
        let x = lon + turned;
        let mut inside = false;
        for ring in rings {
            let mut a = ring[ring.len() - 1];
            for &b in ring {
                if (a[1] > lat) != (b[1] > lat)
                    && x < a[0] + (lat - a[1]) / (b[1] - a[1]) * (b[0] - a[0])
                {
                    inside = !inside
                }
                a = b;
            }
        }
        inside
    })
}
fn arc(from: Point, to: Point, points: &mut Vec<Point>) {
    let a = from[1].atan2(from[0]);
    let mut d = to[1].atan2(to[0]) - a;
    if d > PI {
        d -= TURN
    }
    if d < -PI {
        d += TURN
    }
    let n = segments(d.abs().to_degrees());
    for i in 1..n {
        let t = a + d * i as f64 / n as f64;
        points.push([t.cos(), t.sin()])
    }
    points.push(to)
}
/// A hundredth of a second of arc, in directions that no two edges can all share.
const HAIR: f64 = 1e-6 * PI / 180.;
const ASIDE: [f64; 4] = [0.5, 2.6, 4.7, 1.3];
/// Whether a hidden stretch of an outline passes through the point opposite the reader.
fn crosses_opposite(ring: &[Vector]) -> bool {
    let mut a = ring[ring.len() - 1];
    for &b in ring {
        if a[2] < 0. && b[2] < 0. {
            let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
            let span = dx * dx + dy * dy;
            let t = if span > 0. {
                (-(a[0] * dx + a[1] * dy) / span).clamp(0., 1.)
            } else {
                0.
            };
            if (a[0] + t * dx).hypot(a[1] + t * dy) < HAIR / 16. {
                return true;
            }
        }
        a = b
    }
    false
}
fn circle() -> Vec<Point> {
    let n = (360. / STEP) as usize;
    (0..=n)
        .map(|i| {
            let a = ((i % n) as f64 * STEP).to_radians();
            [a.cos(), a.sin()]
        })
        .collect()
}

// The near side of a globe, as seen from above the center of the view.
struct Facing {
    center: Point,
    axes: [Vector; 3],
}
impl Facing {
    fn new(center: Point) -> Self {
        let (a, b) = (center[0].to_radians(), center[1].to_radians());
        Self {
            center,
            axes: [
                [-a.sin(), a.cos(), 0.],
                [-b.sin() * a.cos(), -b.sin() * a.sin(), b.cos()],
                [b.cos() * a.cos(), b.cos() * a.sin(), b.sin()],
            ],
        }
    }
    fn turned(&self, v: Vector) -> Vector {
        [
            dot(v, self.axes[0]),
            -dot(v, self.axes[1]),
            dot(v, self.axes[2]),
        ]
    }
    fn point(&self, p: Point) -> Option<Point> {
        let [x, y, z] = self.turned(vector(p));
        (z >= 0.).then(|| shrink([x, y]))
    }
    fn rim(p: Vector, q: Vector) -> Point {
        let t = p[2] / (p[2] - q[2]);
        let (x, y) = (p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]));
        let r = x.hypot(y);
        [x / r, y / r]
    }
    fn paths(&self, vectors: &[Vector]) -> Vec<Vec<Point>> {
        let mut paths = vec![];
        let mut run = vec![];
        let mut last: Option<Vector> = None;
        for &v in vectors {
            let b = self.turned(v);
            if let Some(a) = last {
                if (a[2] >= 0.) != (b[2] >= 0.) {
                    run.push(Self::rim(a, b))
                }
                if a[2] >= 0. && b[2] < 0. {
                    paths.push(std::mem::take(&mut run))
                }
            }
            if b[2] >= 0. {
                run.push([b[0], b[1]])
            }
            last = Some(b)
        }
        paths.push(run);
        paths.retain(|p| p.len() > 1);
        for p in paths.iter_mut().flatten() {
            *p = shrink(*p)
        }
        paths
    }
    // Slide the hidden part of an outline straight away from the point
    // opposite the reader until it reaches the rim. If that point is inside
    // the shape, the fill turns inside out and the rim itself turns it back.
    fn polygon(&self, degrees: &[Vec<Point>], rings: &[Vec<Vector>]) -> Option<Vec<Vec<Point>>> {
        let mut faced: Vec<Vec<_>> = rings
            .iter()
            .map(|r| r.iter().map(|v| self.turned(*v)).collect())
            .collect();
        let mut flat = vec![];
        if !faced.iter().flatten().any(|p| p[2] >= 0.) {
            if !contains(degrees, self.center) {
                return None;
            }
            flat.push(circle())
        } else {
            let [lon, lat] = self.center;
            let mut behind = [wrap_longitude(lon + 180.), -lat];
            // An outline through the opposite point leaves open which way it slides.
            // Look from a hair to one side, where the question has an answer.
            let [east, north, out] = self.axes;
            for angle in ASIDE {
                if !faced.iter().any(|r| crosses_opposite(r)) {
                    break;
                }
                let lean: Vector = std::array::from_fn(|i| {
                    out[i] + HAIR * (angle.cos() * east[i] + angle.sin() * north[i])
                });
                let size = dot(lean, lean).sqrt();
                let o = lean.map(|v| v / size);
                let along = dot(east, o);
                let e: Vector = std::array::from_fn(|i| east[i] - along * o[i]);
                let length = dot(e, e).sqrt();
                let x = e.map(|v| v / length);
                let y = [
                    o[1] * x[2] - o[2] * x[1],
                    o[2] * x[0] - o[0] * x[2],
                    o[0] * x[1] - o[1] * x[0],
                ];
                faced = rings
                    .iter()
                    .map(|r| {
                        r.iter()
                            .map(|v| [dot(*v, x), -dot(*v, y), dot(*v, o)])
                            .collect()
                    })
                    .collect();
                behind = ground(o.map(|v| -v));
            }
            let slide = |v: Vector, at: Point| {
                let r = v[0].hypot(v[1]);
                if r < 1e-12 {
                    at
                } else {
                    [v[0] / r, v[1] / r]
                }
            };
            for ring in &faced {
                let mut points = vec![];
                let mut a = ring[ring.len() - 1];
                let mut at = if a[2] >= 0. {
                    [a[0], a[1]]
                } else {
                    slide(a, [1., 0.])
                };
                for &b in ring {
                    let (near, next) = (a[2] >= 0., b[2] >= 0.);
                    if near != next {
                        let edge = Self::rim(a, b);
                        if near {
                            points.push(edge)
                        } else {
                            arc(at, edge, &mut points)
                        }
                        at = edge
                    }
                    let to = if next { [b[0], b[1]] } else { slide(b, at) };
                    if next {
                        points.push(to)
                    } else {
                        arc(at, to, &mut points)
                    }
                    at = to;
                    a = b
                }
                flat.push(points)
            }
            if contains(degrees, behind) {
                flat.push(circle())
            }
            flat.sort_by(|a, b| area(b).total_cmp(&area(a)));
        }
        for p in flat.iter_mut().flatten() {
            *p = shrink(*p)
        }
        Some(flat)
    }
}

pub enum Ground {
    Site(Point),
    /// Degrees from the sheet's middle meridian.
    Path(Vec<Point>),
    Area(Vec<Vec<Point>>),
    /// `drawn` has no seam where the filled shape was closed over a pole.
    Outline {
        filled: Vec<Vec<Point>>,
        drawn: Vec<Vec<Point>>,
    },
}
enum Ink {
    Site(Point),
    Paths(Vec<Vec<Point>>),
    Areas(Vec<Vec<Vec<Point>>>),
    Track(Vec<Vector>),
    Shell(Vec<Vec<Point>>, Vec<Vec<Vector>>),
}
pub struct Sheet {
    owner: usize,
    radius: f64,
    stroke: f64,
    ink: Ink,
}
impl Sheet {
    pub fn new(
        surface: Surface,
        ground: Ground,
        owner: usize,
        [radius, stroke]: [f64; 2],
        count: &mut usize,
    ) -> Result<Self> {
        let ink = match ground {
            Ground::Site(p) => Ink::Site(p),
            Ground::Path(points) if surface.globe() => {
                *count += points.len();
                Ink::Track(points.into_iter().map(vector).collect())
            }
            Ground::Path(points) => Ink::Paths(surface.paths(&points, count)?),
            Ground::Area(rings) => Ink::Areas(surface.polygons(&rings, count)?),
            Ground::Outline { filled, drawn } => {
                let mut degrees: Vec<_> = filled.iter().map(|r| unwrapped(r)).collect();
                let [west, east] = longitudes(&degrees[0]);
                for hole in &mut degrees[1..] {
                    let [lo, hi] = longitudes(hole);
                    let turned = 360. * ((west + east - lo - hi) / 720. + 0.5).floor();
                    for p in hole {
                        p[0] += turned
                    }
                }
                let mut rings = vec![];
                for ring in &drawn {
                    let line = dense(&unwrapped(ring), false, count)?;
                    rings.push(line.into_iter().skip(1).map(vector).collect())
                }
                Ink::Shell(degrees, rings)
            }
        };
        if *count > MAX_VERTICES {
            return Err("invalidInput");
        }
        Ok(Self {
            owner,
            radius,
            stroke,
            ink,
        })
    }
}

pub fn fit_sheet(plot: Size, marks: &[Sheet], padding: f64, surface: Surface) -> Result<View> {
    if !(0.0..0.5).contains(&padding) {
        return Err("invalidInput");
    }
    let free = 1. - 2. * padding;
    let zoom = |scale: f64| (scale / 256.).log2().clamp(-8., 22.);
    if surface.globe() {
        let mut sum = [0f64; 3];
        for m in marks {
            let site;
            let points = match &m.ink {
                Ink::Site(p) => {
                    site = [vector(*p)];
                    &site[..]
                }
                Ink::Track(points) => points,
                Ink::Shell(_, rings) => &rings[0],
                _ => return Err("invalidInput"),
            };
            for (i, v) in sum.iter_mut().enumerate() {
                *v += points.iter().fold(0., |n, p| n + p[i]) / points.len() as f64
            }
        }
        let center = if sum[0].hypot(sum[1]).hypot(sum[2]) < 1e-9 {
            [0., 0.]
        } else {
            ground(sum)
        };
        return Ok(View {
            center,
            zoom: zoom(PI * plot.width.min(plot.height) * free),
        });
    }
    let mut frame = [
        f64::INFINITY,
        f64::INFINITY,
        f64::NEG_INFINITY,
        f64::NEG_INFINITY,
    ];
    let mut reach = |[x, y]: Point| {
        frame[0] = frame[0].min(x);
        frame[1] = frame[1].min(y);
        frame[2] = frame[2].max(x);
        frame[3] = frame[3].max(y);
    };
    for m in marks {
        match &m.ink {
            Ink::Site(p) => {
                if let Some(p) = surface.point(*p) {
                    reach(p)
                }
            }
            Ink::Paths(paths) => paths.iter().flatten().for_each(|p| reach(*p)),
            Ink::Areas(areas) => areas.iter().flatten().flatten().for_each(|p| reach(*p)),
            _ => return Err("invalidInput"),
        }
    }
    if frame[0] > frame[2] {
        let top = surface.top() * surface.unit();
        frame = if surface.world() {
            [-0.5, -top, 0.5, top]
        } else {
            USA[0].frame.map(|v| v / TURN)
        }
    }
    let [left, top, right, bottom] = frame;
    let (dx, dy) = (right - left, bottom - top);
    let scale = if dx < 1e-14 && dy < 1e-14 {
        1024.
    } else {
        (plot.width / dx.max(1e-14)).min(plot.height / dy.max(1e-14)) * free
    };
    Ok(View {
        center: surface.invert([(left + right) / 2., (top + bottom) / 2.]),
        zoom: zoom(scale),
    })
}

fn sheet_screen(plot: Size, view: View, surface: Surface) -> Result<impl Fn(Point) -> Point> {
    let [cx, cy] = surface.center(position(view.center)?);
    if !(-8.0..=22.).contains(&view.zoom) {
        return Err("invalidInput");
    }
    let scale = 256. * view.zoom.exp2();
    Ok(move |[u, v]: Point| {
        [
            plot.width / 2. + (u - cx) * scale,
            plot.height / 2. + (v - cy) * scale,
        ]
    })
}

pub fn place_sheet(
    plot: Size,
    marks: Vec<Sheet>,
    view: View,
    surface: Surface,
) -> Result<Vec<Piece>> {
    let screen = sheet_screen(plot, view, surface)?;
    let facing = Facing::new(view.center);
    let mut output = Projection::new(plot);
    for m in marks {
        let (areas, paths) = match m.ink {
            Ink::Site(p) => {
                let at = if surface.globe() {
                    facing.point(p)
                } else {
                    surface.point(p)
                };
                if let Some(at) = at {
                    output.point(m.owner, screen(at), m.radius)?
                }
                continue;
            }
            Ink::Areas(areas) => (areas, vec![]),
            Ink::Shell(degrees, rings) => (
                facing.polygon(&degrees, &rings).into_iter().collect(),
                vec![],
            ),
            Ink::Paths(paths) => (vec![], paths),
            Ink::Track(points) => (vec![], facing.paths(&points)),
        };
        for rings in areas {
            let rings = rings
                .into_iter()
                .map(|r| r.into_iter().map(&screen).collect())
                .collect();
            output.polygon(m.owner, rings)?
        }
        for path in paths {
            output.path(
                m.owner,
                "route",
                path.into_iter().map(&screen).collect(),
                m.stroke,
            )?
        }
    }
    Ok(output.marks)
}

/// Lines at least 36 pixels apart along the equator, behind every record.
pub fn graticule(
    plot: Size,
    view: View,
    flat: bool,
    surface: Option<Surface>,
    lines: bool,
    tiles: bool,
) -> Result<Vec<Piece>> {
    let mut output = Projection::new(plot);
    let scale = 256. * view.zoom.exp2();
    let every = [5, 10, 15]
        .into_iter()
        .find(|n| *n as f64 * scale / 360. >= 36.)
        .unwrap_or(30);
    let parallels = || (every - 90..90).step_by(every as usize);
    let mut draw = |points: Vec<Point>| output.path(None, "graticule", points, 1.);
    let Some(surface) = surface else {
        if !lines {
            return Ok(vec![]);
        }
        let world = |[lon, lat]: Point| {
            let y = if flat {
                0.5 - lat / 360.
            } else {
                (1. - lat
                    .clamp(-MERCATOR_LATITUDE, MERCATOR_LATITUDE)
                    .to_radians()
                    .tan()
                    .asinh()
                    / PI)
                    / 2.
            };
            [(lon + 180.) / 360., y.clamp(0., 1.)]
        };
        let [cx, cy] = world(position(view.center)?);
        let screen = |[u, v]: Point, copy: f64| {
            [
                plot.width / 2. + (u + copy - cx) * scale,
                plot.height / 2. + (v - cy) * scale,
            ]
        };
        let (left, right) = (screen([0., 0.], 0.)[0], screen([1., 0.], 0.)[0]);
        let side = right - left;
        let one = nearest((plot.width - left - right) / (2. * side));
        let (start, end) = if tiles || scale >= plot.width {
            ((-right / side).ceil(), ((plot.width - left) / side).floor())
        } else {
            (one, one)
        };
        for copy in start as i64..=end as i64 {
            let last = if copy == end as i64 { 180 } else { 179 };
            for lon in (-180..=last).step_by(every as usize) {
                draw(vec![
                    screen(world([lon as f64, 90.]), copy as f64),
                    screen(world([lon as f64, -90.]), copy as f64),
                ])?
            }
            for lat in parallels() {
                let y = world([0., lat as f64])[1];
                if y > 0. && y < 1. {
                    draw(vec![
                        screen([0., y], copy as f64),
                        screen([1., y], copy as f64),
                    ])?
                }
            }
        }
        return Ok(output.marks);
    };
    let screen = sheet_screen(plot, view, surface)?;
    let facing = Facing::new(view.center);
    let mut add = |points: &[Point]| -> Result<()> {
        let paths = if surface.globe() {
            let n = steps(points[0], points[1]);
            let line: Vec<_> = (0..=n)
                .map(|i| vector(between(points[0], points[1], i, n)))
                .collect();
            facing.paths(&line)
        } else {
            surface.paths(points, &mut 0)?
        };
        for path in paths {
            draw(path.into_iter().map(&screen).collect())?
        }
        Ok(())
    };
    if lines {
        for lon in (-180..180).step_by(every as usize) {
            let x = wrap_longitude(lon as f64 - surface.meridian());
            if !surface.world() || x.abs() < 180. {
                add(&[[x, -90.], [x, 90.]])?
            }
        }
        for lat in parallels() {
            add(&[[-180., lat as f64], [180., lat as f64]])?
        }
        if surface.world() {
            add(&[
                [-180., -90.],
                [-180., 90.],
                [180., 90.],
                [180., -90.],
                [-180., -90.],
            ])?
        }
    }
    if surface.globe() {
        draw(circle().into_iter().map(|p| screen(shrink(p))).collect())?
    }
    Ok(output.marks)
}
