import test from "node:test"
import assert from "node:assert/strict"
import {
  audit,
  block,
  check,
  declarations,
  evaluate,
  format
} from "../scripts/check-limits.mjs"

const rust = (text: string) => ({ rust: true, text })
const files = (engine: string, host = "export const MAX_ROWS = 50_000\n") =>
  new Map([
    ["crates/demo/src/lib.rs", rust(engine)],
    ["packages/demo/src/index.ts", { rust: false, text: host }]
  ])
const engine =
  'pub const MAX_ROWS: usize = 50_000;\nfn check() { if n > MAX_ROWS { return Err("tooManyRows"); } }\n'
const rows = [
  {
    area: "Demo",
    rows: [
      {
        what: "Rows",
        sources: [
          { file: "crates/demo/src/lib.rs", name: "MAX_ROWS" },
          { within: "packages", name: "MAX_ROWS" }
        ],
        refuses: ["tooManyRows"]
      }
    ]
  }
]

test("constant expressions in the sources evaluate exactly", () => {
  const scope = declarations(
    "pub const MAX_DP_NODES: usize = 20;\nconst STATES: usize = 2 << MAX_DP_NODES;\n    const CAP: usize = 1024;\npub(crate) const SAFE: u64 = (1 << 53) - 1;\n",
    true
  )
  assert.deepEqual([...scope.keys()], ["MAX_DP_NODES", "STATES", "CAP", "SAFE"])
  assert.equal(evaluate(scope.get("STATES"), scope), 2_097_152)
  assert.equal(evaluate(scope.get("SAFE"), scope), Number.MAX_SAFE_INTEGER)
  assert.equal(evaluate("512 * 1024"), 524_288)
  assert.equal(evaluate("1_000."), 1000)
  assert.equal(evaluate("1e12"), 1e12)
  assert.equal(evaluate("0xffff_ffff"), 4_294_967_295)
  assert.equal(evaluate("(1_i64 << 53) - 1"), Number.MAX_SAFE_INTEGER)
  assert.deepEqual(
    [...declarations("export const TABLE_PAGE_SIZE = 100\nconst lower = 3\n", false)],
    [["TABLE_PAGE_SIZE", "100"]]
  )
  for (const bad of ["MISSING * 2", "usize::MAX", "1 / 2", "f(3)", ""])
    assert.throws(() => evaluate(bad))
  assert.equal(format(4 * 1024 * 1024, "bytes"), "4 MiB")
  assert.equal(format(512 * 1024, "bytes"), "512 KiB")
  assert.equal(format(50_000), "50,000")
})

test("a registered limit is read from every source and rendered with what happens past it", () => {
  const { table, errors } = audit(files(engine), rows, {})
  assert.deepEqual(errors, [])
  assert.match(table, /^### Demo\n/)
  assert.match(
    table,
    /\| Rows \| 50,000 \| Refused: `tooManyRows`\. \| \[`demo\/src\/lib\.rs`\]\(\.\.\/crates\/demo\/src\/lib\.rs\), \[`demo\/src\/index\.ts`\]\(\.\.\/packages\/demo\/src\/index\.ts\) \|/
  )
})

test("drift, disagreement and omissions each fail with the place to fix", () => {
  const one = (state: Map<string, any>, registry = rows, excluded = {}) =>
    audit(state, registry, excluded).errors.join("\n")
  // The engine and its host disagree.
  assert.match(one(files(engine.replace("50_000", "60_000"))), /Rows: sources disagree \(60000, 50000\)/)
  // A registered constant was renamed or removed.
  assert.match(one(files(engine.replaceAll("MAX_ROWS", "ROW_COUNT"))), /MAX_ROWS is not declared in crates\/demo\/src\/lib\.rs/)
  assert.match(one(files(engine, "export const rows = 1\n")), /no source for MAX_ROWS in packages/)
  // The page names a refusal nothing emits.
  assert.match(one(files(engine.replace("tooManyRows", "rowsRefused"))), /no source emits `tooManyRows`/)
  // A new cap, or a new limit refusal, that no row accounts for.
  assert.match(
    one(files(engine + "const MAX_SERIES: usize = 12;\n")),
    /cap MAX_SERIES in crates\/demo\/src\/lib\.rs is not on the page/
  )
  assert.match(
    one(files(engine + 'fn other() { Err("seriesLimit") }\n')),
    /refusal `seriesLimit` in crates\/demo\/src\/lib\.rs is not on the page/
  )
  assert.equal(
    one(files(engine + "const MAX_SERIES: usize = 12;\n"), rows, {
      "crates/demo/src/lib.rs:MAX_SERIES": "drawing constant"
    }),
    ""
  )
  // An exclusion outlives its constant.
  assert.match(
    one(files(engine), rows, { "crates/demo/src/lib.rs:MAX_SERIES": "gone" }),
    /notCaps lists crates\/demo\/src\/lib\.rs:MAX_SERIES, which no longer exists/
  )
  // A row must say what happens.
  assert.match(
    one(files(engine), [{ area: "Demo", rows: [{ ...rows[0].rows[0], refuses: [] }] }]),
    /Rows: nothing said about what happens past it/
  )
  // An anonymous bound is pinned by its pattern.
  const literal = [
    {
      area: "Demo",
      rows: [
        {
          what: "Rows",
          sources: [{ file: "crates/demo/src/lib.rs", literal: /n > ([0-9_]+)/g }],
          past: "Truncated."
        }
      ]
    }
  ]
  const anonymous = engine.replace("n > MAX_ROWS", "n > 50_000")
  assert.match(audit(files(anonymous), literal, { "crates/demo/src/lib.rs:MAX_ROWS": "unused" }).table, /\| Rows \| 50,000 \| Truncated\. \|/)
  assert.match(one(files(engine), literal), /pattern \/n > \(\[0-9_\]\+\)\/g matches nothing/)
})

test("the generated block is replaced in place", () => {
  const page = "# Title\n\n<!-- limits:begin -->\nold\n<!-- limits:end -->\n\nAfter.\n"
  assert.equal(block(page).body, "old")
  assert.equal(
    block(page).replace("new"),
    "# Title\n\n<!-- limits:begin -->\nnew\n<!-- limits:end -->\n\nAfter.\n"
  )
  assert.throws(() => block("# Title\n"))
})

test("contracts/limits.md states every cap in the sources at its current value", () => {
  assert.deepEqual(check(), [])
})
