import 'dockview-react/dist/styles/dockview.css'
import './dockview.css'
import {
  type DockviewApi,
  DockviewDefaultTab,
  DockviewReact,
  type DockviewTheme,
  type IDockviewPanelHeaderProps,
} from 'dockview-react'
import { Menu } from '@base-ui/react/menu'
import { Input } from '@/components/ui/input'
import { useEffect, useRef, useState } from 'react'
import type { TerminalKind } from '../../../shared/api'
import { ChangesPanel } from '../review/ChangesPanel'
import { useShallow } from 'zustand/react/shallow'
import { useReview } from '../review/store'
import { installReviewFollow } from '../review/install'
import { StatusLight } from '../status/StatusLight'
import { installNotifications } from '../status/notify'
import { installTitle } from '../status/title'
import { installPopoutAppearance } from '../theme/appearance'
import { installConversationSaving } from '../terminal/conversation'
import { findSession } from '../terminal/session'
import { TerminalPanel } from '../terminal/TerminalPanel'
import { addDefaultPanels } from './defaultLayout'
import { installLayoutSaving, restoreLayout } from './persist'
import { CloseDialog, requestClose } from './CloseDialog'
import { installFolderClosing } from './closeFolder'
import { FolderCloseDialog } from './FolderCloseDialog'
import { installKeys } from './commands'
import { installPopoutIsolation } from './isolate'
import { GroupActions } from './GroupActions'
import { MENU_ITEM, MENU_POPUP } from './PaneMenu'
import { tabKind } from '../terminal/tab'

const blueprintTheme: DockviewTheme = { name: 'blueprint', className: 'dockview-theme-blueprint', gap: 6 }
const components = {
  terminal: TerminalPanel,
  changes: ChangesPanel,
}

/** How many terminal tabs of `kind` are open (none for another tab), kept current as tabs come and go. */
function useTabCount(api: DockviewApi, kind: TerminalKind | undefined): number {
  const count = () => (kind ? api.panels.filter((p) => tabKind(p.id) === kind).length : 0)
  const [n, setN] = useState(count)
  useEffect(() => {
    const update = () => setN(count())
    update()
    const subs = [api.onDidAddPanel(update), api.onDidRemovePanel(update)]
    return () => subs.forEach((sub) => sub.dispose())
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- count only reads api and kind
  }, [api, kind])
  return n
}

/**
 * The mark on a tab whose session changed files that another open session changed too. Its menu clears it
 * on both tabs, until the two change a file both changed again. The menu opens in the tab's own window.
 */
function OverlapMark({ tabId, container }: { tabId: string; container: HTMLElement }) {
  const overlap = useReview((s) => s.overlaps.find((o) => o.tabId === tabId))
  const names = useReview(useShallow((s) => (overlap?.others ?? []).map((id) => s.names[id] ?? id))).join(
    ', ',
  )
  if (!overlap) return null
  const changed = `Also changed by ${names}: ${overlap.paths.join(', ')}`
  return (
    <Menu.Root>
      <Menu.Trigger className="bp-overlap">
        <span role="img" aria-label={`Overlap with ${names}`} title={changed}>
          ⚠
        </span>
      </Menu.Trigger>
      <Menu.Portal container={container}>
        {/* Above dockview's floating panes (z-index 997), which would otherwise catch the clicks. */}
        <Menu.Positioner align="start" sideOffset={2} className="z-[1000]">
          <Menu.Popup className={MENU_POPUP}>
            <p className="max-w-72 px-3 py-1.5 text-bp-muted">{changed}</p>
            <Menu.Item className={MENU_ITEM} onClick={() => window.blueprint.clearOverlap(tabId)}>
              Clear warning
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}

/** The name field a double-click opens in place of a terminal tab's title. */
function NameField({
  name,
  label,
  onDone,
}: {
  name: string
  label: string
  onDone: (name: string | null) => void
}) {
  const done = useRef(false)
  const finish = (value: string | null) => {
    if (done.current) return
    done.current = true
    onDone(value)
  }
  return (
    <Input
      // bp-tab-name tells the key listeners that keys typed here stay here.
      className="bp-tab-name h-6 w-[12ch] font-[inherit]"
      aria-label={label}
      defaultValue={name}
      // oxlint-disable-next-line jsx-a11y/no-autofocus -- the field opens on a double-click
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') finish(e.currentTarget.value)
        else if (e.key === 'Escape') finish(null)
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  )
}

/**
 * A Claude or shell tab has a close action (button and middle-click) while another tab of its kind is
 * open; no other tab has one, and the last of each kind stays. Double-clicking a Claude or shell tab's
 * title renames it.
 */
function BlueprintTab(props: IDockviewPanelHeaderProps) {
  const kind = tabKind(props.api.id)
  const isClaude = kind === 'claude'
  const closable = useTabCount(props.containerApi, kind) > 1
  const [editing, setEditing] = useState(false)
  const rename = (value: string | null) => {
    setEditing(false)
    const name = value?.trim()
    if (name) props.api.setTitle(name)
  }
  return (
    <div
      className="bp-tab"
      onMouseDown={(e) => {
        // The press moves the browser's focus onto the tab; a tab that is already active fires no
        // activation event, so put the keyboard back in its terminal once that has happened. A press on the
        // close action, or on the overlap mark, whose menu takes the keyboard, is left alone.
        if (
          editing ||
          (e.target instanceof Element && e.target.closest('.dv-default-tab-action, .bp-overlap'))
        )
          return
        // The tab's own window: in a pop-out, focus and frames are that window's.
        const doc = e.currentTarget.ownerDocument
        ;(doc.defaultView ?? window).requestAnimationFrame(() => {
          if (doc.activeElement?.classList.contains('bp-tab-name')) return
          findSession(props.api.id)?.term?.focus()
        })
      }}
      onDoubleClick={kind ? () => setEditing(true) : undefined}
    >
      <StatusLight tabId={props.api.id} />
      <OverlapMark tabId={props.api.id} container={props.api.group.element.ownerDocument.body} />
      {editing ? (
        <NameField
          name={props.api.title ?? props.api.id}
          label={isClaude ? 'Session name' : 'Shell name'}
          onDone={rename}
        />
      ) : (
        <DockviewDefaultTab
          {...props}
          hideClose={!closable}
          closeActionOverride={() => requestClose(props.containerApi, props.api.id)}
        />
      )}
    </div>
  )
}

export function Workspace() {
  return (
    <>
      <DockviewReact
        className="h-full"
        components={components}
        theme={blueprintTheme}
        rightHeaderActionsComponent={GroupActions}
        defaultTabComponent={BlueprintTab}
        onReady={(e) => {
          // First, so no conversation pushed while the layout loads goes unheard.
          installConversationSaving(e.api)
          // Before the layout loads, so a close request is never dropped: it answers with the tabs open then.
          installFolderClosing(e.api)
          installPopoutIsolation(e.api)
          installPopoutAppearance(e.api)
          void (async () => {
            try {
              const saved = await window.blueprint.getLayout().catch(() => null)
              if (saved) restoreLayout(e.api, saved)
              addDefaultPanels(e.api)
            } catch {
              // A layout that breaks the restore must not leave the window without its installers.
              e.api.clear()
              addDefaultPanels(e.api)
            }
            installLayoutSaving(e.api)
            installTitle(e.api)
            installReviewFollow(e.api)
            installNotifications(e.api)
            installKeys(e.api)
          })()
        }}
      />
      <CloseDialog />
      <FolderCloseDialog />
    </>
  )
}
