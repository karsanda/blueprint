import type { SerializedDockview } from 'dockview-react'

interface GroupState {
  views: string[]
  activeView?: string
  id: string
}

interface GridNode {
  type: 'leaf' | 'branch'
  data: GroupState | GridNode[]
  size?: number
}

interface WindowGroups {
  data?: GroupState
  grid?: { root: GridNode }
  gridReferenceGroup?: string
}

function mergeGroup(group: GroupState): boolean {
  const hadDifference = group.views.includes('difference')
  const views = group.views.filter((v) => v !== 'changes').map((v) => (v === 'difference' ? 'changes' : v))
  if (group.activeView === 'difference') group.activeView = 'changes'
  else if (group.activeView === 'changes' && !hadDifference) {
    if (views[0] === undefined) delete group.activeView
    else group.activeView = views[0]
  }
  const emptied = group.views.length > 0 && views.length === 0
  group.views = views
  return emptied
}

function mergeTree(node: GridNode, drop: Set<string>, removed: Set<string>): boolean {
  if (!Array.isArray(node.data)) {
    const group = node.data
    if (mergeGroup(group) || drop.has(group.id)) {
      removed.add(group.id)
      return false
    }
    return true
  }
  const children = node.data
  for (let i = 0; i < children.length;) {
    const child = children[i]
    if (mergeTree(child, drop, removed)) {
      i++
      continue
    }
    const heir = children[i + 1] ?? children[i - 1]
    if (heir && child.size !== undefined) heir.size = (heir.size ?? 0) + child.size
    children.splice(i, 1)
  }
  return children.length > 0
}

function mergeWindow(entry: WindowGroups, removed: Set<string>): boolean {
  if (entry.data) {
    if (!mergeGroup(entry.data)) return true
    removed.add(entry.data.id)
    return false
  }
  return entry.grid ? mergeTree(entry.grid.root, new Set(), removed) : true
}

/** Migrates a layout saved before #35, with Changes and Difference apart, to one Changes pane. */
export function mergeReview(saved: SerializedDockview): SerializedDockview {
  if (!saved.panels['difference']) return saved
  const layout = structuredClone(saved)
  const removed = new Set<string>()
  // A dropped pop-out takes its place in the grid with it, when that place holds no tabs.
  const places = new Set<string>()
  const keptPopouts = (layout.popoutGroups ?? []).filter((entry) => {
    const kept = mergeWindow(entry, removed)
    if (!kept && entry.gridReferenceGroup) places.add(entry.gridReferenceGroup)
    return kept
  })
  if (layout.popoutGroups) layout.popoutGroups = keptPopouts
  if (layout.floatingGroups)
    layout.floatingGroups = layout.floatingGroups.filter((entry) => mergeWindow(entry, removed))
  const root: GridNode = layout.grid.root
  const drop = new Set([...places].filter((id) => !findGroup(root, id)?.views.length))
  mergeTree(root, drop, removed)
  if (layout.activeGroup !== undefined && removed.has(layout.activeGroup)) delete layout.activeGroup

  const old = layout.panels['difference']
  if (old) {
    const { params: _params, ...rest } = old
    layout.panels['changes'] = { ...rest, id: 'changes', contentComponent: 'changes', title: 'Changes' }
  }
  delete layout.panels['difference']
  return layout
}

function findGroup(node: GridNode, id: string): GroupState | undefined {
  if (!Array.isArray(node.data)) return node.data.id === id ? node.data : undefined
  for (const child of node.data) {
    const found = findGroup(child, id)
    if (found) return found
  }
  return undefined
}
