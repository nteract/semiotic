import { defineComponent, h, onBeforeUnmount, onMounted, shallowRef, watch, type PropType } from "vue"
import { attachScatterplot, type FrameworkScatter, type ScatterplotInputs } from "@semiotic-experiment/scatter-host/framework"

export const Scatterplot = defineComponent({
  name: "SemioticScatterplot",
  props: {
    request: { type: Object as PropType<ScatterplotInputs["request"]>, required: true },
    runtime: Object as PropType<ScatterplotInputs["runtime"]>,
    source: [String, Object] as PropType<ScatterplotInputs["source"]>,
    execution: String as PropType<ScatterplotInputs["execution"]>,
    renderer: String as PropType<ScatterplotInputs["renderer"]>,
    autoResize: Boolean
  },
  emits: {
    chartChange: (_chart: FrameworkScatter | null) => true,
    chartError: (_error: unknown) => true
  },
  setup(props, { emit }) {
    const container = shallowRef<HTMLDivElement | null>(null)
    let stop: (() => void) | undefined
    onMounted(() => {
      stop = watch(() => [props.request, props.runtime, props.source, props.execution, props.renderer, props.autoResize] as const,
        ([request, runtime, source, execution, renderer, autoResize], _, cleanup) => {
          cleanup(attachScatterplot(container.value!, { request, runtime, source, execution, renderer, autoResize },
            chart => emit("chartChange", chart), error => emit("chartError", error)))
        }, { immediate: true, flush: "post" })
    })
    onBeforeUnmount(() => stop?.())
    return () => h("div", { ref: container })
  }
})
