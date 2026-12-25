// Local review only. Serve one public tree, including its module and WASM files.
import { once } from "node:events"
import { readFile, realpath } from "node:fs/promises"
import { createServer } from "node:http"
import { extname, resolve, sep } from "node:path"
import { pathToFileURL } from "node:url"

const mime = { ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css",
  ".wasm": "application/wasm", ".html": "text/html; charset=utf-8", ".json": "application/json",
  ".svg": "image/svg+xml", ".png": "image/png", ".webp": "image/webp", ".woff2": "font/woff2" }

export async function preview(directory, { port = 4173, lan = false, reader = false } = {}) {
  const root = await realpath(directory)
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, "http://localhost").pathname)
      const route = reader && path === "/features/linked-charts"
      const file = await realpath(resolve(root, route ? "index.html" :
        "." + (path.endsWith("/") ? path + "index.html" : path)))
      if (!file.startsWith(root + sep)) throw Error()
      const body = await readFile(file)
      res.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream",
        "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" }).end(body)
    } catch {
      res.writeHead(404).end()
    }
  })
  server.listen(port, lan ? "0.0.0.0" : "127.0.0.1")
  await once(server, "listening")
  console.log("http://127.0.0.1:" + server.address().port + (reader ? "/features/linked-charts?reading=regional" : "/"))
  if (lan) console.log("Listening on all IPv4 interfaces. Use this computer’s LAN address on the test device.")
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const folder = process.argv[2]
  if (!["dist", "plain"].includes(folder)) throw Error("Choose dist or plain")
  await preview(folder)
}
