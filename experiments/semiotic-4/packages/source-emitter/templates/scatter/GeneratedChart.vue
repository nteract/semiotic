<script setup lang="ts">
import { computed, ref } from "vue"
import { Scatterplot } from "@semiotic-experiment/scatter-vue"
import type { ScatterRequest } from "@semiotic-experiment/scatter-host"
import input from "./request.json"
import snapshot from "./fallback.json"
import type { ScatterFallback } from "./fallback"

const props = defineProps<{ request?: ScatterRequest, fallback?: ScatterFallback }>()
const initial = input as ScatterRequest
const image = computed(() => props.fallback ?? (props.request ? undefined : snapshot))
const ready = ref(false)
</script>

<template>
  <figure v-if="!ready && image" data-scatter-fallback>
    <img :src="image.image" :alt="image.title" style="max-width: 100%" />
    <table><caption>{{ image.title }}</caption>
      <thead><tr><th v-for="(column, i) in image.columns" :key="i" scope="col">{{ column }}</th></tr></thead>
      <tbody><tr v-for="(row, i) in image.rows" :key="i"><td v-for="(cell, j) in row" :key="j">{{ cell }}</td></tr></tbody>
    </table>
  </figure>
  <Scatterplot :request="request ?? initial" auto-resize @chart-change="ready = !!$event" />
</template>
