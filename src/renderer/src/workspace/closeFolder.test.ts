import { describe, expect, it } from 'vitest'
import { folderCloseLines } from './closeFolder'

describe('folderCloseLines', () => {
  it('names each busy tab with what it does', () => {
    expect(
      folderCloseLines([
        { name: 'Claude 2', reason: { kind: 'working' } },
        { name: 'Claude', reason: { kind: 'waiting' } },
        { name: 'Shell 2', reason: { kind: 'program', program: 'vim' } },
      ]),
    ).toEqual([
      'Claude 2 is still working.',
      'Claude is waiting for your answer.',
      'Shell 2 is still running vim.',
    ])
  })

  it('has no lines when nothing is busy', () => {
    expect(folderCloseLines([])).toEqual([])
  })
})
