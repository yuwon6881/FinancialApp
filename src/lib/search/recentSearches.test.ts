import { beforeEach, describe, expect, it } from 'vitest'
import { clearLocalFinancialData } from '../cache'
import { readRecentSearches, rememberSearch } from './recentSearches'

describe('recent searches', () => {
  beforeEach(() => localStorage.clear())

  it('keeps the latest five, newest first, each once', () => {
    for (const query of ['one', 'two', 'three', 'four', 'five', 'six', 'Three']) rememberSearch('sam', query)
    expect(readRecentSearches('sam')).toEqual(['Three', 'six', 'five', 'four', 'two'])
  })

  it('keeps each account\'s own', () => {
    rememberSearch('sam', 'coffee')
    expect(readRecentSearches('alex')).toEqual([])
  })

  it('ignores a single letter and an overlong paste', () => {
    rememberSearch('sam', ' a ')
    rememberSearch('sam', 'x'.repeat(81))
    expect(readRecentSearches('sam')).toEqual([])
  })

  it('reads damaged storage as nothing', () => {
    rememberSearch('sam', 'coffee')
    const key = Object.keys(localStorage)[0]
    localStorage.setItem(key, '{"not":"a list"')
    expect(readRecentSearches('sam')).toEqual([])
    localStorage.setItem(key, '{"not":"a list"}')
    expect(readRecentSearches('sam')).toEqual([])
  })

  it('clears every account\'s with the rest of this device\'s data', async () => {
    rememberSearch('sam', 'coffee')
    rememberSearch('alex', 'tea')
    localStorage.setItem('theme', 'dark')
    await clearLocalFinancialData().catch(() => undefined)
    expect([readRecentSearches('sam'), readRecentSearches('alex')]).toEqual([[], []])
    expect(localStorage.getItem('theme')).toBe('dark')
  })
})
