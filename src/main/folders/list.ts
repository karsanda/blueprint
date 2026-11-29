/** The open Folders in the order they were added, and which one shows. */
export class FolderList<T extends { id: string }> {
  private readonly items: T[] = []
  private shownId: string | undefined

  get entries(): readonly T[] {
    return this.items
  }

  get shown(): T | undefined {
    return this.shownId === undefined ? undefined : this.find(this.shownId)
  }

  find(id: string): T | undefined {
    return this.items.find((e) => e.id === id)
  }

  /** Appends `entry` and shows it. */
  add(entry: T): void {
    this.items.push(entry)
    this.shownId = entry.id
  }

  /** Shows the entry with `id`; false, and nothing changes, for an id it does not hold. */
  show(id: string): boolean {
    if (!this.find(id)) return false
    this.shownId = id
    return true
  }

  /** Removes the entry with `id`. Removing the shown one shows the next, else the previous, else none. */
  remove(id: string): T | undefined {
    const at = this.items.findIndex((e) => e.id === id)
    if (at < 0) return undefined
    const [removed] = this.items.splice(at, 1)
    if (this.shownId === id) this.shownId = (this.items[at] ?? this.items[at - 1])?.id
    return removed
  }
}
