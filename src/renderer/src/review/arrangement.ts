export type Arrangement = 'beside' | 'above'

export const BESIDE_MIN_WIDTH = 800

export const MIN_PART_SIZE = 15

export interface ListSize {
  beside: number
  above: number
}

export const DEFAULT_LIST_SIZE: ListSize = { beside: 30, above: 35 }

/** dockview hides a pane behind a zoomed one by giving it no size; such a pane keeps `current`. */
export function arrangementFor(width: number, height: number, current: Arrangement): Arrangement {
  if (width <= 0 || height <= 0) return current
  return width >= BESIDE_MIN_WIDTH ? 'beside' : 'above'
}

function usable(value: unknown): value is number {
  return typeof value === 'number' && value >= MIN_PART_SIZE && value <= 100 - MIN_PART_SIZE
}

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
