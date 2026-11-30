<script setup lang="ts">
import { StaticChart } from "@semiotic-experiment/scatter-vue/static"
import type { StaticFrame, StaticRequest } from "@semiotic-experiment/static-host"
import input from "./request.json"
import frame from "./fallback.json"

defineProps<{ request?: StaticRequest, fallback?: StaticFrame }>()
const initial = input as StaticRequest
const rendered = frame as unknown as StaticFrame
</script>

<template>
  <StaticChart :request="request ?? initial" :fallback="fallback ?? (request ? undefined : rendered)" />
</template>
