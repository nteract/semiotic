import assert from "node:assert/strict"
import test from "node:test"
import { forbidden } from "./check-wall.mts"

test("rejects laboratory inputs and verified galleries wherever they are introduced", () => {
  for (const path of [
    "crates/chart/src/Solver.lean",
    "tools/cert.PY",
    "docs/verified.gallery.json",
    "examples/solver.smt2",
    "proofs/reference.json",
    "verification/Audit",
    "lakefile.toml",
    "tool/lean-toolchain",
    "src/projection.llbc"
  ])
    assert(forbidden(path), path)
  for (const path of [
    "crates/network/tests/layered_certificates.rs",
    "graduation/corpus.json",
    "contracts/network.md",
    "packages/browser/src/worker-policy.ts"
  ])
    assert(!forbidden(path), path)
})
