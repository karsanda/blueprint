import { Orientation, type SerializedDockview } from 'dockview-react'
import { describe, expect, it } from 'vitest'
import { mergeReview } from './mergeReview'

type Node = SerializedDockview['grid']['root']

function leaf(id: string, views: string[], size: number, activeView = views[0]): Node {
  return { type: 'leaf', data: { views, ...(activeView === undefined ? {} : { activeView }), id }, size }
}

function branch(size: number, children: Node[]): Node {
  return { type: 'branch', data: children, size }
}

function reviewPanel(id: string) {
  return { id, contentComponent: id, title: id === 'changes' ? 'Changes' : 'Difference' }
}

function terminal(id: string) {
  return {
    id,
    contentComponent: 'terminal',
    title: id,
    params: { kind: id.split('-')[0] },
    renderer: 'always',
  }
}

function layout(root: Node, ids: string[], extra: Partial<SerializedDockview> = {}): SerializedDockview {
  return {
    grid: { root, width: 1280, height: 800, orientation: Orientation.HORIZONTAL },
    panels: Object.fromEntries(
      ids.map((id) => [id, id === 'changes' || id === 'difference' ? reviewPanel(id) : terminal(id)]),
    ),
    activeGroup: '2',
    ...extra,
  }
}

/** The default layout before #35: Changes on the left, Claude and Difference over the shell. */
function oldDefault(): SerializedDockview {
  return layout(
    branch(800, [
      leaf('1', ['changes'], 250),
      branch(1030, [
        branch(500, [leaf('2', ['claude-1'], 515), leaf('3', ['difference'], 515)]),
        leaf('4', ['shell-1'], 300),
      ]),
    ]),
    ['claude-1', 'shell-1', 'changes', 'difference'],
  )
}

describe('mergeReview', () => {
  it('leaves a layout without Difference as it is', () => {
    const saved = layout(
      branch(800, [leaf('2', ['claude-1', 'shell-1'], 800), leaf('3', ['changes'], 480)]),
      ['claude-1', 'shell-1', 'changes'],
    )
    expect(mergeReview(saved)).toEqual(saved)
  })

  it('puts Changes in the place of Difference and closes the old Changes pane', () => {
    const merged = mergeReview(oldDefault())
    expect(merged.grid.root).toEqual(
      branch(800, [
        branch(1280, [
          branch(500, [leaf('2', ['claude-1'], 515), leaf('3', ['changes'], 515)]),
          leaf('4', ['shell-1'], 300),
        ]),
      ]),
    )
    expect(merged.panels['changes']).toEqual({ id: 'changes', contentComponent: 'changes', title: 'Changes' })
    expect(merged.panels['difference']).toBeUndefined()
    expect(merged.activeGroup).toBe('2')
  })

  it('keeps the other tabs of the old Changes pane', () => {
    const saved = layout(
      branch(800, [
        leaf('1', ['changes', 'shell-2'], 250, 'changes'),
        leaf('3', ['claude-1', 'difference'], 1030),
      ]),
      ['claude-1', 'shell-2', 'changes', 'difference'],
    )
    expect(mergeReview(saved).grid.root).toEqual(
      branch(800, [
        leaf('1', ['shell-2'], 250, 'shell-2'),
        leaf('3', ['claude-1', 'changes'], 1030, 'claude-1'),
      ]),
    )
  })

  it('keeps the place and the active tab of Difference', () => {
    const shown = layout(
      branch(800, [leaf('1', ['changes'], 250), leaf('3', ['claude-2', 'difference'], 515, 'difference')]),
      ['claude-2', 'changes', 'difference'],
    )
    expect(mergeReview(shown).grid.root).toEqual(
      branch(800, [leaf('3', ['claude-2', 'changes'], 765, 'changes')]),
    )
    const hidden = layout(
      branch(800, [leaf('1', ['changes'], 250), leaf('3', ['claude-2', 'difference'], 515, 'claude-2')]),
      ['claude-2', 'changes', 'difference'],
    )
    expect(mergeReview(hidden).grid.root).toEqual(
      branch(800, [leaf('3', ['claude-2', 'changes'], 765, 'claude-2')]),
    )
  })

  it('a floating Difference gives a floating Changes', () => {
    const position = { left: 40, top: 40, width: 400, height: 300 }
    const saved = layout(branch(800, [leaf('1', ['changes'], 250), leaf('2', ['claude-1'], 1030)]), [
      'claude-1',
      'changes',
      'difference',
    ])
    saved.floatingGroups = [{ data: { views: ['difference'], activeView: 'difference', id: '5' }, position }]
    const merged = mergeReview(saved)
    expect(merged.floatingGroups).toEqual([
      { data: { views: ['changes'], activeView: 'changes', id: '5' }, position },
    ])
    expect(merged.grid.root).toEqual(branch(800, [leaf('2', ['claude-1'], 1280)]))
  })

  it('a popped-out old Changes pane goes, with its place in the grid', () => {
    const saved = layout(
      branch(800, [leaf('7', [], 250), leaf('2', ['claude-1'], 515), leaf('3', ['difference'], 515)]),
      ['claude-1', 'changes', 'difference'],
    )
    saved.popoutGroups = [{ data: { views: ['changes'], id: '6' }, gridReferenceGroup: '7', position: null }]
    const merged = mergeReview(saved)
    expect(merged.popoutGroups).toEqual([])
    expect(merged.grid.root).toEqual(branch(800, [leaf('2', ['claude-1'], 765), leaf('3', ['changes'], 515)]))
  })

  it('a popped-out Difference gives a popped-out Changes, keeping its place in the grid', () => {
    const saved = layout(
      branch(800, [leaf('1', ['changes'], 250), leaf('2', ['claude-1'], 515), leaf('7', [], 515)]),
      ['claude-1', 'changes', 'difference'],
    )
    saved.popoutGroups = [
      {
        data: { views: ['difference'], activeView: 'difference', id: '6' },
        gridReferenceGroup: '7',
        position: null,
      },
    ]
    const merged = mergeReview(saved)
    expect(merged.popoutGroups).toEqual([
      {
        data: { views: ['changes'], activeView: 'changes', id: '6' },
        gridReferenceGroup: '7',
        position: null,
      },
    ])
    expect(merged.grid.root).toEqual(branch(800, [leaf('2', ['claude-1'], 765), leaf('7', [], 515)]))
  })

  it('merges the groups of a floating window that holds several', () => {
    const position = { left: 40, top: 40, width: 400, height: 300 }
    const saved = layout(branch(800, [leaf('2', ['claude-1'], 640), leaf('3', ['difference'], 640)]), [
      'claude-1',
      'shell-2',
      'changes',
      'difference',
    ])
    saved.floatingGroups = [
      {
        grid: {
          root: branch(300, [leaf('5', ['changes'], 200), leaf('8', ['shell-2'], 200)]),
          width: 400,
          height: 300,
          orientation: Orientation.HORIZONTAL,
        },
        position,
      },
    ]
    const merged = mergeReview(saved)
    expect(merged.floatingGroups?.[0]?.grid?.root).toEqual(branch(300, [leaf('8', ['shell-2'], 400)]))
    expect(merged.grid.root).toEqual(branch(800, [leaf('2', ['claude-1'], 640), leaf('3', ['changes'], 640)]))
  })

  it('merges the groups of a pop-out window that holds several', () => {
    const saved = layout(branch(800, [leaf('1', ['changes'], 250), leaf('2', ['claude-1'], 1030)]), [
      'claude-1',
      'claude-2',
      'changes',
      'difference',
    ])
    saved.popoutGroups = [
      {
        grid: {
          root: branch(300, [leaf('6', ['difference'], 300), leaf('9', ['claude-2'], 300)]),
          width: 600,
          height: 300,
          orientation: Orientation.HORIZONTAL,
        },
        position: null,
      },
    ]
    const merged = mergeReview(saved)
    expect(merged.popoutGroups?.[0]?.grid?.root).toEqual(
      branch(300, [leaf('6', ['changes'], 300), leaf('9', ['claude-2'], 300)]),
    )
    expect(merged.grid.root).toEqual(branch(800, [leaf('2', ['claude-1'], 1280)]))
  })

  it('drops a floating window left with no groups', () => {
    const position = { left: 40, top: 40, width: 400, height: 300 }
    const saved = layout(branch(800, [leaf('2', ['claude-1'], 640), leaf('3', ['difference'], 640)]), [
      'claude-1',
      'changes',
      'difference',
    ])
    saved.floatingGroups = [
      {
        grid: {
          root: branch(300, [leaf('5', ['changes'], 400)]),
          width: 400,
          height: 300,
          orientation: Orientation.HORIZONTAL,
        },
        position,
      },
    ]
    expect(mergeReview(saved).floatingGroups).toEqual([])
  })

  it('a layout with Difference and no Changes gets Changes in its place', () => {
    const saved = layout(branch(800, [leaf('2', ['claude-1'], 640), leaf('3', ['difference'], 640)]), [
      'claude-1',
      'difference',
    ])
    const merged = mergeReview(saved)
    expect(merged.grid.root).toEqual(branch(800, [leaf('2', ['claude-1'], 640), leaf('3', ['changes'], 640)]))
    expect(merged.panels['changes']).toEqual({ id: 'changes', contentComponent: 'changes', title: 'Changes' })
    expect(merged.panels['difference']).toBeUndefined()
  })

  it('drops an activeGroup that named the old Changes pane', () => {
    const saved = { ...oldDefault(), activeGroup: '1' }
    expect(mergeReview(saved).activeGroup).toBeUndefined()
  })

  it('does not change the layout it is given', () => {
    const saved = oldDefault()
    const before = structuredClone(saved)
    mergeReview(saved)
    expect(saved).toEqual(before)
  })
})
