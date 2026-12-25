// The chart feeds' registry of framework charts, the mounts it names, the
// types that describe them and the three adapters' components agree. This
// reads sources only, so it runs before anything is built.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { chartCapabilities } from "../packages/communication/capabilities.mjs"
import { frameworkCharts } from "../packages/layout-feed/framework-charts.mjs"

const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8")
const all = (text: string, pattern: RegExp) => Array.from(text.matchAll(pattern), match => match.slice(1))
const kinds = frameworkCharts.map(([kind]) => kind)

test("every mount the chart feeds export has one row, and every row names an exported mount", () => {
  const barrel = read("packages/layout-feed/charts.mjs")
  const solvers = read("packages/layout-feed/solver-mounts.mjs")
  assert.match(barrel, /^export \* from "\.\/solver-mounts\.mjs"$/m)
  const exported = [
    ...all(barrel, /^export function (mount\w+)\(/gm), ...all(barrel, /^export \{ (mount\w+) \} from /gm),
    ...all(solvers, /^export const (mount\w+) = /gm)
  ].flat().sort()
  assert.deepEqual(frameworkCharts.map(([, mount]) => mount).sort(), exported)
  assert.equal(new Set(kinds).size, kinds.length, "each kind is listed once")
  assert.equal(new Set(frameworkCharts.map(([, , component]) => component)).size, kinds.length, "each component is named once")
  for (const [kind] of frameworkCharts) assert.match(kind, /^[a-z]+(-[a-z]+)*$/, kind + " is a lowercase element name")
  // A solver mount states its chart and its Semiotic 3 name where it is defined.
  // It is marked pure there, so a bundler drops the mounts a page does not import.
  const stated = new Map(all(solvers, /^export const (mount\w+) = \/\* @__PURE__ \*\/ mount(?:OnMap)?\("([^"]+)", "([^"]+)"/gm).map(([mount, kind, component]) => [mount, [kind, component]]))
  assert.equal(stated.size, 27)
  for (const [kind, mount, component] of frameworkCharts) {
    if (stated.has(mount)) assert.deepEqual(stated.get(mount), [kind, component], mount)
  }
})

test("the framework types describe the same kinds and mounts, in the same order", () => {
  const types = read("packages/layout-feed/framework.d.mts")
  const body = types.slice(types.indexOf("interface ChartMounts<"), types.indexOf("export type ChartKind"))
  assert.deepEqual(all(body, /^ {2}"?([a-z-]+)"?: typeof charts\.(mount\w+)(.*)$/gm),
    frameworkCharts.map(([kind, mount]) => [kind, mount, kind === "network" ? "<D, E>" : kind === "plot" ? "<D>" : ""]))
})

test("a chart is named as the communication package names it", () => {
  const named = new Map(chartCapabilities({ includeFrames: true }).map(chart => [chart.profile, chart.component]))
  for (const [kind, , component] of frameworkCharts) {
    const profile = kind === "circle-pack" ? "circlepack" : kind
    assert.ok(named.has(profile), kind + " has a communication profile")
    // The waterfall adapter component kept the name it had before the registry.
    assert.equal(component, kind === "waterfall" ? "Waterfall" : named.get(profile), kind)
  }
})

test("each adapter has one component for each row, attached with that row's mount", () => {
  const drawings = new Set(["network", "plot"])
  const ordinary = frameworkCharts.filter(([kind]) => !drawings.has(kind))
  const authored = frameworkCharts.filter(([kind]) => drawings.has(kind))
  const quoted = (kind: string) => JSON.stringify(kind)
  // React and Vue make a component with a call, which is marked pure so an unused chart is dropped.
  // The call states its kind as a type, so the compiler does not infer it from the declared component.
  assert.deepEqual(all(read("packages/react/src/charts.ts"), /^export const (\w+): FeedComponent<("[^"]+")> = \/\* @__PURE__ \*\/ component<("[^"]+")>\(("[^"]+"), (mount\w+)\)$/gm),
    ordinary.map(([kind, mount, component]) => [component, quoted(kind), quoted(kind), quoted(kind), mount]), "React")
  assert.deepEqual(all(read("packages/vue/src/charts.ts"), /^export const (\w+): FeedComponent<("[^"]+")> = \/\* @__PURE__ \*\/ component<("[^"]+")>\(("[^"]+"), "(\w+)", (mount\w+)\)$/gm),
    ordinary.map(([kind, mount, component]) => [component, quoted(kind), quoted(kind), quoted(kind), "Semiotic" + component, mount]), "Vue")
  const angular = all(read("packages/angular/src/charts.ts"),
    /^@Component\(\{ selector: "semiotic-([a-z-]+)", standalone: true, template: '<div #host data-semiotic-chart="([a-z-]+)"><\/div>' \}\)\nexport class (\w+) extends OrdinaryChart<FeedChartInputs<("[^"]+")>, ChartHandles\[("[^"]+")\]> \{\n(?: {2}override readonly renderer = input<"canvas" \| "svg">\(\)\n)? {2}protected readonly attach: FeedAttachment<("[^"]+")> = feed<("[^"]+")>\((mount\w+)\)\n\}$/gm)
  assert.deepEqual(angular, ordinary.map(([kind, mount, component]) =>
    [kind, kind, component, quoted(kind), quoted(kind), quoted(kind), quoted(kind), mount]), "Angular")
  // Every adapter imports each mount by name from the framework entry, and nothing reads a mount by its kind.
  const entry = read("packages/layout-feed/framework.mjs")
  assert.match(entry, /^export \* from "\.\/charts\.mjs"$/m)
  assert.doesNotMatch(entry, /import \* as/)
  for (const adapter of ["react", "vue", "angular"]) {
    const [[imported]] = all(read("packages/" + adapter + "/src/charts.ts"), /^import \{\n([^}]+)\} from "@semiotic-experiment\/chart-feeds\/framework"$/gm)
    assert.deepEqual(imported.match(/\bmount\w+/g), frameworkCharts.map(([, mount]) => mount), adapter + " imports")
  }

  // The generic components keep row types through their props and handles.
  // The packed consumer compiles actual callbacks in all three templates.
  const pairs = authored.map(([kind, mount, name]) => [name, quoted(kind), quoted(kind), mount, quoted(kind)])
  assert.deepEqual(all(read("packages/react/src/charts.ts"),
    /^export const (\w+) = \/\* @__PURE__ \*\/ component<("[^"]+")>\(("[^"]+"), (mount\w+)\) as [^\n]+\n  props: Props<("[^"]+"),/gm), pairs, "React generics")
  assert.deepEqual(all(read("packages/vue/src/charts.ts"),
    /^export const (\w+) = \/\* @__PURE__ \*\/ component<("[^"]+")>\(("[^"]+"), "Semiotic\1", (mount\w+)\) as [^\n]+\n  .+props: DrawingProps<("[^"]+"),/gm), pairs, "Vue generics")
  assert.deepEqual(all(read("packages/angular/src/charts.ts"),
    /^@Component\(\{ selector: "semiotic-([a-z-]+)", standalone: true, template: '<div #host data-semiotic-chart="\1"><\/div>' \}\)\nexport class (\w+)<.+> extends OrdinaryChart<FeedChartInputs<("\1"), .+>, ChartHandles<.+>\[\3\]> \{\n  override readonly renderer = input<"canvas" \| "svg">\(\)\n  protected readonly attach: FeedAttachment<\3, .+> = feed<\3, .+>\((mount\w+)\)\n\}$/gm),
    authored.map(([kind, mount, name]) => [kind, name, quoted(kind), mount]), "Angular generics")
})
