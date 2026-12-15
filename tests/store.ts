export class Versioned extends Map<string, unknown> {
  #stamps = new Map<string, number>()
  #stamp = 0

  override set(key: string, value: unknown): this {
    this.#stamp += 1
    this.#stamps.set(key, this.#stamp)
    return super.set(key, value)
  }

  override delete(key: string): boolean {
    this.#stamps.delete(key)
    return super.delete(key)
  }

  version(key: string): number {
    return this.#stamps.get(key) ?? 0
  }

  read(key: string, isVersioned?: boolean): unknown {
    return isVersioned ? { value: this.get(key), version: this.version(key) } : this.get(key)
  }

  write(key: string, value: unknown, ifVersion?: number): { isSet: boolean; version: number } | undefined {
    if (ifVersion === undefined) {
      this.set(key, value)
      return undefined
    }
    const isSet = this.version(key) === ifVersion
    if (isSet) this.set(key, value)
    return { isSet, version: this.version(key) }
  }

  remove(key: string, ifVersion?: number): { isDeleted: boolean; version: number } | undefined {
    if (ifVersion === undefined) {
      this.delete(key)
      return undefined
    }
    const isDeleted = this.version(key) === ifVersion
    if (isDeleted) this.delete(key)
    return { isDeleted, version: this.version(key) }
  }
}
