//! Built-in themes, expressed as the same layers an author writes.
use super::model::*;

fn text(value: &str) -> Option<String> {
    Some(value.to_owned())
}

fn list(values: &[&str]) -> Option<Vec<String>> {
    Some(values.iter().map(|value| (*value).to_owned()).collect())
}

fn ramp(values: &[&str]) -> Option<Ramp> {
    list(values).map(Ramp::Stops)
}

/// A name a theme may extend, and the scheme that name implies, if any.
pub(super) fn family(name: &str) -> Option<(&'static str, Option<Scheme>)> {
    Some(match name {
        "semiotic" => ("semiotic", None),
        "semiotic-dark" => ("semiotic", Some(Scheme::Dark)),
        "classic" => ("classic", None),
        "light" => ("classic", Some(Scheme::Light)),
        "dark" => ("classic", Some(Scheme::Dark)),
        "high-contrast" => ("high-contrast", None),
        _ => return None,
    })
}

pub(super) const NAMES: &str = "semiotic, semiotic-dark, classic, light, dark, high-contrast";

/// Colors that stay distinguishable under the common color vision deficiencies.
pub(super) const COLOR_BLIND_SAFE: [&str; 8] = [
    "#0072b2", "#e69f00", "#009e73", "#cc79a7", "#56b4e9", "#d55e00", "#f0e442", "#000000",
];

/// Everything that is not a color: the measurements every preset shares.
fn structure() -> Layer {
    Layer {
        radius: Some(Px(3.0)),
        typography: TypographyLayer {
            font_family: text("sans-serif"),
            title_size: Some(Px(18.0)),
            title_weight: Some(Weight(600)),
            label_size: Some(Px(12.0)),
            tick_size: Some(Px(11.0)),
            legend_weight: Some(Weight(400)),
            ..Default::default()
        },
        axis: AxisLayer {
            line: StrokeLayer {
                width: Some(Px(1.0)),
                visible: Some(true),
                ..Default::default()
            },
            tick: TickLayer {
                width: Some(Px(1.0)),
                length: Some(Px(5.0)),
                visible: Some(true),
                ..Default::default()
            },
            grid: GridLayer {
                width: Some(Px(1.0)),
                visible: Some(false),
                ..Default::default()
            },
            baseline: StrokeLayer {
                width: Some(Px(1.0)),
                visible: Some(true),
                ..Default::default()
            },
        },
        legend: LegendLayer {
            swatch: Some(Swatch::Mark),
            swatch_size: Some(Px(8.0)),
        },
        marks: MarksLayer {
            bar: BarLayer {
                band_padding: Some(0.2),
                corner_radius: Some(Px(0.0)),
                ..Default::default()
            },
            line: LineLayer {
                width: Some(Px(2.0)),
                point_radius: Some(Px(3.0)),
            },
            point: PointLayer {
                radius: Some(Px(3.0)),
                opacity: Some(1.0),
            },
        },
        selection: SelectionLayer {
            opacity: Some(0.25),
            stroke_width: Some(Px(2.0)),
            ..Default::default()
        },
        tooltip: TooltipLayer {
            radius: Some(Px(3.0)),
            padding: text("4px 8px"),
            ..Default::default()
        },
        data_states: DataStatesLayer {
            pending: LookSetLayer {
                fill: Some(LookLayer {
                    fill_opacity: Some(0.3),
                    pattern: Some(TextureInput::Grid {
                        cell: Some(Cell::Dot),
                        pitch: Some(6.0),
                        size: Some(2.5),
                        color: None,
                        opacity: None,
                        background: None,
                        background_opacity: None,
                    }),
                    ..Default::default()
                }),
                line: Some(LookLayer {
                    stroke_dasharray: Some(Dash(vec![1.0, 3.0])),
                    ..Default::default()
                }),
                point: Some(LookLayer {
                    fill_opacity: Some(0.5),
                    ..Default::default()
                }),
            },
            projected: LookSetLayer {
                fill: Some(LookLayer {
                    fill_opacity: Some(0.0),
                    stroke: text("mark"),
                    stroke_width: Some(Px(1.0)),
                    stroke_dasharray: Some(Dash(vec![5.0, 3.0])),
                    pattern: Some(TextureInput::Hatch {
                        background: None,
                        stroke: None,
                        line_width: Some(1.0),
                        spacing: Some(6.0),
                        angle: Some(135.0),
                        line_opacity: Some(0.6),
                    }),
                    ..Default::default()
                }),
                line: Some(LookLayer {
                    stroke_dasharray: Some(Dash(vec![5.0, 3.0])),
                    ..Default::default()
                }),
                point: Some(LookLayer {
                    fill_opacity: Some(0.2),
                    stroke: text("mark"),
                    stroke_width: Some(Px(1.0)),
                    stroke_dasharray: Some(Dash(vec![2.0, 2.0])),
                    ..Default::default()
                }),
            },
        },
        accessibility: AccessibilityLayer {
            contrast: Some(ContrastPolicy::Report),
            ..Default::default()
        },
        ..Default::default()
    }
}

/// The Semiotic 4 look. Its light scheme is the appearance every chart had
/// before themes existed, so a chart without a theme is unchanged.
fn semiotic(scheme: Scheme) -> Layer {
    let mut layer = structure();
    layer.typography.tick_font_family = text("monospace");
    let light = scheme == Scheme::Light;
    let pick =
        |light_value: &str, dark_value: &str| text(if light { light_value } else { dark_value });
    layer.colors = ColorsLayer {
        // The light scheme leaves the page showing through, as charts always
        // have. The dark scheme paints its own backdrop: light ink on a page
        // it does not control would be unreadable.
        background: pick("transparent", "#121d28"),
        surface: pick("#ffffff", "#121d28"),
        text: pick("#162936", "#e6edf2"),
        text_secondary: pick("#394957", "#b3c0c9"),
        primary: pick("#2468ac", "#6aa9e9"),
        secondary: pick("#586b79", "#93a7b3"),
        border: pick("#79909e", "#6d8493"),
        grid: pick("#d5dde2", "#2a3946"),
        success: pick("#2f7d4f", "#6cc490"),
        warning: pick("#8a6a00", "#d6b84a"),
        danger: pick("#b2433f", "#f08a84"),
        info: pick("#1f7a8c", "#5cc3d6"),
        neutral: pick("#586b79", "#a7b8c4"),
        categorical: if light {
            list(&[
                "#2468ac", "#b3541e", "#2f7d4f", "#a23b72", "#6b4fa3", "#8a6a00", "#1f7a8c",
                "#b2433f", "#586b79", "#7a5c3e",
            ])
        } else {
            list(&[
                "#6aa9e9", "#f0a068", "#6cc490", "#e58bb9", "#a995e0", "#d6b84a", "#5cc3d6",
                "#f08a84", "#a7b8c4", "#c9a37e",
            ])
        },
        sequential: if light {
            ramp(&["#e3edf6", "#a9c8e4", "#6aa1d0", "#2468ac", "#123d6b"])
        } else {
            ramp(&["#1b3550", "#245a8f", "#3f82c4", "#6aa9e9", "#c3dcf6"])
        },
        diverging: if light {
            ramp(&["#b3541e", "#e0ab86", "#eef1f3", "#8fb5da", "#2468ac"])
        } else {
            ramp(&["#f0a068", "#8f6a52", "#2a3946", "#4a79aa", "#6aa9e9"])
        },
        ..Default::default()
    };
    layer.axis.baseline.color = pick("#586b79", "#93a7b3");
    layer.selection.color = pick("#121d28", "#f2f6f9");
    layer.tooltip.background = pick("#17212b", "#f2f6f9");
    layer.tooltip.text = pick("#ffffff", "#121d28");
    layer
}

/// The Semiotic 3 default themes, value for value.
fn classic(scheme: Scheme) -> Layer {
    let mut layer = structure();
    let light = scheme == Scheme::Light;
    let pick =
        |light_value: &str, dark_value: &str| text(if light { light_value } else { dark_value });
    layer.radius = Some(Px(4.0));
    layer.typography.title_size = Some(Px(16.0));
    layer.typography.tick_size = Some(Px(12.0));
    layer.colors = ColorsLayer {
        background: pick("#ffffff", "#1a1a2e"),
        surface: pick("#ffffff", "#252540"),
        text: pick("#333", "#e0e0e0"),
        text_secondary: pick("#666", "#aaa"),
        primary: pick("#00a2ce", "#4fc3f7"),
        secondary: pick("#6c757d", "#90a4ae"),
        border: pick("#ccc", "#555"),
        grid: pick("#e0e0e0", "#333"),
        success: pick("#2ca02c", "#81c784"),
        warning: pick("#f0ad4e", "#ffb74d"),
        danger: pick("#d62728", "#ef5350"),
        error: pick("#b4181b", "#d84848"),
        info: pick("#00a2ce", "#4fc3f7"),
        categorical: if light {
            list(&[
                "#1f77b4", "#ff7f0e", "#2ca02c", "#d62728", "#9467bd", "#8c564b", "#e377c2",
                "#7f7f7f", "#bcbd22", "#17becf",
            ])
        } else {
            list(&[
                "#4fc3f7", "#ffb74d", "#81c784", "#ef5350", "#ba68c8", "#a1887f", "#f06292",
                "#90a4ae", "#dce775", "#4dd0e1",
            ])
        },
        sequential: Some(Ramp::Named("blues".into())),
        diverging: Some(Ramp::Named("RdBu".into())),
        ..Default::default()
    };
    layer.selection.opacity = Some(0.15);
    layer.tooltip = TooltipLayer {
        background: text("rgba(0, 0, 0, 0.85)"),
        text: text("#ffffff"),
        radius: Some(Px(6.0)),
        shadow: text("0 2px 8px rgba(0, 0, 0, 0.15)"),
        padding: text("8px 12px"),
        ..Default::default()
    };
    layer
}

fn high_contrast(scheme: Scheme) -> Layer {
    let mut layer = structure();
    let light = scheme == Scheme::Light;
    let pick =
        |light_value: &str, dark_value: &str| text(if light { light_value } else { dark_value });
    layer.radius = Some(Px(4.0));
    layer.typography = TypographyLayer {
        font_family: text("system-ui, sans-serif"),
        title_size: Some(Px(18.0)),
        title_weight: Some(Weight(700)),
        label_size: Some(Px(14.0)),
        tick_size: Some(Px(12.0)),
        legend_weight: Some(Weight(400)),
        ..Default::default()
    };
    let mut categorical = COLOR_BLIND_SAFE.to_vec();
    if !light {
        // The last entry is black, which is the dark scheme's backdrop.
        categorical[7] = "#ffffff";
    }
    layer.colors = ColorsLayer {
        background: pick("#ffffff", "#000000"),
        surface: pick("#ffffff", "#000000"),
        text: pick("#000000", "#ffffff"),
        text_secondary: pick("#333333", "#e0e0e0"),
        primary: pick("#0000cc", "#66b3ff"),
        secondary: pick("#333333", "#e0e0e0"),
        border: pick("#000000", "#ffffff"),
        grid: pick("#999999", "#777777"),
        focus: pick("#0000cc", "#ffff00"),
        success: pick("#006400", "#7ee787"),
        warning: pick("#b15a00", "#ffb86b"),
        danger: pick("#cc0000", "#ff8080"),
        error: pick("#8b0000", "#ff6b6b"),
        info: pick("#0000cc", "#66b3ff"),
        categorical: list(&categorical),
        sequential: Some(Ramp::Named("blues".into())),
        diverging: Some(Ramp::Named("RdBu".into())),
        ..Default::default()
    };
    layer.axis.line.width = Some(Px(1.5));
    layer.marks.line.width = Some(Px(3.0));
    layer.selection.opacity = Some(0.1);
    layer.tooltip = TooltipLayer {
        background: pick("#000000", "#ffffff"),
        text: pick("#ffffff", "#000000"),
        radius: Some(Px(4.0)),
        font_size: Some(Px(14.0)),
        shadow: text("0 2px 8px rgba(0, 0, 0, 0.3)"),
        padding: text("6px 10px"),
        ..Default::default()
    };
    layer
}

pub(super) fn layer(family: &str, scheme: Scheme) -> Layer {
    let mut layer = match family {
        "classic" => classic(scheme),
        "high-contrast" => high_contrast(scheme),
        _ => semiotic(scheme),
    };
    layer.scheme = Some(scheme);
    layer
}
