import { fileURLToPath } from "node:url"
import docs from "../../../../vite.docs.config.mjs"

// Run the published React pages with the original recipes, props and controls.
// Only the frame import of the V3 custom network component changes. Built-in
// charts and the ordinary documentation build keep their normal runtime.
export default env => {
  const config = docs(env)
  const here = name => fileURLToPath(new URL(name, import.meta.url))
  // Lazy SVG downloads should never force a dependency reload mid-session.
  config.optimizeDeps = { ...config.optimizeDeps, include: ["react-dom/server", "react-dom/server.browser"] }
  config.cacheDir = here("../../target/network-recipe-cache")
  config.build.outDir = here("../../target/recipe-site")
  config.plugins.unshift({
    name: "custom-network-migration",
    enforce: "pre",
    resolveId(source, importer) {
      if (source === "../../stream/StreamNetworkFrame" && importer?.endsWith("/charts/custom/NetworkCustomChart.tsx"))
        return here("./RecipeFrame.jsx")
    }
  })
  return config
}
