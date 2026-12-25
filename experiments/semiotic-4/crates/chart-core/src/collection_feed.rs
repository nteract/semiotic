//! Retain a solver's exact JSON source. For graphs and physics recipes, a new
//! record can change every position. Splice only the incoming collections and
//! perform one authoritative solve per batch. Commit after it succeeds.
use serde::de::{Error, MapAccess, Visitor};
use serde::{Deserialize, Deserializer};
use serde_json::value::RawValue;
use serde_json::Value;
use std::collections::BTreeMap;
use std::fmt;

/// Why a request or a chart source was refused. `message` is the wire text.
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Refusal {
    /// The list the chart is drawn from is empty. A live chart with no rows
    /// yet is waiting for them. Every other refusal is final for its source.
    Empty(&'static str),
    Invalid(String),
}

impl Refusal {
    pub fn message(&self) -> &str {
        match self {
            Self::Empty(message) => message,
            Self::Invalid(message) => message,
        }
    }
}

impl std::fmt::Display for Refusal {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.message())
    }
}

impl From<Refusal> for String {
    fn from(refusal: Refusal) -> Self {
        match refusal {
            Refusal::Empty(message) => message.into(),
            Refusal::Invalid(message) => message,
        }
    }
}

impl From<String> for Refusal {
    fn from(message: String) -> Self {
        Self::Invalid(message)
    }
}

impl From<&str> for Refusal {
    fn from(message: &str) -> Self {
        Self::Invalid(message.into())
    }
}

impl std::error::Error for Refusal {}

struct Fields<'a>(BTreeMap<String, &'a RawValue>);

impl<'de> Deserialize<'de> for Fields<'de> {
    fn deserialize<D: Deserializer<'de>>(d: D) -> Result<Self, D::Error> {
        struct Named;
        impl<'de> Visitor<'de> for Named {
            type Value = Fields<'de>;
            fn expecting(&self, f: &mut fmt::Formatter) -> fmt::Result {
                f.write_str("named data collections")
            }
            fn visit_map<A: MapAccess<'de>>(self, mut map: A) -> Result<Self::Value, A::Error> {
                let mut fields = BTreeMap::new();
                while let Some((key, value)) = map.next_entry::<String, &'de RawValue>()? {
                    if fields.insert(key, value).is_some() {
                        return Err(A::Error::custom("duplicate collection"));
                    }
                }
                Ok(Fields(fields))
            }
        }
        d.deserialize_map(Named)
    }
}

fn parse<'a, T: Deserialize<'a>>(bytes: &'a [u8]) -> Result<T, String> {
    serde_json::from_slice(bytes).map_err(|e| e.to_string())
}

#[derive(Clone)]
struct Slot {
    name: String,
    closing: usize,
    empty: bool,
}

pub struct SourceFeed {
    source: Vec<u8>,
    slots: Vec<Slot>,
    primary: String,
}

impl SourceFeed {
    /// Every slot points to the closing bracket of a known data array. All
    /// untouched input bytes (including numbers and duplicate nested keys)
    /// pass directly to the existing chart-specific validator.
    pub fn new(source: &[u8], path: &[&str], keys: &[&str], primary: &str) -> Result<Self, String> {
        let mut fields: Fields = parse(source)?;
        for key in path {
            let raw = fields.0.get(*key).ok_or_else(|| format!("missing {key}"))?;
            fields = parse(raw.get().as_bytes())?;
        }
        let mut slots = Vec::new();
        for name in keys {
            if let Some(raw) = fields.0.get(*name) {
                let s = raw.get();
                let interior = s
                    .strip_prefix('[')
                    .and_then(|s| s.strip_suffix(']'))
                    .ok_or_else(|| format!("expected {name} array"))?;
                let offset = s.as_ptr() as usize - source.as_ptr() as usize;
                slots.push(Slot {
                    name: (*name).into(),
                    closing: offset + s.len() - 1,
                    empty: interior.trim().is_empty(),
                });
            }
        }
        if !slots.iter().any(|slot| slot.name == primary) {
            return Err(format!("expected a {primary} array"));
        }
        slots.sort_by_key(|s| s.closing);
        Ok(Self {
            source: source.to_vec(),
            slots,
            primary: primary.into(),
        })
    }

    fn ready(&self) -> bool {
        self.slots
            .iter()
            .any(|s| s.name == self.primary && !s.empty)
    }

    fn appended(&self, batch: &[u8], limit: usize) -> Result<Self, String> {
        let mut fields: Fields = parse(batch)?;
        let mut result =
            Vec::with_capacity(self.source.len().saturating_add(batch.len()).min(limit));
        let mut slots = self.slots.clone();
        let mut cursor = 0;
        let mut length = self.source.len();
        for slot in &mut slots {
            let end = slot.closing;
            result.extend_from_slice(&self.source[cursor..end]);
            if let Some(raw) = fields.0.remove(&slot.name) {
                let tail = raw
                    .get()
                    .strip_prefix('[')
                    .and_then(|s| s.strip_suffix(']'))
                    .ok_or("expected a batch array")?
                    .trim();
                if !tail.is_empty() {
                    let added = tail.len() + usize::from(!slot.empty);
                    if added > limit.saturating_sub(length) {
                        return Err("retained chart request exceeds input limit".into());
                    }
                    length += added;
                    if !slot.empty {
                        result.push(b',');
                    }
                    result.extend_from_slice(tail.as_bytes());
                    slot.empty = false;
                }
            }
            slot.closing = result.len();
            cursor = end;
        }
        if !fields.0.is_empty() {
            return Err("unexpected collection in push".into());
        }
        result.extend_from_slice(&self.source[cursor..]);
        debug_assert_eq!(result.len(), length);
        Ok(Self {
            source: result,
            slots,
            primary: self.primary.clone(),
        })
    }
}

/// The charts on a page share one WASM instance, each feed at its own handle.
/// A first empty feed can wait for data when its family requires at least one
/// mark to define a layout.
#[derive(Default)]
pub struct LayoutRuntime {
    input: Vec<u8>,
    output: Vec<u8>,
    feeds: Vec<Option<SourceFeed>>,
}

pub type Initialize = fn(&[u8]) -> Result<SourceFeed, String>;
pub type Solve = fn(&[u8]) -> Result<Value, String>;
pub type ValidatePending = fn(&[u8]) -> Result<(), String>;

impl LayoutRuntime {
    pub fn input(&mut self, len: usize, limit: usize) -> *mut u8 {
        if len == 0 || len > limit {
            self.input.clear();
            return std::ptr::null_mut();
        }
        self.input.resize(len, 0);
        self.input.as_mut_ptr()
    }
    pub fn output(&self) -> &[u8] {
        &self.output
    }
    /// Let go of the feed chart `handle` opened.
    pub fn close(&mut self, handle: u32) {
        crate::vacate(&mut self.feeds, handle);
    }
    pub fn run(
        &mut self,
        handle: u32,
        initialize: Option<Initialize>,
        solve: Solve,
        pending: ValidatePending,
        limit: usize,
    ) -> u32 {
        // The host has read the last reply. Free it before the next is built.
        self.output = Vec::new();
        let input = &self.input;
        let response = crate::seat(&mut self.feeds, handle)
            .map_err(String::from)
            .and_then(|current| {
                crate::publication::publish(current, |installed| {
                    let feed = if let Some(open) = initialize {
                        open(input)?
                    } else {
                        let old = installed.as_ref().ok_or("chart has not been opened")?;
                        old.appended(input, limit)?
                    };
                    let result = if feed.ready() {
                        solve(&feed.source)?
                    } else {
                        pending(&feed.source)?;
                        Value::Null
                    };
                    let mut bytes = Vec::new();
                    serde_json::to_writer(crate::BoundedOutput(&mut bytes), &result)
                        .map_err(|_| "layout report exceeds output limit")?;
                    Ok::<_, String>((feed, bytes))
                })
            });
        crate::release_input(&mut self.input);
        match response {
            Ok(bytes) => {
                self.output = bytes;
                0
            }
            Err(error) => {
                self.output = serde_json::json!({"error":error}).to_string().into_bytes();
                1
            }
        }
    }
}

#[macro_export]
macro_rules! export_layout_feed {
    ($open:path, $solve:path, $pending:path, $limit:expr) => {
        std::thread_local! {
            static FEED: std::cell::RefCell<$crate::collection_feed::LayoutRuntime> = Default::default();
        }
        #[no_mangle]
        pub extern "C" fn feed_input(len: u32) -> *mut u8 {
            FEED.with_borrow_mut(|f| f.input(len as usize, $limit))
        }
        #[no_mangle]
        pub extern "C" fn feed_open(handle: u32) -> u32 { FEED.with_borrow_mut(|f| f.run(handle, Some($open), $solve, $pending, $limit)) }
        #[no_mangle]
        pub extern "C" fn feed_push(handle: u32) -> u32 { FEED.with_borrow_mut(|f| f.run(handle, None, $solve, $pending, $limit)) }
        #[no_mangle]
        pub extern "C" fn feed_close(handle: u32) { FEED.with_borrow_mut(|f| f.close(handle)) }
        #[no_mangle]
        pub extern "C" fn feed_output_ptr() -> *const u8 { FEED.with_borrow(|f| f.output().as_ptr()) }
        #[no_mangle]
        pub extern "C" fn feed_output_len() -> u32 { FEED.with_borrow(|f| f.output().len() as u32) }
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_report_encoding_failure_leaves_the_previous_layout_available_for_retry() {
        fn open(bytes: &[u8]) -> Result<SourceFeed, String> {
            SourceFeed::new(bytes, &[], &["nodes"], "nodes")
        }
        fn solve(bytes: &[u8]) -> Result<Value, String> {
            parse(bytes)
        }
        fn oversized(_: &[u8]) -> Result<Value, String> {
            Ok(Value::String("x".repeat(crate::MAX_OUTPUT_BYTES)))
        }
        fn pending(_: &[u8]) -> Result<(), String> {
            panic!("this feed has nodes")
        }

        let mut chart = LayoutRuntime::default();
        chart.input.extend_from_slice(br#"{"nodes":[1]}"#);
        assert_eq!(chart.run(0, Some(open), solve, pending, 128), 0);

        chart.input.extend_from_slice(br#"{"nodes":[2]}"#);
        assert_eq!(chart.run(0, None, oversized, pending, 128), 1);
        assert_eq!(
            parse::<Value>(chart.output()).unwrap(),
            serde_json::json!({"error": "layout report exceeds output limit"})
        );

        // A subsequent successful solve must see the last published source.
        chart.input.extend_from_slice(br#"{"nodes":[3]}"#);
        assert_eq!(chart.run(0, None, solve, pending, 128), 0);
        assert_eq!(
            parse::<Value>(chart.output()).unwrap(),
            serde_json::json!({"nodes": [1, 3]})
        );
    }

    #[test]
    fn an_opening_request_is_let_go_and_an_ordinary_push_keeps_its_allocation() {
        fn open(bytes: &[u8]) -> Result<SourceFeed, String> {
            SourceFeed::new(bytes, &[], &["nodes"], "nodes")
        }
        fn count(bytes: &[u8]) -> Result<Value, String> {
            let source: Value = parse(bytes)?;
            Ok(source["nodes"].as_array().map_or(0, Vec::len).into())
        }
        fn pending(_: &[u8]) -> Result<(), String> {
            panic!("this feed has nodes")
        }
        let nodes = vec![7; crate::KEPT_INPUT_BYTES];
        let opening = serde_json::to_vec(&serde_json::json!({"nodes":nodes})).unwrap();
        let limit = opening.len() * 2;

        let mut chart = LayoutRuntime::default();
        let at = chart.input(opening.len(), limit);
        assert!(!at.is_null() && chart.input.capacity() > crate::KEPT_INPUT_BYTES);
        chart.input.copy_from_slice(&opening);
        assert_eq!(chart.run(0, Some(open), count, pending, limit), 0);
        assert_eq!(chart.input.capacity(), 0);
        assert_eq!(chart.output(), nodes.len().to_string().as_bytes());

        let push = br#"{"nodes":[8]}"#;
        assert!(!chart.input(push.len(), limit).is_null());
        chart.input.copy_from_slice(push);
        assert_eq!(chart.run(0, None, count, pending, limit), 0);
        assert_eq!(chart.output(), (nodes.len() + 1).to_string().as_bytes());
        let kept = chart.input.capacity();
        assert!(kept >= push.len() && kept <= crate::KEPT_INPUT_BYTES);
        assert!(chart.input.is_empty());
    }

    #[test]
    fn charts_that_share_a_runtime_keep_their_own_feeds() {
        fn open(bytes: &[u8]) -> Result<SourceFeed, String> {
            SourceFeed::new(bytes, &[], &["nodes"], "nodes")
        }
        fn solve(bytes: &[u8]) -> Result<Value, String> {
            parse(bytes)
        }
        fn pending(_: &[u8]) -> Result<(), String> {
            panic!("these feeds have nodes")
        }
        fn send(
            chart: &mut LayoutRuntime,
            handle: u32,
            initialize: Option<Initialize>,
            bytes: &[u8],
        ) -> (u32, Value) {
            chart.input.extend_from_slice(bytes);
            let status = chart.run(handle, initialize, solve, pending, 128);
            (status, parse(chart.output()).unwrap())
        }
        let nodes = |list: &[u8]| serde_json::json!({ "nodes": list });
        let unopened = serde_json::json!({"error": "chart has not been opened"});

        let mut shared = LayoutRuntime::default();
        assert_eq!(
            send(&mut shared, 0, Some(open), br#"{"nodes":[1]}"#),
            (0, nodes(&[1]))
        );
        // A handle with room made around it has still not been opened.
        assert_eq!(
            send(&mut shared, 3, Some(open), br#"{"nodes":[7]}"#),
            (0, nodes(&[7]))
        );
        assert_eq!(
            send(&mut shared, 2, None, br#"{"nodes":[9]}"#),
            (1, unopened.clone())
        );
        // Each push lands on its own chart.
        assert_eq!(
            send(&mut shared, 0, None, br#"{"nodes":[2]}"#),
            (0, nodes(&[1, 2]))
        );
        assert_eq!(
            send(&mut shared, 3, None, br#"{"nodes":[8]}"#),
            (0, nodes(&[7, 8]))
        );
        // Closing one leaves the other, and the handle can be opened again.
        shared.close(0);
        shared.close(40);
        assert_eq!(
            send(&mut shared, 0, None, br#"{"nodes":[3]}"#),
            (1, unopened)
        );
        assert_eq!(
            send(&mut shared, 3, None, br#"{"nodes":[9]}"#),
            (0, nodes(&[7, 8, 9]))
        );
        assert_eq!(
            send(&mut shared, 0, Some(open), br#"{"nodes":[4]}"#),
            (0, nodes(&[4]))
        );
        // A handle past the limit is refused before any room is made.
        let far = crate::MAX_CHARTS as u32;
        assert_eq!(
            send(&mut shared, far, Some(open), br#"{"nodes":[5]}"#),
            (1, serde_json::json!({"error": "unknownChart"}))
        );
        assert_eq!(shared.feeds.len(), 4);
    }
}
