import test from "node:test"
import assert from "node:assert/strict"
import { assertObserved, checkerFamilies } from "./native.mts"
import { affected } from "./affected.mts"
test("process stock and delivery require the process corpus and its inventory property", () => {
  const base = "experiments/semiotic-4/crates/network/"
  for (const path of ["src/process_inventory.rs", "src/delivery/process.rs"])
    assert.deepEqual(affected([base + path]), ["process"])
  assert.deepEqual(checkerFamilies([base + "tests/process_inventory.rs"]), ["process"])
  assert.throws(() => affected([base + "src/delivery/unreviewed.rs"]), /unclassified/)
})
test("editing a registered property requires proof independently of perceptual changes", () => {
  const path =
    "experiments/semiotic-4/crates/network/tests/layered_certificates.rs"
  assert.deepEqual(affected([path]), [])
  assert.deepEqual(checkerFamilies([path]), ["layered-dag", "sankey"])
  // The refinement suite is registered too: editing it is a proof change.
  const refinement =
    "experiments/semiotic-4/crates/network/tests/dag_refine.rs"
  assert.deepEqual(affected([refinement]), [])
  assert.deepEqual(checkerFamilies([refinement]), ["layered-dag", "sankey"])
})
test("an absent, skipped, reduced or failed Rust property fails even if cargo returned zero", () => {
  for (const [code, count, passed] of [
    [0, 0, false],
    [0, 100, false],
    [0, 9999, true],
    [1, 10000, true],
    [null, 10000, true]
  ] as const)
    assert.throws(() => assertObserved("certificate", code, count, passed))
  assert.doesNotThrow(() => assertObserved("certificate", 0, 10000, true))
})
