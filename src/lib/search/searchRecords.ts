import { scoreIndexedFields, tokenizeQuery, type SearchLeniency } from './searchMatch'
import { actionEntries, pageEntries, type SearchEntry, type SearchGroupId, type SearchResult } from './searchSources'
import { START_PAGES } from './searchPages'
import type { SearchAction } from './searchActions'

/** Per-group cap. A query like "a" matches nearly everything; the list stays scannable. */
export const RESULTS_PER_GROUP = 6
/** How many more rows one press of "Show more" adds, so a huge group cannot stall the list. */
export const MORE_RESULTS_STEP = 50

/** The order equal groups stand in: what people look for most, then the places around it. */
const SEARCH_GROUP_ORDER: readonly SearchGroupId[] = [
  'transaction',
  'current-transaction',
  'draft',
  'account',
  'category',
  'bill',
  'loan',
  'commitment',
  'reward',
  'investment',
  'document',
  'action',
  'page',
]

export interface CycleLabels {
  /** The cycle on screen, as the picker names it ("Jan 2026"). */
  selected?: string
  /** Today's, when another is on screen. */
  current?: string
}

/** Plain-language group headings. No jargon: "Bills", not "Recurring payment entities". */
const groupLabel = (id: SearchGroupId, cycles: CycleLabels): string => {
  switch (id) {
    case 'transaction': return `Transactions in ${cycles.selected ?? 'the selected cycle'}`
    case 'current-transaction': return cycles.current ? `Transactions in ${cycles.current}, the current cycle` : 'Transactions in the current cycle'
    case 'draft': return 'Drafts waiting to be added'
    case 'account': return 'Accounts'
    case 'category': return 'Categories'
    case 'bill': return 'Bills & subscriptions'
    case 'loan': return 'Loans'
    case 'commitment': return 'Commitments'
    case 'reward': return 'Rewards'
    case 'investment': return 'Investments'
    case 'document': return 'Vault documents'
    case 'action': return 'Actions'
    case 'page': return 'Pages and settings'
    case 'recent': return 'Recent searches'
  }
}

export interface SearchGroup {
  id: SearchGroupId
  label: string
  /** Capped; these are exactly the rows the overlay renders. */
  results: SearchResult[]
  /** How many matched before the cap, so a truncated group can offer the rest. */
  totalMatched: number
}

export interface SearchOutcome {
  groups: SearchGroup[]
  totalMatched: number
  /** What was looked for, folded, and how loosely, so a row can mark the words that answered. */
  tokens: readonly string[]
  leniency: SearchLeniency
}

export interface SearchQueryOptions {
  namedDays?: SearchLeniency['namedDays']
  cycles?: CycleLabels
  /** Raised caps, for the groups someone asked to see more of. */
  limits?: Partial<Record<SearchGroupId, number>>
}

interface ScoredEntry {
  entry: SearchEntry
  score: number
}

const scoreEntries = (entries: readonly SearchEntry[], tokens: readonly string[], leniency: SearchLeniency): ScoredEntry[] => {
  // One letter starts some word on most pages, and says nothing about wanting any of them.
  const canNamePages = tokens.some(token => token.length > 1)
  const scored: ScoredEntry[] = []
  for (const entry of entries) {
    if (entry.wordStartsOnly && !canNamePages) continue
    const score = scoreIndexedFields(entry.fields, tokens, entry.wordStartsOnly ? { ...leniency, wordStartsOnly: true } : leniency)
    if (score !== null) scored.push({ entry, score: score * entry.weight })
  }
  return scored
}

/** Ten visits to one shop match equally well, and only a few are shown, so the latest come first. */
const byRelevance = (left: ScoredEntry, right: ScoredEntry): number =>
  right.score - left.score
  || (right.entry.occurredOn ?? '').localeCompare(left.entry.occurredOn ?? '')
  || left.entry.title.localeCompare(right.entry.title)

/**
 * The row for a match, saying what it would otherwise leave unsaid: a purchase found by the card
 * that paid for it names the card, and one found by its amount marks the amount.
 */
const explainResult = (entry: SearchEntry, tokens: readonly string[], leniency: SearchLeniency): SearchResult => {
  const result = entry.toResult()
  const answers = (token: string, fields: SearchEntry['fields']) =>
    fields.length > 0 && scoreIndexedFields(fields, [token], leniency) !== null
  const amounts = entry.fields.filter(field => field.kind === 'amount')
  const isAmountMatch = tokens.some(token => answers(token, amounts))
  const shown = entry.fields.filter(field => field.kind !== 'tag')
  const unexplained = entry.tags.length === 0 ? [] : tokens.filter(token => !answers(token, shown))
  const labels = [...new Set(entry.tags
    .filter(tag => tag.label && unexplained.some(token => answers(token, [tag.field])))
    .map(tag => tag.label))]
  if (!isAmountMatch && labels.length === 0) return result
  return { ...result, isAmountMatch, subtitle: [result.subtitle, ...labels].join(' · ') }
}

/**
 * Finds, ranks and groups. Words are first taken as typed, however they are spaced. Only when that
 * finds nothing at all are slips allowed, so a correct word never brings its near neighbours along.
 *
 * The group holding the best match comes first, so an account named exactly what was typed is not
 * left under six purchases that only mention it.
 */
export const searchRecords = (
  entries: readonly SearchEntry[], query: string, options: SearchQueryOptions = {},
): SearchOutcome => {
  const tokens = tokenizeQuery(query)
  let leniency: SearchLeniency = { compact: true, namedDays: options.namedDays }
  if (tokens.length === 0) return { groups: [], totalMatched: 0, tokens, leniency }

  let scored = scoreEntries(entries, tokens, leniency)
  if (scored.length === 0) {
    leniency = { ...leniency, typos: true }
    scored = scoreEntries(entries, tokens, leniency)
  }

  const byGroup = new Map<SearchGroupId, ScoredEntry[]>()
  for (const match of scored) {
    const members = byGroup.get(match.entry.group)
    if (members) members.push(match)
    else byGroup.set(match.entry.group, [match])
  }
  const ranked = SEARCH_GROUP_ORDER.flatMap(id => {
    const members = byGroup.get(id)
    return members ? [{ id, members: members.sort(byRelevance) }] : []
  })
  return {
    groups: ranked
      .sort((left, right) => right.members[0].score - left.members[0].score)
      .map(({ id, members }) => ({
        id,
        label: groupLabel(id, options.cycles ?? {}),
        results: members.slice(0, options.limits?.[id] ?? RESULTS_PER_GROUP)
          .map(({ entry }) => explainResult(entry, tokens, leniency)),
        totalMatched: members.length,
      })),
    totalMatched: scored.length,
    tokens,
    leniency,
  }
}

/** What an empty search offers, so it can be used before a word is typed. */
export const startingGroups = (recentSearches: readonly string[], actions: readonly SearchAction[]): SearchGroup[] => {
  const group = (id: SearchGroupId, label: string, results: SearchResult[]): SearchGroup[] =>
    results.length > 0 ? [{ id, label, results, totalMatched: results.length }] : []
  return [
    ...group('recent', groupLabel('recent', {}), recentSearches.map(query => ({
      id: `recent:${query}`, kind: 'recent', title: query, subtitle: '', target: { to: 'query', query },
    }))),
    ...group('action', 'Quick actions', actionEntries(actions.filter(action => action.isQuick)).map(entry => entry.toResult())),
    ...group('page', 'Go to', pageEntries(START_PAGES).map(entry => entry.toResult())),
  ]
}
