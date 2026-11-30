//! In-memory projection of the prepared v1 point layer. This module moves the
//! existing vectors intact, so every numeric payload retains its original bits.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Plot<N = f64> {
    pub width: N,
    pub height: N,
}

#[derive(Clone, Debug, PartialEq)]
pub struct SemanticRow<N = f64> {
    pub id: u32,
    pub x: Option<N>,
    pub y: Option<N>,
}

#[derive(Debug, PartialEq)]
pub struct Scene<N = f64> {
    pub source_revision: u32,
    pub plot: Plot<N>,
    pub x_domain: Option<[N; 2]>,
    pub y_domain: Option<[N; 2]>,
    pub marks: Vec<(u32, N, N)>,
    pub omissions: Vec<(u32, Vec<&'static str>)>,
    pub rows: Vec<SemanticRow<N>>,
}

/// Mark order is both paint order and the navigation order for this profile.
pub struct PointLayer<N = f64> {
    pub clip: Plot<N>,
    pub x_domain: Option<[N; 2]>,
    pub y_domain: Option<[N; 2]>,
    pub points: Vec<(u32, N, N)>,
}

pub struct PointSemantics<N = f64> {
    pub table: Vec<SemanticRow<N>>,
    pub omissions: Vec<(u32, Vec<&'static str>)>,
}

pub struct SnapshotBody<N = f64> {
    pub source_revision: u32,
    pub layer: PointLayer<N>,
    pub semantics: PointSemantics<N>,
}

/// Preserve the complete point layer and table. A producer-asserted revision
/// can only identify the supplied snapshot together with its contents.
pub fn project_snapshot<N>(scene: Scene<N>) -> SnapshotBody<N> {
    SnapshotBody {
        source_revision: scene.source_revision,
        layer: PointLayer {
            clip: scene.plot,
            x_domain: scene.x_domain,
            y_domain: scene.y_domain,
            points: scene.marks,
        },
        semantics: PointSemantics {
            table: scene.rows,
            omissions: scene.omissions,
        },
    }
}
