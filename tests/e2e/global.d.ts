import type { BlueprintApi, ReviewState } from '../../src/shared/api'
import type { TerminalProbe } from '../../src/shared/probe'

declare global {
  /** URLs a test's stub of shell.openExternal received, in the main process. */
  var openedUrls: string[] | undefined
  /** Notifications a test's stub of Notification.prototype.show received, in the main process. */
  var shown: Electron.Notification[] | undefined
  /** How many times a shown notification was closed, counted by a test's wrapper of its close. */
  var closedNotifications: number | undefined
  /** Calls a test's wrapper of the window's focus saw, in the main process. */
  var windowCalls: string[] | undefined
  /** How many times a test's stub of dialog.showOpenDialog was called, in the main process. */
  var openDialogCalls: number | undefined
  /** When a test's slow wrapper of a Folder page's close was called (epoch ms), in the main process. */
  var folderClosingSince: number | undefined
  /** Set when a test's stub of a pop-out window's `hide` ran, in the main process. */
  var popoutHidden: boolean | undefined
  /** Turns the desktop's look dark or light, through a test's stand-in for nativeTheme, in the main process. */
  var turnDesktop: ((dark: boolean) => void) | undefined

  interface Window {
    /** The API the preload script exposes. */
    blueprint: BlueprintApi
    blueprintProbe?: TerminalProbe
    /** The DataTransfer shared by one simulated tab drag in arrange.spec.ts. */
    dragData?: DataTransfer
    /** Where focus, keys and mouse buttons went since watchKeys ran at `startedAt` (epoch ms), and its namer. */
    keyTrail?: { events: string[]; where: (target: EventTarget | null) => string; startedAt: number }
    /** Every review state main sent since a test called watchReview. */
    reviewStates?: ReviewState[]
    /** Calls a test's wrapper of a pop-out window's focus saw, in popout.spec.ts. */
    focusCalls?: number
    /** Set on a pop-out page by popout.spec.ts, and gone if that page loads again. */
    loadedOnce?: boolean
    /** Set by a script popout.spec.ts injects into a pop-out page, which its policy should block. */
    injected?: boolean
  }
}
