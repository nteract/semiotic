import { once } from "node:events"
import { createServer } from "node:http"

export async function withInterruptedFeed(first, corrected, exercise) {
  const requested = []
  const server = createServer((req, res) => {
    requested.push(req.url)
    const body = JSON.stringify(requested.length === 1 ? [first] : [first, corrected])
    res.writeHead(200, { "Access-Control-Allow-Origin": "*", "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(body), "Cache-Control": "no-store", Connection: "close" })
    // Break the connection midway through the correction. The next response
    // overlaps the last complete batch, as an at-least-once source can do.
    res.end(requested.length === 2 ? body.slice(0, -15) : body)
  })
  server.listen(0, "127.0.0.1")
  await once(server, "listening")
  try {
    await exercise("http://127.0.0.1:" + server.address().port + "/from/", requested)
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
}
