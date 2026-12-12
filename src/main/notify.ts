import { BrowserWindow, Notification } from 'electron'

export class NeedsYouNotifier {
  // A notification that gets garbage-collected loses its click handler, so the latest one per tab stays here.
  private readonly shown = new Map<string, Notification>()

  constructor(
    private readonly win: BrowserWindow,
    private readonly folderName: () => string,
    private readonly focusTab: (tabId: string) => void,
    private readonly enabled: () => boolean = () => true,
  ) {}

  /** Any Blueprint window in front counts, a pop-out as much as the main one. */
  notify(tabId: string, tabTitle: string): void {
    if (!this.enabled() || BrowserWindow.getFocusedWindow() !== null || !Notification.isSupported()) return
    const notification = new Notification({
      title: `Needs you: ${tabTitle}`,
      body: `Claude Code is waiting for your answer in ${this.folderName()}.`,
    })
    notification.on('click', () => {
      if (this.win.isMinimized()) this.win.restore()
      this.win.show()
      this.win.focus()
      this.focusTab(tabId)
    })
    this.shown.get(tabId)?.close()
    this.shown.set(tabId, notification)
    notification.show()
  }

  forget(tabId: string): void {
    this.shown.get(tabId)?.close()
    this.shown.delete(tabId)
  }

  forgetAll(): void {
    for (const notification of this.shown.values()) notification.close()
    this.shown.clear()
  }
}
