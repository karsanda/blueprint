import type { BlueprintApi, ReviewState } from '../../src/shared/api'
import type { TerminalProbe } from '../../src/shared/probe'

declare global {
  var openedUrls: string[] | undefined
  var shown: Electron.Notification[] | undefined
  var closedNotifications: number | undefined
  var windowCalls: string[] | undefined
  /** Paths Blueprint asked the desktop to show in their folder. */
  var shownItems: string[] | undefined
  /** Paths Blueprint asked the desktop to open in their app. */
  var openedPaths: string[] | undefined
  var openDialogCalls: number | undefined
  var folderClosingSince: number | undefined
  var popoutHidden: boolean | undefined
  var turnDesktop: ((dark: boolean) => void) | undefined

  interface Window {
    blueprint: BlueprintApi
    blueprintProbe?: TerminalProbe
    dragData?: DataTransfer
    keyTrail?: { events: string[]; where: (target: EventTarget | null) => string; startedAt: number }
    reviewStates?: ReviewState[]
    focusCalls?: number
    loadedOnce?: boolean
    injected?: boolean
  }
}
