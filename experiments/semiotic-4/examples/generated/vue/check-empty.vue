<script setup lang="ts">
import GeneratedChart from "./empty/GeneratedChart.vue"
import { populatedScatter } from "./updated"
import populated from "./scatter/fallback.json"
</script>

<template>
  <GeneratedChart :request="populatedScatter" :fallback="populated" />
</template>
