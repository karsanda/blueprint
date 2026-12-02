import type { DockviewApi } from 'dockview-react'
import { create } from 'zustand'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { type BusyReason, findLifecycle } from '../terminal/lifecycle'
import { tabKind } from '../terminal/tab'
import { closeTab } from './sessions'

interface Request {
  api: DockviewApi
  tabId: string
  name: string
  reason: BusyReason
  container: HTMLElement
}

const useRequest = create<{ request: Request | null }>(() => ({ request: null }))

function ask(api: DockviewApi, tabId: string, reason: BusyReason): void {
  const panel = api.getPanel(tabId)
  const name = panel?.title ?? tabId
  const container = panel?.group.element.ownerDocument.body ?? document.body
  useRequest.setState({ request: { api, tabId, name, reason, container } })
}

export function requestClose(api: DockviewApi, tabId: string): void {
  if (!tabKind(tabId)) return
  void (findLifecycle(tabId)?.busy() ?? Promise.resolve(null)).then((reason) => {
    if (reason) ask(api, tabId, reason)
    else closeTab(api, tabId)
  })
}

function description(reason: BusyReason): string {
  if (reason.kind === 'program') return `It is still running ${reason.program}.`
  return reason.kind === 'waiting' ? 'It is waiting for your answer.' : 'It is still working.'
}

const dismiss = () => useRequest.setState({ request: null })

export function CloseDialog() {
  const request = useRequest((s) => s.request)
  return (
    <Dialog open={request !== null} onOpenChange={(open) => !open && dismiss()}>
      <DialogContent container={request?.container}>
        <DialogHeader>
          <DialogTitle>{request ? `Close ${request.name}?` : ''}</DialogTitle>
          <DialogDescription>{request ? description(request.reason) : ''}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={dismiss}>
            Keep it
          </Button>
          <Button
            size="sm"
            onClick={() => {
              if (request) closeTab(request.api, request.tabId)
              dismiss()
            }}
          >
            {request?.reason.kind === 'program' ? 'Close shell' : 'Close session'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
