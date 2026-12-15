import { expect, test } from 'vitest'
import { findCount } from './find'

const state = { open: true, asked: 1 }

test('no text says nothing', () => {
  expect(findCount({ ...state, query: '', index: -1, count: 0 })).toBe('')
})

test('text with no match says so', () => {
  expect(findCount({ ...state, query: 'x', index: -1, count: 0 })).toBe('No matches')
})

test('the found match counts from the oldest', () => {
  expect(findCount({ ...state, query: 'x', index: 11, count: 12 })).toBe('12 of 12')
})

test('past the highlight limit, the count is a floor', () => {
  expect(findCount({ ...state, query: 'x', index: -1, count: 1000 })).toBe('1000+ matches')
})
