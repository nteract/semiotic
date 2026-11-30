<script setup lang="ts">
import { ref } from "vue"
import Line from "./line/GeneratedChart.vue"
import Bar from "./bar/GeneratedChart.vue"
import Scatter from "./scatter/GeneratedChart.vue"
import { updated } from "./updated"

const revised = ref(false)
const mounted = ref(true)
</script>

<template>
  <main>
    <h1>Generated Vue charts</h1>
    <button @click="revised = !revised">{{ revised ? "Restore data" : "Update data" }}</button>
    <button @click="mounted = !mounted">{{ mounted ? "Unmount charts" : "Mount charts" }}</button>
    <template v-if="mounted">
      <section id="line"><h2>Line</h2><Line :request="revised ? updated.line : undefined" /></section>
      <section id="bar"><h2>Bar</h2><Bar :request="revised ? updated.bar : undefined" /></section>
      <section id="scatter"><h2>Scatter</h2><Scatter :request="revised ? updated.scatter : undefined" /></section>
    </template>
  </main>
</template>
