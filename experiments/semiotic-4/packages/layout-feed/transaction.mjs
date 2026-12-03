import { encode, loadEngine } from "./engine.mjs"

// feed_push validates and commits in Rust. Replace the cached bytes only on success.
export function openTransaction(engine, initial) {
  let committed
  try { committed = engine.call("feed_open", initial) }
  catch (error) { engine.dispose(); throw error }

  function active() {
    if (committed === undefined) throw Error("Chart is disposed")
  }
  return {
    active,
    commit(batch) { active(); committed = engine.call("feed_push", encode(batch)) },
    snapshot() { active(); return JSON.parse(committed) },
    dispose() { committed = undefined; engine.dispose() }
  }
}

export async function createTransactionalFeed(request, { source }) {
  const initial = encode(request)
  const transaction = openTransaction(await loadEngine(source), initial)
  return {
    snapshot: transaction.snapshot,
    push(batch) { transaction.commit(batch); return transaction.snapshot() },
    dispose: transaction.dispose
  }
}
