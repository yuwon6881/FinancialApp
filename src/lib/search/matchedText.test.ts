import { describe, expect, it } from 'vitest'
import { splitMatchedText } from './matchedText'
import { tokenizeQuery } from './searchMatch'

/** The text with what matched in brackets. */
const marked = (text: string, query: string, typos = false) =>
  splitMatchedText(text, tokenizeQuery(query), { typos }).map(part => part.isMatch ? `[${part.text}]` : part.text).join('')

describe('splitMatchedText', () => {
  it.each([
    ['Coffee beans', 'cof', '[Cof]fee beans'],
    ['Café Rio', 'cafe rio', '[Café] [Rio]'],
    ['Cafe\u0301 Rio', 'cafe', '[Cafe\u0301] Rio'],
    ['Car service at Carrefour', 'car', '[Car] service at [Car]refour'],
    ['Discarded', 'card', 'Dis[card]ed'],
    ['Hair cut', 'haircut', '[Hair cut]'],
    ['E-Wallet top up', 'ewall', '[E-Wall]et top up'],
    ['Coffee', 'coffee cof', '[Coffee]'],
    ['İstanbul trip', 'trip', 'İstanbul [trip]'],
    ['Lunch', 'dinner', 'Lunch'],
  ])('marks "%s" for "%s"', (text, query, expected) => {
    expect(marked(text, query)).toBe(expected)
  })

  it('marks the whole word a slip was read as', () => {
    expect(marked('Weekly groceries', 'grocreies', true)).toBe('Weekly [groceries]')
  })

  it('gives back every character, in order', () => {
    const text = 'Ōsaka  ramen — Ümlaut ﬁsh'
    expect(splitMatchedText(text, ['ramen', 'fish', 'osaka']).map(part => part.text).join('')).toBe(text)
  })
})
