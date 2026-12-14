<script setup lang="ts">
import { computed, ref, shallowRef } from "vue"
import { BumpChart, Histogram, Heatmap, Waterfall } from "@semiotic-experiment/scatter-vue/charts"
import { ConnectedScatterplot, Line } from "@semiotic-experiment/scatter-vue/line"
import { Scatterplot } from "@semiotic-experiment/scatter-vue/scatterplot"
import { ChartHandlesByKind, chosen, connectedPoint, coordinates, histogram, heatmap, ranked, ranks, readings, replaced } from "./readings"

const ready = ref(0)
const charts = new ChartHandlesByKind(value => { ready.value = value })
const visible = ref(true)
const revisions = ref("")
// The template writes each request as a new object on every render. The charts stay mounted.
const renderer = ref<"svg" | "canvas">()
const rows = shallowRef(readings)
const path = computed(() => rows.value.map(connectedPoint))
const chose = ref("none")
async function push() { revisions.value = await charts.push() }
</script>
<template>
  <main>
    <h1>Chart updates</h1>
    <button @click="visible = !visible">{{ visible ? "Hide charts" : "Show charts" }}</button>
    <button @click="push">Push reading</button>
    <button @click="rows = replaced">Replace readings</button>
    <button @click="renderer = renderer === 'svg' ? undefined : 'svg'">Switch renderer</button>
    <output>{{ revisions }}</output><p>Mounted {{ ready }}</p><p data-chosen>{{ chose }}</p>
    <template v-if="visible">
      <Histogram :renderer="renderer" :data="rows" :request="{ ...histogram }" @chart-change="charts.changed('histogram', $event)" />
      <Heatmap :renderer="renderer" :data="rows" :request="{ ...heatmap }" @chart-change="charts.changed('heatmap', $event)" />
      <Line :renderer="renderer" :data="rows" :request="{ ...coordinates }" @chart-change="charts.changed('line', $event)" />
      <ConnectedScatterplot :renderer="renderer" :data="path" @chart-change="charts.connected($event)" />
      <Scatterplot :renderer="renderer" :data="rows" :request="{ ...coordinates }" @chart-change="charts.changed('scatterplot', $event)" />
      <Waterfall :renderer="renderer" :data="rows" @chart-change="charts.changed('waterfall', $event)" />
      <!-- The tooltip is a new function on every render. The chart stays mounted. -->
      <BumpChart :data="ranks" :request="{ ...ranked }" :tooltip="reading => 'Reading: ' + reading.text" @chart-state="chose = chosen($event)" />
    </template>
  </main>
</template>
