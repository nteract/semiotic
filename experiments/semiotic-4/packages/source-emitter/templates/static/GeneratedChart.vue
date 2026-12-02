<script setup lang="ts">
import { StaticChart } from "@semiotic-experiment/scatter-vue/static"
import type { MountedChart } from "@semiotic-experiment/static-host"
import type { StaticFrame, ChartRequest } from "@semiotic-experiment/static-host"
import input from "./request.json"
import frame from "./fallback.json"

defineProps<{ request?: ChartRequest, fallback?: StaticFrame }>()
const emit = defineEmits<{ chartChange: [chart: MountedChart | null] }>()
const initial = input as ChartRequest
const rendered = frame as unknown as StaticFrame
</script>

<template>
  <StaticChart @chart-change="emit('chartChange', $event)" :request="request ?? initial" :fallback="fallback ?? (request ? undefined : rendered)" />
</template>
