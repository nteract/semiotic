use semiotic_scatter::{prepare_scatter, Coordinate, Error, Plot, Row};

use serde_json::Value;

fn coordinate(value: &Value) -> Coordinate {
    match value {
        Value::Null => Coordinate::Missing,
        Value::Number(number) => Coordinate::Number(number.as_f64().unwrap()),
        _ => Coordinate::Invalid,
    }
}

fn id(value: &Value) -> u32 {
    u32::try_from(value.as_u64().unwrap()).unwrap()
}

fn row(value: &Value) -> Row {
    Row {
        id: id(&value["id"]),
        x: coordinate(&value["x"]),
        y: coordinate(&value["y"]),
    }
}

fn domain(value: &Value) -> Option<[f64; 2]> {
    value
        .as_array()
        .map(|pair| [pair[0].as_f64().unwrap(), pair[1].as_f64().unwrap()])
}

#[test]
fn shared_coordinate_fixtures() {
    let corpus: Value =
        serde_json::from_str(include_str!("../../../fixtures/scatter-coordinates.json")).unwrap();
    assert_eq!(corpus["version"], 1);
    let plot = Plot {
        width: corpus["plot"]["width"].as_f64().unwrap(),
        height: corpus["plot"]["height"].as_f64().unwrap(),
    };
    let cases = corpus["cases"].as_array().unwrap();
    assert!(!cases.is_empty());
    for case in cases {
        let name = case["name"].as_str().unwrap();
        let source = case["rows"].as_array().unwrap();
        let input = source.iter().map(row).collect::<Vec<_>>();
        let result = prepare_scatter(&input, plot, 17);
        let expected = &case["expected"];
        if expected.get("error").is_some() {
            assert_eq!(expected["error"], "invalidCoordinate");
            let Err(Error::InvalidCoordinate { id: bad, field }) = result else {
                panic!("{name}: expected an invalid coordinate, got {result:?}");
            };
            assert_eq!(bad, id(&expected["id"]), "{name}");
            assert_eq!(field, expected["field"].as_str().unwrap(), "{name}");
            continue;
        }
        let scene = result.unwrap();
        assert_eq!(scene.plot, plot);
        assert_eq!(scene.source_revision, 17);
        assert_eq!(scene.x_domain, domain(&expected["xDomain"]), "{name}");
        assert_eq!(scene.y_domain, domain(&expected["yDomain"]), "{name}");
        assert_eq!(scene.rows.len(), source.len(), "{name}");
        for (actual, source) in scene.rows.iter().zip(source) {
            assert_eq!(actual.id, id(&source["id"]), "{name}");
            assert_eq!(actual.x, source["x"].as_f64(), "{name}");
            assert_eq!(actual.y, source["y"].as_f64(), "{name}");
        }
        let marks = expected["marks"].as_array().unwrap();
        assert_eq!(scene.marks.len(), marks.len(), "{name}");
        for ((actual_id, x, y), expected) in scene.marks.iter().zip(marks) {
            assert_eq!(*actual_id, id(&expected[0]), "{name}");
            assert!(
                (x - expected[1].as_f64().unwrap()).abs() <= 1e-9,
                "{name}: {x}"
            );
            assert!(
                (y - expected[2].as_f64().unwrap()).abs() <= 1e-9,
                "{name}: {y}"
            );
            assert!(
                (0.0..=plot.width).contains(x) && (0.0..=plot.height).contains(y),
                "{name}"
            );
        }
        let omissions = expected["omissions"].as_array().unwrap();
        assert_eq!(scene.omissions.len(), omissions.len(), "{name}");
        for ((actual_id, fields), expected) in scene.omissions.iter().zip(omissions) {
            assert_eq!(*actual_id, id(&expected[0]), "{name}");
            assert_eq!(
                *fields,
                expected[1]
                    .as_array()
                    .unwrap()
                    .iter()
                    .map(|v| v.as_str().unwrap())
                    .collect::<Vec<_>>(),
                "{name}"
            );
        }
        let numbers = scene
            .rows
            .iter()
            .flat_map(|r| [r.x, r.y])
            .flatten()
            .chain(scene.marks.iter().flat_map(|(_, x, y)| [*x, *y]))
            .chain(
                [scene.x_domain, scene.y_domain]
                    .into_iter()
                    .flatten()
                    .flatten(),
            );
        assert!(
            numbers.filter(|v| *v == 0.0).all(f64::is_sign_positive),
            "{name}: negative zero"
        );
    }
    let host = &corpus["hostOnly"];
    let base = row(&host["rows"][0]);
    for sample in host["eachValue"].as_array().unwrap() {
        let value = match sample.as_str().unwrap() {
            "NaN" => f64::NAN,
            "+Infinity" => f64::INFINITY,
            "-Infinity" => f64::NEG_INFINITY,
            other => panic!("unknown nonfinite case {other}"),
        };
        let mut candidate = base;
        match host["substituteField"].as_str().unwrap() {
            "x" => candidate.x = Coordinate::Number(value),
            "y" => candidate.y = Coordinate::Number(value),
            other => panic!("unknown substituted field {other}"),
        }
        let Err(Error::InvalidCoordinate { id: actual, field }) =
            prepare_scatter(&[candidate], plot, 1)
        else {
            panic!("accepted nonfinite case {sample}");
        };
        assert_eq!(actual, id(&host["expected"]["id"]));
        assert_eq!(field, host["expected"]["field"].as_str().unwrap());
    }
}

#[test]
fn invalid_plot_duplicate_and_coordinate_precedence() {
    let row = Row {
        id: 9,
        x: Coordinate::Number(1.0),
        y: Coordinate::Number(1.0),
    };
    let invalid = Row {
        x: Coordinate::Invalid,
        y: Coordinate::Invalid,
        ..row
    };
    let plot = Plot {
        width: 100.0,
        height: 100.0,
    };
    for bad in [-1.0, -0.0, f64::NAN, f64::INFINITY] {
        for invalid_plot in [
            Plot { width: bad, ..plot },
            Plot {
                height: bad,
                ..plot
            },
        ] {
            assert_eq!(
                prepare_scatter(&[invalid], invalid_plot, 0),
                Err(Error::InvalidPlot)
            );
        }
    }
    assert_eq!(
        prepare_scatter(&[row, invalid], plot, 0),
        Err(Error::DuplicateId(9))
    );
    assert_eq!(
        prepare_scatter(&[invalid, row], plot, 0),
        Err(Error::InvalidCoordinate { id: 9, field: "x" })
    );
    let missing_x = Row {
        x: Coordinate::Missing,
        ..invalid
    };
    assert_eq!(
        prepare_scatter(&[missing_x], plot, 0),
        Err(Error::InvalidCoordinate { id: 9, field: "y" })
    );
}

#[test]
fn projects_a_tiny_distance_without_losing_it_before_scaling() {
    let tiny = f64::from_bits(1);
    let input = [(0, 0.0), (1, tiny), (2, f64::MAX)].map(|(id, x)| Row {
        id,
        x: Coordinate::Number(x),
        y: Coordinate::Number(-x),
    });
    let scene = prepare_scatter(
        &input,
        Plot {
            width: f64::MAX,
            height: f64::MAX,
        },
        0,
    )
    .unwrap();
    assert_eq!(
        scene.marks,
        [(0, 0.0, 0.0), (1, tiny, tiny), (2, f64::MAX, f64::MAX)]
    );
}
