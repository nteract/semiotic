import { defineConfig } from "@playwright/test"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../../../../", import.meta.url))
export default defineConfig({
  testDir: root,
  testMatch: ["**/examples/network-recipes/*.spec.mts", "**/integration-tests/docs-examples-{atlas-acceptance,atlas-integration,atlas-readers,plane-day,last-scarcity-theme,compositional-entry,network-zoom,compositional,transit-diagram,sentence-structure,isometric-infrastructure,dependency-xray,cutaway,parataxis-machine,novel-network-lab,network-resolution}.spec.ts"],
  timeout: 60_000,
  workers: 2,
  use: { baseURL: "http://127.0.0.1:3000", viewport: { width: 1280, height: 900 } },
  outputDir: fileURLToPath(new URL("../../target/network-recipes", import.meta.url)),
  webServer: {
    command: "node_modules/.bin/vite --config experiments/semiotic-4/examples/network-recipes/vite.config.mjs --host 127.0.0.1 --port 3000 --strictPort --logLevel silent",
    cwd: root,
    url: "http://127.0.0.1:3000",
    reuseExistingServer: false,
  },
})
