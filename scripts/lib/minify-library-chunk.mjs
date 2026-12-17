import { gzipSync } from "node:zlib"
import { minify } from "terser"
import { cleanPureAnnotations } from "./clean-pure-annotations.mjs"
import { mergeLibraryImports } from "./merge-library-imports.mjs"

// Keep the normal two-pass output for large bundles. For shared chunks,
// a cheaper single pass can gzip better, especially across many small
// module boundaries. Compare only equivalent, annotation-cleaned builds.
export async function minifyLibraryChunk(code, { format, filename, options }) {
  const variants = [options.compress]
  if (format === "esm" && code.length < 300_000) {
    variants.push({ ...options.compress, hoist_funs: true, reduce_funcs: false, passes: 1 })
    variants.push({ ...options.compress, hoist_funs: true })
    if (code.length < 50_000) variants.push({ ...options.compress, passes: 1 })
  }
  let best
  let bytes = Infinity
  for (const compress of variants) {
    const result = await minify(
      { [filename]: code },
      {
        ...(format === "esm" ? { module: true } : { toplevel: true }),
        ...options,
        compress
      }
    )
    if (!result.code) throw new Error(`Empty minified chunk: ${filename}`)
    const candidate = cleanPureAnnotations(result.code, { functionBodyAnnotations: false })
    const size = variants.length === 1 ? 0 : gzipSync(candidate, { level: 9 }).length
    if (size < bytes) {
      best = { code: candidate, map: result.map }
      bytes = size
    }
  }
  return best
}

export function minifyLibraryPlugin({ format, options, mergeImports = false }) {
  return {
    name: "minify-library-chunk",
    async renderChunk(code, info) {
      if (!/\.(?:cjs|js|mjs)$/.test(info.path)) return
      if (mergeImports && format === "esm")
        code = await mergeLibraryImports(code, info.path)
      return minifyLibraryChunk(code, {
        format,
        filename: info.path,
        options
      })
    }
  }
}
