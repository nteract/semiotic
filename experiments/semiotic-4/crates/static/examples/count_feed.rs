use semiotic4_static::{count::CountFeed as Owner, Error};
mod support;

#[no_mangle]
pub extern "C" fn feed_contributors() -> u32 {
    support::inspect(Owner::contributors)
}

#[no_mangle]
pub extern "C" fn feed_bin_trace() -> u32 {
    support::inspect(Owner::bin_trace)
}

fn open(bytes: &[u8]) -> Result<Owner, Error> {
    Owner::open(bytes)
}
fn snapshot(owner: &Owner) -> Result<Vec<u8>, Error> {
    Ok(serde_json::to_vec(&owner.snapshot()).expect("validated finite grid"))
}
fn push(owner: &mut Owner, bytes: &[u8]) -> Result<Vec<u8>, Error> {
    Ok(serde_json::to_vec(&owner.push(bytes)?).expect("integer patch"))
}
