import assert from "node:assert/strict"
import test from "node:test"
import { checkExport, forbidden, sha } from "./check-wall.mts"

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


test("every byte of a generated export is tied to its source and body provenance", () => {
  const body = Buffer.from("export const active = true\n")
  const pin = { sourceSha256: "a".repeat(64), bodySha256: sha(body) }
  const header = Buffer.from("// semiotic-math-lab source SHA-256 " + pin.sourceSha256 + "\n")
  checkExport(Buffer.concat([header, body]), pin, "test-policy")
  const alteredHeader = Buffer.from(header)
  alteredHeader[header.length - 2] = 98
  assert.throws(() => checkExport(Buffer.concat([alteredHeader, body]), pin, "test-policy"), /source digest/)
  assert.throws(() => checkExport(Buffer.concat([header, body, Buffer.from([0xff])]), pin, "test-policy"), /certified export/)
})
