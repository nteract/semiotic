/**
 * Price table for the `custom` evaluation provider, read from the JSON file
 * passed as `--prices`: `{ "<model id>": { "input": 1, "output": 4 } }`, in USD
 * per million tokens. `cachedInput` and `cacheWriteInput` fall back to `input`,
 * and `reasoningOutput` to `output`, the same way as the LiteLLM table.
 */
export function priceFileTable(file, models) {
  const table = {}
  for (const model of models) {
    const row = file?.[model]
    const rate = (key, fallback) => {
      const value = row?.[key] ?? fallback
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        throw new Error(
          `--prices has no valid ${key} rate for ${model}; give USD per million tokens`
        )
      }
      return value
    }
    const input = rate("input")
    const output = rate("output")
    table[model] = {
      input,
      cachedInput: rate("cachedInput", input),
      cacheWriteInput: rate("cacheWriteInput", input),
      output,
      reasoningOutput: rate("reasoningOutput", output)
    }
  }
  return table
}
