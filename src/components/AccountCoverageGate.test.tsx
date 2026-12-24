import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { LedgerAccount } from '../types'
import { AccountCoverageGate } from './AccountCoverageGate'

function account(bucket: LedgerAccount['bucket'], overrides: Partial<LedgerAccount> = {}): LedgerAccount {
  return {
    id: bucket,
    name: bucket,
    bucket,
    kind: 'Bank',
    isArchived: false,
    remaining: 0,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
    ...overrides,
  }
}

describe('AccountCoverageGate', () => {
  it('says how many of the four buckets are already set up', () => {
    render(
      <AccountCoverageGate
        accounts={[account('Essentials'), account('Growth'), account('Rewards', { isArchived: true })]}
        currency="MYR"
        loading={false}
        hideSensitive={false}
        formatSensitive={value => String(value)}
        onAddAccount={vi.fn()}
        onUpdateAccount={vi.fn()}
        onRetry={vi.fn()}
        onSignOut={vi.fn()}
      />,
    )
    expect(screen.getByText('2 of 4 set up')).toBeTruthy()
  })


  it('offers Sign out, since the gate replaces the whole app shell', () => {
    const onSignOut = vi.fn()
    render(
      <AccountCoverageGate
        accounts={[]}
        currency="MYR"
        loading={false}
        hideSensitive={false}
        formatSensitive={value => String(value)}
        onAddAccount={vi.fn()}
        onUpdateAccount={vi.fn()}
        onRetry={vi.fn()}
        onSignOut={onSignOut}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))
    expect(onSignOut).toHaveBeenCalled()
  })
})
