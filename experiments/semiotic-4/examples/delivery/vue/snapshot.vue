<script setup lang="ts">
import { ref } from "vue"
import Chart from "./scatter/GeneratedChart.vue"
import original from "./scatter/delivery.json"
import revised from "./revised.json"
const mounted = ref(true), url = ref(original.asset), selected = ref<number | null>(null)
</script>
<template><main><h1>Snapshot scatterplot</h1>
  <button @click="mounted = !mounted">{{ mounted ? "Unmount" : "Mount" }}</button>
  <button @click="url = url === original.asset ? revised.asset : original.asset">Change artifact</button>
  <button @click="url = 'missing.json'">Try missing artifact</button>
  <output aria-label="Selected record">{{ selected ?? "None" }}</output>
  <section id="snapshot"><Chart v-if="mounted" :artifact-url="url" @change="selected = $event.selected" /></section>
</main></template>
