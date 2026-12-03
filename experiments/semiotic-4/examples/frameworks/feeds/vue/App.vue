<script setup lang="ts">
import { ref } from "vue"
import { Histogram, Heatmap, Waterfall } from "@semiotic-experiment/scatter-vue/charts"
import { Line } from "@semiotic-experiment/scatter-vue/line"
import { Scatterplot } from "@semiotic-experiment/scatter-vue/scatterplot"
import { ChartHandlesByKind, coordinates, histogram, heatmap, readings } from "./readings"

const ready = ref(0)
const charts = new ChartHandlesByKind(value => { ready.value = value })
const visible = ref(true)
const revisions = ref("")
async function push() { revisions.value = await charts.push() }
</script>
<template>
  <main>
    <h1>Chart updates</h1>
    <button @click="visible = !visible">{{ visible ? "Hide charts" : "Show charts" }}</button>
    <button @click="push">Push reading</button>
    <output>{{ revisions }}</output><p>Mounted {{ ready }}</p>
    <template v-if="visible">
      <Histogram :data="readings" :request="histogram" @chart-change="charts.changed('histogram', $event)" />
      <Heatmap :data="readings" :request="heatmap" @chart-change="charts.changed('heatmap', $event)" />
      <Line :data="readings" :request="coordinates" @chart-change="charts.changed('line', $event)" />
      <Scatterplot :data="readings" :request="coordinates" @chart-change="charts.changed('scatterplot', $event)" />
      <Waterfall :data="readings" @chart-change="charts.changed('waterfall', $event)" />
    </template>
  </main>
</template>
