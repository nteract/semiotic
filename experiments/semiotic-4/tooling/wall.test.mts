import assert from "node:assert/strict"
import test from "node:test"
import { checkExport, forbidden, laboratoryCommand, sha } from "./check-wall.mts"

test("chart labels and local variables can name tools without running them", () => {
  const source = `
    // A lake is a destination.
    await expect(links).toHaveText(["Depot", "Mill", "Grove", "Lake"])
    const [grove, lake] = totals
    const route = { destination: "Lake", total: lake }
  `
  assert.equal(laboratoryCommand("scripts/shipments.mjs", source), undefined)
  for (const invocation of [
    'spawn("lake", ["build"])',
    'execFileSync("/opt/bin/lean", args)',
    'execSync(`elan show`)',
    'execSync("time python3 check.py")',
    'run("env", ["python3.11", "oracle.py"])',
    'const program = "charon"',
    'const script = "echo ok && nanoda check"'
  ]) assert.ok(laboratoryCommand("scripts/task.mjs", source + invocation), invocation)
  assert.ok(laboratoryCommand("tooling/build.mts", "spawnSync('aeneas', args)"))
  assert.ok(laboratoryCommand("package.json", '{"scripts":{"test":"lake build"}}'))
  assert.ok(laboratoryCommand("workflow.yml", "run: python3 check.py"))
  assert.ok(laboratoryCommand("run.sh", "true&&lean proof.lean"))
})

test("the notebook distribution check may use Python and still rejects proof tools", () => {
  const wheel = "bindings/python/check-distribution.sh"
  const command = 'python3 -m venv "$venv"'
  assert.equal(laboratoryCommand(wheel, command), undefined)
  assert.equal(laboratoryCommand(wheel, command + "\nlake build"), "lake")
  assert.equal(laboratoryCommand("scripts/test.sh", command), "python3")
  assert.equal(forbidden("bindings/python/semiotic_native/__init__.py"), false)
  assert.equal(forbidden("bindings/python/semiotic_native/oracle.py"), true)
})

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
