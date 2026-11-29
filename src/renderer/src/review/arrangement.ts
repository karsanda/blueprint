/** Where the list sits in the Changes pane: beside the difference, or above it. */
export type Arrangement = 'beside' | 'above'

/** From this pane width, in pixels, the list sits beside the difference. */
export const BESIDE_MIN_WIDTH = 800

/** Neither the list nor the difference gets less of the pane than this, in percent. */
export const MIN_PART_SIZE = 15

/** The list's share of the pane in percent, one for each arrangement. */
export interface ListSize {
  beside: number
  above: number
}

export const DEFAULT_LIST_SIZE: ListSize = { beside: 30, above: 35 }

/**
 * The arrangement for a pane `width` by `height` px. A pane with no size keeps `current`: dockview hides a pane
 * behind a zoomed one by giving it no size along its parent's axis, which is its height in a column.
 */
export function arrangementFor(width: number, height: number, current: Arrangement): Arrangement {
  if (width <= 0 || height <= 0) return current
  return width >= BESIDE_MIN_WIDTH ? 'beside' : 'above'
}

function usable(value: unknown): value is number {
  return typeof value === 'number' && value >= MIN_PART_SIZE && value <= 100 - MIN_PART_SIZE
}

/** The list sizes in a panel's params. Each value that is not a number from 15 to 85 gives its default. */
export function readListSize(params: unknown): ListSize {
  const saved =
    typeof params === 'object' && params !== null ? (params as { listSize?: unknown }).listSize : undefined
  const sizes =
    typeof saved === 'object' && saved !== null ? (saved as Partial<Record<keyof ListSize, unknown>>) : {}
  return {
    beside: usable(sizes.beside) ? sizes.beside : DEFAULT_LIST_SIZE.beside,
    above: usable(sizes.above) ? sizes.above : DEFAULT_LIST_SIZE.above,
  }
}
