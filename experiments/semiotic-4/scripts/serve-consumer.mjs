import { once } from "node:events"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { extname, resolve, sep } from "node:path"

export async function serve(directory, onRead) {
  const mime = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript",
    ".wasm": "application/wasm", ".css": "text/css", ".json": "application/json" }
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, "http://localhost").pathname
    const file = resolve(directory, "." + (path.endsWith("/") ? path + "index.html" : path))
    try {
      if (!file.startsWith(directory + sep)) throw Error()
      const bytes = await readFile(file)
      onRead?.(path)
      res.writeHead(200, { "Content-Type": mime[extname(file)] ?? "application/octet-stream" }).end(bytes)
    } catch { res.writeHead(404).end() }
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  return { url: "http://127.0.0.1:" + server.address().port + "/", close: async () => {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  } }
}
