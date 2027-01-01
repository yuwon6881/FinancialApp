import { normalizeSearchText, scoreIndexedFields, indexSearchField, type SearchLeniency } from './searchMatch'

export interface TextPart {
  text: string
  isMatch: boolean
}

interface Word {
  start: number
  end: number
  text: string
}

const WORD = /[\p{L}\p{N}]+/gu

/** The text with accents and case folded, and where each folded character stood before. */
const foldWithPositions = (text: string) => {
  let folded = ''
  const positions: number[] = []
  let position = 0
  for (const character of text) {
    // A space would be trimmed away, and it has to hold its place.
    const plain = /\s/.test(character) ? ' ' : normalizeSearchText(character)
    folded += plain
    for (let index = 0; index < plain.length; index += 1) positions.push(position)
    position += character.length
  }
  positions.push(text.length)
  return { folded, positions }
}

/** Where one word of the query sits: as typed at the start of a word, then anywhere, then loosely. */
const findToken = (folded: string, words: readonly Word[], token: string, leniency: SearchLeniency): Array<[number, number]> => {
  const asTyped: Array<[number, number]> = []
  for (let at = folded.indexOf(token); at !== -1; at = folded.indexOf(token, at + token.length)) {
    asTyped.push([at, at + token.length])
  }
  const opening = asTyped.filter(([start]) => start === 0 || !/[a-z0-9]/.test(folded[start - 1]))
  if (opening.length > 0) return opening
  if (asTyped.length > 0) return asTyped

  const compact = token.replace(/[^\p{L}\p{N}]+/gu, '')
  for (let first = 0; compact.length >= 4 && first < words.length; first += 1) {
    let joined = ''
    for (let last = first; last < words.length && joined.length < compact.length; last += 1) {
      const before = joined.length
      joined += words[last].text
      if (joined.startsWith(compact)) return [[words[first].start, words[last].start + compact.length - before]]
    }
  }
  if (!leniency.typos) return []
  // The whole word, because a slip has no one place to point to.
  return words
    .filter(word => scoreIndexedFields([indexSearchField({ kind: 'keyword', value: word.text })], [token], leniency) !== null)
    .map(word => [word.start, word.end])
}

/** Splits text into the parts the query named and the rest, in order. */
export const splitMatchedText = (text: string, tokens: readonly string[], leniency: SearchLeniency = {}): TextPart[] => {
  if (!text || tokens.length === 0) return [{ text, isMatch: false }]
  const { folded, positions } = foldWithPositions(text)
  const words = Array.from(folded.matchAll(WORD), match => (
    { start: match.index, end: match.index + match[0].length, text: match[0] }
  ))
  const ranges = tokens
    .flatMap(token => findToken(folded, words, token, leniency))
    .sort((left, right) => left[0] - right[0])
  const parts: TextPart[] = []
  let written = 0
  for (const [foldedStart, foldedEnd] of ranges) {
    const start = Math.max(positions[foldedStart], written)
    const end = positions[foldedEnd]
    if (end <= start) continue
    if (start > written) parts.push({ text: text.slice(written, start), isMatch: false })
    const last = parts.at(-1)
    if (last?.isMatch) last.text += text.slice(start, end)
    else parts.push({ text: text.slice(start, end), isMatch: true })
    written = end
  }
  if (written < text.length) parts.push({ text: text.slice(written), isMatch: false })
  return parts
}
