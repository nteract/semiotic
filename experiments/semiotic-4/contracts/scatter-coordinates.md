# Scatterplot coordinates, draft profile 1

This M0 profile defines the expected M2 output for one prepared 2D scatterplot
with inferred linear domains and a supplied plot rectangle. The Rust and TypeScript implementations run the hand-authored
acceptance cases. An external command also compares the native JSON and the
actual SVG elements to the TypeScript scene. [Coordinate fixtures](../fixtures/scatter-coordinates.json)

## Admission and identity

Each row carries its normalized live handle from the retention contract. An
accepted scene associates every point and every omission with that handle and
the source revision. Preserve arrival order and distinct handles even when
coordinates coincide. The accessible data projection retains all live rows in
order, including the missing fields of omitted rows. Renderers use the
prepared marks and omissions. [Live record identity](./retention-v1.md)

- Accept finite IEEE 754 binary64 coordinates. Decode JSON numbers to binary64
  and canonicalize signed zero to positive zero in output coordinates and
  domains. Comparisons apply after decoding.
- A missing field or JSON `null` denotes an unobserved coordinate. Omit the
  row from both domains and from the mark list. Record its handle and every
  missing field, in x then y order. Retention counts that row normally.
- A present coordinate of any other type, or a number that decodes to a
  nonfinite value, yields `invalidCoordinate` for the first offending row and
  field in input order (x before y). Reject the whole input before commit.
  The same rule applies to native and JS callers supplying NaN or infinity.
  In the fixture's `hostOnly` case the harness substitutes actual numeric
  values for the named field. Those three strings describe test inputs.

## Inferred domains and geometry

With zero complete pairs both coordinate domains are null and the mark list
is empty. Otherwise each domain is the exact minimum and maximum of its
coordinate among complete pairs. A constant coordinate has domain `[v, v]`
and maps to the midpoint of that pixel range.

For an increasing domain with distinct endpoints, normalize each coordinate to
its fractional distance from the minimum. Map x from left to right and y from
bottom to top. Compare positions in CSS pixels relative to the plot's
top-left corner. Every accepted pair yields finite coordinates inside the plot.
This includes opposite-sign finite endpoints whose subtraction overflows
binary64 and adjacent subnormal values. The mathematical ratio specifies the
expected result. A direct machine subtraction or uniform rescaling can lose
information in those cases.

The fixture uses a 100 × 80 plot. Each expected mark is `[id, cx, cy]` and each
omission is `[id, missingFields]`. Compare handles, ordering, omissions, errors
and binary64 domain endpoints exactly. Require an absolute error at most
`1e-9` CSS pixels per coordinate on this fixture. Signed-zero canonicalization
is checked numerically before JSON serialization. Font metrics, axes, explicit
domains, clipping and pointer hit testing require separate renderer fixtures.

## Observations from Semiotic 3.15.0

The packed Node consumer used for the static benchmark also ran all nine
JSON cases through `semiotic/server` with `axisExtent: "exact"`. The v3
evidence and actual SVG circle coordinates yield these comparisons.
[Packed consumer and reproduction](https://github.com/nteract/semiotic-math-lab/blob/main/experiments/semiotic-4/benchmarks/README.md)

| Fixture | V3 result | Portable decision |
| --- | --- | --- |
| Empty | Zero marks, warning `EMPTY_SCENE`, both display domains `[0, 1]`. | Null inferred domains communicate that there are no observed pairs. |
| Singleton | Domains `[7, 7]`, `[-2, -2]`, circle at `(50, 40)`. | Preserve domains and midpoint geometry. |
| Missing and coincident | Domains `[0, 20]`, `[0, 100]`, four circles. The null-x row paints at x=0. The missing-y row extends the x-domain. | Three complete pairs survive, including two distinct coincident points. Report both incomplete handles as omissions. |
| All missing | Zero marks, domains `[4, 4]` and `[0, 0]`. | Return null inferred domains for both axes and both omissions. |
| Signed zero | Domains serialize to `[0, 8]`, `[0, 0]`. Circles at `(0, 40)` and `(100, 40)`. | Preserve geometry and require positive zero in the numerical output. |
| Finite spanning overflow | The evidence reports three marks and no warnings. SVG circle x values are `0`, `0`, `NaN`. | Require `0`, `50`, `100`. Inspect actual geometry as well as counts. |
| Subnormal step | SVG circle x values are `0`, `50`, `100`. | Preserve all three positions. |
| Fractional pixels | The middle circle lands at (21.875, 57.5). | Preserve fractional SVG positions. |
| Wrong type | V3 coerces the string `"2"` and draws two circles. | Reject the nonnumeric field with its handle and field name. |

To inspect the v3 result, run the following from `experiments/semiotic-4`,
using the external `v3_consumer` prepared for the benchmark.

```sh
NODE_ENV=production node --input-type=commonjs - "$v3_consumer" <<'JS'
const { createRequire } = require("node:module")
const { resolve } = require("node:path")
const load = createRequire(resolve(process.argv[2], "package.json"))
const { renderChartWithEvidence } = load("semiotic/server")
for (const { name, rows } of require("./fixtures/scatter-coordinates.json").cases) {
  const { svg, evidence } = renderChartWithEvidence("Scatterplot", {
    width: 140, height: 120, margin: { left: 20, right: 20, top: 20, bottom: 20 },
    axisExtent: "exact", xAccessor: "x", yAccessor: "y", data: rows
  })
  console.log(name, evidence.xDomain, evidence.yDomain, evidence.markCount,
    evidence.warnings, svg.match(/<circle\b[^>]*>/g) ?? [])
}
JS
```
