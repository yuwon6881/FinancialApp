import type { AppTab } from '../../types'
import type { SearchActionId } from './searchActions'
import type { SearchResult } from './searchSources'

export interface SearchResultNavigation {
  transaction: (transactionId: string, transactionDate?: string) => void
  draft: (draftId: string) => void
  account: (accountId: string) => void
  bill: (recurringPaymentId: string) => void
  loan: (loanId: string) => void
  commitment: (savingsGoalId: string) => void
  reward: (wishlistItemId: string) => void
  category: (category: string) => void
  holding: (instrumentId: string) => void
  brokerage: (investmentAccountId: string) => void
  document: (documentId: number, taxYear: number) => void
  page: (tab: AppTab, search?: Record<string, string | null>) => void
  action: (action: SearchActionId) => void
}

export function openSearchResult(result: SearchResult, navigation: SearchResultNavigation) {
  const target = result.target
  switch (target.to) {
    case 'transaction':
      navigation.transaction(target.transactionId, target.transactionDate)
      break
    case 'draft':
      navigation.draft(target.draftId)
      break
    case 'account':
      navigation.account(target.accountId)
      break
    case 'bill':
      navigation.bill(target.recurringPaymentId)
      break
    case 'loan':
      navigation.loan(target.loanId)
      break
    case 'commitment':
      navigation.commitment(target.savingsGoalId)
      break
    case 'reward':
      navigation.reward(target.wishlistItemId)
      break
    case 'category':
      navigation.category(target.category)
      break
    case 'holding':
      navigation.holding(target.instrumentId)
      break
    case 'brokerage':
      navigation.brokerage(target.investmentAccountId)
      break
    case 'document':
      navigation.document(target.documentId, target.taxYear)
      break
    case 'page':
      navigation.page(target.tab, target.search)
      break
    case 'action':
      navigation.action(target.action)
      break
    // Only changes what is typed, so search stays open and handles it.
    case 'query':
      break
  }
}
