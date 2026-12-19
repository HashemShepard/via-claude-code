export type ParentOf = ReadonlyMap<number, number>

export const parsePairs = (listing: string): ParentOf => {
  const parents = new Map<number, number>()
  for (const line of listing.split('\n')) {
    const parts = line.trim().split(/\s+/)
    const child = Number(parts[0])
    const parent = Number(parts[1])
    if (!Number.isInteger(child) || !Number.isInteger(parent)) continue
    parents.set(child, parent)
  }
  return parents
}

export const descendantsOf = (parents: ParentOf, pid: number): number[] => {
  const children = new Map<number, number[]>()
  for (const [child, parent] of parents) children.set(parent, [...(children.get(parent) ?? []), child])
  const found: number[] = []
  const seen = new Set([pid])
  const queue = [pid]
  for (const parent of queue) {
    for (const child of children.get(parent) ?? []) {
      if (seen.has(child)) continue
      seen.add(child)
      found.push(child)
      queue.push(child)
    }
  }
  return found
}
