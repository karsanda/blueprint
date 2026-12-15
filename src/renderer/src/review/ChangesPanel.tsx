import { ContextMenu } from '@base-ui/react/context-menu'
import { Menu } from '@base-ui/react/menu'
import type { IDockviewPanelProps } from 'dockview-react'
import { Ellipsis } from 'lucide-react'
import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Change, ReviewRange } from '../../../shared/api'
import { useShallow } from 'zustand/react/shallow'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { type Arrangement, arrangementFor, MIN_PART_SIZE, readListSize } from './arrangement'
import { MENU_ITEM, MENU_POPUP } from '../workspace/PaneMenu'
import { Difference } from './Difference'
import { useReview } from './store'

const RANGES: { range: ReviewRange; label: string }[] = [
  { range: 'turn', label: 'This turn' },
  { range: 'session', label: 'This session' },
]
const LETTER = { added: 'A', modified: 'M', deleted: 'D' } as const

const LIST = 'changes-list'
const DIFFERENCE = 'changes-difference'

type PartName = 'list' | 'difference'
interface ScrollPosition {
  top: number
  left: number
  row?: TopRow
}
interface TopRow {
  key: string
  offset: number
}

export function ChangesPanel({ api, params }: IDockviewPanelProps) {
  const state = useReview((s) => s.state)
  const range = useReview((s) => s.range)
  const shownTab = useReview((s) => s.shownTab)
  const shownName = useReview((s) => (s.shownTab === null ? '' : (s.names[s.shownTab] ?? s.shownTab)))
  const visible = useVisible(api)
  const arrangement = useArrangement(api)
  const root = useRef<HTMLDivElement>(null)
  const pages = usePageChanges(api, root)
  // Menus open in the pane's own window: a pop-out has its own page.
  const [body, setBody] = useState<HTMLElement | undefined>()
  // oxlint-disable-next-line react/exhaustive-effect-dependencies -- read again each time the pane moves to another page
  useEffect(() => setBody(root.current?.ownerDocument.body), [pages])
  const [problem, setProblem] = useState<string | null>(null)
  // Outlives the rebuilt divider, so each part can take back its scroll position.
  const scroll = useRef<Record<PartName, ScrollPosition>>({
    list: { top: 0, left: 0 },
    difference: { top: 0, left: 0 },
  })
  const keepScroll = (name: PartName, position: ScrollPosition) => {
    scroll.current[name] = position
  }
  const keptScroll = (name: PartName) => scroll.current[name]
  const size = readListSize(params)[arrangement]
  useEffect(() => {
    window.blueprint.setReviewView({ range, visible, tabId: shownTab })
  }, [range, visible, shownTab])
  useEffect(
    () => () => {
      const last = useReview.getState()
      window.blueprint.setReviewView({ range: last.range, visible: false, tabId: last.shownTab })
    },
    [],
  )

  return (
    <div ref={root} className="bp-changes" data-tab="changes" data-arrangement={arrangement}>
      {/* Rebuilt per arrangement to take its size, and per page so the divider listens to that page. */}
      <ResizablePanelGroup
        key={`${arrangement}-${pages}`}
        orientation={arrangement === 'beside' ? 'horizontal' : 'vertical'}
        onLayoutChanged={(layout, meta) => {
          const value = (meta.requestedLayout ?? layout)[LIST]
          if (!meta.isUserInteraction || value === undefined) return
          api.updateParameters({
            listSize: { ...readListSize(params), [arrangement]: Math.round(value * 10) / 10 },
          })
        }}
      >
        <ResizablePanel id={LIST} defaultSize={String(size)} minSize={String(MIN_PART_SIZE)}>
          <Part name="list" rowKey="data-path" kept={keptScroll} onScrolled={keepScroll}>
            <div className="bp-changes-head">
              <span className="bp-changes-session">{shownName}</span>
              <ToggleGroup
                aria-label="Range"
                value={[range]}
                onValueChange={(value: string[]) => {
                  // Pressing the range that is on leaves it on.
                  const picked = RANGES.find((r) => r.range === value[0])
                  if (picked) useReview.getState().setRange(picked.range)
                }}
              >
                {RANGES.map((r) => (
                  <ToggleGroupItem key={r.range} value={r.range}>
                    {r.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
            {problem && (
              <p className="bp-changes-note" role="alert">
                {problem}
              </p>
            )}
            {state.kind === 'changes' && state.note && (
              <p className="bp-changes-note" role="note">
                {state.note}
              </p>
            )}
            {state.kind !== 'changes' ? (
              <p className="bp-changes-note">{state.message}</p>
            ) : state.changes.length === 0 ? (
              <p className="bp-changes-note">No changes yet.</p>
            ) : (
              <ul className="bp-changes-list">
                {state.changes.map((c) => (
                  <ChangeRow
                    key={c.path}
                    change={c}
                    body={body}
                    onPick={() => useReview.getState().pick(c.path)}
                    onProblem={setProblem}
                  />
                ))}
              </ul>
            )}
          </Part>
        </ResizablePanel>
        <ResizableHandle aria-label="Resize the list" />
        <ResizablePanel id={DIFFERENCE} minSize={String(MIN_PART_SIZE)}>
          <Part name="difference" kept={keptScroll} onScrolled={keepScroll}>
            <Difference />
          </Part>
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  )
}

/** Takes back the top row by `rowKey`, not the offset: rows wrap differently in a narrower part. */
function Part({
  name,
  rowKey,
  kept,
  onScrolled,
  children,
}: {
  name: PartName
  rowKey?: string
  kept: (name: PartName) => ScrollPosition
  onScrolled: (name: PartName, position: ScrollPosition) => void
  children: ReactNode
}) {
  const el = useRef<HTMLDivElement>(null)
  // Layout effect: restore before the rebuilt part is drawn.
  useLayoutEffect(() => {
    const position = kept(name)
    if (!el.current) return
    const atRow = rowKey === undefined ? undefined : scrollToRow(el.current, rowKey, position.row)
    el.current.scrollTop = atRow ?? position.top
    el.current.scrollLeft = position.left
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- only a newly built part takes it back
  }, [])
  return (
    <div
      ref={el}
      className="bp-review-part"
      data-part={name}
      onScroll={(e) => {
        const part = e.currentTarget
        onScrolled(name, {
          top: part.scrollTop,
          left: part.scrollLeft,
          ...(rowKey ? { row: topRow(part, rowKey) } : {}),
        })
      }}
    >
      {children}
    </div>
  )
}

function topRow(part: HTMLElement, rowKey: string): TopRow | undefined {
  const top = part.getBoundingClientRect().top
  for (const row of part.querySelectorAll(`[${rowKey}]`)) {
    const box = row.getBoundingClientRect()
    if (box.bottom > top) return { key: row.getAttribute(rowKey) ?? '', offset: box.top - top }
  }
  return undefined
}

function scrollToRow(part: HTMLElement, rowKey: string, row: TopRow | undefined): number | undefined {
  if (!row) return undefined
  const match = [...part.querySelectorAll(`[${rowKey}]`)].find((r) => r.getAttribute(rowKey) === row.key)
  if (!match) return undefined
  return part.scrollTop + match.getBoundingClientRect().top - part.getBoundingClientRect().top - row.offset
}

/**
 * dockview moves a pane between windows' pages and keeps a hidden tab out of any page until it shows, so the
 * page is checked once the pane shows or moves, and only a connected pane counts.
 */
function usePageChanges(api: IDockviewPanelProps['api'], root: RefObject<HTMLDivElement | null>): number {
  const [pages, setPages] = useState(0)
  useEffect(() => {
    let page = root.current?.ownerDocument
    let timer: ReturnType<typeof setTimeout> | undefined
    // Checked once dockview has finished moving the pane's element.
    const check = () => {
      clearTimeout(timer)
      timer = setTimeout(() => {
        const el = root.current
        if (!el?.isConnected || el.ownerDocument === page) return
        page = el.ownerDocument
        setPages((n) => n + 1)
      }, 0)
    }
    const subs = [
      api.onDidVisibilityChange(check),
      api.onDidLocationChange(check),
      api.onDidGroupChange(check),
      api.onDidDimensionsChange(check),
    ]
    return () => {
      clearTimeout(timer)
      subs.forEach((sub) => sub.dispose())
    }
  }, [api, root])
  return pages
}

function useArrangement(api: IDockviewPanelProps['api']): Arrangement {
  const [arrangement, setArrangement] = useState<Arrangement>(() =>
    arrangementFor(api.width, api.height, 'above'),
  )
  useEffect(() => {
    const sub = api.onDidDimensionsChange(({ width, height }) =>
      setArrangement((current) => arrangementFor(width, height, current)),
    )
    return () => sub.dispose()
  }, [api])
  return arrangement
}

/**
 * What the Developer can do with a Change (#126). A deleted file can only have its path copied. Blueprint
 * never changes the file: putting it back is for Claude Code or Git.
 */
function FileItems({
  change: c,
  onProblem,
}: {
  change: Change
  onProblem: (problem: string | null) => void
}) {
  const gone = c.kind === 'deleted'
  return (
    <>
      <Menu.Item
        className={MENU_ITEM}
        disabled={gone}
        onClick={() => {
          onProblem(null)
          void window.blueprint.openChange(c.path).then((problem) => {
            if (problem) onProblem(`Blueprint could not open ${c.path}: ${problem}`)
          })
        }}
      >
        Open
      </Menu.Item>
      <Menu.Item className={MENU_ITEM} disabled={gone} onClick={() => window.blueprint.showChange(c.path)}>
        Show in folder
      </Menu.Item>
      <Menu.Item className={MENU_ITEM} onClick={() => window.blueprint.writeClipboard(c.path)}>
        Copy path
      </Menu.Item>
    </>
  )
}

function ChangeRow({
  change: c,
  body,
  onPick,
  onProblem,
}: {
  change: Change
  body: HTMLElement | undefined
  onPick: () => void
  onProblem: (problem: string | null) => void
}) {
  const picked = useReview((s) => s.picked === c.path)
  const names = useReview(useShallow((s) => c.by.map((id) => s.names[id] ?? id))).join(', ')
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger
        render={
          <li
            data-path={c.path}
            data-by={c.by.length > 0 ? 'claude' : 'outside'}
            data-picked={picked}
            onClick={onPick}
          />
        }
      >
        <ChangeCells change={c} names={names} />
        <Menu.Root>
          <Menu.Trigger aria-label="File menu" title="File menu" className="bp-change-menu">
            <Ellipsis size={13} strokeWidth={1.75} />
          </Menu.Trigger>
          <Menu.Portal container={body}>
            {/* Above dockview's floating panes (z-index 997), which would otherwise catch the clicks. */}
            <Menu.Positioner align="end" sideOffset={2} className="z-[1000]">
              <Menu.Popup className={MENU_POPUP}>
                <FileItems change={c} onProblem={onProblem} />
              </Menu.Popup>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
      </ContextMenu.Trigger>
      <ContextMenu.Portal container={body}>
        <ContextMenu.Positioner className="z-[1000]">
          <ContextMenu.Popup className={MENU_POPUP}>
            <FileItems change={c} onProblem={onProblem} />
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  )
}

function ChangeCells({ change: c, names }: { change: Change; names: string }) {
  return (
    <>
      <span
        role="img"
        aria-label={c.by.length > 0 ? names : 'Changed outside Claude'}
        className={c.by.length > 0 ? 'bp-mark-claude' : 'bp-mark-outside'}
      >
        {c.by.length > 0 ? '●' : '○'}
      </span>
      {c.by.length > 0 && (
        <span className="bp-change-by" aria-hidden="true">
          {names}
        </span>
      )}
      <span className="bp-change-kind" data-kind={c.kind}>
        {LETTER[c.kind]}
      </span>
      <span className="bp-change-path">{c.path}</span>
      <span className="bp-change-count">{c.binary ? 'binary' : `+${c.added} −${c.removed}`}</span>
    </>
  )
}

function useVisible(api: IDockviewPanelProps['api']): boolean {
  const [visible, setVisible] = useState(() => api.isVisible && document.visibilityState === 'visible')
  useEffect(() => {
    const update = () => setVisible(api.isVisible && document.visibilityState === 'visible')
    update()
    const sub = api.onDidVisibilityChange(update)
    document.addEventListener('visibilitychange', update)
    return () => {
      sub.dispose()
      document.removeEventListener('visibilitychange', update)
    }
  }, [api])
  return visible
}
