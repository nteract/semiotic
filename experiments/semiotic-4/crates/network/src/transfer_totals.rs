/// Incoming and outgoing amounts for one identified endpoint, independent of layout.
/// Admitted graphs have at most 256 links with amounts bounded by u32.
#[derive(Clone, Copy, Default)]
pub(crate) struct TransferTotals {
    pub incoming: u64,
    pub outgoing: u64,
}

impl TransferTotals {
    /// Both endpoint indices come from the validated node table.
    pub fn record(nodes: &mut [Self], source: usize, target: usize, amount: u64) {
        nodes[source].outgoing += amount;
        nodes[target].incoming += amount;
    }
}
