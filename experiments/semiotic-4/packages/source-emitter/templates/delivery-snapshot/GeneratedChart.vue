<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from "vue"
import type { SnapshotState } from "@semiotic-experiment/snapshot"
import { connectSnapshot } from "@semiotic-experiment/snapshot/framework"
import NativeFallback from "./NativeFallback.vue"
import delivery from "./delivery.json"

const props = defineProps<{ artifactUrl?: string }>()
const emit = defineEmits<{ change: [state: SnapshotState], error: [error: unknown] }>()
const live = ref<HTMLElement>(), fallback = ref<HTMLElement>()
let chart: ReturnType<typeof connectSnapshot> | undefined
onMounted(() => {
  chart = connectSnapshot(live.value!, fallback.value!, {
    onChange: state => emit("change", state), onError: error => emit("error", error)
  })
  void chart.update(props.artifactUrl ?? delivery.asset)
})
watch(() => props.artifactUrl, url => { void chart?.update(url ?? delivery.asset) })
onBeforeUnmount(() => chart?.dispose())
</script>
<template>
  <div>
    <div ref="fallback" :data-snapshot-source="delivery.snapshotId"><NativeFallback /></div><div ref="live"></div>
  </div>
</template>
