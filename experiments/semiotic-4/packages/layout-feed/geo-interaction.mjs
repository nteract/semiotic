/** The provider is opt-in. Load one image per XYZ address across world copies.
 * Retire stale requests on pan and never paint into a detached mount. */
export function tileImages(canvas, template, attribution, refresh) {
  if (!template) return
  const doc = canvas.ownerDocument
  const credit = doc.createElement("small")
  credit.textContent = attribution
  canvas.parentElement.after(credit)
  let cache = new Map()
  const key = tile => tile.key.slice(0, 3).join("/")
  return {
    set(tiles) {
      const active = new Map()
      for (const tile of tiles) {
        const id = key(tile)
        if (active.has(id)) continue
        let img = cache.get(id)
        if (!img) {
          img = doc.createElement("img")
          img.referrerPolicy = "no-referrer"
          const [z, x, y] = tile.key
          img.onload = () => { if (cache.get(id) === img) refresh() }
          img.src = template.replaceAll("{z}", z).replaceAll("{x}", x).replaceAll("{y}", y)
        }
        active.set(id, img)
      }
      for (const [id, img] of cache) if (!active.has(id)) {
        img.onload = null
        img.removeAttribute("src")
      }
      cache = active
    },
    get(tile) {
      const img = cache.get(key(tile))
      return img?.complete && img.naturalWidth ? img : null
    },
    dispose() { this.set([]); credit.remove() }
  }
}
