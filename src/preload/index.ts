import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'
import type { Appearance, BlueprintApi } from '../shared/api'
import { CALLS, callNames, type PageCalls, PUSHES, pushNames, type PushName } from '../shared/channels'
import { isAppearance } from '../shared/theme'

function appearanceNow(): Appearance | null {
  const answer: unknown = ipcRenderer.sendSync('appearance:now')
  return isAppearance(answer) ? answer : null
}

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
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- built by name from the table, which TypeScript cannot follow
  return made as unknown as PageCalls
}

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
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- built by name from the table, which TypeScript cannot follow
  return made as unknown as Pick<BlueprintApi, PushName>
}

const { listensForClose, ...pageCalls } = calls()
const subscriptions = pushes()

const api: BlueprintApi = {
  e2e: process.env['BLUEPRINT_E2E'] === '1',
  platform: process.platform,
  // Read before the page draws: a later answer would show Blueprint's colours first.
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
