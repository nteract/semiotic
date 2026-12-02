import type { AnimationSpec } from "@semiotic-experiment/static-host"
import { toRaw, computed, defineComponent, h, onBeforeUnmount, onMounted, shallowRef, watch, type PropType } from "vue"
import { attachStaticChart, staticFallback, type MountedChart, type StaticChartInputs } from "@semiotic-experiment/static-host"

export const StaticChart = defineComponent({
  name: "SemioticStaticChart",
  props: {
    request: { type: Object as PropType<StaticChartInputs["request"]>, required: true },
    fallback: Object as PropType<StaticChartInputs["fallback"]>,
    source: [String, Object] as PropType<StaticChartInputs["source"]>,
    animation: { type: [Boolean, Object] as PropType<AnimationSpec>, default: undefined },
    animationSource: [String, Object] as PropType<StaticChartInputs["animationSource"]>
  },
  emits: { chartChange: (_chart: MountedChart | null) => true },
  setup(props, { emit }) {
    const live = shallowRef<HTMLDivElement | null>(null)
    const server = shallowRef<HTMLDivElement | null>(null)
    const fallback = computed(() => staticFallback(props.fallback))
    let chart: MountedChart | undefined
    let stopAnimation: (() => void) | undefined
    let stop: (() => void) | undefined
    onMounted(() => {
      stop = watch(() => [props.request, props.source] as const, ([request, source], _, cleanup) => {
        chart = attachStaticChart(live.value!, toRaw(request), { source, animation: toRaw(props.animation), animationSource: props.animationSource, fallbackElement: server.value!, onChartChange: chart => emit("chartChange", chart) })
        cleanup(chart)
      }, { immediate: true, flush: "post" })
      stopAnimation = watch(() => [props.animation, props.animationSource] as const,
        ([spec, source]) => chart?.setAnimation(toRaw(spec), source), { flush: "post" })
    })
    onBeforeUnmount(() => { stopAnimation?.(); stop?.() })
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
