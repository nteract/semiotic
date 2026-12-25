use super::*;

#[test]
fn rollback_of_aggregate_overflow_keeps_the_raw_id_index_empty() {
    let event = EventTime {
        lateness: 5.,
        late_policy: LatePolicy::Drop,
    };
    let aggregate = Aggregate {
        window: Window::Tumbling,
        size: 100.,
        hop: None,
        stat: Stat::Sum,
        retain: None,
        contributors: false,
    };
    let mut stream = LineStream::new(Some(event), Some(aggregate), None).unwrap();
    let row = |x| LineRow {
        series: None,
        id: "repeated".into(),
        x: Some(x),
        y: Some(1e308),
        lower_bounds: None,
        upper_bounds: None,
        window: None,
    };
    let mut first = stream.checkpoint();
    stream
        .ingest(vec![row(1.), row(2.)], false, &[], &mut first)
        .unwrap();
    assert_eq!(stream.state.held.read().len(), 2);
    assert!(stream.state.held_ids.read().is_empty());

    let mut before = stream.checkpoint();
    let result = stream.ingest(vec![row(10.)], false, &[], &mut before);
    assert_eq!(result.err(), Some("windowSumOverflow"));
    stream.rollback(before);
    assert_eq!(stream.state.held.read().len(), 2);
    assert!(stream.state.held_ids.read().is_empty());
}

#[test]
fn standard_map_and_set_adapters_preserve_the_first_value_and_return_the_previous_one() {
    let mut rows: Tracked<BTreeMap<String, i32>> = Tracked::default();
    let mut ids: Tracked<HashSet<String>> = Tracked::default();
    let a = String::from("a");
    let b = String::from("b");
    rows.write(&mut Saved::new(), &a, Some(1));
    ids.write(&mut Saved::new(), &a, Some(()));
    let mut old_rows = Saved::new();
    let mut old_ids = Saved::new();
    assert_eq!(rows.write(&mut old_rows, &a, Some(2)), Some(1));
    assert_eq!(rows.write(&mut old_rows, &a, None), Some(2));
    assert_eq!(rows.write(&mut old_rows, &b, Some(3)), None);
    assert_eq!(ids.write(&mut old_ids, &a, None), Some(()));
    assert_eq!(ids.write(&mut old_ids, &a, Some(())), None);
    assert_eq!(ids.write(&mut old_ids, &b, Some(())), None);
    assert_eq!(ids.write(&mut old_ids, &b, Some(())), Some(()));
    assert_eq!(old_rows.len(), 2);
    assert_eq!(old_ids.len(), 2);
    rows.rollback(old_rows);
    ids.rollback(old_ids);
    assert_eq!(rows.read(), &BTreeMap::from([(a.clone(), 1)]));
    assert_eq!(ids.read(), &HashSet::from([a]));
}
