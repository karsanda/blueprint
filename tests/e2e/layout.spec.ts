import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { layoutFile } from '../../src/main/layout/store'
import { dropTab, folderPage, launch, probeText } from './launch'

// 800 × 600 at (100, 80) fits every test screen, the macOS runner's 1024 × 768 included.
test('given a moved and resized window, when the Developer starts Blueprint again, then the window has the same size and place', async () => {
  const first = await launch()
  await first.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0]?.setBounds({ x: 100, y: 80, width: 800, height: 600 }),
  )
  await first.page.waitForTimeout(1000)
  await first.app.close()

  const second = await launch({ folder: first.folder, home: first.home })
  try {
    const bounds = await second.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.getBounds(),
    )
    expect(bounds).toBeDefined()
    // Wayland lets no app place its window, so there only the size comes back.
    if (!(process.env['BLUEPRINT_E2E_HEADED'] === '1' && process.env['XDG_SESSION_TYPE'] === 'wayland')) {
      expect(Math.abs((bounds?.x ?? 0) - 100)).toBeLessThanOrEqual(2)
      expect(Math.abs((bounds?.y ?? 0) - 80)).toBeLessThanOrEqual(2)
    }
    expect(Math.abs((bounds?.width ?? 0) - 800)).toBeLessThanOrEqual(2)
    expect(Math.abs((bounds?.height ?? 0) - 600)).toBeLessThanOrEqual(2)
  } finally {
    await second.app.close()
  }
})

function groupWith(page: Page, title: string): Locator {
  return page.locator('.dv-groupview', { has: page.locator('.dv-tab', { hasText: title }) })
}

async function tabTitles(group: Locator): Promise<string[]> {
  return (await group.locator('.dv-tab').allTextContents()).map((t) => t.trim())
}

async function width(locator: Locator): Promise<number> {
  const b = await locator.boundingBox()
  if (!b) throw new Error('not visible')
  return b.width
}

/** Opens the app once to learn where it keeps its user data, then closes it. Returns the layout file of the Folder. */
async function layoutFileOf(): Promise<{ folder: string; home: string; file: string }> {
  const first = await launch()
  const userData = await first.app.evaluate(({ app }) => app.getPath('userData'))
  await first.app.close()
  return { folder: first.folder, home: first.home, file: layoutFile(userData, first.folder) }
}

function writeLayoutFile(file: string, folder: string, dockview: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(
    file,
    typeof dockview === 'string' ? dockview : JSON.stringify({ version: 1, folder, dockview }),
  )
}

function panel(id: string, title: string, kind: string) {
  return { id, contentComponent: 'terminal', title, params: { kind }, renderer: 'always' }
}

/** A hand-built dockview layout: one group holding Claude and Shell, plus any extra panels. */
function claudeAndShell(extra: string[] = []): object {
  const ids = ['claude-1', 'shell-1', ...extra]
  return {
    grid: {
      root: {
        type: 'branch',
        data: [{ type: 'leaf', data: { views: ids, activeView: 'claude-1', id: '1' }, size: 800 }],
        size: 1000,
      },
      width: 1280,
      height: 800,
      orientation: 'HORIZONTAL',
    },
    panels: Object.fromEntries(
      ids.map((id) => [
        id,
        panel(
          id,
          id === 'shell-1' ? 'Shell' : id === 'claude-1' ? 'Claude' : id,
          id === 'claude-1' ? 'claude' : 'shell',
        ),
      ]),
    ),
    activeGroup: '1',
  }
}

async function expectDefault(page: Page): Promise<void> {
  await expect(page.locator('.dv-groupview')).toHaveCount(3)
  await expect.poll(() => probeText(page, 'claude-1')).toContain('claude ready')
}

test('given a changed layout, when the Developer reopens the Folder, then the layout is the same', async () => {
  const first = await launch()
  await expect.poll(() => probeText(first.page, 'shell-1')).toContain('fake-shell ready')
  const claude = groupWith(first.page, 'Claude')
  const cb = (await claude.boundingBox())!
  await dropTab(first.page, 'Shell', cb.x + cb.width / 2, cb.y + cb.height / 2)
  await expect(first.page.locator('.dv-groupview')).toHaveCount(2)
  const changes = groupWith(first.page, 'Changes')
  const chb = (await changes.boundingBox())!
  const sash = await first.page.locator('.dv-sash').evaluateAll((els, edge) => {
    const r = els
      .map((e) => e.getBoundingClientRect())
      .filter((b) => b.height > b.width && Math.abs(b.x + b.width / 2 - edge) < 14)
    return r[0] ? { x: r[0].x + r[0].width / 2, y: r[0].y + r[0].height / 2 } : null
  }, chb.x)
  if (!sash) throw new Error('no sash left of Changes')
  await first.page.mouse.move(sash.x, sash.y)
  await first.page.mouse.down()
  await first.page.mouse.move(sash.x - 100, sash.y, { steps: 10 })
  await first.page.mouse.up()
  const recorded = await width(changes)
  expect(recorded).toBeGreaterThan(chb.width + 50)
  await first.page.waitForTimeout(1000)
  await first.app.close()

  const second = await launch({ folder: first.folder, home: first.home })
  try {
    await expect(second.page.locator('.dv-groupview')).toHaveCount(2)
    expect(await tabTitles(groupWith(second.page, 'Claude'))).toEqual(['Claude', 'Shell'])
    expect(Math.abs((await width(groupWith(second.page, 'Changes'))) - recorded)).toBeLessThanOrEqual(10)
    await expect.poll(() => probeText(second.page, 'claude-1')).toContain('claude ready')
    await groupWith(second.page, 'Shell').locator('.dv-tab', { hasText: 'Shell' }).click()
    await expect.poll(() => probeText(second.page, 'shell-1')).toContain('fake-shell ready')
  } finally {
    await second.app.close()
  }
})

test('a Folder opened for the first time gets the default layout', async () => {
  const first = await launch()
  await expect.poll(() => probeText(first.page, 'shell-1')).toContain('fake-shell ready')
  // The middle of the Claude pane, wherever the window's size puts it.
  const claude = (await groupWith(first.page, 'Claude').boundingBox())!
  await dropTab(first.page, 'Shell', claude.x + claude.width / 2, claude.y + claude.height / 2)
  await expect(first.page.locator('.dv-groupview')).toHaveCount(2)
  await first.page.waitForTimeout(1000)
  await first.app.close()

  const second = await launch({ home: first.home })
  try {
    await expectDefault(second.page)
  } finally {
    await second.app.close()
  }

  const again = await launch({ folder: first.folder, home: first.home })
  try {
    await expect(again.page.locator('.dv-groupview')).toHaveCount(2)
  } finally {
    await again.app.close()
  }
})

test('given a broken saved layout, when the Developer opens the Folder, then it shows the default layout', async () => {
  const { folder, home, file } = await layoutFileOf()
  for (const content of ['{', claudeAndShell(['nope'])]) {
    writeLayoutFile(file, folder, content)
    const run = await launch({ folder, home })
    try {
      await expectDefault(run.page)
    } finally {
      await run.app.close()
    }
  }
})

test('given a layout saved without the Changes pane, when the Developer opens the Folder, then the Changes pane is back', async () => {
  const { folder, home, file } = await layoutFileOf()
  writeLayoutFile(file, folder, claudeAndShell())
  const run = await launch({ folder, home })
  try {
    await expect(run.page.locator('.dv-groupview')).toHaveCount(2)
    await expect(groupWith(run.page, 'Changes')).toHaveCount(1)
    await expect(run.page.locator('.dv-tab', { hasText: 'Difference' })).toHaveCount(0)
    expect(await tabTitles(groupWith(run.page, 'Claude'))).toEqual(['Claude', 'Shell'])
    const [changes, claude] = await Promise.all(
      ['Changes', 'Claude'].map((t) => groupWith(run.page, t).boundingBox()),
    )
    expect(changes!.x).toBeGreaterThanOrEqual(claude!.x + claude!.width)
    // The saved active tab stays active, and the filled-in pane did not take the focus.
    await expect(groupWith(run.page, 'Claude').locator('.dv-tab.dv-active-tab')).toHaveText('Claude')
    await expect(groupWith(run.page, 'Claude')).toHaveClass(/dv-active-group/)
    await expect.poll(() => probeText(run.page, 'claude-1')).toContain('claude ready')
    // Terminals stay mounted (renderer: 'always') while Shell is the hidden tab of its group.
    await expect(run.page.locator('[data-tab="shell-1"]')).toBeAttached()
    await expect.poll(() => probeText(run.page, 'shell-1')).toContain('fake-shell ready')
  } finally {
    await run.app.close()
  }
})

function leaf(id: string, views: string[], size: number): object {
  return { type: 'leaf', data: { views, activeView: views[0], id }, size }
}

function branch(size: number, data: object[]): object {
  return { type: 'branch', data, size }
}

/** The default layout before #35: Changes on the left, Claude and Difference over the shell. */
function twoReviewPanes(): object {
  return {
    grid: {
      root: branch(800, [
        leaf('1', ['changes'], 250),
        branch(1030, [
          branch(500, [leaf('2', ['claude-1'], 515), leaf('3', ['difference'], 515)]),
          leaf('4', ['shell-1'], 300),
        ]),
      ]),
      width: 1280,
      height: 800,
      orientation: 'HORIZONTAL',
    },
    panels: {
      'claude-1': panel('claude-1', 'Claude', 'claude'),
      'shell-1': panel('shell-1', 'Shell', 'shell'),
      changes: { id: 'changes', contentComponent: 'changes', title: 'Changes' },
      difference: { id: 'difference', contentComponent: 'difference', title: 'Difference' },
    },
    activeGroup: '2',
  }
}

test('given a layout saved with Changes and Difference apart, when the Developer reopens the Folder, then one pane holds both', async () => {
  const { folder, home, file } = await layoutFileOf()
  writeLayoutFile(file, folder, twoReviewPanes())
  const run = await launch({ folder, home })
  try {
    await expect(run.page.locator('.dv-groupview')).toHaveCount(3)
    await expect(run.page.locator('.dv-tab', { hasText: 'Difference' })).toHaveCount(0)
    await expect(run.page.locator('.dv-tab', { hasText: 'Changes' })).toHaveCount(1)
    const [changes, claude] = await Promise.all(
      ['Changes', 'Claude'].map(async (t) => (await groupWith(run.page, t).boundingBox())!),
    )
    expect(changes.x).toBeGreaterThanOrEqual(claude.x + claude.width - 1)
    expect(Math.abs(changes.y - claude.y)).toBeLessThanOrEqual(2)
    await expect(run.page.locator('[data-tab="changes"] [data-part="difference"]')).toBeAttached()
  } finally {
    await run.app.close()
  }
})

test('a saved layout with a second shell opens it again', async () => {
  const { folder, home, file } = await layoutFileOf()
  writeLayoutFile(file, folder, claudeAndShell(['shell-2']))
  const run = await launch({ folder, home })
  try {
    await expect(run.page.locator('.dv-groupview')).toHaveCount(2)
    await expect.poll(() => probeText(run.page, 'shell-2')).toContain('fake-shell ready')
  } finally {
    await run.app.close()
  }
})

test('a layout whose shell tab is a Claude terminal gives the default layout', async () => {
  const { folder, home, file } = await layoutFileOf()
  const layout = {
    ...claudeAndShell(['shell-2']),
    panels: {
      'claude-1': panel('claude-1', 'Claude', 'claude'),
      'shell-1': panel('shell-1', 'Shell', 'shell'),
      'shell-2': panel('shell-2', 'Shell 2', 'claude'),
    },
  }
  writeLayoutFile(file, folder, layout)
  const run = await launch({ folder, home })
  try {
    await expectDefault(run.page)
    await expect(run.page.locator('[data-tab="shell-2"]')).toHaveCount(0)
  } finally {
    await run.app.close()
  }
})

test('a layout whose Changes panel is a terminal gives the default layout', async () => {
  const { folder, home, file } = await layoutFileOf()
  const layout = { ...claudeAndShell(['changes']), panels: undefined as unknown }
  layout.panels = Object.fromEntries(
    ['claude-1', 'shell-1', 'changes'].map((id) => [
      id,
      panel(id, id, id === 'claude-1' ? 'claude' : 'shell'),
    ]),
  )
  writeLayoutFile(file, folder, layout)
  const run = await launch({ folder, home })
  try {
    await expectDefault(run.page)
  } finally {
    await run.app.close()
  }
})

test('a layout change made just before closing is saved', async () => {
  const first = await launch()
  await expect(first.page.locator('.dv-groupview')).toHaveCount(3)
  const cb = (await groupWith(first.page, 'Claude').boundingBox())!
  await dropTab(first.page, 'Shell', cb.x + cb.width / 2, cb.y + cb.height / 2)
  await expect(first.page.locator('.dv-groupview')).toHaveCount(2)
  await first.app.close()

  const second = await launch({ folder: first.folder, home: first.home })
  try {
    await expect(second.page.locator('.dv-groupview')).toHaveCount(2)
  } finally {
    await second.app.close()
  }
})

test('given a zoomed pane, when the Developer closes and reopens the Folder, then nothing is zoomed', async () => {
  const first = await launch()
  await expect(first.page.locator('.dv-groupview')).toHaveCount(3)
  const cb = (await groupWith(first.page, 'Claude').boundingBox())!
  await dropTab(first.page, 'Shell', cb.x + cb.width / 2, cb.y + cb.height / 2)
  await expect(first.page.locator('.dv-groupview')).toHaveCount(2)
  await first.page.waitForTimeout(1000)
  await groupWith(first.page, 'Claude').getByTitle('Zoom pane').click()
  await expect(first.page.getByTitle('Zoom out')).toHaveCount(1)
  await first.page.waitForTimeout(1000)
  await first.app.close()

  const second = await launch({ folder: first.folder, home: first.home })
  try {
    await expect(second.page.locator('.dv-groupview')).toHaveCount(2)
    await expect(second.page.getByTitle('Zoom out')).toHaveCount(0)
    for (const g of await second.page.locator('.dv-groupview').all())
      expect(await width(g)).toBeGreaterThan(50)
  } finally {
    await second.app.close()
  }
})

test('the window keeps its place when a Folder is picked', async () => {
  const { folder, home, file } = await layoutFileOf()
  const saved = { x: 300, y: 200, width: 700, height: 500, maximized: false }
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ version: 1, folder, window: saved }))
  // No Folder was open when Blueprint quit, so it starts on the start screen.
  writeFileSync(join(dirname(file), '..', 'folders.json'), '{"version":1}')
  const run = await launch({ folder: null, home })
  try {
    await run.app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0]?.setBounds({ x: 100, y: 80, width: 800, height: 600 }),
    )
    await run.app.evaluate(({ dialog }, picked) => {
      dialog.showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [picked] })
    }, folder)
    await run.shell.getByRole('button', { name: 'Open Folder' }).click()
    await folderPage(run.app, folder)
    await expectBounds(run.app, 100, 80, 800, 600)
  } finally {
    await run.app.close()
  }
})

test('a window with no place of its own takes the place saved with its Folder', async () => {
  const { folder, home, file } = await layoutFileOf()
  const saved = { x: 100, y: 80, width: 800, height: 600, maximized: false }
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify({ version: 1, folder, window: saved }))
  // Closing the first launch saved a place for the window; this one has none.
  rmSync(join(dirname(file), '..', 'folders.json'), { force: true })
  const run = await launch({ folder, home })
  try {
    await expectBounds(run.app, 100, 80, 800, 600)
  } finally {
    await run.app.close()
  }
})

async function expectBounds(
  app: Awaited<ReturnType<typeof launch>>['app'],
  x: number,
  y: number,
  w: number,
  h: number,
): Promise<void> {
  const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getBounds())
  expect(bounds).toBeDefined()
  // Wayland lets no app place its window, so there only the size comes back.
  if (!(process.env['BLUEPRINT_E2E_HEADED'] === '1' && process.env['XDG_SESSION_TYPE'] === 'wayland')) {
    expect(Math.abs((bounds?.x ?? 0) - x)).toBeLessThanOrEqual(2)
    expect(Math.abs((bounds?.y ?? 0) - y)).toBeLessThanOrEqual(2)
  }
  expect(Math.abs((bounds?.width ?? 0) - w)).toBeLessThanOrEqual(2)
  expect(Math.abs((bounds?.height ?? 0) - h)).toBeLessThanOrEqual(2)
}
