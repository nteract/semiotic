# Geometry corpus for headless charts

The corpus has two small, independently authored fixtures per chart. Numeric relationships give each fixture an expected result. For example, the difference fixture crosses at the midpoint of its first interval. The choropleth fixture crosses the date line and must produce two narrow pieces. The atlas triangle has one independent cycle after all three edges qualify. Each chart has a second frame that changes the data or view.

Run the checker with a release WASM artifact. Pass the native executable as the second argument to compare every returned field. Native and WASM coordinates may differ within a relative tolerance of one part per billion. Mark identities, categorical results and array lengths match exactly.

```sh
node graduation/chart-solvers/check.mjs path/to/semiotic4_chart_solvers.wasm path/to/semiotic4-chart-solvers
```

The report records mark count, median and p99 for 100 timed solves per fixture after five warmups. Timing includes UTF-8 transfer, solving, and JSON serialization and parsing. Cold compilation, browser painting and large datasets are separate measurements. Replay checks test determinism on the same instance.

The graduation build collects this optional module when present. The protected score job reads its oracle from the base checkout. The existing solver registration and laboratory receipt requirements continue to apply. These measurements establish an independent geometry reference for review of the first implementation.
