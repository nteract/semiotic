//! Seal bounded all-fields scatter snapshots for the engine-free player.
// The snapshot artifact pins its presentation constants, so the compiler
// always draws in the built-in theme.
use super::{chart, input_version, prepare, table_json, MAX_INPUT_BYTES};
use semiotic_chart_core::object;
use semiotic_chart_core::theme::default_theme;
use semiotic_scatter::{
    prepare_scatter,
    projection::{project_snapshot, PointLayer},
    Coordinate, Plot, Row, Scene,
};
use serde::Deserialize;
use serde_json::{json, value::RawValue, Value};
use sha2::{Digest, Sha256};

const MAX_BYTES: usize = semiotic_chart_core::MAX_OUTPUT_BYTES;
const MAX_DIMENSION: f64 = 4096.0;
const SOURCE_TAG: &[u8] = b"semiotic/native-scatter-v1/all-fields/builtin-fonts-v1\n";

#[derive(Clone, Copy, Deserialize)]
#[serde(deny_unknown_fields)]
struct Size {
    width: f64,
    height: f64,
}

impl Size {
    fn validate(self) -> Result<(), Value> {
        if self.width <= 0.0
            || self.height <= 0.0
            || self.width > MAX_DIMENSION
            || self.height > MAX_DIMENSION
        {
            return Err(json!({"error":"viewportOutOfRange"}));
        }
        Ok(())
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct View {
    min_width: u32,
    #[serde(deserialize_with = "object::object")]
    plot: Size,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields, rename_all = "camelCase")]
struct CompileRequest<'a> {
    version: u32,
    #[serde(borrow)]
    source: &'a RawValue,
    viewport_policy: String,
    #[serde(default)]
    spatial_navigation: bool,
    #[serde(default, deserialize_with = "object::objects")]
    variants: Vec<View>,
    #[serde(default, deserialize_with = "chart::title")]
    title: Option<chart::TitleInput>,
    #[serde(default, deserialize_with = "chart::present")]
    axes: Option<chart::FlagOr<chart::AxesInput>>,
    #[serde(default, deserialize_with = "chart::present")]
    series_label: Option<String>,
}

fn digest(tag: &[u8], bytes: &[u8]) -> String {
    let mut hash = Sha256::new();
    hash.update(tag);
    hash.update(bytes);
    format!("sha256:{:x}", hash.finalize())
}

fn size(plot: Plot) -> Value {
    json!({ "width":plot.width,"height":plot.height })
}

fn variant(
    layer: &PointLayer,
    chart: &chart::Presentation,
    index: usize,
    threshold: u32,
    spatial_navigation: bool,
) -> Value {
    let mut presentation = serde_json::to_value(chart).expect("finite native presentation");
    let p = presentation
        .as_object_mut()
        .expect("presentation is a named record");
    // Semantics and selection are shared across variants and live in the player.
    for field in ["accessibility", "selected", "evidence", "diagnostics"] {
        p.remove(field);
    }
    let mut wire = json!({"id":format!("v{index}"),"minWidth":threshold,"plot":size(layer.clip),
        "marks":layer.points,"presentation":presentation});
    if spatial_navigation {
        let mut centers: Vec<_> = layer
            .points
            .iter()
            .enumerate()
            .map(|(i, &(_, x, y))| (i, [x, y]))
            .collect();
        let orders = [0, 1].map(|axis| {
            semiotic_chart_core::semantic::axis_order(&mut centers, axis);
            centers.iter().map(|p| p.0).collect::<Vec<_>>()
        });
        wire["axisOrder"] = json!(orders);
    }
    wire
}

fn reproject(rows: &[semiotic_scatter::SemanticRow], revision: u32, plot: Size) -> Scene {
    let to_coordinate = |value: Option<f64>| value.map_or(Coordinate::Missing, Coordinate::Number);
    let rows: Vec<_> = rows
        .iter()
        .map(|r| Row {
            id: r.id,
            x: to_coordinate(r.x),
            y: to_coordinate(r.y),
        })
        .collect();
    prepare_scatter(
        &rows,
        Plot {
            width: plot.width,
            height: plot.height,
        },
        revision,
    )
    .expect("normalized rows and validated viewport")
}

pub fn compile(input: &[u8], svg: bool) -> Result<Vec<u8>, Value> {
    if input.len() > MAX_INPUT_BYTES {
        return Err(json!({"error":"inputTooLarge"}));
    }
    let object::Object(request): object::Object<CompileRequest> =
        serde_json::from_slice(input).map_err(|_| json!({"error":"invalidCompileRequest"}))?;
    if request.version != 1 || input_version(request.source.get().as_bytes())? != 1 {
        return Err(json!({"error":"unsupportedVersion"}));
    }
    // A compiled snapshot draws all of its surroundings and has no brush.
    let (labels, chrome) = chart::around(request.title, request.axes, None, request.series_label)?;
    if chrome != chart::Chrome::default() {
        return Err(json!({"error":"invalidCompileRequest"}));
    }
    let scene = prepare(request.source.get().as_bytes())?;
    let original = Size {
        width: scene.plot.width,
        height: scene.plot.height,
    };
    original.validate()?;
    let views = match (
        request.viewport_policy.as_str(),
        request.variants.as_slice(),
    ) {
        ("fixed" | "scale", []) => vec![View {
            min_width: 0,
            plot: original,
        }],
        ("variants", [first, second])
            if first.min_width == 0 && second.min_width > 0 && second.min_width <= 4096 =>
        {
            request.variants
        }
        ("fixed" | "scale" | "variants", _) => return Err(json!({"error":"invalidVariants"})),
        _ => return Err(json!({"error":"unsupportedViewportPolicy"})),
    };
    for view in &views {
        view.plot.validate()?;
    }
    let matches_source =
        |plot: Size| plot.width == original.width && plot.height == original.height;
    if svg {
        let first = views[0].plot;
        let frame = if matches_source(first) {
            scene
        } else {
            reproject(&scene.rows, scene.source_revision, first)
        };
        let presentation = chart::snapshot_presentation(&frame, &labels);
        let mut output = Vec::new();
        chart::write_svg(
            &mut semiotic_chart_core::BoundedOutput(&mut output),
            &frame,
            &presentation,
            default_theme(),
            &default_theme().series().attr(default_theme().paint),
            |id| id.to_string(),
            |_| None,
        )
        .map_err(|_| json!({"error":"outputTooLarge"}))?;
        if output.len() + 1 > MAX_BYTES {
            return Err(json!({"error":"outputTooLarge"}));
        }
        return Ok(output);
    }
    let presentation = chart::snapshot_presentation(&scene, &labels);
    let projected = project_snapshot(scene);
    let mut variants = Vec::new();
    for (i, view) in views.iter().enumerate() {
        if matches_source(view.plot) {
            variants.push(variant(
                &projected.layer,
                &presentation,
                i,
                view.min_width,
                request.spatial_navigation,
            ));
        } else {
            let adjusted = reproject(
                &projected.semantics.table,
                projected.source_revision,
                view.plot,
            );
            let presentation = chart::snapshot_presentation(&adjusted, &labels);
            variants.push(variant(
                &project_snapshot(adjusted).layer,
                &presentation,
                i,
                view.min_width,
                request.spatial_navigation,
            ));
        }
    }
    let ids: Vec<_> = projected.layer.points.iter().map(|p| p.0).collect();
    let semantics = json!({"sourceRevision":projected.source_revision,"plot":size(projected.layer.clip),
        "labels":labels,"rows":table_json(&projected.semantics.table),"omissions":projected.semantics.omissions,
        "navigation":ids,"xDomain":projected.layer.x_domain,"yDomain":projected.layer.y_domain});
    let source_id = digest(
        SOURCE_TAG,
        &serde_json::to_vec(&semantics).expect("valid semantics"),
    );
    let mut capabilities = vec!["hover/1", "keyboard/1", "selection-single/1", "table/1"];
    if request.viewport_policy == "variants" {
        capabilities.push("variants/1");
    }
    if request.spatial_navigation {
        capabilities.push("spatial-navigation/1");
    }
    // Assurance references name the exact reviewed Rust module and translation
    // target. The same source compiled for another target has conformance evidence.
    let projection = include_bytes!("../../scatter/src/projection.rs");
    let preservation = if cfg!(all(target_arch = "aarch64", target_os = "macos"))
        && digest(b"", projection)
            == "sha256:7f8c277c750d68b5424b80bf48e3eda9303df06fb5a537ae5d558f920f5f4763"
    {
        vec!["P09/native-point-body/b47cdeaf3/aarch64-apple-darwin"]
    } else {
        Vec::new()
    };
    let mut engine = Sha256::new();
    for source in [
        include_bytes!("chart.rs").as_slice(),
        include_bytes!("lib.rs"),
        include_bytes!("semantic.rs"),
        include_bytes!("../../chart-core/src/semantic.rs"),
        include_bytes!("../../scatter/src/lib.rs"),
        include_bytes!("../../scatter/src/observation.rs"),
        include_bytes!("../../scatter/src/observation_domain.rs"),
        projection,
        include_bytes!("../../scatter/src/chart.rs"),
        include_bytes!("../../chart-core/src/lib.rs"),
        include_bytes!("../../chart-core/src/theme.rs"),
        include_bytes!("../../chart-core/src/theme/color.rs"),
        include_bytes!("../../chart-core/src/theme/model.rs"),
        include_bytes!("../../chart-core/src/theme/named.rs"),
        include_bytes!("../../chart-core/src/theme/presets.rs"),
        include_bytes!("../../chart-core/src/theme/resolve.rs"),
        include_bytes!("../../chart-core/src/theme/rules.rs"),
        include_bytes!("../../chart-core/src/theme/sizes.rs"),
        include_bytes!("../../chart-core/src/theme/texture.rs"),
        include_bytes!("../../../Cargo.toml"),
        include_bytes!("../../chart-core/src/axis_labels.rs"),
        include_bytes!("../../chart-core/src/layout_kernel.rs"),
        include_bytes!("../../chart-core/src/wire.rs"),
        include_bytes!("../../chart-core/src/publication.rs"),
        include_bytes!("../../chart-core/src/object.rs"),
        include_bytes!("main.rs"),
        include_bytes!("../Cargo.toml"),
        include_bytes!("../../scatter/Cargo.toml"),
        include_bytes!("../../chart-core/Cargo.toml"),
        include_bytes!("../../../Cargo.lock"),
    ] {
        engine.update((source.len() as u64).to_be_bytes());
        engine.update(source);
    }
    let manifest = json!({"format":"semiotic-artifact/0.1","profile":"scatter-all-fields/1",
        "producer":{"compiler":digest(b"", include_bytes!("compiler.rs")),
            "engine":format!("sha256:{:x}",engine.finalize()),"target":format!("{}-{}", std::env::consts::ARCH, std::env::consts::OS)},
        "source":{"snapshotId":source_id,"sourceRevision":projected.source_revision,"revisionAuthority":"producer-asserted"},
        "viewportPolicy":request.viewport_policy,"capabilities":capabilities,"resources":[],
        "resourceProfile":"builtin-fonts/1","exportPolicy":"all-fields/1",
        "assurance":{"sourceGuarantees":[],"preservedArtifactGuarantees":preservation,
                     "testedPlaybackBehavior":["scatter-player/1"]}});
    let payload = json!({"manifest":manifest,"semantics":semantics,"variants":variants});
    let mut bytes = Vec::new();
    serde_json::to_writer(semiotic_chart_core::BoundedOutput(&mut bytes), &payload)
        .map_err(|_| json!({"error":"outputTooLarge"}))?;
    let mut output =
        format!("{{\"artifactId\":\"{}\",\"payload\":", digest(b"", &bytes)).into_bytes();
    if output.len() + bytes.len() + 2 > MAX_BYTES {
        return Err(json!({"error":"outputTooLarge"}));
    }
    output.extend(bytes);
    output.push(b'}');
    Ok(output)
}
