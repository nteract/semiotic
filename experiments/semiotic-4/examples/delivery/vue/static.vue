<script setup lang="ts">
import Line from "./line/GeneratedChart.vue"
import Bar from "./bar/GeneratedChart.vue"
import Scatter from "./scatter/GeneratedChart.vue"
</script>
<template>
  <main><h1>Static charts</h1>
    <section id="line"><Line /></section><section id="bar"><Bar /></section><section id="scatter"><Scatter /></section>
  </main>
</template>
