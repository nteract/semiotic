// Cover the public boundary a reader uses. The host and a framework that
// wraps it can have different ratings. The docs process never launches a test.
import assert from "node:assert/strict"
import { consumerCases, readingIds } from "../../experiments/semiotic-4/scripts/native-chart-requests.mjs"
import { gallery, liveKinds, nativeName } from "../../experiments/semiotic-4/scripts/gallery-requests.mjs"

const base = "experiments/semiotic-4/"
const gallerySource = "scripts/consumer-gallery.mjs"
const domAdapters = ["Svelte", "Web Components"]
const online = ["JavaScript", "React", "Vue", "Angular", ...domAdapters]
const consumers = {
  JavaScript: gallerySource, React: gallerySource, Vue: gallerySource, Angular: gallerySource,
  Svelte: "scripts/lib/check-v4-runtime.mjs", "Web Components": "scripts/lib/check-v4-runtime.mjs",
  Rust: "tooling/check-native-consumers.mts", Python: "bindings/python/check-distribution.sh",
  Node: "tooling/check-native-delivery.mts", MCP: "tooling/check-native-views.mts"
}
const mounts = new Map(gallery.map(c => [c.mount, c.kind]))
const samples = new Set(consumerCases.filter(c => c.component === c.name).map(c => c.component))
const paths = new Set(consumerCases.filter(c => c.status).map(c => c.component))
assert.deepEqual(samples, new Set(Object.keys(readingIds)))
assert.equal(mounts.size, gallery.length)

const measures = [
  ["read", "Chart and readings", "Does a consumer test obtain a drawing and nonempty semantic table through this interface?"],
  ["match", "Native agreement", "Does the complete first table page match the native executable, including row order, cells, geometry and relationships?"],
  ["keys", "Keyboard selection", "Does the test use the keyboard to inspect and select a reading, then dismiss the tooltip?"],
  ["push", "Live data", "Does a test push a reading and replace the dataset while retaining the mounted table?"],
  ["cue", "Frozen direction", "Does the direction test cover both drawn and suppressed arrows, including style rules that change clearance?"],
  ["image", "Standalone SVG", "Does a test obtain a standalone SVG from this interface and compare it with the reference image?"]
].map(([id, label, question]) => ({ id, label, question }))

function rate(name, measure, c) {
  const browser = online.includes(name)
  const snapshot = samples.has(c.component)
  const hasView = browser ? c.mounted : snapshot
  if ((measure === "keys" || measure === "push") && !browser) return "na"
  if (measure === "cue" && !paths.has(c.component)) return "na"
  if (!hasView) return "gap"
  if (measure === "read") return browser && !mounts.has(c.mount) ? "unknown" : "met"
  // The mounted process chart lists transfers and their times. Native output lists lane anchors.
  if (measure === "match" && browser && (c.id === "process" || c.id === "force")) return "gap"
  // The DOM adapter gallery inspects every mounted sample. The dashboard also
  // exercises streaming, but it does not run the packed retained-table suite.
  if (domAdapters.includes(name)) return "unknown"
  if (measure === "match") return snapshot ? "met" : "gap"
  if (measure === "keys") return "met"
  if (measure === "push") return liveKinds.includes(mounts.get(c.mount)) ? "met" : "unknown"
  if (measure === "cue") return "met"
  if (measure === "image") {
    if (!browser) return "met"
    if (name === "JavaScript" && c.staticHost) return {
      state: "met", evidence: base + (c.id === "connected-scatterplot"
        ? "scripts/check-chart-answers.mjs" : "scripts/check-static-host.mjs")
    }
    return "unknown"
  }
  throw Error("Missing consumer rule for " + measure)
}

function source(name, measure) {
  if (name === "JavaScript" && ["match", "cue"].includes(measure)) return "scripts/check-chart-answers.mjs"
  return consumers[name]
}

export const consumerGroup = {
  id: "consumers", label: "By runtime", guide: "/v4/reference/native-delivery",
  measures, runtimes: Object.keys(consumers),
  checks: measures.flatMap(measure => Object.keys(consumers).map(runtime => ({
    id: "consumer-" + measure.id + "-" + runtime.toLowerCase().replaceAll(" ", "-"),
    runtime, measure: measure.id, label: runtime,
    question: runtime + " · " + measure.question,
    evidence: domAdapters.includes(runtime) ? consumers[runtime] : base + source(runtime, measure.id), method: "consumer",
    assess: c => rate(runtime, measure.id, c)
  })))
}

export function checkConsumerInventory(charts) {
  assert.deepEqual(new Set(charts.filter(c => c.mount).map(c => c.mount)), new Set(mounts.keys()), "Unreported gallery mount")
  for (const { mount, component } of gallery) {
    const entry = charts.find(c => c.mount === mount && c.component === nativeName(component))
    assert(entry, "Missing gallery binding for " + mount)
    if (samples.has(entry.component)) assert.equal(nativeName(component), entry.component, "Wrong native reference for " + mount)
  }
  for (const name of samples) assert(charts.some(c => c.component === name), "Unreported native source " + name)
}
