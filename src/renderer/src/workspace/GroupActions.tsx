import { Menu } from '@base-ui/react/menu'
import type { IDockviewHeaderActionsProps } from 'dockview-react'
import { Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { TerminalKind } from '../../../shared/api'
import { tabKind } from '../terminal/tab'
import { openTab } from './sessions'
import { MENU_ITEM, MENU_POPUP, PaneMenu } from './PaneMenu'
import { ZoomAction } from './ZoomAction'

function useHolds({ group, containerApi }: IDockviewHeaderActionsProps, kind: TerminalKind): boolean {
  const holds = () => group.panels.some((p) => tabKind(p.id) === kind)
  const [held, setHeld] = useState(holds)
  useEffect(() => {
    const update = () => setHeld(holds())
    update()
    const subs = [
      containerApi.onDidAddPanel(update),
      containerApi.onDidRemovePanel(update),
      containerApi.onDidMovePanel(update),
    ]
    return () => subs.forEach((s) => s.dispose())
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- holds only reads group and kind
  }, [group, containerApi, kind])
  return held
}

const ACTION = 'flex h-full items-center px-2 text-bp-muted hover:text-bp-ink'
const LABELS: Record<TerminalKind, string> = { claude: 'New Claude session', shell: 'New shell' }
const plus = <Plus size={13} strokeWidth={1.75} />

/** One plus adds a tab of the kind the pane holds; a pane that holds both asks which (#122). */
function AddTab({ containerApi, group, kinds }: IDockviewHeaderActionsProps & { kinds: TerminalKind[] }) {
  const [only] = kinds
  if (kinds.length === 1 && only) {
    return (
      <button
        type="button"
        aria-label={LABELS[only]}
        title={LABELS[only]}
        className={ACTION}
        onClick={() => openTab(containerApi, group, only)}
      >
        {plus}
      </button>
    )
  }
  return (
    <Menu.Root>
      <Menu.Trigger aria-label="New tab" title="New tab" className={ACTION}>
        {plus}
      </Menu.Trigger>
      <Menu.Portal container={group.element.ownerDocument.body}>
        {/* Above dockview's floating panes (z-index 997), which would otherwise catch the clicks. */}
        <Menu.Positioner align="end" sideOffset={2} className="z-[1000]">
          <Menu.Popup className={MENU_POPUP}>
            {kinds.map((kind) => (
              <Menu.Item key={kind} className={MENU_ITEM} onClick={() => openTab(containerApi, group, kind)}>
                {LABELS[kind]}
              </Menu.Item>
            ))}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}

export function GroupActions(props: IDockviewHeaderActionsProps) {
  const holdsShell = useHolds(props, 'shell')
  const holdsClaude = useHolds(props, 'claude')
  const kinds: TerminalKind[] = [
    ...(holdsClaude ? ['claude' as const] : []),
    ...(holdsShell ? ['shell' as const] : []),
  ]
  return (
    <div className="flex h-full items-center">
      {kinds.length > 0 && <AddTab {...props} kinds={kinds} />}
      <PaneMenu {...props} />
      <ZoomAction {...props} />
    </div>
  )
}
