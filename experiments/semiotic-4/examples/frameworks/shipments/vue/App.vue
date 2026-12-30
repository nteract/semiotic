<script setup lang="ts">
import { computed, ref } from "vue"
import { SankeyDiagram, StackedBarChart } from "@semiotic-experiment/scatter-vue/charts"
import { shipments } from "./shipments.mjs"

const status = ref<"open" | "closed" | "failed">("open")
const corrected = ref(false)
const view = computed(() => shipments(corrected.value))
</script>

<template>
  <main>
    <header>
      <p>Branch deliveries · Books</p>
      <h1>Where did the books go?</h1>
      <p>Which branch received more? Compare the two versions and trace the change back to a supplier.</p>
      <button @click="corrected = !corrected">{{ corrected ? "Undo correction" : "Apply correction" }}</button>
      <output>{{ corrected ? "Corrected" : "Original" }}</output>
      <button @click="status = status === 'open' ? 'closed' : 'open'">
        {{ status === "open" ? "Close views" : status === "closed" ? "Open views" : "Retry views" }}
      </button>
      <p role="alert" v-if="status === 'failed'">Charts unavailable. Retry to load both views.</p>
    </header>
    <template v-if="status === 'open'">
      <section>
        <h2>Routes</h2>
        <p>From suppliers on the left to branches on the right. Hover or use the arrow keys.</p>
        <ul aria-label="Route key">
          <li v-for="node in view.key" :key="node.id" :style="{ borderColor: node.color }">{{ node.id }}</li>
        </ul>
        <SankeyDiagram @chart-error="status = 'failed'" :request="view.flow" />
      </section>
      <section>
        <h2>Books by branch</h2>
        <p>Each stack combines both suppliers. Open Chart data to check the counts.</p>
        <StackedBarChart @chart-error="status = 'failed'" :request="view.bars" />
      </section>
    </template>
  </main>
</template>
