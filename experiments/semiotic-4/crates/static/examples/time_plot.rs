use semiotic4_static::{time_plot::TimePlot as Owner, Error};
mod support;

fn open(bytes: &[u8]) -> Result<Owner, Error> {
    Owner::open(bytes)
}
fn snapshot(owner: &Owner) -> Result<Vec<u8>, Error> {
    Ok(owner.snapshot().to_vec())
}
fn push(owner: &mut Owner, bytes: &[u8]) -> Result<Vec<u8>, Error> {
    owner.push(bytes)?;
    snapshot(owner)
}
