import { describe, expect, it } from 'vitest'
import { folderLabel } from './folders'

describe('folderLabel', () => {
  it('names a Folder under home by its last part, and its parent from ~', () => {
    expect(folderLabel('/home/p/Workspace/blueprint', '/home/p')).toEqual({
      name: 'blueprint',
      parent: '~/Workspace',
    })
  })

  it('gives ~ as the parent of a Folder right in home', () => {
    expect(folderLabel('/home/p/x', '/home/p')).toEqual({ name: 'x', parent: '~' })
  })

  it('gives the full parent of a Folder outside home', () => {
    expect(folderLabel('/srv/app', '/home/p')).toEqual({ name: 'app', parent: '/srv' })
  })

  it('takes home only where it ends at a path boundary', () => {
    expect(folderLabel('/home/pinto2/x', '/home/p')).toEqual({ name: 'x', parent: '/home/pinto2' })
  })

  it('names the root by itself, with no parent', () => {
    expect(folderLabel('/', '/home/p')).toEqual({ name: '/', parent: '' })
  })
})
