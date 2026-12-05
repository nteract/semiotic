<script setup lang="ts">
import { ref, shallowRef } from "vue"
import { Histogram, Heatmap, Waterfall } from "@semiotic-experiment/scatter-vue/charts"
import { Line } from "@semiotic-experiment/scatter-vue/line"
import { Scatterplot } from "@semiotic-experiment/scatter-vue/scatterplot"
import { ChartHandlesByKind, coordinates, histogram, heatmap, readings, replaced } from "./readings"

const ready = ref(0)
const charts = new ChartHandlesByKind(value => { ready.value = value })
const visible = ref(true)
const revisions = ref("")
// The template writes each request as a new object on every render. The charts stay mounted.
const rows = shallowRef(readings)
async function push() { revisions.value = await charts.push() }
</script>
<template>
  <main>
    <h1>Chart updates</h1>
    <button @click="visible = !visible">{{ visible ? "Hide charts" : "Show charts" }}</button>
    <button @click="push">Push reading</button>
    <button @click="rows = replaced">Replace readings</button>
    <output>{{ revisions }}</output><p>Mounted {{ ready }}</p>
    <template v-if="visible">
      <Histogram :data="rows" :request="{ ...histogram }" @chart-change="charts.changed('histogram', $event)" />
      <Heatmap :data="rows" :request="{ ...heatmap }" @chart-change="charts.changed('heatmap', $event)" />
      <Line :data="rows" :request="{ ...coordinates }" @chart-change="charts.changed('line', $event)" />
      <Scatterplot :data="rows" :request="{ ...coordinates }" @chart-change="charts.changed('scatterplot', $event)" />
      <Waterfall :data="rows" @chart-change="charts.changed('waterfall', $event)" />
    </template>
  </main>
</template>
