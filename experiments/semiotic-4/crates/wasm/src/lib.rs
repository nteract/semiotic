//! One instance serves every scatterplot on a page. Each chart's synchronous
//! owner is kept at the handle its host passes with every call, with its own
//! rows, revision counter and source-ID dictionary, and `scatter_close` lets
//! go of it. The host copies bytes into and out of these Rust-owned
//! allocations only between calls. Rust never reconstructs an allocation or
//! reference from a caller-provided address.
use semiotic4_scatter::{seat, vacate, Session, MAX_INPUT_BYTES};
use serde_json::{json, Value};
use std::cell::RefCell;

/// Canonical projection for retained marks whose domain moved between frames.
#[no_mangle]
pub extern "C" fn scatter_project(value: f64, from: f64, to: f64, pixels: f64) -> f64 {
    semiotic4_scatter::project_coordinate(value, from, to, pixels)
}

/// The input allocation a host keeps between calls. A larger one, such as the
/// request that opens a chart, is returned to the allocator once it is read.
const KEPT_INPUT_BYTES: usize = 64 * 1024;

#[derive(Default)]
struct Host {
    sessions: Vec<Option<Session>>,
    input: Vec<u8>,
    output: Vec<u8>,
}

fn not_initialized() -> Value {
    json!({"error":"notInitialized"})
}

impl Host {
    fn session(&self, handle: u32) -> Result<&Session, Value> {
        let session = self.sessions.get(handle as usize).and_then(Option::as_ref);
        session.ok_or_else(not_initialized)
    }
    fn run(&mut self, handle: u32, operation: u32) -> Result<Vec<u8>, Value> {
        match operation {
            1 => {
                let Host {
                    sessions, input, ..
                } = self;
                let slot = seat(sessions, handle).map_err(|error| json!({"error":error}))?;
                if slot.is_some() {
                    return Err(json!({"error":"alreadyInitialized"}));
                }
                let session = Session::open(input)?;
                let revision = session.revision();
                *slot = Some(session);
                Ok(json!({"revision":revision}).to_string().into_bytes())
            }
            2 => {
                let session = self.sessions.get_mut(handle as usize);
                let session = session
                    .and_then(Option::as_mut)
                    .ok_or_else(not_initialized)?;
                let revision = session.dispatch(&self.input)?;
                Ok(json!({"revision":revision}).to_string().into_bytes())
            }
            3 | 4 => {
                let session = self.session(handle)?;
                if !self.input.is_empty() {
                    return Err(json!({"error":"invalidInput"}));
                }
                if operation == 3 {
                    session.frame()
                } else {
                    session.scene_json()
                }
            }
            _ => Err(json!({"error":"invalidOperation"})),
        }
    }

    fn call(&mut self, handle: u32, operation: u32) -> u32 {
        self.begin();
        let result = self.run(handle, operation);
        self.finish(result)
    }

    /// The host has read the last reply. Free it before the next one is
    /// built, so two replies are never held at once.
    fn begin(&mut self) {
        self.output = Vec::new();
    }

    fn finish(&mut self, result: Result<Vec<u8>, Value>) -> u32 {
        if self.input.capacity() > KEPT_INPUT_BYTES {
            self.input = Vec::new();
        } else {
            self.input.clear();
        }
        match result {
            Ok(output) => {
                self.output = output;
                0
            }
            Err(error) => {
                self.output = error.to_string().into_bytes();
                1
            }
        }
    }
}

thread_local! { static HOST: RefCell<Host> = RefCell::default(); }

// These symbols form the ABI of this cdylib. Pointers address local buffers
// in its own exported linear memory and never arrive as arguments from JS.
#[no_mangle]
pub extern "C" fn scatter_abi_version() -> u32 {
    2
}

#[no_mangle]
pub extern "C" fn scatter_input(len: u32) -> *mut u8 {
    HOST.with_borrow_mut(|state| {
        if len as usize > MAX_INPUT_BYTES {
            state.input.clear();
            return std::ptr::null_mut();
        }
        state.input.resize(len as usize, 0);
        state.input.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn scatter_call(handle: u32, operation: u32) -> u32 {
    HOST.with_borrow_mut(|state| state.call(handle, operation))
}

/// Let go of the owner at `handle` and everything it holds. The handle can be opened again.
#[no_mangle]
pub extern "C" fn scatter_close(handle: u32) {
    HOST.with_borrow_mut(|state| vacate(&mut state.sessions, handle))
}

#[no_mangle]
pub extern "C" fn scatter_output_ptr() -> *const u8 {
    HOST.with_borrow(|state| state.output.as_ptr())
}

/// Numeric handles fit exactly in f64. -1 is a miss, -2 is a stale/unset owner.
#[no_mangle]
pub extern "C" fn scatter_hit(handle: u32, revision: u32, x: f64, y: f64) -> f64 {
    HOST.with_borrow_mut(|s| {
        let owner = s.sessions.get_mut(handle as usize).and_then(Option::as_mut);
        match owner.and_then(|owner| owner.hit(revision, x, y)) {
            Some(Some(id)) => f64::from(id),
            Some(None) => -1.0,
            None => -2.0,
        }
    })
}

/// Additive entry point for hosts that paint directly from semantic geometry.
#[no_mangle]
pub extern "C" fn scatter_scene(handle: u32) -> u32 {
    scatter_call(handle, 4)
}

/// Non-destructive read of the last committed append or selection patch.
#[no_mangle]
pub extern "C" fn scatter_delta(handle: u32, base_revision: u32) -> u32 {
    HOST.with_borrow_mut(|state| {
        state.begin();
        let result = state.session(handle).and_then(|s| s.delta(base_revision));
        state.finish(result)
    })
}

#[no_mangle]
pub extern "C" fn scatter_chrome(handle: u32) -> u32 {
    HOST.with_borrow_mut(|state| {
        state.begin();
        let result = state.session(handle).and_then(Session::chrome);
        state.finish(result)
    })
}

#[no_mangle]
pub extern "C" fn scatter_semantics(handle: u32, offset: u32, limit: u32) -> u32 {
    HOST.with_borrow_mut(|state| {
        state.begin();
        let result = state
            .session(handle)
            .and_then(|s| s.semantic_page(offset as usize, limit as usize, false));
        state.finish(result)
    })
}

#[no_mangle]
pub extern "C" fn scatter_output_len() -> u32 {
    HOST.with_borrow(|state| state.output.len() as u32)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn invoke(host: &mut Host, op: u32, input: Value, status: u32) -> Value {
        invoke_at(host, 0, op, input, status)
    }

    fn invoke_at(host: &mut Host, handle: u32, op: u32, input: Value, status: u32) -> Value {
        host.input = serde_json::to_vec(&input).unwrap();
        assert_eq!(host.call(handle, op), status);
        serde_json::from_slice(&host.output).unwrap()
    }

    fn request(capacity: u32, commands: Value) -> Value {
        json!({"version":3, "capacity":capacity, "idType":"string",
            "plot":{"width":20,"height":30}, "commands":commands})
    }

    #[test]
    fn open_is_atomic_and_can_retry_without_consuming_ids() {
        let mut host = Host::default();
        assert_eq!(host.call(0, 3), 1);
        assert_eq!(
            serde_json::from_slice::<Value>(&host.output).unwrap(),
            json!({"error":"notInitialized"})
        );
        let bad = request(
            1,
            json!([
                {"op":"append","expectedRevision":0,"row":{"id":"A"}},
                {"op":"remove","expectedRevision":1,"id":"missing"}
            ]),
        );
        assert_eq!(
            invoke(&mut host, 1, bad, 1),
            json!({"error":"missingId","id":"missing"})
        );
        assert!(host.sessions[0].is_none());
        let open = request(
            1,
            json!([{"op":"append","expectedRevision":0,"row":{"id":"B","x":1,"y":2}}]),
        );
        assert_eq!(invoke(&mut host, 1, open.clone(), 0), json!({"revision":1}));
        assert_eq!(
            invoke(&mut host, 1, open, 1),
            json!({"error":"alreadyInitialized"})
        );
        assert_eq!(host.call(0, 3), 0);
        let frame: Value = serde_json::from_slice(&host.output).unwrap();
        assert_eq!(frame["scene"]["sourceMap"], json!([[0, "B"]]));
        assert!(frame["svg"]
            .as_str()
            .unwrap()
            .contains("data-source-revision=\"1\""));
    }

    #[test]
    fn charts_that_share_an_instance_keep_their_own_rows_and_revisions() {
        let mut host = Host::default();
        let row =
            |id: &str| json!([{"op":"append","expectedRevision":0,"row":{"id":id,"x":1,"y":2}}]);
        assert_eq!(
            invoke_at(&mut host, 0, 1, request(4, row("first")), 0),
            json!({"revision":1})
        );
        assert_eq!(
            invoke_at(&mut host, 3, 1, request(4, row("second")), 0),
            json!({"revision":1})
        );
        // A command to one chart leaves the other's revision and rows alone.
        let select = json!({"op":"select","expectedRevision":1,"id":"second"});
        assert_eq!(
            invoke_at(&mut host, 0, 2, select.clone(), 1),
            json!({"error":"missingId","id":"second"})
        );
        assert_eq!(invoke_at(&mut host, 3, 2, select, 0), json!({"revision":2}));
        assert_eq!(host.call(0, 3), 0);
        let frame: Value = serde_json::from_slice(&host.output).unwrap();
        assert_eq!(frame["scene"]["sourceMap"], json!([[0, "first"]]));
        // A handle no chart opened holds nothing, and one past the limit is refused.
        assert_eq!(host.call(2, 3), 1);
        assert_eq!(
            serde_json::from_slice::<Value>(&host.output).unwrap(),
            json!({"error":"notInitialized"})
        );
        let far = semiotic4_scatter::MAX_CHARTS as u32;
        assert_eq!(
            invoke_at(&mut host, far, 1, request(4, row("far")), 1),
            json!({"error":"unknownChart"})
        );
        // Closing one chart frees its handle for the next and keeps the other.
        vacate(&mut host.sessions, 0);
        assert_eq!(host.call(0, 3), 1);
        assert_eq!(
            invoke_at(&mut host, 0, 1, request(4, row("third")), 0),
            json!({"revision":1})
        );
        assert_eq!(host.call(3, 3), 0);
        let frame: Value = serde_json::from_slice(&host.output).unwrap();
        assert_eq!(frame["scene"]["sourceMap"], json!([[0, "second"]]));
    }

    #[test]
    fn names_past_the_window_are_forgotten_and_shape_is_checked_first() {
        let mut host = Host::default();
        let rows: Vec<_> = (0..50000).map(|id| json!({"id": id.to_string()})).collect();
        let open = request(
            1,
            json!([{"op":"replace","expectedRevision":0,"rows":rows}]),
        );
        assert_eq!(invoke(&mut host, 1, open, 0), json!({"revision":1}));
        let malformed =
            json!({"op":"appendBatch","expectedRevision":0,"rows":[{"id":"new"}, {"id":42}]});
        assert_eq!(
            invoke(&mut host, 2, malformed, 1),
            json!({"error":"invalidInput"})
        );
        // Fifty thousand names were once all an owner could ever see. A new
        // one is admitted now, and refused here only for its revision.
        assert_eq!(
            invoke(
                &mut host,
                2,
                json!({"op":"select","expectedRevision":0,"id":"new"}),
                1
            ),
            json!({"error":"staleRevision"})
        );
        // An evicted name is no longer a record.
        assert_eq!(
            invoke(
                &mut host,
                2,
                json!({"op":"select","expectedRevision":1,"id":"0"}),
                1
            ),
            json!({"error":"missingId","id":"0"})
        );
        // One that returns is a new record with the next handle.
        assert_eq!(
            invoke(
                &mut host,
                2,
                json!({"op":"append","expectedRevision":1,"row":{"id":"0"}}),
                0
            ),
            json!({"revision":2})
        );
        assert_eq!(host.call(0, 3), 0);
        let frame: Value = serde_json::from_slice(&host.output).unwrap();
        assert_eq!(frame["scene"]["sourceMap"], json!([[50000, "0"]]));
    }

    #[test]
    fn a_large_request_is_not_kept_and_a_reply_is_freed_before_the_next() {
        let mut host = Host::default();
        let rows: Vec<_> = (0..4000)
            .map(|id| json!({"id": format!("reading-{id}"), "x": id, "y": id}))
            .collect();
        let open = request(
            4000,
            json!([{"op":"replace","expectedRevision":0,"rows":rows}]),
        );
        let sent = serde_json::to_vec(&open).unwrap().len();
        assert!(sent > KEPT_INPUT_BYTES);
        assert_eq!(invoke(&mut host, 1, open, 0), json!({"revision":1}));
        assert_eq!(host.input.capacity(), 0);
        // A command of ordinary size reuses its allocation.
        let select = json!({"op":"select","expectedRevision":1,"id":"reading-7"});
        assert_eq!(invoke(&mut host, 2, select, 0), json!({"revision":2}));
        let kept = host.input.capacity();
        assert!(kept > 0 && kept <= KEPT_INPUT_BYTES);
        assert_eq!(host.call(0, 3), 0);
        assert!(host.output.len() > sent);
        // The frame is gone before the next reply is built.
        host.begin();
        assert_eq!(host.output.capacity(), 0);
    }

    #[test]
    fn browser_capacity_ceiling_obeys_revision_and_structural_priority() {
        let mut host = Host::default();
        assert_eq!(
            invoke(&mut host, 1, request(50001, json!([])), 1),
            json!({"error":"capacityLimit"})
        );
        assert_eq!(
            invoke(&mut host, 1, request(50000, json!([])), 0),
            json!({"revision":0})
        );
        let set = |expected: u32, capacity: Value| json!({"op":"setCapacity", "expectedRevision":expected,"capacity":capacity});
        assert_eq!(
            invoke(&mut host, 2, set(1, json!("bad")), 1),
            json!({"error":"invalidInput"})
        );
        assert_eq!(
            invoke(&mut host, 2, set(1, json!(50001)), 1),
            json!({"error":"staleRevision"})
        );
        assert_eq!(
            invoke(&mut host, 2, set(0, json!(50001)), 1),
            json!({"error":"capacityLimit"})
        );
        assert_eq!(
            invoke(&mut host, 2, set(0, json!(2)), 0),
            json!({"revision":1})
        );
    }
}
