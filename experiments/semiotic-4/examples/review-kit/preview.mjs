import { preview } from "./author/serve.mjs"

const [name, flag, ...extra] = process.argv.slice(2)
const folders = { reader: "reader/", profile: "profile/", vue: "advanced/vue/", angular: "advanced/angular/" }
if (!Object.hasOwn(folders, name) || (flag && flag !== "--lan") || extra.length)
  throw Error("Usage: node preview.mjs reader|profile|vue|angular [--lan]")
await preview(new URL(folders[name], import.meta.url), { lan: flag === "--lan", reader: name === "reader" })
if (name === "profile") console.log("Open /profile.html for the memory exercise.")
