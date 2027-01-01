import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { LedgerAccount } from '../../../types'
import { BucketAccountGroup } from './BucketAccountGroup'

const makeAccount = (partial: Partial<LedgerAccount>): LedgerAccount => ({
  id: 'acc-1',
  name: 'Everyday Checking',
  bucket: 'Essentials',
  kind: 'Bank',
  remaining: 1500,
  isArchived: false,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...partial,
})

const openMenu = (bucket: string) => fireEvent.click(screen.getByRole('button', { name: `More actions for ${bucket} accounts` }))

describe('BucketAccountGroup', () => {
  it('names the bucket with its total, lists its accounts, and keeps both bucket actions in one menu', () => {
    const acc1 = makeAccount({ id: 'acc-1', name: 'Maybank Checking', remaining: 2500 })
    const acc2 = makeAccount({ id: 'acc-2', name: 'Cash Wallet', kind: 'Cash', remaining: 300 })

    render(
      <BucketAccountGroup
        bucket="Essentials"
        description="Everyday spending"
        accounts={[acc1, acc2]}
        allBucketAccounts={[acc1, acc2]}
        currency="MYR"
        hideSensitive={false}
        isDeleting={() => false}
        isSyncing={() => false}
        onAdd={vi.fn()}
        onUpdateBalances={vi.fn()}
        onOpenAccount={vi.fn()}
      />,
    )

    expect(screen.getByRole('heading', { name: 'Essentials' })).toBeDefined()
    expect(screen.getByText(/2,800\.00/)).toBeDefined()
    expect(screen.getByText('Maybank Checking')).toBeDefined()
    expect(screen.getByText('Cash Wallet')).toBeDefined()
    openMenu('Essentials')
    expect(screen.getByRole('menuitem', { name: 'Add account' })).toBeDefined()
    expect(screen.getByRole('menuitem', { name: 'Update balances' })).toBeDefined()
  })

  it('offers "Update balances" for a bucket with a single account', () => {
    const acc1 = makeAccount({ id: 'acc-1', name: 'Only Checking', remaining: 1000 })

    render(
      <BucketAccountGroup
        bucket="Essentials"
        description="Everyday spending"
        accounts={[acc1]}
        allBucketAccounts={[acc1]}
        currency="MYR"
        hideSensitive={false}
        isDeleting={() => false}
        isSyncing={() => false}
        onAdd={vi.fn()}
        onUpdateBalances={vi.fn()}
        onOpenAccount={vi.fn()}
      />,
    )

    expect(screen.getByText('Only Checking')).toBeDefined()
    openMenu('Essentials')
    expect(screen.getByRole('menuitem', { name: 'Add account' })).toBeDefined()
    expect(screen.getByRole('menuitem', { name: 'Update balances' })).toBeDefined()
  })

  it('shows what a bucket holds back only when something does, and masks its values', () => {
    const account = makeAccount({ bucket: 'Rewards', remaining: 1000 })
    const props = { bucket: 'Rewards' as const, description: 'Plans and treats', accounts: [account], allBucketAccounts: [account], currency: 'MYR', isDeleting: () => false, isSyncing: () => false, onAdd: vi.fn(), onUpdateBalances: vi.fn(), onOpenAccount: vi.fn() }
    const tied = { goals: 200, bills: 100, free: 700, short: 0, commitments: ['Holiday'], held: [{ name: 'Holiday', amount: 200 }] }
    const { rerender } = render(<BucketAccountGroup {...props} hideSensitive={false} availability={tied} />)
    expect(screen.getByText('Set aside for Holiday')).toBeTruthy()
    expect(screen.getByText('Bills still due')).toBeTruthy()
    expect(screen.getByText('Free to spend')).toBeTruthy()
    expect(screen.getByText(/200.00/)).toBeTruthy()
    rerender(<BucketAccountGroup {...props} hideSensitive availability={tied} />)
    expect(screen.queryByText(/200.00/)).toBeNull()
    expect(screen.getByText('Set aside')).toBeTruthy()
    expect(screen.queryByText(/Holiday/)).toBeNull()
    rerender(<BucketAccountGroup {...props} hideSensitive={false} availability={{ goals: 0, bills: 0, free: 1000, short: 0, commitments: [], held: [] }} />)
    expect(screen.queryByText('Free to spend')).toBeNull()
  })

  it('names the commitments of any bucket and says when its balance falls short of them', () => {
    const account = makeAccount({ bucket: 'Stability', remaining: 300 })
    render(
      <BucketAccountGroup
        bucket="Stability"
        description="Safety net"
        accounts={[account]}
        allBucketAccounts={[account]}
        currency="MYR"
        hideSensitive={false}
        isDeleting={() => false}
        isSyncing={() => false}
        onAdd={vi.fn()}
        onUpdateBalances={vi.fn()}
        onOpenAccount={vi.fn()}
        availability={{
          goals: 500, bills: 0, free: 0, short: 200,
          commitments: ['Car service', 'Holiday', 'Laptop', 'Phone'],
          held: [
            { name: 'Car service', amount: 200 }, { name: 'Holiday', amount: 150 },
            { name: 'AVeryLongCommitmentNameWithNoSpacesAtAllThatKeepsGoing', amount: 100 }, { name: 'Phone', amount: 50 },
          ],
        }}
      />,
    )
    // Four names read as a count; opening it lists every one, a long name wrapping rather than cut.
    const summary = screen.getByText('Set aside for 4 commitments')
    expect(summary.closest('details')?.open).toBe(false)
    fireEvent.click(summary)
    expect(summary.closest('details')?.open).toBe(true)
    expect(screen.getByText('AVeryLongCommitmentNameWithNoSpacesAtAllThatKeepsGoing').className).toContain('overflow-wrap:anywhere')
    expect(screen.getByText(/150\.00/)).toBeTruthy()
    expect(screen.queryByText('Bills still due')).toBeNull()
    expect(screen.getByText('Short')).toBeTruthy()
    expect(screen.getByText('Add money to Stability to cover what it holds back.')).toBeTruthy()
  })

  it('renders empty dashed state when bucket has no accounts', () => {
    render(
      <BucketAccountGroup
        bucket="Rewards"
        description="Plans and treats"
        accounts={[]}
        allBucketAccounts={[]}
        currency="MYR"
        hideSensitive={false}
        isDeleting={() => false}
        isSyncing={() => false}
        onAdd={vi.fn()}
        onUpdateBalances={vi.fn()}
        onOpenAccount={vi.fn()}
      />,
    )

    expect(screen.getByText('No accounts added for Rewards yet.')).toBeDefined()
    expect(screen.getByText('Plans and treats')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Add the first account' })).toBeDefined()
    expect(screen.queryByRole('button', { name: /More actions/ })).toBeNull()
  })

  it('keeps an account to one line that opens the rest in a panel', () => {
    const visa = makeAccount({ id: 'acc-visa', name: 'Visa', kind: 'CreditCard', remaining: -5100, creditLimit: 5000 })
    const onOpenAccount = vi.fn()
    const props = { bucket: 'Essentials' as const, description: 'Everyday spending', accounts: [visa], allBucketAccounts: [visa], currency: 'MYR', isDeleting: () => false, isSyncing: () => false, onAdd: vi.fn(), onUpdateBalances: vi.fn(), onOpenAccount }
    const { rerender } = render(<BucketAccountGroup {...props} hideSensitive={false} />)
    const line = screen.getByRole('button', { name: 'Details for Visa' })
    // It opens a dialog, so nothing on the page is announced as growing or shrinking.
    expect(line.getAttribute('aria-haspopup')).toBe('dialog')
    expect(line.hasAttribute('aria-expanded')).toBe(false)
    expect(screen.getByText('over its limit')).toBeDefined()
    expect(screen.getByText('Owed')).toBeDefined()
    fireEvent.click(line)
    expect(onOpenAccount).toHaveBeenCalledWith('acc-visa')
    expect(screen.queryByText('Credit limit')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Edit Visa' })).toBeNull()

    // Hidden balances take the status that was read from the balance with them.
    rerender(<BucketAccountGroup {...props} hideSensitive />)
    expect(screen.queryByText(/over its limit/)).toBeNull()
    expect(screen.queryByText(/5,100/)).toBeNull()
  })
})
