import { Menu } from '@base-ui/react/menu'
import type { DockviewApi, DockviewGroupPanel, IDockviewHeaderActionsProps } from 'dockview-react'
import { Ellipsis } from 'lucide-react'
import { useCallback, useSyncExternalStore } from 'react'
import { neighbourInDirection } from './commands'

type Side = 'left' | 'right' | 'top' | 'bottom'

/** dockview forgets where a pane floated from, so Blueprint keeps it for Dock. */
const origins = new Map<string, { panelId: string; side: Side }>()

const LOOK: { direction: 'left' | 'right' | 'up' | 'down'; side: Side }[] = [
  { direction: 'left', side: 'right' },
  { direction: 'right', side: 'left' },
  { direction: 'up', side: 'bottom' },
  { direction: 'down', side: 'top' },
]

export function floatPane(api: DockviewApi, group: DockviewGroupPanel): void {
  for (const { direction, side } of LOOK) {
    const neighbour = neighbourInDirection(api, group, direction)?.activePanel
    if (neighbour) {
      origins.set(group.id, { panelId: neighbour.id, side })
      break
    }
  }
  api.addFloatingGroup(group)
}

export function dockPane(api: DockviewApi, group: DockviewGroupPanel): void {
  const origin = origins.get(group.id)
  origins.delete(group.id)
  const neighbour = origin && api.getPanel(origin.panelId)?.group
  const target =
    neighbour?.api.location.type === 'grid' ? api.groups.find((g) => g.id === neighbour.id) : undefined
  if (target && origin) group.api.moveTo({ group: target, position: origin.side })
  else group.api.moveTo({ position: 'right' })
}

function popOut(api: DockviewApi, group: DockviewGroupPanel): void {
  void api.addPopoutGroup(group, { popoutUrl: 'popout.html' })
}

/** Closing the window docks it: dockview puts it back where it was. */
function dockPopout(group: DockviewGroupPanel): void {
  const location = group.api.location
  if (location.type === 'popout') location.getWindow().close()
}

/** Read on every render, so a header made anew is never stale. */
function useLocation(group: DockviewGroupPanel): string {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const sub = group.api.onDidLocationChange(onChange)
      return () => sub.dispose()
    },
    [group],
  )
  return useSyncExternalStore(subscribe, () => group.api.location.type)
}

export const MENU_POPUP =
  'min-w-28 border border-bp-line bg-bp-sheet py-1 text-[length:var(--bp-size-tab)] text-bp-ink shadow-lg outline-none'
export const MENU_ITEM =
  'flex cursor-default items-center px-3 py-1.5 outline-none select-none data-[highlighted]:bg-bp-line-soft'

export function PaneMenu({ containerApi, group }: IDockviewHeaderActionsProps) {
  const location = useLocation(group)
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label="Pane menu"
        title="Pane menu"
        className="flex h-full items-center px-2 text-bp-muted hover:text-bp-ink"
      >
        <Ellipsis size={13} strokeWidth={1.75} />
      </Menu.Trigger>
      <Menu.Portal container={group.element.ownerDocument.body}>
        {/* Above dockview's floating panes (z-index 997), which would otherwise catch the clicks. */}
        <Menu.Positioner align="end" sideOffset={2} className="z-[1000]">
          <Menu.Popup className={MENU_POPUP}>
            {location === 'grid' && (
              <Menu.Item className={MENU_ITEM} onClick={() => floatPane(containerApi, group)}>
                Float
              </Menu.Item>
            )}
            {location !== 'popout' && (
              <Menu.Item className={MENU_ITEM} onClick={() => popOut(containerApi, group)}>
                Pop out
              </Menu.Item>
            )}
            {location === 'floating' && (
              <Menu.Item className={MENU_ITEM} onClick={() => dockPane(containerApi, group)}>
                Dock
              </Menu.Item>
            )}
            {location === 'popout' && (
              <Menu.Item className={MENU_ITEM} onClick={() => dockPopout(group)}>
                Dock
              </Menu.Item>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}
