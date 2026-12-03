#!/usr/bin/env node
import { readFileSync, writeFileSync, statSync } from "node:fs"

const [input, output] = process.argv.slice(2)
if (!input || !output) throw new Error("Usage: node bin/embed-snapshot.mjs chart.json chart.html")
if (statSync(input).size > 16 * 1024 * 1024) throw new RangeError("Snapshot exceeds 16 MiB")
const bytes = readFileSync(input)
const player = readFileSync(new URL("../snapshot/player.js", import.meta.url), "utf8").replace(/<\/script/gi, "<\\/script")
writeFileSync(output, `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Semiotic chart</title></head><body><main id="chart" aria-label="Chart"></main><script type="application/octet-stream" id="artifact">${bytes.toString("base64")}</script><script>${player}</script></body></html>\n`)
