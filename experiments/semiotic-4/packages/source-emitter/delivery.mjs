const imageURI = (svg) => "data:image/svg+xml;base64," + Buffer.from(svg).toString("base64")
const cell = (value) => String(value ?? "Missing")

export function lineBarFallback({ svg, scene }) {
  const { title, xLabel, yLabel } = scene.labels
  const missing = new Map(scene.omissions.map((row) => [row.id, row.fields]))
  return {
    title,
    alt: [title, ...(scene.annotations ?? []).map(note => note.label)].join(". "),
    image: imageURI(svg),
    columns: ["ID", ...(scene.series ? ["Series"] : []), ...(scene.orientation === "horizontal" ? [yLabel, xLabel] : [xLabel, yLabel]), "Status"],
    rows: scene.rows.map((row, i) => {
      const formatted = scene.displayCells?.[i]
      const fields = missing.get(row.id)
      return [
        row.id,
        ...(scene.series ? [row.series] : []),
        formatted?.[0] ?? ("category" in row ? row.category : cell(row.x)),
        formatted?.[1] ?? cell("category" in row ? row.value : row.y),
        fields ? "Omitted (missing " + fields.join(", ") + ")" : "Plotted"
      ]
    })
  }
}

export function pointFallback(rows, svg, labels = { title: "Scatterplot", xLabel: "X", yLabel: "Y" }) {
  return {
    title: labels.title,
    image: imageURI(svg),
    columns: ["Record ID", labels.xLabel, labels.yLabel],
    rows: rows.map((row) => [String(row.id), cell(row.x), cell(row.y)])
  }
}

function escapeHTML(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
}

export function initialHTML(frame, profile, chart, snapshotId) {
  const imports = {}
  if (profile === "snapshot")
    imports["@semiotic-experiment/snapshot/framework"] = "./runtime/framework.js"
  if (profile === "dynamic") {
    imports["@semiotic-experiment/host-core/"] = "./host-core/"
    if (chart === "scatter") imports["@semiotic-experiment/scatter-host/framework"] = "./runtime/framework.js"
    else imports["@semiotic-experiment/static-host"] = "./runtime/index.js"
  }
  const map = Object.keys(imports).length
    ? '<script type="importmap">' + JSON.stringify({ imports }) + "</script>"
    : ""
  const identity = snapshotId ? ' data-snapshot-source="' + escapeHTML(snapshotId) + '"' : ""
  const figure = `<figure><img src="${escapeHTML(frame.image)}" alt="${escapeHTML(frame.alt ?? frame.title)}" style="max-width:100%;height:auto">
<table><caption>${escapeHTML(frame.title)}</caption><thead><tr>${frame.columns.map((c) => '<th scope="col">' + escapeHTML(c) + "</th>").join("")}</tr></thead>
<tbody>${frame.rows.map((row) => "<tr>" + row.map((c) => "<td>" + escapeHTML(c) + "</td>").join("") + "</tr>").join("")}</tbody></table></figure>`
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHTML(frame.title)}</title>${map}</head>
<body><main id="chart"><div data-fallback${identity}>${figure}</div><div data-live></div></main>${profile === "static" ? "" : '<script type="module" src="./client.js"></script>'}</body></html>
`
}

export function describeIntegration(framework, profile, kind, asset, files) {
  const version = "0.0.0-experiment"
  const dependencies = {}
  if (framework === "react") Object.assign(dependencies, { react: "19.3.1", "react-dom": "19.3.1" })
  if (framework === "vue") dependencies.vue = "3.5.46"
  if (framework === "angular") dependencies["@angular/core"] = "22.3.0"
  if (profile === "snapshot") dependencies["@semiotic-experiment/snapshot"] = version
  if (profile === "dynamic") {
    dependencies["@semiotic-experiment/" + (kind === "scatter" ? "scatter-host" : "static-host")] = version
    if (framework === "vanilla") dependencies["@semiotic-experiment/host-core"] = version
    if (framework !== "vanilla") dependencies["@semiotic-experiment/scatter-" + framework] = version
  }
  const entry = {
    react: "GeneratedChart.tsx",
    vue: "GeneratedChart.vue",
    angular: "generated-chart.component.ts",
    vanilla: "chart.js"
  }[framework]
  const build =
    framework === "vanilla"
      ? "Install the declared dependencies, run node build.mjs <new-directory>, then serve that directory over HTTP."
      : "Import the generated component into an application using this framework's production compiler and JSON module support."
  let inputs = []
  let events = []
  if (profile === "snapshot") {
    inputs = ["artifactUrl", "renderer"]
    events = {
      angular: ["chartChange", "chartError"],
      vue: ["change", "error"],
      react: ["onChange", "onError"],
      vanilla: ["onChange", "onError"]
    }[framework]
  } else if (profile === "dynamic") {
    inputs = framework === "vanilla" ? ["request", "animation"] : ["request", "fallback", "animation"]
    inputs.push("renderer")
    events = framework === "vanilla" ? (kind === "scatter" ? ["onChange", "onError"] : ["onChange"])
      : framework === "react" ? ["onChartChange"] : ["chartChange"]
  } else if (framework === "vanilla") {
    inputs = ["view"]
  }
  const assets = asset ? [asset] : []
  return {
    format: "semiotic-integration/1",
    framework,
    profile,
    chart: kind,
    entry,
    files: [...files, "integration.json"],
    dependencies,
    assets,
    startup:
      profile === "static"
        ? "The native image and table are sufficient for the first and final paint."
        : "Render the native fallback first. Activate the isolated client subtree after mount.",
    inputs,
    events,
    build:
      build +
      (asset && framework !== "vanilla"
        ? " Copy " + asset + " to the served page's directory or supply its URL through artifactUrl."
        : "")
  }
}
