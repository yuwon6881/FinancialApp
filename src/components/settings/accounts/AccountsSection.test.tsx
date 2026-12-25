import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AccountsSection } from './AccountsSection'

/** An account's actions are inside its line. */
const openAccount = (name: string) => fireEvent.click(screen.getByRole('button', { name: `Details for ${name}` }))
const openUpdateBalances = (bucket: string) => {
  fireEvent.click(screen.getByRole('button', { name: `More actions for ${bucket} accounts` }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Update balances' }))
}

describe('AccountsSection', () => {
  it.each(['Edit Visa', 'Update balances'])('removes %s money fields when sensitive mode turns on', action => {
    const props = {
      accounts: [
        { id: 'visa', name: 'Visa', bucket: 'Essentials', kind: 'CreditCard', remaining: -280, creditLimit: 4000, isArchived: false },
        { id: 'bank', name: 'Bank', bucket: 'Essentials', kind: 'Bank', remaining: 2000, isArchived: false },
      ] as React.ComponentProps<typeof AccountsSection>['accounts'],
      currency: 'MYR', hideSensitive: false,
      onAddAccount: vi.fn(), onUpdateAccount: vi.fn(), onRequestDeleteAccount: vi.fn(), onReconcileAccounts: vi.fn(),
    }
    const { rerender } = render(<AccountsSection {...props} />)
    if (action === 'Update balances') openUpdateBalances('Essentials')
    else {
      openAccount('Visa')
      fireEvent.click(screen.getByRole('button', { name: action }))
    }
    expect(screen.getByRole('dialog')).toBeTruthy()
    rerender(<AccountsSection {...props} hideSensitive />)
    expect(screen.queryByRole('dialog')).toBeNull()
    rerender(<AccountsSection {...props} />)
    expect(screen.queryByRole('dialog')).toBeNull()
  })
  it('removes an open payment sheet when sensitive mode turns on', () => {
    const props = {
      accounts: [
        { id: 'visa', name: 'Visa', bucket: 'Essentials', kind: 'CreditCard', remaining: -280, isArchived: false },
        { id: 'bank', name: 'Bank', bucket: 'Essentials', kind: 'Bank', remaining: 2000, isArchived: false },
      ] as React.ComponentProps<typeof AccountsSection>['accounts'],
      currency: 'MYR', hideSensitive: false,
      onAddAccount: vi.fn(), onUpdateAccount: vi.fn(), onRequestDeleteAccount: vi.fn(),
      onReconcileAccounts: vi.fn(), onSettleCard: vi.fn(),
    }
    const { rerender } = render(<AccountsSection {...props} />)
    openAccount('Visa')
    fireEvent.click(screen.getByRole('button', { name: 'Pay Visa' }))
    expect(screen.getByRole('dialog', { name: 'Pay card' })).toBeTruthy()
    rerender(<AccountsSection {...props} hideSensitive />)
    expect(screen.queryByRole('dialog', { name: 'Pay card' })).toBeNull()
    expect(props.onSettleCard).not.toHaveBeenCalled()
    rerender(<AccountsSection {...props} />)
    expect(screen.queryByRole('dialog', { name: 'Pay card' })).toBeNull()
  })
  it('edits free Rewards money and leaves commitments and other account balances fixed', async () => {
    const onReconcileAccounts = vi.fn()
    render(<AccountsSection
      accounts={[
        { id: 'main', name: 'Rewards bank', bucket: 'Rewards', kind: 'Bank', remaining: 1052.43, isArchived: false, createdAt: '', updatedAt: '' },
        { id: 'other', name: 'Rewards cash', bucket: 'Rewards', kind: 'Cash', remaining: 100, isArchived: false, createdAt: '', updatedAt: '' },
      ]}
      savingsGoals={[{
        id: 1, name: 'Car service', targetAmount: 500, earmarkedAmount: 487.25, fundingBucket: 'Rewards',
        status: 'active', priority: 'Medium', targetDate: '2027-03-01',
        isRecurring: false, recurrenceMonths: 12, cycleFundedAmount: 0, createdAt: '',
      }]}
      bucketPending={{ Essentials: 0, Growth: 0, Stability: 0, Rewards: 100 }}
      currency="MYR"
      hideSensitive={false}
      onAddAccount={vi.fn()}
      onUpdateAccount={vi.fn()}
      onRequestDeleteAccount={vi.fn()}
      onReconcileAccounts={onReconcileAccounts}
    />)

    openAccount('Rewards bank')
    fireEvent.click(screen.getByRole('button', { name: 'Edit Rewards bank' }))
    const editor = screen.getByRole('dialog', { name: 'Edit Rewards account' })
    const free = within(editor).getByRole('textbox', { name: /^Free to spend/ }) as HTMLInputElement
    expect(free.value).toBe('565.18')
    expect(within(editor).getByText('Committed')).toBeTruthy()
    expect(within(editor).queryByRole('textbox', { name: /^Balance today/ })).toBeNull()

    fireEvent.change(free, { target: { value: '300.00' } })
    fireEvent.click(within(editor).getByRole('button', { name: 'Save changes' }))
    const review = await screen.findByRole('dialog', { name: 'Confirm balance correction' })
    expect(within(review).getByText('New free to spend')).toBeTruthy()
    fireEvent.click(within(review).getByRole('button', { name: 'Apply balance correction' }))

    await waitFor(() => expect(onReconcileAccounts).toHaveBeenCalledWith(expect.objectContaining({
      expectedBucketTotal: 1152.43,
      expectedCommitted: 587.25,
      targets: expect.arrayContaining([
        expect.objectContaining({ id: 'main', target: 787.25 }),
        expect.objectContaining({ id: 'other', target: 100 }),
      ]),
    })))
  })

  // Commitments can be funded from any bucket, so a Growth account a commitment holds money in is
  // edited the way Rewards is: what is committed stays put and the user edits free money.
  it('keeps a Growth commitment fixed and edits free Growth money', async () => {
    const onReconcileAccounts = vi.fn()
    render(<AccountsSection
      accounts={[
        { id: 'growth', name: 'Brokerage cash', bucket: 'Growth', kind: 'Bank', remaining: 1000, isArchived: false, createdAt: '', updatedAt: '' },
      ]}
      savingsGoals={[{
        id: 2, name: 'House deposit', targetAmount: 5000, earmarkedAmount: 800, fundingBucket: 'Growth',
        status: 'active', priority: 'Medium', targetDate: '2028-01-01',
        isRecurring: false, recurrenceMonths: 12, cycleFundedAmount: 0, createdAt: '',
      }]}
      bucketPending={{ Essentials: 0, Growth: 50, Stability: 0, Rewards: 0 }}
      currency="MYR"
      hideSensitive={false}
      onAddAccount={vi.fn()}
      onUpdateAccount={vi.fn()}
      onRequestDeleteAccount={vi.fn()}
      onReconcileAccounts={onReconcileAccounts}
    />)

    openAccount('Brokerage cash')
    fireEvent.click(screen.getByRole('button', { name: 'Edit Brokerage cash' }))
    const editor = screen.getByRole('dialog', { name: 'Edit Growth account' })
    const free = within(editor).getByRole('textbox', { name: /^Free to spend/ }) as HTMLInputElement
    expect(free.value).toBe('150.00')
    expect(within(editor).getByText(/in commitments · .* in pending bills/)).toBeTruthy()
    expect(within(editor).queryByRole('textbox', { name: /^Balance today/ })).toBeNull()

    fireEvent.change(free, { target: { value: '50.00' } })
    fireEvent.click(within(editor).getByRole('button', { name: 'Save changes' }))
    const review = await screen.findByRole('dialog', { name: 'Confirm balance correction' })
    fireEvent.click(within(review).getByRole('button', { name: 'Apply balance correction' }))
    await waitFor(() => expect(onReconcileAccounts).toHaveBeenCalledWith(expect.objectContaining({
      bucket: 'Growth',
      expectedCommitted: 850,
      targets: [expect.objectContaining({ id: 'growth', target: 900 })],
    })))
  })

  it('will not let Update balances spend what a commitment and its bills hold', () => {
    const onReconcileAccounts = vi.fn()
    render(<AccountsSection
      accounts={[
        { id: 'growth', name: 'Brokerage cash', bucket: 'Growth', kind: 'Bank', remaining: 900, isArchived: false, createdAt: '', updatedAt: '' },
        { id: 'jar', name: 'Growth jar', bucket: 'Growth', kind: 'Cash', remaining: 100, isArchived: false, createdAt: '', updatedAt: '' },
      ]}
      savingsGoals={[{
        id: 2, name: 'House deposit', targetAmount: 5000, earmarkedAmount: 800, fundingBucket: 'Growth',
        status: 'active', priority: 'Medium', targetDate: '2028-01-01',
        isRecurring: false, recurrenceMonths: 12, cycleFundedAmount: 0, createdAt: '',
      }]}
      bucketPending={{ Essentials: 0, Growth: 50, Stability: 0, Rewards: 0 }}
      currency="MYR"
      hideSensitive={false}
      onAddAccount={vi.fn()}
      onUpdateAccount={vi.fn()}
      onRequestDeleteAccount={vi.fn()}
      onReconcileAccounts={onReconcileAccounts}
    />)

    openUpdateBalances('Growth')
    const sheet = screen.getByRole('dialog')
    fireEvent.change(within(sheet).getByLabelText(/Current balance for Brokerage cash/), { target: { value: '740.00' } })
    fireEvent.click(within(sheet).getByRole('button', { name: 'Review changes' }))

    expect(within(sheet).getByRole('alert').textContent).toMatch(/850\.00 of Growth/)
    expect(screen.queryByRole('dialog', { name: 'Confirm bucket adjustment' })).toBeNull()
    expect(onReconcileAccounts).not.toHaveBeenCalled()
  })

  it('edits the balance directly in a bucket no commitment holds money in', () => {
    render(<AccountsSection
      accounts={[
        { id: 'bank', name: 'Bank', bucket: 'Essentials', kind: 'Bank', remaining: 1000, isArchived: false, createdAt: '', updatedAt: '' },
      ]}
      bucketPending={{ Essentials: 300, Growth: 0, Stability: 0, Rewards: 0 }}
      currency="MYR"
      hideSensitive={false}
      onAddAccount={vi.fn()}
      onUpdateAccount={vi.fn()}
      onRequestDeleteAccount={vi.fn()}
      onReconcileAccounts={vi.fn()}
    />)

    openAccount('Bank')
    fireEvent.click(screen.getByRole('button', { name: 'Edit Bank' }))
    const editor = screen.getByRole('dialog', { name: 'Edit account' })
    expect(within(editor).getByRole('textbox', { name: /^Balance today/ })).toBeTruthy()
    expect(within(editor).queryByRole('textbox', { name: /^Free to spend/ })).toBeNull()
  })

  it('clears a local account filter and opens the account when a link leads to it', () => {
    const accounts = [
      { id: 'acc-maybank', name: 'Maybank', bucket: 'Essentials', kind: 'Bank', remaining: 100, isArchived: false },
      { id: 'acc-cash', name: 'Travel cash', bucket: 'Rewards', kind: 'Cash', remaining: 20, isArchived: false },
    ] as React.ComponentProps<typeof AccountsSection>['accounts']
    const props = {
      accounts,
      currency: 'MYR',
      hideSensitive: false,
      onAddAccount: vi.fn(),
      onUpdateAccount: vi.fn(),
      onRequestDeleteAccount: vi.fn(),
      onReconcileAccounts: vi.fn(),
    }
    const { rerender } = render(<AccountsSection {...props} />)

    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter accounts' }), { target: { value: 'Travel' } })
    expect(screen.queryByText('Maybank')).toBeNull()

    rerender(<AccountsSection {...props} highlightedAccountId="acc-maybank" />)
    expect(screen.getByText('Maybank')).toBeTruthy()
    expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Filter accounts' }).value).toBe('')
    expect(screen.getByRole('button', { name: 'Edit Maybank' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Edit Travel cash' })).toBeNull()

    // It stays open once the highlight fades, and closes again by hand.
    rerender(<AccountsSection {...props} highlightedAccountId={null} />)
    expect(screen.getByRole('button', { name: 'Edit Maybank' })).toBeTruthy()
    openAccount('Maybank')
    expect(screen.getByRole('button', { name: 'Edit Maybank' }).closest('[inert]')).toBeTruthy()
  })
})
