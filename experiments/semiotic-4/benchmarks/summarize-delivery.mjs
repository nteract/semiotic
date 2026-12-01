import { readFile } from "node:fs/promises"

const path = process.argv[2] ?? new URL("./m6-delivery.sample.json", import.meta.url)
const report = JSON.parse(await readFile(path, "utf8"))
const quantile = (numbers, p = 0.5) => numbers.toSorted((a, b) => a - b)[Math.ceil(p * numbers.length) - 1]
const tenth = (value) => Math.round(value * 10) / 10

const groups = Map.groupBy(report.samples, (s) => [s.fixture, s.count, s.arm].join("/"))
const rows = Array.from(groups, ([workload, samples]) => {
  const median = (getter) => quantile(samples.map(getter))
  const row = {
    workload,
    n: samples.length,
    gzip: samples[0].gzipBytes,
    requests: samples[0].resources.length,
    acquireMs: tenth(median((s) => s.acquired - s.start)),
    setupMs: tenth(median((s) => s.prepared - s.acquired)),
    mountMs: tenth(median((s) => s.mounted - s.prepared)),
    readyMs: tenth(median((s) => s.ready)),
    firstHoverMs: tenth(median((s) => s.realHoverDriverMs))
  }
  if (samples.length >= 20)
    row.readyP95 = tenth(
      quantile(
        samples.map((s) => s.ready),
        0.95
      )
    )
  if (samples[0].mountedMemory)
    Object.assign(row, {
      jsPeakMiB: tenth(median((s) => s.observedPeakJsHeap) / 2 ** 20),
      jsMountedMiB: tenth(median((s) => s.mountedMemory.heap) / 2 ** 20),
      jsDisposedMiB: tenth(median((s) => s.afterDisposal.heap) / 2 ** 20),
      disposedNodes: median((s) => s.afterDisposal.nodes),
      pointerP95Ms: tenth(
        quantile(
          samples.flatMap((s) => s.pointerDispatchMs),
          0.95
        )
      )
    })
  if (samples[0].decodeAndValidateMs !== undefined) row.validateMs = tenth(median((s) => s.decodeAndValidateMs))
  return row
})
console.table(rows)
console.table(
  Object.entries(report.compile).map(([fixture, s]) => ({
    fixture,
    n: s.elapsedMs.length,
    publicationMs: tenth(quantile(s.elapsedMs))
  }))
)
if (report.republished)
  console.table(
    Array.from(
      Map.groupBy(report.republished, (s) => s.size),
      ([size, samples]) => ({
        size,
        n: samples.length,
        compileOnRequestReadyMs: tenth(quantile(samples.map((s) => s.ready)))
      })
    )
  )
