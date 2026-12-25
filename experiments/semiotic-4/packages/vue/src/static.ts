import type { AnimationSpec } from "@semiotic-experiment/static-host"
import { toRaw, computed, defineComponent, h, onBeforeUnmount, onMounted, shallowRef, watch, type PropType } from "vue"
import { mountChart, staticFallback, type MountedChart, type StaticChartInputs } from "@semiotic-experiment/static-host"
import { liveOptions, optionShape, replacing, valueKey, wasDisposed } from "./framework-data.js"
import type { ChartState } from "./framework-types.js"

export const StaticChart = defineComponent({
  name: "SemioticStaticChart",
  props: {
    request: { type: Object as PropType<StaticChartInputs["request"]>, required: true },
    fallback: Object as PropType<StaticChartInputs["fallback"]>,
    renderer: String as PropType<StaticChartInputs["renderer"]>,
    source: [String, Object] as PropType<StaticChartInputs["source"]>,
    animation: { type: [Boolean, Object] as PropType<AnimationSpec>, default: undefined },
    animationSource: [String, Object] as PropType<StaticChartInputs["animationSource"]>,
    tooltip: { type: [Boolean, Function] as PropType<StaticChartInputs["tooltip"]>, default: undefined }
  },
  emits: {
    chartChange: (_chart: MountedChart | null) => true,
    chartError: (_error: unknown) => true,
    /** The chart's `state()` after the hovered, focused or selected mark, or the data, changed. */
    chartState: (_state: ChartState) => true
  },
  setup(props, { emit }) {
    const live = shallowRef<HTMLDivElement | null>(null)
    const server = shallowRef<HTMLDivElement | null>(null)
    const fallback = computed(() => staticFallback(props.fallback))
    let chart: MountedChart | undefined
    let keys = new Set<string>()
    // The request the mounted chart was last given, and the one a failed mount was given.
    let given: StaticChartInputs["request"] | undefined
    let failedWith: unknown
    // The chart answers an equal request with the promise it gave before, which is reported once.
    let answered: Promise<unknown> | undefined
    const mount = shallowRef(0)
    // Read when the chart asks, so it words a reading with the function now given.
    const words = () => ({ tooltip: props.tooltip })
    let stopAnimation: (() => void) | undefined
    let stopRequest: (() => void) | undefined
    let stop: (() => void) | undefined
    onMounted(() => {
      // Read the counter through a getter so Vue compares each watched value
      // when a replacement request keeps its chart type.
      stop = watch([() => props.source, () => props.renderer, () => props.request.chart, () => optionShape(words()), () => mount.value], ([source], _, cleanup) => {
        const request = toRaw(props.request)
        given = request
        keys = new Set(Object.keys(request))
        failedWith = undefined
        const mounted = mountChart(live.value!, request, { source, renderer: props.renderer, animation: toRaw(props.animation), animationSource: props.animationSource, fallbackElement: server.value!,
          ...words(), ...liveOptions(words, state => emit("chartState", state)),
          onChartChange: chart => emit("chartChange", chart),
          onChartError: error => {
            failedWith = valueKey(request)
            emit("chartError", error)
          } })
        chart = mounted
        // A change of nothing gives the promise the chart answers an equal request with.
        answered = mounted.update({})
        cleanup(() => {
          if (chart === mounted) chart = undefined
          mounted.dispose()
        })
      }, { immediate: true, flush: "post" })
      // A changed request is shown in the mounted chart. One that says the same thing changes nothing.
      stopRequest = watch(() => props.request, next => {
        const request = toRaw(next)
        const mounted = chart
        const before = given
        if (!mounted || before === request) return
        given = request
        if (failedWith !== undefined) {
          // A chart that could not be mounted is tried again once its request says something else.
          if (valueKey(request) !== failedWith) mount.value++
          return
        }
        const answer = mounted.update(replacing(keys, request))
        if (answer === answered) return
        answered = answer
        answer.catch(error => {
          if (chart === mounted && !wasDisposed(error)) emit("chartError", error)
        })
      }, { flush: "post" })
      stopAnimation = watch(() => [props.animation, props.animationSource] as const,
        ([spec, source]) => chart?.setAnimation(toRaw(spec), source), { flush: "post" })
    })
    onBeforeUnmount(() => { stopAnimation?.(); stopRequest?.(); stop?.() })
    return () => {
      const data = fallback.value
      return h("div", { "data-static-chart": "" }, [
        h("div", { ref: server, "data-static-fallback": "" }, data ? [
          h("img", { src: data.image, width: data.width, height: data.height, alt: data.title, style: { maxWidth: "100%", height: "auto" } }),
          h("table", [
            h("caption", data.caption),
            h("thead", h("tr", data.columns.map(column => h("th", { scope: "col" }, column)))),
            h("tbody", data.rows.map(row => h("tr", { key: row.id }, row.cells.map(cell => h("td", cell)))))
          ])
        ] : []),
        h("div", { ref: live, "data-static-live": "" })
      ])
    }
  }
})
