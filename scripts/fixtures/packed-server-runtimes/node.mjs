import * as server from "semiotic/server"
import { fileURLToPath } from "node:url"
import * as nodeServer from "semiotic/server/node"
import verifyRender from "./render.cjs"
import verifyBoundedRenderer from "./bounded.cjs"

verifyRender(server)
await verifyBoundedRenderer(nodeServer)
console.log(fileURLToPath(import.meta.resolve("semiotic/server")))
