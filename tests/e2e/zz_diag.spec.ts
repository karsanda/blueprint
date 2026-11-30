// Temporary diagnostics for the macOS end-to-end width failures in #81. Never merged.
import { expect, test } from '@playwright/test'
import { launch, probeSize, probeText, readLog } from './launch'

test('diag: window, Folder view and Claude terminal sizes from startup', async () => {
  const run = await launch()
  await run.app.evaluate(({ BrowserWindow, WebContentsView, screen }) => {
    const g = globalThis as unknown as { diag: unknown[]; screenInfo: unknown }
    g.diag = []
    const win = BrowserWindow.getAllWindows()[0]
    if (!win) return
    const snap = (why: string): void => {
      g.diag.push({
        t: Date.now(),
        why,
        win: win.getBounds(),
        content: win.getContentBounds(),
        visible: win.isVisible(),
        views: win.contentView.children.filter((v) => v instanceof WebContentsView).map((v) => v.getBounds()),
      })
    }
    snap('first evaluate')
    win.on('resize', () => snap('resize'))
    g.screenInfo = screen.getAllDisplays().map((d) => ({ bounds: d.bounds, work: d.workArea, scale: d.scaleFactor }))
  })
  await expect.poll(() => probeText(run.page, 'claude-1')).toContain('claude ready')
  const sample = async (why: string) => ({
    why,
    cols: (await probeSize(run.page, 'claude-1'))?.cols,
    folderPage: await run.page.evaluate(() => ({
      inner: [window.innerWidth, window.innerHeight],
      dpr: window.devicePixelRatio,
      pane: document.querySelector('[data-tab="claude-1"]')?.getBoundingClientRect().width,
      screen: document.querySelector('[data-tab="claude-1"] .xterm-screen')?.getBoundingClientRect().width,
      label: document.querySelector('[data-tab="claude-1"] .bp-dim')?.textContent,
    })),
    shellPage: await run.shell.evaluate(() => ({
      inner: [window.innerWidth, window.innerHeight],
      area: document.querySelector('[data-folder-area]')?.getBoundingClientRect().toJSON(),
    })),
    main: await run.app.evaluate(({ BrowserWindow, WebContentsView }) => {
      const win = BrowserWindow.getAllWindows()[0]
      return {
        win: win?.getBounds(),
        content: win?.getContentBounds(),
        views: win?.contentView.children.filter((v) => v instanceof WebContentsView).map((v) => v.getBounds()),
      }
    }),
  })
  const samples = [await sample('claude ready')]
  await run.page.waitForTimeout(1000)
  samples.push(await sample('+1 s'))
  await run.page.waitForTimeout(2000)
  samples.push(await sample('+3 s'))
  await run.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.setSize(900, 600))
  await run.page.waitForTimeout(1500)
  samples.push(await sample('after setSize(900, 600)'))
  const events = await run.app.evaluate(() => (globalThis as unknown as { diag: unknown[] }).diag)
  const screens = await run.app.evaluate(() => (globalThis as unknown as { screenInfo: unknown }).screenInfo)
  console.log('DIAG screens', JSON.stringify(screens))
  console.log('DIAG claude.start', readLog(run.log, 'claude.start').trim())
  console.log('DIAG claude.size', JSON.stringify(readLog(run.log, 'claude.size')))
  for (const s of samples) console.log('DIAG sample', JSON.stringify(s))
  for (const e of events) console.log('DIAG event', JSON.stringify(e))
  await run.app.close()
})
