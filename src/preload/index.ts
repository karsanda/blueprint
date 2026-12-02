import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Appearance, BlueprintApi } from '../shared/api'
import { CALLS, callNames, type PageCalls, PUSHES, pushNames, type PushName } from '../shared/channels'
import { isAppearance } from '../shared/theme'

/** The appearance main gives this page now, or null for a page it does not answer. */
function appearanceNow(): Appearance | null {
  const answer: unknown = ipcRenderer.sendSync('appearance:now')
  return isAppearance(answer) ? answer : null
}

/** Each call of the table as a function: an `invoke` returns main's answer, a `send` returns nothing. */
function calls(): PageCalls {
  const made: Record<string, (...args: unknown[]) => unknown> = {}
  for (const name of callNames()) {
    const { channel, kind } = CALLS[name]
    made[name] =
      kind === 'invoke'
        ? (...args) => ipcRenderer.invoke(channel, ...args)
        : (...args) => {
            ipcRenderer.send(channel, ...args)
          }
  }
  // The table names every method of PageCalls, and each forwards its arguments as they are.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- built by name from the table, which TypeScript cannot follow
  return made as unknown as PageCalls
}

/**
 * Each push of the table as a subscription, which returns its unsubscribe. A `byTab` one takes the tab
 * first and hears only that tab's pushes.
 */
function pushes(): Pick<BlueprintApi, PushName> {
  const made: Record<string, (...args: never[]) => () => void> = {}
  for (const name of pushNames()) {
    const { channel, byTab } = PUSHES[name]
    made[name] = byTab
      ? (tabId: string, cb: (...values: unknown[]) => void) => {
          const listener = (_e: IpcRendererEvent, id: string, ...values: unknown[]): void => {
            if (id === tabId) cb(...values)
          }
          ipcRenderer.on(channel, listener)
          return () => {
            ipcRenderer.off(channel, listener)
          }
        }
      : (cb: (...values: unknown[]) => void) => {
          const listener = (_e: IpcRendererEvent, ...values: unknown[]): void => cb(...values)
          ipcRenderer.on(channel, listener)
          return () => {
            ipcRenderer.off(channel, listener)
          }
        }
  }
  // The table names every push of BlueprintApi, and each hands the callback what main sent.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- built by name from the table, which TypeScript cannot follow
  return made as unknown as Pick<BlueprintApi, PushName>
}

const { listensForClose, ...pageCalls } = calls()
const subscriptions = pushes()

const api: BlueprintApi = {
  e2e: process.env['BLUEPRINT_E2E'] === '1',
  platform: process.platform,
  // Read before the page draws: an answer that came later would show it in Blueprint's colours first.
  appearance: appearanceNow(),
  ...pageCalls,
  ...subscriptions,
  // Subscribing tells main the page answers close requests; until then, closing the Folder does not ask.
  onCloseFolderRequest: (cb) => {
    const off = subscriptions.onCloseFolderRequest(cb)
    listensForClose()
    return off
  },
}

contextBridge.exposeInMainWorld('blueprint', api)
