import assert from "node:assert/strict"
import test from "node:test"
import { extensionOnly } from "./semantic-exports.mts"
test("only exact additive module declarations leave the previous kernel binary source intact", () => {
  const file = "chart-core/src/lib.rs",
    old = "fn score()->u8 { 5 }\n"
  const extra =
    '\n#[cfg(feature = "wire")]\npub mod semantic;\npub mod interaction;\n'
  assert(extensionOnly(file, old, old + extra))
  for (const changed of [
    old.replace("5", "4") + extra,
    old + extra + "fn bypass() {}\n",
    old + "pub mod solver;\n",
    old + extra + "pub mod interaction;\n"
  ])
    assert(!extensionOnly(file, old, changed))
  assert(!extensionOnly("network/src/lib.rs", old, old + extra))
})
