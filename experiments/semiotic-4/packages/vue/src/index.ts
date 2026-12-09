import type { AnimationSpec } from "@semiotic-experiment/scatter-host"
import { defineComponent, h, onBeforeUnmount, onMounted, shallowRef, toRaw, watch, type PropType } from "vue"
import { attachScatterplot, type FrameworkScatter, type ScatterplotAttachment, type ScatterplotInputs } from "@semiotic-experiment/scatter-host/framework"
import { liveOptions, optionShape, valueKey } from "./framework-data.js"
import type { ChartState } from "./framework-types.js"

export const Scatterplot = defineComponent({
  name: "SemioticScatterplot",
  props: {
    data: Array as PropType<ScatterplotInputs["data"]>,
    request: { type: Object as PropType<ScatterplotInputs["request"]>, required: true },
    runtime: Object as PropType<ScatterplotInputs["runtime"]>,
    source: [String, Object] as PropType<ScatterplotInputs["source"]>,
    execution: String as PropType<ScatterplotInputs["execution"]>,
    renderer: String as PropType<ScatterplotInputs["renderer"]>,
    autoResize: Boolean,
    annotations: Function as PropType<ScatterplotInputs["annotations"]>,
    tooltip: { type: [Boolean, Function] as PropType<ScatterplotInputs["tooltip"]>, default: undefined },
    animation: { type: [Boolean, Object] as PropType<AnimationSpec>, default: undefined },
    animationSource: [String, Object] as PropType<ScatterplotInputs["animationSource"]>
  },
  emits: {
    chartChange: (_chart: FrameworkScatter | null) => true,
    chartError: (_error: unknown) => true,
    /** The chart's `state()` after the hovered, focused or selected point, or the data, changed. */
    chartState: (_state: ChartState) => true
  },
  setup(props, { emit }) {
    const container = shallowRef<HTMLDivElement | null>(null)
    let attachment: ScatterplotAttachment | undefined
    // Read when the chart asks, so it words a reading with the function now given.
    const words = () => ({ tooltip: props.tooltip })
    let stopAnimation: (() => void) | undefined
    let stopData: (() => void) | undefined
    let stop: (() => void) | undefined
    onMounted(() => {
      // Each source is compared on its own, so a request that says the same thing in a new object keeps the chart.
      stop = watch([() => valueKey(toRaw(props.request)), () => props.runtime, () => props.source, () => props.execution, () => props.renderer, () => props.autoResize, () => props.annotations, () => optionShape(words())] as const,
        ([, runtime, source, execution, renderer, autoResize, annotations], _, cleanup) => {
          attachment = attachScatterplot(container.value!, { request: toRaw(props.request), data: toRaw(props.data), runtime, source, execution, renderer, autoResize, annotations, animation: toRaw(props.animation), animationSource: props.animationSource,
            ...words(), ...liveOptions(words, state => emit("chartState", state)) },
            chart => emit("chartChange", chart), error => emit("chartError", error))
          cleanup(attachment)
        }, { immediate: true, flush: "post" })
      stopAnimation = watch(() => [props.animation, props.animationSource] as const,
        ([spec, source]) => attachment?.setAnimation(toRaw(spec), source), { flush: "post" })
      stopData = watch(() => props.data, data => attachment?.setData(toRaw(data)), { flush: "post" })
    })
    onBeforeUnmount(() => {
      stopAnimation?.()
      stopData?.()
      stop?.()
    })
    return () => h("div", { ref: container })
  }
})
