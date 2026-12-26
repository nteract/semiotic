// Files that several packages need at a path of their own. Each has one
// owner. The others are byte-equal copies: real files, so a tarball, a
// checkout on any platform and an editor all see the same thing.
//
//   node tooling/shared-copies.mjs          write the copies from their owners
//   node tooling/shared-copies.mjs --check  fail when a copy differs
//
// The wall check runs the second form, so an edit to a copy, or to an owner
// without rewriting its copies, fails the fast lane.
import { copyFileSync, lstatSync, readFileSync, rmSync } from "node:fs"
import { join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const adapters = ["react", "vue", "angular", "dom-adapters"]
const adapterCopies = file => adapters.map(name => "packages/" + name + "/src/" + file)

/** Owner path to the paths that must equal it, relative to the experiment. */
export const sharedCopies = {
  // The certified attachment export. Each adapter compiles it from its own
  // sources, and the laboratory compares those paths with the pinned owner.
  "packages/layout-feed/attachment.mjs": adapterCopies("attachment.mjs"),
  "packages/layout-feed/attachment.d.mts": adapterCopies("attachment.d.mts"),
  "packages/layout-feed/framework-types.ts": adapterCopies("framework-types.ts"),
  // How an adapter keeps a mounted chart across a re-render.
  "packages/host-core/src/request-key.ts": adapterCopies("request-key.ts"),
  "packages/layout-feed/framework-data.ts": adapterCopies("framework-data.ts"),
  // The communication package ships the vocabulary its contract defines.
  "contracts/frame-vocabulary.json": ["packages/communication/frame-vocabulary.json"],
  "contracts/intent-vocabulary.json": ["packages/communication/intent-vocabulary.json"],
  // Semiotic 3's window-duration grammar. The line host accepts the same strings.
  "../../src/components/realtime/parseWindowDuration.ts": ["packages/static-host/src/line-duration.ts"]
}

/** Every copy that is missing, is a link, or differs from its owner. */
export function staleCopies(experiment) {
  const stale = []
  for (const [owner, copies] of Object.entries(sharedCopies)) {
    const bytes = readFileSync(join(experiment, owner))
    for (const copy of copies) {
      const info = lstatSync(join(experiment, copy), { throwIfNoEntry: false })
      if (!info) stale.push(copy + " is missing")
      else if (!info.isFile()) stale.push(copy + " is not a regular file")
      else if (!readFileSync(join(experiment, copy)).equals(bytes)) stale.push(copy + " differs from " + owner)
    }
  }
  return stale
}

export function writeCopies(experiment) {
  for (const [owner, copies] of Object.entries(sharedCopies)) {
    for (const copy of copies) {
      // Removing first replaces a link with a file instead of writing through it.
      rmSync(join(experiment, copy), { force: true })
      copyFileSync(join(experiment, owner), join(experiment, copy))
    }
  }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const experiment = fileURLToPath(new URL("../", import.meta.url))
  if (process.argv.includes("--check")) {
    const stale = staleCopies(experiment)
    if (stale.length) {
      console.error(stale.join("\n") + "\nRun: node tooling/shared-copies.mjs")
      process.exit(1)
    }
  } else writeCopies(experiment)
  console.log("Shared copies match their owners: " + Object.values(sharedCopies).flat().length + " files.")
}
