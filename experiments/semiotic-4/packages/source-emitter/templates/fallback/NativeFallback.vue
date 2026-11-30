<script setup lang="ts">
import frame from "./fallback.json"
const rows: string[][] = frame.rows
</script>
<template>
  <figure>
    <img :src="frame.image" :alt="frame.title" style="max-width:100%;height:auto">
    <table><caption>{{ frame.title }}</caption>
      <thead><tr><th v-for="(column, i) in frame.columns" :key="i" scope="col">{{ column }}</th></tr></thead>
      <tbody><tr v-for="(row, i) in rows" :key="i"><td v-for="(cell, j) in row" :key="j">{{ cell }}</td></tr></tbody>
    </table>
  </figure>
</template>
