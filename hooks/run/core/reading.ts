type Owed<M> = { readonly mark: M; readonly at: number }

export type Reading<M> = {
  readonly cursor: number
  readonly taken: ReadonlySet<number>
  readonly owed: readonly Owed<M>[]
}

export function reading<M>(): Reading<M> {
  return { cursor: 0, taken: new Set(), owed: [] }
}

export function take<M>(reading: Reading<M>, at: number): Reading<M> {
  return { ...reading, taken: new Set(reading.taken).add(at) }
}

export function oweNow<M>(reading: Reading<M>, marks: readonly M[]): Reading<M> {
  return { ...reading, owed: [...marks.map((mark) => ({ mark, at: reading.cursor })), ...reading.owed] }
}

export function oweAt<M>(reading: Reading<M>, mark: M, at: number): Reading<M> {
  return { ...reading, owed: [...reading.owed, { mark, at }] }
}

export function advance<T, M extends T>(reading: Reading<M>, log: readonly T[]): { item?: T; reading: Reading<M> } {
  let cursor = reading.cursor
  while (cursor < log.length && reading.taken.has(cursor)) cursor += 1
  const [due, ...rest] = reading.owed
  if (due !== undefined && due.at <= cursor) return { item: due.mark, reading: { ...reading, cursor, owed: rest } }
  if (cursor >= log.length) return { reading: { ...reading, cursor } }
  return { item: log[cursor], reading: { ...reading, cursor: cursor + 1 } }
}
