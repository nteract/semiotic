//! What a live physics chart does with its source: draw it, or wait for rows.
//! The browser owner and the native tests call the same two functions.
use crate::{charts, solve, solve_json, Refusal, Request};
use semiotic_chart_core::object::Object;
use serde::{de::IgnoredAny, Deserialize};
use serde_json::{json, Value};

/// A chart source carries a `recipe`. A direct request carries `bodies`.
fn is_recipe(bytes: &[u8]) -> Result<bool, String> {
    #[derive(Deserialize)]
    struct Probe {
        #[serde(default)]
        recipe: Option<IgnoredAny>,
    }
    let probe: Probe = serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    Ok(probe.recipe.is_some())
}

/// The projection a recipe compiles to and the solved report, or the report
/// alone for a direct request. A recipe is read once: the request it compiles
/// to goes to the solver as it stands.
pub fn present(bytes: &[u8]) -> Result<Value, String> {
    if is_recipe(bytes)? {
        let projected = charts::project(bytes)?;
        let report = solve(&projected.request)?;
        Ok(json!({"projection":projected.into_json(),"report":report}))
    } else {
        Ok(json!({"projection":null,"report":solve_json(bytes)?}))
    }
}

/// Accept a source that only lacks its rows. Anything else wrong with it is
/// reported now, since no later row can mend it.
pub fn pending(bytes: &[u8]) -> Result<(), String> {
    if is_recipe(bytes)? {
        return charts::pending(bytes).map_err(String::from);
    }
    // The request is checked whole: board, budget, gravity and ticks come
    // before the first body is required.
    let Object(request): Object<Request> =
        serde_json::from_slice(bytes).map_err(|e| e.to_string())?;
    match request.check() {
        Ok(()) | Err(Refusal::Empty(_)) => Ok(()),
        Err(refusal) => Err(refusal.into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::charts::project_json;
    use serde_json::to_vec;

    fn source(chart: &str, spec: Value) -> Vec<u8> {
        to_vec(&json!({"version":1,"priority":"separation","budget":64,"recipe":{"chart":chart,"spec":spec}}))
            .unwrap()
    }
    fn examples() -> Vec<Value> {
        serde_json::from_str(include_str!("../../../fixtures/physics/review.json")).unwrap()
    }

    /// The request a recipe compiles to is solved as it stands. Writing it
    /// out and reading it back, as the owner once did, gives the same frame.
    #[test]
    fn a_recipe_solved_from_its_typed_request_matches_the_serialized_one() {
        let examples = examples();
        assert!(examples.len() >= 8);
        for entry in &examples {
            let wire = to_vec(&entry["source"]).unwrap();
            let projection = project_json(&wire).unwrap();
            let report = solve_json(&to_vec(&projection["request"]).unwrap()).unwrap();
            assert!(
                to_vec(&present(&wire).unwrap()).unwrap()
                    == to_vec(&json!({"projection":projection,"report":report})).unwrap(),
                "{}",
                entry["source"]["recipe"]["chart"]
            );
        }
    }

    #[test]
    fn a_direct_request_is_solved_without_a_projection() {
        let request = examples()
            .iter()
            .map(|entry| {
                project_json(&to_vec(&entry["source"]).unwrap()).unwrap()["request"].take()
            })
            .next()
            .unwrap();
        let wire = to_vec(&request).unwrap();
        let shown = present(&wire).unwrap();
        assert!(shown["projection"].is_null());
        let report = serde_json::to_value(solve_json(&wire).unwrap()).unwrap();
        assert!(shown["report"] == report);
        assert_eq!(pending(&wire), Ok(()));
    }

    #[test]
    fn a_source_without_rows_waits_and_any_other_fault_is_reported() {
        for (chart, spec) in [
            ("UnitPileChart", json!({"unitValue":1,"data":[]})),
            ("ChainReactionChart", json!({"data":[]})),
            ("CrucibleChart", json!({"data":[],"combines":[]})),
            ("GauntletChart", json!({"data":[],"remove":["late"]})),
            ("FlowCircuitChart", json!({"modules":[],"pipes":[]})),
        ] {
            assert_eq!(pending(&source(chart, spec)), Ok(()), "{chart}");
        }
        // What the rows cannot mend is refused while the chart still waits.
        let no_stages = source("ProcessFlowChart", json!({"stages":[],"data":[]}));
        assert!(matches!(
            charts::pending(&no_stages),
            Err(Refusal::Invalid(_))
        ));
        let combine = |sources: Value| {
            source(
                "CrucibleChart",
                json!({"data":[],"combines":[{"product":"alloy","sources":sources,"loss":0}]}),
            )
        };
        assert_eq!(pending(&combine(json!(["tin", "copper"]))), Ok(()));
        assert_eq!(
            pending(&combine(json!(["tin"]))).unwrap_err(),
            "invalid pending combine"
        );
        assert_eq!(
            pending(&combine(json!(["tin", "tin"]))).unwrap_err(),
            "invalid pending combine"
        );
        let pipe = source(
            "FlowCircuitChart",
            json!({"modules":[],"pipes":[{"id":"p","source":" ","target":"b"}]}),
        );
        assert_eq!(pending(&pipe).unwrap_err(), "invalid pending pipe endpoint");
        let many: Vec<String> = (0..65).map(|i| format!("p{i}")).collect();
        let inventory = source("GauntletChart", json!({"data":[],"remove":many}));
        assert_eq!(
            pending(&inventory).unwrap_err(),
            "invalid property inventory"
        );
        let mut spent: Value =
            serde_json::from_slice(&source("UnitPileChart", json!({"unitValue":1,"data":[]})))
                .unwrap();
        spent["budget"] = json!(0);
        assert_eq!(
            pending(&to_vec(&spent).unwrap()).unwrap_err(),
            "budget must be 1..100000"
        );
        assert!(pending(br#"{"version":2}"#).is_err());
        assert!(pending(b"[").is_err());
    }

    /// A list that is too long shares its message with one that is empty.
    /// Only the empty one can be waited out.
    #[test]
    fn a_list_that_is_too_long_is_not_mistaken_for_one_still_to_arrive() {
        let empty = Request::check(&direct(0)).unwrap_err();
        let full = Request::check(&direct(65)).unwrap_err();
        assert_eq!(empty.message(), full.message());
        assert!(matches!(empty, Refusal::Empty(_)));
        assert!(matches!(full, Refusal::Invalid(_)));
        assert_eq!(pending(&to_vec(&direct(0)).unwrap()), Ok(()));
        assert_eq!(
            pending(&to_vec(&direct(65)).unwrap()).unwrap_err(),
            "expected 1..64 bodies"
        );
    }

    fn direct(bodies: usize) -> Request {
        let mut request: Value = examples()
            .iter()
            .map(|entry| {
                project_json(&to_vec(&entry["source"]).unwrap()).unwrap()["request"].take()
            })
            .next()
            .unwrap();
        let body = request["bodies"][0].clone();
        request["bodies"] = (0..bodies)
            .map(|i| {
                let mut body = body.clone();
                body["id"] = json!(format!("b{i}"));
                body
            })
            .collect();
        serde_json::from_value::<Object<Request>>(request)
            .unwrap()
            .0
    }
}
