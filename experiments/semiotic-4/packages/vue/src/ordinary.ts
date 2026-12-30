import { defineComponent, h, onBeforeUnmount, onMounted, shallowRef, toRaw, watch, type PropType } from "vue"
import { liveOptions, optionShape, replaceData, valueKey } from "./framework-data.js"
import type { ChartAttachment, ChartFields, ChartState } from "./framework-types.js"

export type { ChartState, ObservedMark } from "./framework-types.js"

/**
 * A chart is mounted once per request. A request that says the same thing in
 * a new object keeps the chart, and changed `data` is handed to the mounted
 * chart, so its table, focus and tooltip survive a re-render. So does a
 * `tooltip` or `format` function written inline: the mounted chart calls
 * whichever one the latest render gave.
 */
export function ordinaryComponent<I extends ChartFields, H>(kind: string, name: string, attach: ChartAttachment<I, H>) {
  return defineComponent({
    name,
    props: {
      renderer: String as PropType<I[Extract<"renderer", keyof I>]>,
      request: Object as PropType<I["request"]>,
      data: [Array, Object] as PropType<I["data"]>,
      source: [String, Object] as PropType<I["source"]>,
      viewSource: [String, Object] as PropType<I["viewSource"]>,
      animation: { type: [Boolean, Object] as PropType<I["animation"]>, default: undefined },
      animationSource: [String, Object] as PropType<I["animationSource"]>,
      tooltip: { type: [Boolean, Function] as PropType<I["tooltip"]>, default: undefined },
      nodeLabel: Function as PropType<I["nodeLabel"]>,
      format: Object as PropType<I["format"]>,
      annotations: Function as PropType<I["annotations"]>,
    },
    emits: {
      chartChange: (_chart: H | null) => true,
      chartError: (_error: unknown) => true,
      /** The chart's `state()` after the hovered, focused or selected mark, or the data, changed. */
      chartState: (_state: ChartState) => true,
    },
    setup(props, { emit }) {
      const host = shallowRef<HTMLDivElement | null>(null)
      const mount = shallowRef(0)
      let chart: H | null = null
      // The data the mounted chart holds, and whether its mount failed.
      let held: unknown
      let broken = false
      let stop: (() => void) | undefined
      let stopData: (() => void) | undefined
      const failed = (error: unknown) => emit("chartError", error)
      // Read when the chart asks, so it words a reading with the function now given.
      const words = () => ({ tooltip: props.tooltip, nodeLabel: props.nodeLabel, format: toRaw(props.format) })
      function replace(published: H, data: unknown) {
        held = data
        if (data === undefined || !replaceData(published, data, failed)) mount.value++
      }
      onMounted(() => {
        // Watch the counter's value. Passing a shallow ref directly forces a
        // multi-source watcher to run even when the computed request key is equal.
        stop = watch([() => valueKey(toRaw(props.request)), () => props.source, () => props.viewSource, () => valueKey(toRaw(props.animation)),
          () => props.animationSource, () => props.renderer, () => optionShape(words()), () => props.annotations,
          () => mount.value], (_keys, _previous, cleanup) => {
            const inputs = { request: toRaw(props.request), data: toRaw(props.data), source: toRaw(props.source), renderer: props.renderer,
              viewSource: toRaw(props.viewSource), animation: toRaw(props.animation), animationSource: toRaw(props.animationSource),
              annotations: props.annotations, ...words(), ...liveOptions(words, state => emit("chartState", state)) } as I
            held = inputs.data
            broken = false
            const detach = attach(host.value!, inputs, published => {
              chart = published
              // Data can change while the chart loads.
              const data = toRaw(props.data)
              if (published && data !== held) replace(published, data)
              emit("chartChange", published)
            }, error => {
              broken = true
              failed(error)
            })
            cleanup(() => {
              chart = null
              detach()
            })
          }, { immediate: true, flush: "post" })
        stopData = watch(() => props.data, next => {
          const data = toRaw(next)
          if (data === held) return
          if (chart) replace(chart, data)
          // A chart that could not be mounted is tried again with the new data.
          else if (broken) mount.value++
        }, { flush: "post" })
      })
      onBeforeUnmount(() => {
        stopData?.()
        stop?.()
      })
      return () => h("div", { ref: host, "data-semiotic-chart": kind })
    },
  })
}
