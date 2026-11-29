import type { IDockviewPanelProps } from 'dockview-react'
import { type RefObject, useEffect, useRef, useState } from 'react'
import type { Change, ReviewRange } from '../../../shared/api'
import { useShallow } from 'zustand/react/shallow'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { type Arrangement, arrangementFor, MIN_PART_SIZE, readListSize } from './arrangement'
import { Difference } from './Difference'
import { useReview } from './store'

const RANGES: { range: ReviewRange; label: string }[] = [
  { range: 'turn', label: 'This turn' },
  { range: 'session', label: 'This session' },
]
const LETTER = { added: 'A', modified: 'M', deleted: 'D' } as const

/** The Changes pane: the list of Changes, and the difference of the picked one beside or below it. */
export function ChangesPanel({ api, params }: IDockviewPanelProps) {
  const state = useReview((s) => s.state)
  const range = useReview((s) => s.range)
  const shownTab = useReview((s) => s.shownTab)
  const shownName = useReview((s) => (s.shownTab === null ? '' : (s.names[s.shownTab] ?? s.shownTab)))
  const visible = useVisible(api)
  const arrangement = useArrangement(api)
  const root = useRef<HTMLDivElement>(null)
  const pages = usePageChanges(api, root)
  const size = readListSize(params)[arrangement]
  useEffect(() => {
    window.blueprint.setReviewView({ range, visible, tabId: shownTab })
  }, [range, visible, shownTab])
  // A pane that goes away is no longer visible, whatever it last reported.
  useEffect(
    () => () => {
      const last = useReview.getState()
      window.blueprint.setReviewView({ range: last.range, visible: false, tabId: last.shownTab })
    },
    [],
  )

  return (
    <div ref={root} className="bp-changes" data-tab="changes" data-arrangement={arrangement}>
      {/* Rebuilt for each arrangement, so it takes that arrangement's size, and each time the pane lands in
          another window's page, so the divider listens to that page. */}
      <ResizablePanelGroup
        key={`${arrangement}-${pages}`}
        orientation={arrangement === 'beside' ? 'horizontal' : 'vertical'}
        onLayoutChanged={(layout, meta) => {
          // Only the Developer's drags and keys are saved, once each ends.
          const value = (meta.requestedLayout ?? layout)['list']
          if (!meta.isUserInteraction || value === undefined) return
          api.updateParameters({
            listSize: { ...readListSize(params), [arrangement]: Math.round(value * 10) / 10 },
          })
        }}
      >
        <ResizablePanel id="list" defaultSize={String(size)} minSize={String(MIN_PART_SIZE)}>
          <div className="bp-review-part" data-part="list">
            <div className="bp-changes-head">
              <span className="bp-changes-session">{shownName}</span>
              {RANGES.map((r) => (
                <button
                  key={r.range}
                  type="button"
                  aria-pressed={range === r.range}
                  onClick={() => useReview.getState().setRange(r.range)}
                >
                  {r.label}
                </button>
              ))}
            </div>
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
                  <ChangeRow key={c.path} change={c} onPick={() => useReview.getState().pick(c.path)} />
                ))}
              </ul>
            )}
          </div>
        </ResizablePanel>
        <ResizableHandle />
        <ResizablePanel id="difference" minSize={String(MIN_PART_SIZE)}>
          <Difference />
        </ResizablePanel>
      </ResizablePanelGroup>
    </div>
  )
}

/**
 * Counts the times the pane lands in another window's page. dockview moves a pane between the main window and
 * pop-outs, and keeps a hidden tab out of any page until it shows, so the page is checked once the pane shows
 * or moves, and only a pane that is in its page counts.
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

/** Beside or above, by the width dockview gives the pane; a pane with no size keeps what it has. */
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

function ChangeRow({ change: c, onPick }: { change: Change; onPick: () => void }) {
  const picked = useReview((s) => s.picked === c.path)
  const names = useReview(useShallow((s) => c.by.map((id) => s.names[id] ?? id))).join(', ')
  return (
    <li
      data-path={c.path}
      data-by={c.by.length > 0 ? 'claude' : 'outside'}
      data-picked={picked}
      onClick={onPick}
    >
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
    </li>
  )
}

/** True while the pane is shown and the window is in view. */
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
