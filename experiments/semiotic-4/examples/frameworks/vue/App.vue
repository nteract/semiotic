<script setup lang="ts">
import { ref, shallowRef } from "vue"
import { Scatterplot } from "@semiotic-experiment/scatter-vue"
import type { FrameworkScatter } from "@semiotic-experiment/scatter-host/framework"
import { appendTrip, tripChart, trips } from "./demo"

const renderer = ref<"svg" | "canvas">("canvas")
const execution = ref<"main" | "worker">("main")
const mounted = ref(true)
// The template writes the request as a new object on every render. The chart stays mounted.
const data = shallowRef(trips)
const chart = shallowRef<FrameworkScatter | null>(null)
</script>

<template>
  <main>
    <h1>Vue scatterplot</h1>
    <form @submit.prevent>
      <label>Renderer<select v-model="renderer"><option value="canvas">Canvas</option><option value="svg">SVG</option></select></label>
      <label>Execution<select v-model="execution"><option value="main">Main thread</option><option value="worker">Worker</option></select></label>
      <button type="button" :disabled="!chart" @click="chart && appendTrip(chart)">Add trip</button>
      <button type="button" :disabled="!chart" @click="data = [...trips]">Restore trips</button>
      <button type="button" @click="mounted = !mounted">{{ mounted ? "Unmount chart" : "Mount chart" }}</button>
    </form>
    <section id="chart"><Scatterplot v-if="mounted" :request="{ ...tripChart }" :data="data" :renderer="renderer" :execution="execution"
      auto-resize @chart-change="chart = $event" /></section>
  </main>
</template>
