<script setup lang="ts">
import { StaticChart } from "@semiotic-experiment/scatter-vue/static"
import type { MountedChart } from "@semiotic-experiment/static-host"
import type { StaticFrame, ChartRequest } from "@semiotic-experiment/static-host"
import type { AnimationSpec } from "@semiotic-experiment/static-host"
import motion from "./animation.json"
import input from "./request.json"
import frame from "./fallback.json"

withDefaults(defineProps<{ renderer?: "canvas" | "svg", animation?: AnimationSpec, request?: ChartRequest, fallback?: StaticFrame }>(), { animation: undefined })
const defaultAnimation = motion as AnimationSpec
const emit = defineEmits<{ chartChange: [chart: MountedChart | null] }>()
const initial = input as ChartRequest
const rendered = frame as unknown as StaticFrame
</script>

<template>
  <StaticChart :renderer="renderer" :animation="animation ?? request?.animation ?? defaultAnimation" @chart-change="emit('chartChange', $event)" :request="request ?? initial" :fallback="fallback ?? (request ? undefined : rendered)" />
</template>
