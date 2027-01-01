import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { AccountsSection } from './AccountsSection'

/** An account's actions are in the panel its line opens. */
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
    const form = { name: action === 'Edit Visa' ? 'Edit account' : 'Update Essentials balances' }
    expect(screen.getByRole('dialog', form)).toBeTruthy()
    rerender(<AccountsSection {...props} hideSensitive />)
    expect(screen.queryByRole('dialog', form)).toBeNull()
    expect(screen.queryByText(/280\.00/)).toBeNull()
    rerender(<AccountsSection {...props} />)
    expect(screen.queryByRole('dialog', form)).toBeNull()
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
  it('saves the balance the bank shows and leaves commitments and other accounts fixed', async () => {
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
    const editor = screen.getByRole('dialog', { name: 'Edit account' })
    fireEvent.change(within(editor).getByRole('textbox', { name: /^Balance today/ }), { target: { value: '787.25' } })
    expect(within(editor).getByText('Free to spend').parentElement?.textContent).toMatch(/565\.18.*300\.00/)
    fireEvent.click(within(editor).getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(onReconcileAccounts).toHaveBeenCalledWith(expect.objectContaining({
      expectedBucketTotal: 1152.43,
      expectedCommitted: 587.25,
      targets: expect.arrayContaining([
        expect.objectContaining({ id: 'main', target: 787.25 }),
        expect.objectContaining({ id: 'other', target: 100 }),
      ]),
    })))
  })

  it('holds Growth commitments aside too, and sends no held amount when money only comes in', async () => {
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
    const editor = screen.getByRole('dialog', { name: 'Edit account' })
    expect(within(editor).getByText('Free to spend').parentElement?.textContent).toMatch(/150\.00/)
    fireEvent.change(within(editor).getByRole('textbox', { name: /^Balance today/ }), { target: { value: '1100.00' } })
    fireEvent.click(within(editor).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(onReconcileAccounts).toHaveBeenCalledWith(expect.objectContaining({
      bucket: 'Growth',
      targets: [expect.objectContaining({ id: 'growth', target: 1100 })],
    })))
    expect(onReconcileAccounts.mock.calls[0][0]).not.toHaveProperty('expectedCommitted')
  })

  describe('Update balances', () => {
    const props = (onReconcileAccounts = vi.fn<React.ComponentProps<typeof AccountsSection>['onReconcileAccounts']>()) => ({
      accounts: [
        { id: 'bank', name: 'Bank', bucket: 'Essentials', kind: 'Bank', remaining: 1000, isArchived: false },
        { id: 'visa', name: 'Visa', bucket: 'Essentials', kind: 'CreditCard', remaining: -280, isArchived: false },
        { id: 'treats', name: 'Treats', bucket: 'Rewards', kind: 'Bank', remaining: 300, isArchived: false },
        { id: 'fund', name: 'Fund', bucket: 'Stability', kind: 'Bank', remaining: 5000, isArchived: false },
      ] as React.ComponentProps<typeof AccountsSection>['accounts'],
      currency: 'MYR', hideSensitive: false,
      onAddAccount: vi.fn(), onUpdateAccount: vi.fn(), onRequestDeleteAccount: vi.fn(), onReconcileAccounts,
    })
    const openAll = () => {
      fireEvent.click(screen.getByRole('button', { name: 'Update balances' }))
      return within(screen.getByRole('dialog', { name: 'Update balances' }))
    }

    it('changes balances across buckets in one go, one correction for each bucket that moved', () => {
      const all = props()
      render(<AccountsSection {...all} />)
      const sheet = openAll()
      expect(sheet.getByRole('button', { name: 'Save balance' })).toHaveProperty('disabled', true)
      fireEvent.change(sheet.getByLabelText('Current balance for Bank'), { target: { value: '950.50' } })
      fireEvent.change(sheet.getByLabelText('Amount owed for Visa'), { target: { value: '300.00' } })
      fireEvent.change(sheet.getByLabelText('Current balance for Treats'), { target: { value: '310.00' } })
      expect(sheet.getByText('3 balances changed')).toBeTruthy()
      fireEvent.click(sheet.getByRole('button', { name: 'Save 3 balances' }))

      const sent = all.onReconcileAccounts.mock.calls.map(([input]) => input)
      expect(sent.map(input => [input.bucket, input.expectedBucketTotal])).toEqual([['Essentials', 720], ['Rewards', 300]])
      expect(sent[0].targets.map(target => [target.id, target.target])).toEqual([['bank', 950.5], ['visa', -300]])
      expect(new Set(sent.map(input => input.operationId)).size).toBe(2)
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('says that raising the Stability fund counts towards what is owed back, only when it is raised', () => {
      render(<AccountsSection {...props()} />)
      const sheet = openAll()
      const note = () => sheet.queryByText(/also counts towards anything you still have to put back/)
      expect(note()).toBeNull()
      fireEvent.change(sheet.getByLabelText('Current balance for Fund'), { target: { value: '4900.00' } })
      expect(note()).toBeNull()
      fireEvent.change(sheet.getByLabelText('Current balance for Fund'), { target: { value: '5200.00' } })
      expect(note()).toBeTruthy()
    })

    it('puts a cleared field back to the recorded balance instead of saving zero', () => {
      render(<AccountsSection {...props()} />)
      const sheet = openAll()
      const field = sheet.getByLabelText('Current balance for Bank') as HTMLInputElement
      fireEvent.change(field, { target: { value: '' } })
      expect(sheet.getByText('No changes yet')).toBeTruthy()
      fireEvent.blur(field)
      expect(field.value).toBe('1000.00')
    })

    it('moves to the next account on Enter', () => {
      render(<AccountsSection {...props()} />)
      const sheet = openAll()
      const first = sheet.getByLabelText('Current balance for Bank')
      first.focus()
      fireEvent.keyDown(first, { key: 'Enter' })
      expect(document.activeElement).toBe(sheet.getByLabelText('Amount owed for Visa'))
    })

    it('keeps what was typed when the correction could not be queued', () => {
      const all = props(vi.fn(() => false))
      render(<AccountsSection {...all} />)
      const sheet = openAll()
      fireEvent.change(sheet.getByLabelText('Current balance for Bank'), { target: { value: '950.00' } })
      fireEvent.click(sheet.getByRole('button', { name: 'Save balance' }))
      expect((sheet.getByLabelText('Current balance for Bank') as HTMLInputElement).value).toBe('950.00')
    })

    it('says so when a balance moved while it was being typed over', () => {
      const all = props()
      const { rerender } = render(<AccountsSection {...all} />)
      const sheet = openAll()
      fireEvent.change(sheet.getByLabelText('Current balance for Bank'), { target: { value: '950.00' } })
      rerender(<AccountsSection {...all} accounts={all.accounts.map(account => account.id === 'bank' ? { ...account, remaining: 980 } : account)} />)
      expect(sheet.getByText(/changed to .*980\.00 while you were typing/)).toBeTruthy()
      expect((sheet.getByLabelText('Current balance for Bank') as HTMLInputElement).value).toBe('950.00')
    })
  })

  it('opens a new card with what is owed in one step and keeps its statement day', async () => {
    const onReconcileAccounts = vi.fn()
    const onUpdateAccount = vi.fn()
    const onAddAccount = vi.fn()
    render(<AccountsSection
      accounts={[{ id: 'bank', name: 'Bank', bucket: 'Essentials', kind: 'Bank', remaining: 1000, isArchived: false, createdAt: '', updatedAt: '' }]}
      currency="MYR" hideSensitive={false}
      onAddAccount={onAddAccount} onUpdateAccount={onUpdateAccount} onRequestDeleteAccount={vi.fn()} onReconcileAccounts={onReconcileAccounts}
    />)
    fireEvent.click(screen.getByRole('button', { name: 'Add account' }))
    const form = within(screen.getByRole('dialog', { name: 'Add account' }))
    fireEvent.change(form.getByPlaceholderText('Name this account'), { target: { value: 'Visa' } })
    fireEvent.click(form.getByRole('combobox', { name: 'Account type' }))
    fireEvent.click(screen.getByRole('option', { name: 'Credit card' }))
    fireEvent.change(form.getByLabelText(/Owed today/), { target: { value: '300.00' } })
    fireEvent.click(form.getByRole('combobox', { name: 'Day the statement closes' }))
    fireEvent.click(screen.getByRole('option', { name: '15th of the month' }))
    fireEvent.click(form.getByRole('button', { name: 'Add account' }))

    await waitFor(() => expect(onUpdateAccount).toHaveBeenCalled())
    const { targets } = onReconcileAccounts.mock.calls[0][0]
    expect(targets).toEqual([expect.objectContaining({ id: 'bank', target: 1000 }), expect.objectContaining({ name: 'Visa', kind: 'CreditCard', expectedCurrent: 0, target: -300 })])
    expect(onUpdateAccount).toHaveBeenCalledWith(targets[1].id, expect.objectContaining({ statementDay: 15 }))
    expect(onAddAccount).not.toHaveBeenCalled()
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
    expect(within(sheet).getByRole('alert').textContent).toMatch(/Growth needs .*850\.00 for its bills and goals, and this leaves it .*10\.00 short/)
    const save = within(sheet).getByRole('button', { name: 'Save balance' })
    expect(save).toHaveProperty('disabled', true)
    fireEvent.click(save)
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

  it('clears a local account filter and opens the account when a link leads to it', async () => {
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
      onClearHighlightedAccount: vi.fn(),
    }
    const { rerender } = render(<AccountsSection {...props} />)

    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter accounts' }), { target: { value: 'Travel' } })
    expect(screen.queryByText('Maybank')).toBeNull()

    rerender(<AccountsSection {...props} highlightedAccountId="acc-maybank" />)
    expect(screen.getByRole<HTMLInputElement>('searchbox', { name: 'Filter accounts' }).value).toBe('')
    expect(within(screen.getByRole('dialog', { name: 'Maybank' })).getByRole('button', { name: 'Edit Maybank' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Edit Travel cash' })).toBeNull()
    // The address forgets the account before the panel opens, or Back would close it and open it again.
    expect(props.onClearHighlightedAccount).toHaveBeenCalledTimes(1)

    // It stays open once the link is forgotten, and closes again by hand.
    rerender(<AccountsSection {...props} highlightedAccountId={null} />)
    expect(screen.getByRole('dialog', { name: 'Maybank' })).toBeTruthy()
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  describe('the panel an account opens', () => {
    type Account = React.ComponentProps<typeof AccountsSection>['accounts'][number]
    const bank = { id: 'bank', name: 'Bank', bucket: 'Essentials', kind: 'Bank', remaining: 2000, isArchived: false } as Account
    const visa = { id: 'visa', name: 'Visa', bucket: 'Essentials', kind: 'CreditCard', remaining: -280, creditLimit: 4000, isArchived: false } as Account
    const props = {
      accounts: [bank, visa], currency: 'MYR', hideSensitive: false,
      onAddAccount: vi.fn(), onUpdateAccount: vi.fn(), onRequestDeleteAccount: vi.fn(), onReconcileAccounts: vi.fn(), onSettleCard: vi.fn(),
    }

    it('shows one account at a time and follows its balance while open', () => {
      const { rerender } = render(<AccountsSection {...props} />)
      expect(screen.queryByRole('dialog')).toBeNull()
      openAccount('Visa')
      const panel = screen.getByRole('dialog', { name: 'Visa' })
      expect(panel.textContent).toMatch(/Owed.*280\.00/)
      expect(panel.textContent).not.toContain('2,000.00')
      rerender(<AccountsSection {...props} accounts={[bank, { ...visa, remaining: -95 }]} />)
      expect(panel.textContent).toMatch(/Owed.*95\.00/)
    })

    it('stays underneath while the account is edited, then shows what changed', async () => {
      render(<AccountsSection {...props} />)
      openAccount('Visa')
      fireEvent.click(screen.getByRole('button', { name: 'Edit Visa' }))
      expect(screen.getByRole('dialog', { name: 'Edit account' })).toBeTruthy()
      fireEvent.keyDown(document, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Edit account' })).toBeNull())
      expect(screen.getByRole('dialog', { name: 'Visa' })).toBeTruthy()
    })

    it('closes when its account is deleted and stays closed if the account comes back', async () => {
      const { rerender } = render(<AccountsSection {...props} />)
      openAccount('Visa')
      fireEvent.click(screen.getByRole('button', { name: 'Delete Visa' }))
      expect(props.onRequestDeleteAccount).toHaveBeenCalledWith('visa')
      rerender(<AccountsSection {...props} accounts={[bank]} />)
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
      rerender(<AccountsSection {...props} />)
      expect(screen.queryByRole('dialog')).toBeNull()
    })

    it('opens from a link that arrives before the accounts do', () => {
      const { rerender } = render(<AccountsSection {...props} accounts={[]} highlightedAccountId="visa" />)
      expect(screen.queryByRole('dialog')).toBeNull()
      rerender(<AccountsSection {...props} highlightedAccountId={null} />)
      expect(screen.getByRole('dialog', { name: 'Visa' })).toBeTruthy()
    })

    it.each(['Essentials', '1'])('opens nothing for a link to %s', target => {
      render(<AccountsSection {...props} accounts={[bank, { ...visa, id: '1' }]} highlightedAccountId={target} />)
      expect(screen.queryByRole('dialog')).toBeNull()
    })
  })
})
