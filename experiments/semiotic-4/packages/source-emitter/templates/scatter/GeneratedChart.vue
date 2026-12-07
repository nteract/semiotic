<script setup lang="ts">
import { computed, ref } from "vue"
import { Scatterplot } from "@semiotic-experiment/scatter-vue"
import type { FrameworkScatter } from "@semiotic-experiment/scatter-host/framework"
import type { ScatterInput } from "@semiotic-experiment/scatter-host"
import type { AnimationSpec } from "@semiotic-experiment/scatter-host"
import motion from "./animation.json"
import input from "./request.json"
import snapshot from "./fallback.json"
import type { ScatterFallback } from "./fallback"

const props = withDefaults(defineProps<{ renderer?: "canvas" | "svg", animation?: AnimationSpec, request?: ScatterInput, fallback?: ScatterFallback }>(), { animation: undefined })
const defaultAnimation = motion as AnimationSpec
const emit = defineEmits<{ chartChange: [chart: FrameworkScatter | null] }>()
const initial = input as ScatterInput
const image = computed(() => props.fallback ?? (props.request ? undefined : snapshot))
const ready = ref(false)
function changed(chart: FrameworkScatter | null) {
  ready.value = !!chart
  emit("chartChange", chart)
}
</script>

<template>
  <figure v-if="!ready && image" data-scatter-fallback>
    <img :src="image.image" :alt="image.title" style="max-width: 100%" />
    <table><caption>{{ image.title }}</caption>
      <thead><tr><th v-for="(column, i) in image.columns" :key="i" scope="col">{{ column }}</th></tr></thead>
      <tbody><tr v-for="(row, i) in image.rows" :key="i"><td v-for="(cell, j) in row" :key="j">{{ cell }}</td></tr></tbody>
    </table>
  </figure>
  <Scatterplot :renderer="renderer" :animation="animation ?? request?.animation ?? defaultAnimation" :request="request ?? initial" auto-resize @chart-change="changed" />
</template>
