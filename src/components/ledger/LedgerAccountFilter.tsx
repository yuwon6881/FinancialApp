import React from 'react'
import type { LedgerAccount } from '../../types'
import { ChipRail, FilterChip } from '../ui/FilterChip'

const ACCOUNT_BUCKETS = ['Essentials', 'Growth', 'Stability', 'Rewards'] as const

export interface LedgerAccountFilterProps {
  accounts: LedgerAccount[]
  accountIds: string[]
  onAccountToggle: (accountId: string) => void
}

/**
 * Accounts grouped under the four fixed ledger buckets. The buckets never grow, so they are plain
 * stacked sections; the accounts inside one can, so each bucket is a single sideways-scrolling row.
 */
export const LedgerAccountFilter: React.FC<LedgerAccountFilterProps> = ({ accounts, accountIds, onAccountToggle }) => {
  const groups = ACCOUNT_BUCKETS.map(bucket => ({
    bucket,
    accounts: accounts
      .filter(account => account.bucket === bucket && !account.isPendingDelete)
      .sort((a, b) => Number(a.isArchived) - Number(b.isArchived) || a.name.localeCompare(b.name)),
  })).filter(group => group.accounts.length > 0)

  if (groups.length === 0) return null

  return (
    <fieldset className="min-w-0 space-y-2">
      <legend className="mb-2 text-label font-medium text-muted-foreground">Accounts</legend>
      <div className="space-y-3">
        {groups.map(group => (
          <div key={group.bucket} className="min-w-0 space-y-1">
            <span className="block text-caption font-medium text-subtle-foreground">{group.bucket}</span>
            <ChipRail label={`${group.bucket} accounts`}>
              {group.accounts.map(account => (
                <FilterChip
                  key={account.id}
                  selected={accountIds.includes(account.id)}
                  aria-label={`Filter by ${account.name}${account.isArchived ? ', closed account' : ''}`}
                  onClick={() => onAccountToggle(account.id)}
                  tag={account.isArchived ? 'Closed' : undefined}
                >
                  {account.name}
                </FilterChip>
              ))}
            </ChipRail>
          </div>
        ))}
      </div>
    </fieldset>
  )
}
