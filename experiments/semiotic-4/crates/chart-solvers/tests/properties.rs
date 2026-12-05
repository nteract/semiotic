use proptest::prelude::*;
use semiotic4_chart_solvers::{solve, Shape};
use serde_json::json;

proptest! {
    #![proptest_config(ProptestConfig::with_cases(10_000))]
    #[test]
    fn proportional_encodings_preserve_ratios(a in 1u32..10000, b in 1u32..10000) {
        let plot=json!({"width":480,"height":320});
        let request=json!({"plot":plot,"chart":"bubble","data":{"rows":[
            {"id":"a","x":0,"y":0,"size":a},{"id":"b","x":1,"y":1,"size":b}]}});
        let bubble=solve(&serde_json::to_vec(&request).unwrap()).unwrap();
        let radii:Vec<_>=bubble.marks.iter().map(|m|match &m.shape {Shape::Point{radius,..}=>*radius,_=>panic!("expected bubble")}).collect();
        prop_assert!((radii[0].powi(2)/radii[1].powi(2)-f64::from(a)/f64::from(b)).abs()<1e-8);
        let request=json!({"plot":plot,"chart":"pie","data":{"rows":[{"id":"a","value":a},{"id":"b","value":b}]}});
        let pie=solve(&serde_json::to_vec(&request).unwrap()).unwrap();
        let arcs:Vec<_>=pie.marks.iter().map(|m|match &m.shape {Shape::Sector{start,end,..}=>(*start,*end),_=>panic!("expected sector")}).collect();
        prop_assert_eq!(arcs[0].1,arcs[1].0);
        prop_assert!((arcs[1].1-arcs[0].0-std::f64::consts::TAU).abs()<1e-12);
        let fraction=(arcs[0].1-arcs[0].0)/std::f64::consts::TAU;
        prop_assert!((fraction-f64::from(a)/f64::from(a+b)).abs()<1e-12);
    }
    #[test]
    fn swarms_keep_source_y_and_disjoint_disks(values in prop::collection::vec(-10i16..11,1..18)) {
        let rows:Vec<_>=values.iter().enumerate().map(|(i,v)| json!({"id":i.to_string(),"value":v})).collect();
        let request=json!({"plot":{"width":256,"height":128},"chart":"swarm","data":{"radius":3,"groups":[{"id":"g","samples":rows}]}});
        let swarm=solve(&serde_json::to_vec(&request).unwrap()).unwrap();
        prop_assert_eq!(swarm.marks.len(),values.len());
        let lo=*values.iter().min().unwrap();let hi=*values.iter().max().unwrap();
        let mut drawn=Vec::<[f64;2]>::new();
        for m in swarm.marks {
            let Shape::Point{x,y,radius}=m.shape else {panic!("expected disk")};
            let v=values[m.key[1].parse::<usize>().unwrap()];
            let expected=if hi==lo{64.}else{125.-122.*f64::from(v-lo)/f64::from(hi-lo)};
            prop_assert!((expected-y).abs()<1e-9);
            prop_assert!(x>=radius-1e-9 && x<=256.-radius+1e-9);
            prop_assert!(drawn.iter().all(|p|(x-p[0]).hypot(y-p[1])+1e-8>=2.*radius));
            drawn.push([x,y]);
        }
    }
}
