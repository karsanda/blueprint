import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import type { WindowBounds } from '../../shared/api'

export interface SavedLayout {
  version: 1
  folder: string
  dockview?: unknown
  window?: WindowBounds
}

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export function folderKey(folder: string): string {
  return createHash('sha256').update(folder).digest('hex').slice(0, 16)
}

export function layoutFile(userData: string, folder: string): string {
  return join(userData, 'layouts', `${folderKey(folder)}.json`)
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

export function validWindow(value: unknown): WindowBounds | undefined {
  if (!isRecord(value)) return undefined
  const { x, y, width, height, maximized } = value
  if (!finite(x) || !finite(y) || !finite(width) || !finite(height)) return undefined
  return { x, y, width, height, maximized: maximized === true }
}

export function readRecord(file: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

export function newerVersion(record: Record<string, unknown> | null): boolean {
  return record !== null && typeof record.version === 'number' && record.version > 1
}

export function readLayout(file: string): SavedLayout | null {
  return layoutFrom(readRecord(file))
}

function layoutFrom(record: Record<string, unknown> | null): SavedLayout | null {
  if (record?.version !== 1) return null
  const layout: SavedLayout = { version: 1, folder: typeof record.folder === 'string' ? record.folder : '' }
  if (record.dockview !== undefined) layout.dockview = record.dockview
  const window = validWindow(record.window)
  if (window) layout.window = window
  return layout
}

export function writeLayout(
  file: string,
  folder: string,
  patch: { dockview?: unknown; window?: WindowBounds },
): void {
  // Read once: another Blueprint may write the file between two reads.
  const saved = readRecord(file)
  // A file from a newer Blueprint stays as it is: this version would drop what it doesn't know.
  if (newerVersion(saved)) return
  const layout: SavedLayout = { ...(layoutFrom(saved) ?? { version: 1, folder }), folder }
  if (patch.dockview !== undefined) layout.dockview = patch.dockview
  if (patch.window !== undefined) layout.window = patch.window
  mkdirSync(dirname(file), { recursive: true })
  // The process id keeps two Blueprints from sharing a temp file.
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(layout))
  renameSync(temp, file)
}

const MIN_VISIBLE = 100

function overlaps(bounds: Rect, area: Rect): boolean {
  const width = Math.min(bounds.x + bounds.width, area.x + area.width) - Math.max(bounds.x, area.x)
  const height = Math.min(bounds.y + bounds.height, area.y + area.height) - Math.max(bounds.y, area.y)
  return width >= MIN_VISIBLE && height >= MIN_VISIBLE
}

function fitInto(bounds: Rect, area: Rect): Rect {
  const width = Math.min(bounds.width, area.width)
  const height = Math.min(bounds.height, area.height)
  const x = Math.min(Math.max(bounds.x, area.x), area.x + area.width - width)
  const y = Math.min(Math.max(bounds.y, area.y), area.y + area.height - height)
  return { x, y, width, height }
}

export function initialWindow(
  saved: WindowBounds | undefined,
  workAreas: Rect[],
): { bounds?: Partial<Rect>; maximized: boolean } {
  if (!saved) return { maximized: false }
  const { x, y, width, height, maximized } = saved
  const bounds = { x, y, width, height }
  // Under XWayland Electron may report one 0 × 0 display at start (#83): nothing to check the place against, so
  // keep the size and let the window manager place the window.
  if (!workAreas.some((a) => a.width > 0 && a.height > 0)) return { bounds: { width, height }, maximized }
  const area = workAreas.find((a) => overlaps(bounds, a))
  return area ? { bounds: fitInto(bounds, area), maximized } : { maximized }
}
