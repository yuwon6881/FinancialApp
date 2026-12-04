import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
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

describe('BucketAccountGroup', () => {
  it('renders bucket name, balance, account rows, and Add account button', () => {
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
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onMoveMoney={vi.fn()}
      />,
    )

    expect(screen.getByText('Essentials')).toBeDefined()
    expect(screen.getByText('Everyday spending')).toBeDefined()
    expect(screen.getByText('Maybank Checking')).toBeDefined()
    expect(screen.getByText('Cash Wallet')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Add account' })).toBeDefined()
    expect(screen.getByRole('button', { name: 'Update balances' })).toBeDefined()
  })

  it('hides "Update balances" when there are fewer than two open accounts', () => {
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
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onMoveMoney={vi.fn()}
      />,
    )

    expect(screen.getByText('Only Checking')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Add account' })).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Update balances' })).toBeNull()
  })

  it('shows the Rewards split only when money is committed and masks its values', () => {
    const account = makeAccount({ bucket: 'Rewards', remaining: 1000 })
    const props = { bucket: 'Rewards' as const, description: 'Plans and treats', accounts: [account], allBucketAccounts: [account], currency: 'MYR', isDeleting: () => false, isSyncing: () => false, onAdd: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onMoveMoney: vi.fn() }
    const { rerender } = render(<BucketAccountGroup {...props} hideSensitive={false} rewardsAvailability={{ committed: 300, freeToSpend: 700 }} />)
    expect(screen.getByText('Reserved for bills and goals')).toBeTruthy()
    expect(screen.getByText('Free to spend')).toBeTruthy()
    expect(screen.getByText(/300.00/)).toBeTruthy()
    rerender(<BucketAccountGroup {...props} hideSensitive rewardsAvailability={{ committed: 300, freeToSpend: 700 }} />)
    expect(screen.queryByText(/300.00/)).toBeNull()
    rerender(<BucketAccountGroup {...props} hideSensitive={false} rewardsAvailability={{ committed: 0, freeToSpend: 1000 }} />)
    expect(screen.queryByText('Reserved for bills and goals')).toBeNull()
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
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onMoveMoney={vi.fn()}
      />,
    )

    expect(screen.getByText('No accounts added for Rewards yet.')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Add the first account' })).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Update balances' })).toBeNull()
  })
})

describe('BucketAccountGroup credit card rows', () => {
  const renderGroup = (card: LedgerAccount) => {
    const bank = makeAccount({ id: 'acc-bank', name: 'Main bank', remaining: 2000 })
    render(
      <BucketAccountGroup
        bucket="Essentials"
        description="Everyday spending"
        accounts={[bank, card]}
        allBucketAccounts={[bank, card]}
        currency="MYR"
        hideSensitive={false}
        isDeleting={() => false}
        isSyncing={() => false}
        onAdd={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onMoveMoney={vi.fn()}
      />,
    )
  }

  // A card charged past its limit has no credit left; a negative "available" reads as nonsense.
  it('says how far a card is over its limit instead of showing negative credit', () => {
    renderGroup(makeAccount({ id: 'acc-visa', name: 'Visa', kind: 'CreditCard', remaining: -5100, creditLimit: 5000 }))

    expect(screen.getByText(/Over limit by/)).toBeDefined()
    expect(screen.queryByText(/available of/)).toBeNull()
  })

  // An overpaid card owes nothing: the balance is the bank's money held on the card.
  it('labels an overpaid card as in credit', () => {
    renderGroup(makeAccount({ id: 'acc-visa', name: 'Visa', kind: 'CreditCard', remaining: 50, creditLimit: 5000 }))

    expect(screen.getByText(/In credit/)).toBeDefined()
    expect(screen.queryByText(/^Owed/)).toBeNull()
  })

  // With nothing owed the usage bar has no fill, so it only read as an empty strip across the block.
  it('shows the credit-used bar only while a card owes something', () => {
    renderGroup(makeAccount({ id: 'acc-visa', name: 'Visa', kind: 'CreditCard', remaining: 0, creditLimit: 4000 }))
    expect(screen.getByText('Available credit')).toBeDefined()
    expect(screen.queryByRole('progressbar', { name: 'Visa credit used' })).toBeNull()
  })

  it('shows the credit-used bar when a card owes money', () => {
    renderGroup(makeAccount({ id: 'acc-visa', name: 'Visa', kind: 'CreditCard', remaining: -280, creditLimit: 4000 }))
    expect(screen.getByRole('progressbar', { name: 'Visa credit used' })).toBeDefined()
  })

  it('offers Pay card only on an open card that owes something', () => {
    const onClearCard = vi.fn()
    const owing = makeAccount({ id: 'acc-visa', name: 'Visa', kind: 'CreditCard', remaining: -280 })
    const paid = makeAccount({ id: 'acc-amex', name: 'Amex', kind: 'CreditCard', remaining: 0 })
    render(
      <BucketAccountGroup
        bucket="Essentials"
        description="Everyday spending"
        accounts={[owing, paid]}
        allBucketAccounts={[owing, paid]}
        currency="MYR"
        hideSensitive={false}
        isDeleting={() => false}
        isSyncing={() => false}
        onAdd={vi.fn()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
        onMoveMoney={vi.fn()}
        onClearCard={onClearCard}
      />,
    )

    screen.getByRole('button', { name: 'Pay Visa' }).click()
    expect(onClearCard).toHaveBeenCalledWith(owing)
    expect(screen.queryByRole('button', { name: 'Pay Amex' })).toBeNull()
  })
})
