use crate::config::{ByValue, Easing, Enter, Exit, Flow, FlowChannel};
use serde::{Deserialize, Serialize};

pub type Point = [f64; 2];
pub const MAX_MARKS: usize = 50_000;
const MAX_COORD: f64 = 1e12;

#[derive(Debug, Clone, Copy, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    #[default]
    Point,
    Rect,
    Path,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PathCurve {
    Quadratic,
    Cubic,
}
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Attention {
    Warning,
    Critical,
}

#[derive(Clone, Copy, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum DataState {
    #[default]
    Settled,
    Pending,
    Projected,
}

#[derive(Clone, Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
pub struct Mark {
    #[serde(default)]
    pub data_state: DataState,
    /// A host with its own filled paths can request the shared texture clock
    /// without asking the player to draw a rectangular overlay.
    #[serde(default, deserialize_with = "crate::supplied")]
    pub texture_active: Option<bool>,
    pub id: String,
    #[serde(default)]
    pub kind: Kind,
    pub x: f64,
    pub y: f64,
    #[serde(default)]
    pub width: f64,
    #[serde(default)]
    pub height: f64,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub baseline: Option<f64>,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub baseline_x: Option<f64>,
    /// Opaque sRGB fill for a rectangle whose color encodes a measure.
    #[serde(default, deserialize_with = "crate::supplied")]
    pub fill_rgb: Option<[u8; 3]>,
    /// Incoming handle, knot and outgoing handle of an identified line point.
    #[serde(default, deserialize_with = "crate::supplied")]
    pub spline: Option<[f64; 6]>,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub value: Option<f64>,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub fingerprint: Option<String>,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub group: Option<String>,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub source_group: Option<String>,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub target_group: Option<String>,
    #[serde(default)]
    pub path: Vec<Point>,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub path_curve: Option<PathCurve>,
    #[serde(default, deserialize_with = "crate::supplied")]
    pub attention: Option<Attention>,
}

// A matrix or chord identity contains two escaped source IDs. Native network
// IDs admit up to 128 bytes each. Group names travel without that expansion.
pub fn identifier(s: &str) -> bool {
    !s.is_empty() && s.chars().count() <= 1024
}
fn group_name(s: &str) -> bool {
    !s.is_empty() && s.chars().count() <= 256
}

impl Mark {
    pub fn validate(&self) -> bool {
        identifier(&self.id)
            && self.group.as_deref().is_none_or(group_name)
            && self.source_group.as_deref().is_none_or(group_name)
            && self.target_group.as_deref().is_none_or(group_name)
            && self.fingerprint.as_ref().is_none_or(|s| s.len() <= 4096)
            && [self.x, self.y].iter().all(|v| v.abs() <= MAX_COORD)
            && [self.width, self.height]
                .iter()
                .all(|v| (0.0..=MAX_COORD).contains(v))
            && self.baseline.is_none_or(|v| v.abs() <= MAX_COORD)
            && self.baseline_x.is_none_or(|v| {
                self.kind == Kind::Rect && self.baseline.is_none() && v.abs() <= MAX_COORD
            })
            && self
                .spline
                .is_none_or(|s| self.kind == Kind::Point && s.iter().all(|v| v.abs() <= MAX_COORD))
            && (self.fill_rgb.is_none() || self.kind == Kind::Rect)
            && self.value.is_none_or(f64::is_finite)
            && match self.path_curve {
                Some(PathCurve::Quadratic) => self.path.len() == 3,
                Some(PathCurve::Cubic) => self.path.len() == 4,
                None => self.path.len() <= 4096,
            }
            && self.path.iter().flatten().all(|v| v.abs() <= MAX_COORD)
    }

    /// The mark's middle, which a front crossing the plot reaches.
    pub fn center(&self) -> Point {
        if self.kind == Kind::Rect {
            [self.x + self.width / 2.0, self.y + self.height / 2.0]
        } else {
            [self.x, self.y]
        }
    }
    /// The longer side of the box a path is drawn in: how far a reveal runs.
    pub fn path_extent(&self) -> f64 {
        let mut low = [f64::INFINITY; 2];
        let mut high = [f64::NEG_INFINITY; 2];
        for point in &self.path {
            for axis in 0..2 {
                low[axis] = low[axis].min(point[axis]);
                high[axis] = high[axis].max(point[axis]);
            }
        }
        if self.path.is_empty() {
            0.0
        } else {
            (high[0] - low[0]).max(high[1] - low[1])
        }
    }
    pub fn pose(&self) -> Pose {
        Pose {
            x: self.x,
            y: self.y,
            width: self.width,
            height: self.height,
            spline: self.spline,
            fill_rgb: self.fill_rgb,
            opacity: 1.0,
            reveal: 1.0,
        }
    }
    pub fn semantic_change(&self, old: &Self) -> bool {
        if self.kind != old.kind
            || self.attention != old.attention
            || self.data_state != old.data_state
            || self.texture_active != old.texture_active
            || self.group != old.group
            || self.source_group != old.source_group
            || self.target_group != old.target_group
            || self.value != old.value
            || self.fingerprint != old.fingerprint
        {
            return true;
        }
        // A fingerprint covers author data independent of chart-space positions.
        // A value alone can coexist with a changing time/location channel.
        self.fingerprint.is_none()
            && (self.pose() != old.pose()
                || self.path != old.path
                || self.path_curve != old.path_curve)
    }
    fn collapsed(&self, mut pose: Pose) -> Pose {
        if self.kind == Kind::Rect {
            if let Some(x) = self.baseline_x {
                pose.x = x;
                pose.width = 0.0;
            } else {
                pose.y = self.baseline.unwrap_or(self.y + self.height);
                pose.height = 0.0;
            }
        } else {
            pose.width = 0.0;
            pose.height = 0.0;
        }
        pose
    }
    pub fn enter(&self, effect: Enter) -> Pose {
        let pose = self.pose();
        match effect {
            Enter::None => pose,
            Enter::Fade => Pose {
                opacity: 0.0,
                ..pose
            },
            Enter::Grow => self.collapsed(pose),
            Enter::Reveal => Pose {
                reveal: 0.0,
                ..pose
            },
        }
    }
    pub fn exit(&self, pose: Pose, effect: Exit) -> Pose {
        match effect {
            Exit::None => pose,
            Exit::Fade => Pose {
                opacity: 0.0,
                ..pose
            },
            Exit::Shrink => self.collapsed(pose),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Pose {
    #[serde(rename = "fillRgb", skip_serializing_if = "Option::is_none")]
    pub fill_rgb: Option<[u8; 3]>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spline: Option<[f64; 6]>,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub opacity: f64,
    pub reveal: f64,
}

#[derive(Clone, Copy)]
pub struct Tween {
    pub start: f64,
    pub end: f64,
    pub from: Pose,
    pub to: Pose,
    pub easing: Easing,
}
impl Tween {
    /// How far the mark moves or resizes, in plot units: the measure a travel
    /// scale reads. Square roots are exact on every target; `hypot` is not.
    pub fn travel(&self) -> f64 {
        let (dx, dy) = (self.to.x - self.from.x, self.to.y - self.from.y);
        (dx * dx + dy * dy)
            .sqrt()
            .max((self.to.width - self.from.width).abs())
            .max((self.to.height - self.from.height).abs())
    }
    pub fn at(self, now: f64) -> Pose {
        if now >= self.end {
            return self.to;
        }
        if now <= self.start {
            return self.from;
        }
        let u = self.easing.at((now - self.start) / (self.end - self.start));
        let mix = |a, b| a + (b - a) * u;
        Pose {
            fill_rgb: self.to.fill_rgb.map(|to| {
                let from = self.from.fill_rgb.unwrap_or(to);
                std::array::from_fn(|i| mix(f64::from(from[i]), f64::from(to[i])).round() as u8)
            }),
            spline: self.to.spline.map(|to| {
                let from = self.from.spline.unwrap_or([
                    self.from.x,
                    self.from.y,
                    self.from.x,
                    self.from.y,
                    self.from.x,
                    self.from.y,
                ]);
                std::array::from_fn(|i| mix(from[i], to[i]))
            }),
            x: mix(self.from.x, self.to.x),
            y: mix(self.from.y, self.to.y),
            width: mix(self.from.width, self.to.width).max(0.0),
            height: mix(self.from.height, self.to.height).max(0.0),
            opacity: mix(self.from.opacity, self.to.opacity).clamp(0.0, 1.0),
            reveal: mix(self.from.reveal, self.to.reveal).clamp(0.0, 1.0),
        }
    }
}

#[derive(Default)]
pub struct Deadline(Option<f64>);
impl Deadline {
    pub fn wake(&mut self, delay: f64) {
        self.0 = Some(self.0.map_or(delay, |old| old.min(delay)));
    }
    pub fn get(self) -> Option<f64> {
        self.0
    }
}

pub struct Route {
    samples: Option<Vec<Point>>,
    cumulative: Vec<f64>,
    length: f64,
}
impl Route {
    pub fn new(mark: &Mark) -> Option<Self> {
        // De Casteljau on at most four points. Each directed path has a bounded,
        // cached polyline, whose cumulative lengths are reused for all particles.
        let samples = mark.path_curve.map(|_| {
            (0..=32)
                .map(|i| {
                    if i == 0 {
                        return mark.path[0];
                    }
                    if i == 32 {
                        return *mark.path.last().unwrap();
                    }
                    let t = f64::from(i) / 32.0;
                    let mut p = [[0.0, 0.0]; 4];
                    let n = mark.path.len();
                    p[..n].copy_from_slice(&mark.path);
                    for end in (1..n).rev() {
                        for j in 0..end {
                            p[j] = [
                                p[j][0] + (p[j + 1][0] - p[j][0]) * t,
                                p[j][1] + (p[j + 1][1] - p[j][1]) * t,
                            ];
                        }
                    }
                    p[0]
                })
                .collect::<Vec<_>>()
        });
        let points = samples.as_deref().unwrap_or(&mark.path);
        if points.len() < 2 {
            return None;
        }
        let mut cumulative = Vec::with_capacity(points.len());
        cumulative.push(0.0);
        let mut length = 0.0;
        for p in points.windows(2) {
            length += (p[1][0] - p[0][0]).hypot(p[1][1] - p[0][1]);
            cumulative.push(length);
        }
        (length > 0.0).then_some(Self {
            samples,
            cumulative,
            length,
        })
    }
    fn particle(&self, mark: &Mark, distance: f64, stationary: bool) -> Particle {
        // Strictly greater selects the outgoing tangent at vertices and skips duplicate vertices.
        let end = self
            .cumulative
            .partition_point(|&d| d <= distance)
            .min(self.cumulative.len() - 1);
        let start = end - 1;
        let d = self.cumulative[end] - self.cumulative[start];
        let t = if d > 0.0 {
            (distance - self.cumulative[start]) / d
        } else {
            0.0
        };
        let points = self.samples.as_deref().unwrap_or(&mark.path);
        let a = points[start];
        let b = points[end];
        Particle {
            id: mark.id.clone(),
            x: a[0] + (b[0] - a[0]) * t,
            y: a[1] + (b[1] - a[1]) * t,
            angle: (b[1] - a[1]).atan2(b[0] - a[0]),
            stationary,
        }
    }
    pub fn sample(
        &self,
        mark: &Mark,
        f: &Flow,
        elapsed: f64,
        reduced: bool,
        particles: &mut Vec<Particle>,
        deadline: &mut Deadline,
    ) {
        const CAP: usize = 1024;
        if particles.len() == CAP {
            return;
        }
        let weight = mark.value.unwrap_or(1.0).abs();
        let speed = match f.by_value {
            ByValue::Flag(true) | ByValue::Channel(FlowChannel::Speed) => f.speed * weight,
            _ => f.speed,
        }
        .min(10_000.0);
        let mut spacing = match f.rate {
            Some(rate) => speed / rate,
            None => f.spacing.unwrap_or(32.0),
        };
        if matches!(f.by_value, ByValue::Channel(FlowChannel::Rate)) {
            if weight == 0.0 {
                return;
            }
            spacing /= weight;
        }
        if speed <= 0.0 || !spacing.is_finite() {
            return;
        }
        if reduced {
            particles.push(self.particle(mark, self.length / 2.0, true));
            return;
        }
        // Cap density without truncating the visible extent to one end of a long edge.
        spacing = spacing.max(self.length / f.max_per_path as f64).max(0.1);
        let phase = (elapsed * speed / 1000.0) % spacing;
        let count = (((self.length - phase) / spacing).ceil().max(0.0) as usize)
            .min(f.max_per_path)
            .min(CAP - particles.len());
        for i in 0..count {
            let d = phase + i as f64 * spacing;
            if d < self.length {
                particles.push(self.particle(mark, d, false));
            }
        }
        if count > 0 {
            deadline.wake(0.0);
        } else {
            deadline.wake((spacing - phase) / speed * 1000.0);
        }
    }
}

#[derive(Serialize)]
pub struct Particle {
    pub id: String,
    pub x: f64,
    pub y: f64,
    pub angle: f64,
    pub stationary: bool,
}
