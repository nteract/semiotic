/** Which ids a relayout added to and removed from a set. */
export function diffIds(
  previous: Set<string>,
  current: Set<string>
): { added: Set<string>; removed: Set<string> } {
  const added = new Set<string>()
  const removed = new Set<string>()
  for (const id of current) {
    if (!previous.has(id)) added.add(id)
  }
  for (const id of previous) {
    if (!current.has(id)) removed.add(id)
  }
  return { added, removed }
}
