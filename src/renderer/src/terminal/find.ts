/** The find bar over a terminal (#123). `asked` counts the find key's presses, so a press while open still takes the keyboard. */
export interface FindState {
  open: boolean
  asked: number
  query: string
  /** The found match, counted from 0 at the oldest; -1 when none is. */
  index: number
  count: number
}

export function findCount(find: FindState): string {
  if (!find.query) return ''
  if (find.count === 0) return 'No matches'
  // Past the highlight limit the addon counts no further and numbers no match.
  if (find.index < 0) return `${find.count}+ matches`
  return `${find.index + 1} of ${find.count}`
}
