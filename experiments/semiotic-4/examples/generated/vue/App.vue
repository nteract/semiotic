<script setup lang="ts">
import { ref } from "vue"
import Line from "./line/GeneratedChart.vue"
import Bar from "./bar/GeneratedChart.vue"
import Scatter from "./scatter/GeneratedChart.vue"
import { updated, tripFeed } from "./updated"

const feed = tripFeed()
const revised = ref(false)
const mounted = ref(true)
</script>

<template>
  <main>
    <h1>Generated Vue charts</h1>
    <button @click="feed.push" :disabled="!mounted">Push sample</button>
    <button @click="revised = !revised">{{ revised ? "Restore data" : "Update data" }}</button>
    <button @click="mounted = !mounted">{{ mounted ? "Unmount charts" : "Mount charts" }}</button>
    <template v-if="mounted">
      <section id="line"><h2>Line</h2><Line @chart-change="feed.line" :request="revised ? updated.line : undefined" /></section>
      <section id="bar"><h2>Bar</h2><Bar @chart-change="feed.bar" :request="revised ? updated.bar : undefined" /></section>
      <section id="scatter"><h2>Scatter</h2><Scatter @chart-change="feed.scatter" :request="revised ? updated.scatter : undefined" /></section>
    </template>
  </main>
</template>
