import { computed, defineComponent, h, onBeforeUnmount, onMounted, shallowRef, watch, type PropType } from "vue"
import { attachStaticChart, staticFallback, type MountedChart, type StaticChartInputs } from "@semiotic-experiment/static-host"

export const StaticChart = defineComponent({
  name: "SemioticStaticChart",
  props: {
    request: { type: Object as PropType<StaticChartInputs["request"]>, required: true },
    fallback: Object as PropType<StaticChartInputs["fallback"]>,
    source: [String, Object] as PropType<StaticChartInputs["source"]>
  },
  emits: { chartChange: (_chart: MountedChart | null) => true },
  setup(props, { emit }) {
    const live = shallowRef<HTMLDivElement | null>(null)
    const server = shallowRef<HTMLDivElement | null>(null)
    const fallback = computed(() => staticFallback(props.fallback))
    let stop: (() => void) | undefined
    onMounted(() => {
      stop = watch(() => [props.request, props.source] as const, ([request, source], _, cleanup) => {
        cleanup(attachStaticChart(live.value!, request, { source, fallbackElement: server.value!, onChartChange: chart => emit("chartChange", chart) }))
      }, { immediate: true, flush: "post" })
    })
    onBeforeUnmount(() => stop?.())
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
