/** WheelEvent.deltaMode values. */
const LINE = 1
const PAGE = 2

/**
 * How many rows a wheel step asks for: as far as a page in the window would move. xterm moves 50 pixels a
 * step whatever the step's size, so a touchpad or a Linux wheel, which asks for 120, moved it less than half
 * as far as anything else (#118).
 */
export function wheelRows(deltaY: number, deltaMode: number, rowHeight: number, pageRows: number): number {
  if (deltaMode === LINE) return deltaY
  if (deltaMode === PAGE) return deltaY * pageRows
  return rowHeight > 0 ? deltaY / rowHeight : 0
}

/**
 * Adds wheel steps up into whole rows. A touchpad asks for a few pixels at a time, so the rest carries to
 * the next step; it is dropped when the direction turns, so a turn moves at once.
 */
export class WheelRows {
  private rest = 0

  take(rows: number): number {
    if (rows === 0) return 0
    if (Math.sign(rows) !== Math.sign(this.rest)) this.rest = 0
    this.rest += rows
    const whole = Math.trunc(this.rest)
    if (whole === 0) return 0
    this.rest -= whole
    return whole
  }
}
