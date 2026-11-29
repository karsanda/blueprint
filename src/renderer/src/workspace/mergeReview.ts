import type { SerializedDockview } from 'dockview-react'

/** A group as dockview saves it: its tabs' panel ids, the active one, and its own id. */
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

/** A floating or popped-out window's groups: one group, or a grid of them. */
interface WindowGroups {
  data?: GroupState
  grid?: { root: GridNode }
  gridReferenceGroup?: string
}

/**
 * Takes Changes out of a group's tabs and puts Changes where Difference was. Gives true when the group
 * held tabs and now holds none.
 */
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

/**
 * Merges every group under `node`, and removes each group that `mergeGroup` emptied or `drop` names. A removed
 * node's size goes to the next sibling, else the previous one; a branch left with no children goes too. Gives
 * false when `node` itself is to be removed.
 */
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

/** Merges a floating or popped-out window's groups. Gives false when none is left. */
function mergeWindow(entry: WindowGroups, removed: Set<string>): boolean {
  if (entry.data) {
    if (!mergeGroup(entry.data)) return true
    removed.add(entry.data.id)
    return false
  }
  return entry.grid ? mergeTree(entry.grid.root, new Set(), removed) : true
}

/**
 * Turns a layout saved with Changes and Difference apart (before #35) into one with a single Changes pane in
 * Difference's place. The old Changes tab goes, and so does its pane when it held nothing else. A layout
 * without Difference comes back unchanged. `saved` itself is never changed.
 */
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
