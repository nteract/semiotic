import { defineComponent, h, onBeforeUnmount, onMounted, shallowRef, toRaw, watch, type PropType } from "vue"
import type { ChartAttachment, ChartFields } from "./framework-types.js"

export function ordinaryComponent<I extends ChartFields, H>(kind: string, name: string, attach: ChartAttachment<I, H>) {
  return defineComponent({
    name,
    props: {
      request: Object as PropType<I["request"]>,
      data: Array as PropType<I["data"]>,
      source: [String, Object] as PropType<I["source"]>,
      animation: { type: [Boolean, Object] as PropType<I["animation"]>, default: undefined },
      animationSource: [String, Object] as PropType<I["animationSource"]>,
    },
    emits: {
      chartChange: (_chart: H | null) => true,
      chartError: (_error: unknown) => true,
    },
    setup(props, { emit }) {
      const host = shallowRef<HTMLDivElement | null>(null)
      let stop: (() => void) | undefined
      onMounted(() => {
        stop = watch(() => [props.request, props.data, props.source, props.animation, props.animationSource] as const,
          ([request, data, source, animation, animationSource], _, cleanup) => {
            const inputs = { request: toRaw(request), data: toRaw(data), source: toRaw(source),
              animation: toRaw(animation), animationSource: toRaw(animationSource) } as I
            const detach = attach(host.value!, inputs,
              chart => emit("chartChange", chart), error => emit("chartError", error))
            cleanup(detach)
          }, { immediate: true, flush: "post" })
      })
      onBeforeUnmount(() => stop?.())
      return () => h("div", { ref: host, "data-semiotic-chart": kind })
    },
  })
}
