export interface SendTarget {
  isDestroyed(): boolean
  readonly webContents: { isDestroyed(): boolean; send(channel: string, ...args: unknown[]): void }
}

/** A review refresh can end after the window closed, and a destroyed window throws when its page is read. */
export function sendTo(win: SendTarget | undefined, channel: string, ...args: unknown[]): void {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed()) win.webContents.send(channel, ...args)
}
