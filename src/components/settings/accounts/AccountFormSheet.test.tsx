import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { LedgerAccount } from '../../../types'
import { AccountFormSheet } from './AccountFormSheet'
const mockAccount: LedgerAccount = {
  id: 'acct-1',
  name: 'Checking',
  bucket: 'Essentials',
  kind: 'Bank',
  isArchived: false,
  remaining: 150,
  createdAt: '2026-08-01T00:00:00.000Z',
  updatedAt: '2026-08-01T00:00:00.000Z',
}

const mockArchivedAccount: LedgerAccount = {
  ...mockAccount,
  id: 'acct-2',
  name: 'Closed Checking',
  isArchived: true,
}

describe('AccountFormSheet', () => {
  // The server holds account names unique per user and answers a clash with a 409. Account writes
  // are queued, so that verdict lands long after this sheet has closed -- and during the first-run
  // coverage gate there is no toast surface mounted to carry it at all, which is how a duplicate
  // name became a form that appeared to do nothing.
  it('refuses a name another account already uses, without dispatching a save', () => {
    const onSave = vi.fn()
    const onClose = vi.fn()
    render(
      <AccountFormSheet
        isOpen={true}
        account={null}
        existingAccounts={[mockAccount]}
        currency="MYR"
        onClose={onClose}
        onSave={onSave}
      />,
    )

    // Case and surrounding space must not sneak past a check the server makes case-insensitively.
    fireEvent.change(screen.getByPlaceholderText('Name this account'), { target: { value: '  checking ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add account' }))

    expect(screen.getByText('An account with this name already exists. Pick another name.')).toBeDefined()
    expect(onSave).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
  })

  it('points a clash with a closed account at reopening it', () => {
    const onSave = vi.fn()
    render(
      <AccountFormSheet
        isOpen={true}
        account={null}
        existingAccounts={[mockArchivedAccount]}
        currency="MYR"
        onClose={vi.fn()}
        onSave={onSave}
      />,
    )

    fireEvent.change(screen.getByPlaceholderText('Name this account'), { target: { value: 'Closed Checking' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add account' }))

    // A closed account still owns its name server-side, so "pick another name" would be a dead end
    // when the thing the user actually wants is the Reopen path the gate already offers.
    expect(screen.getByText(/already exists as a closed account/)).toBeDefined()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('lets an account keep its own name while editing', async () => {
    const onSave = vi.fn()
    render(
      <AccountFormSheet
        isOpen={true}
        account={mockAccount}
        existingAccounts={[mockAccount]}
        currency="MYR"
        onClose={vi.fn()}
        onSave={onSave}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(onSave).toHaveBeenCalled())
  })

  it('validates required name field before submitting', () => {
    const onSave = vi.fn()
    render(
      <AccountFormSheet
        isOpen={true}
        account={null}
        currency="MYR"
        onClose={vi.fn()}
        onSave={onSave}
      />,
    )

    const saveBtn = screen.getByRole('button', { name: 'Add account' })
    fireEvent.click(saveBtn)

    expect(screen.getByText('Enter an account name.')).toBeDefined()
    expect(onSave).not.toHaveBeenCalled()
  })

  it('submits a valid new account', async () => {
    const onSave = vi.fn()
    const onClose = vi.fn()
    render(
      <AccountFormSheet
        isOpen={true}
        account={null}
        defaultBucket="Stability"
        currency="MYR"
        onClose={onClose}
        onSave={onSave}
      />,
    )

    const nameInput = screen.getByPlaceholderText('Name this account')
    fireEvent.change(nameInput, { target: { value: 'High Yield Savings' } })

    const saveBtn = screen.getByRole('button', { name: 'Add account' })
    fireEvent.click(saveBtn)

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(onSave).toHaveBeenCalledWith({
      name: 'High Yield Savings',
      bucket: 'Stability',
      kind: 'Bank',
      openingAmount: 0,
      targetBalance: undefined,
      isArchived: false,
    })
  })

  it('populates fields when editing an existing account and allows archiving with unchanged balance', async () => {
    const onSave = vi.fn()
    const onClose = vi.fn()
    render(
      <AccountFormSheet
        isOpen={true}
        account={mockAccount}
        currency="MYR"
        onClose={onClose}
        onSave={onSave}
      />,
    )

    expect(screen.getByDisplayValue('Checking')).toBeDefined()
    expect(screen.getByText('Balance unchanged')).toBeDefined()

    const archiveCheckbox = screen.getByLabelText(/Mark account as closed/i)
    fireEvent.click(archiveCheckbox)

    const saveBtn = screen.getByRole('button', { name: 'Save changes' })
    fireEvent.click(saveBtn)

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(onSave).toHaveBeenCalledWith({
      name: 'Checking',
      bucket: 'Essentials',
      kind: 'Bank',
      openingAmount: undefined,
      targetBalance: undefined,
      isArchived: true,
    })
  })

  // A bill settled from a bank account can leave it below zero. That balance is real and has to
  // stay editable around (a rename, a kind change between non-card kinds), but it cannot be typed
  // in as a new amount and the account cannot be closed while it hides a shortfall.
  describe('an overdrawn non-card account', () => {
    const overdrawn: LedgerAccount = { ...mockAccount, remaining: -50 }

    it('saves a rename while keeping its balance below zero', async () => {
      const onSave = vi.fn()
      render(
        <AccountFormSheet isOpen={true} account={overdrawn} currency="MYR" onClose={vi.fn()} onSave={onSave} />,
      )

      expect(screen.getByText('Balance unchanged')).toBeDefined()
      fireEvent.change(screen.getByDisplayValue('Checking'), { target: { value: 'Everyday' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

      await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
        name: 'Everyday',
        targetBalance: undefined,
        isArchived: false,
      })))
      expect(screen.queryByText('Account balance cannot be negative.')).toBeNull()
    })

    it('still refuses a different negative balance', () => {
      const onSave = vi.fn()
      render(
        <AccountFormSheet isOpen={true} account={overdrawn} currency="MYR" onClose={vi.fn()} onSave={onSave} />,
      )

      fireEvent.change(screen.getByDisplayValue('-50.00'), { target: { value: '-20' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

      expect(screen.getByText('Account balance cannot be negative.')).toBeDefined()
      expect(onSave).not.toHaveBeenCalled()
    })

    it('cannot be closed until it is back to zero', () => {
      render(
        <AccountFormSheet isOpen={true} account={overdrawn} currency="MYR" onClose={vi.fn()} onSave={vi.fn()} />,
      )

      expect(screen.getByText('Bring this account back to zero before closing it.')).toBeDefined()
      expect((screen.getByLabelText(/Mark account as closed/i) as HTMLInputElement).disabled).toBe(true)
    })
  })

  it('locks bucket select and closed checkbox when balance is changed in edit mode', async () => {
    const onSave = vi.fn()
    const onClose = vi.fn()
    render(
      <AccountFormSheet
        isOpen={true}
        account={mockAccount}
        bucketAccounts={[mockAccount]}
        bucketTotal={150}
        currency="MYR"
        onClose={onClose}
        onSave={onSave}
      />,
    )

    const balanceInput = screen.getByLabelText(/Balance today \(MYR\)/i)
    fireEvent.change(balanceInput, { target: { value: '25000' } }) // 250.00

    expect(screen.getByText(/Was .*150\.00 · Essentials total becomes .*250\.00/i)).toBeDefined()
    expect(screen.getByText('Move this account to another bucket on its own, then correct the balance.')).toBeDefined()
    expect(screen.getByText('Save the balance correction first.')).toBeDefined()

    const saveBtn = screen.getByRole('button', { name: 'Save changes' })
    fireEvent.click(saveBtn)

    await waitFor(() => expect(onClose).toHaveBeenCalledOnce())
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
      targetBalance: 250,
    }))
  })

  it('disables balance input and shows reopen hint for an archived account', () => {
    render(
      <AccountFormSheet
        isOpen={true}
        account={mockArchivedAccount}
        currency="MYR"
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    )

    const balanceInput = screen.getByLabelText(/Balance today \(MYR\)/i) as HTMLInputElement
    expect(balanceInput.disabled).toBe(true)
    expect(screen.getByText('Reopen this account to correct its balance.')).toBeDefined()
  })

  it('omits the redundant separation note in both Essentials and Growth', () => {
    const { rerender } = render(
      <AccountFormSheet
        isOpen={true}
        account={null}
        defaultBucket="Essentials"
        currency="MYR"
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    )

    expect(screen.queryByText(/Growth is kept separate/i)).toBeNull()

    rerender(
      <AccountFormSheet
        isOpen={true}
        account={null}
        defaultBucket="Growth"
        currency="MYR"
        onClose={vi.fn()}
        onSave={vi.fn()}
      />,
    )

    expect(screen.queryByText(/Growth is kept separate/i)).toBeNull()
  })

  describe('credit cards', () => {
    const mockCard: LedgerAccount = {
      ...mockAccount,
      id: 'acct-visa',
      name: 'Visa',
      kind: 'CreditCard',
      remaining: -300,
      creditLimit: 5000,
    }

    // An overpaid card sits above zero, so its "owed" field reads as a negative amount. Keeping
    // that balance must stay saveable, and a correction must say what it changes from.
    it('saves an in-credit card unchanged and describes a correction from its credit', async () => {
      const onSave = vi.fn()
      const inCredit: LedgerAccount = { ...mockCard, remaining: 50 }
      render(
        <AccountFormSheet isOpen={true} account={inCredit} currency="MYR" onClose={vi.fn()} onSave={onSave} />,
      )

      const owedInput = screen.getByLabelText(/Owed today \(MYR\)/i) as HTMLInputElement
      expect(owedInput.value).toBe('-50.00')
      fireEvent.change(screen.getByDisplayValue('Visa'), { target: { value: 'Visa Platinum' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
      await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
        name: 'Visa Platinum',
        targetBalance: undefined,
      })))
      expect(screen.queryByText('Account balance cannot be negative.')).toBeNull()

      fireEvent.change(owedInput, { target: { value: '0' } })
      expect(screen.getByText(/Was .*50\.00 in credit/)).toBeDefined()
    })

    // Not only Rewards: an Essentials card still owing gets the reason, not a generic sign error.
    it('explains why an owing Essentials card cannot become a bank account', () => {
      const onSave = vi.fn()
      render(
        <AccountFormSheet isOpen={true} account={mockCard} currency="MYR" onClose={vi.fn()} onSave={onSave} />,
      )

      fireEvent.click(screen.getByRole('combobox', { name: 'Account type' }))
      fireEvent.click(screen.getByRole('option', { name: 'Bank account' }))
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

      expect(screen.getByText('Pay off what is owed on this card before changing its account type.')).toBeDefined()
      expect(screen.queryByText('Account balance cannot be negative.')).toBeNull()
      expect(onSave).not.toHaveBeenCalled()
    })

    // The field reads as what is owed, so a positive entry is stored as a negative balance.
    it('opens a card with what is owed and its limit', async () => {
      const onSave = vi.fn()
      render(
        <AccountFormSheet
          isOpen={true}
          account={null}
          defaultKind="CreditCard"
          currency="MYR"
          onClose={vi.fn()}
          onSave={onSave}
        />,
      )

      fireEvent.change(screen.getByPlaceholderText('Name this account'), { target: { value: 'Visa' } })
      fireEvent.change(screen.getByLabelText(/Owed today \(MYR\)/i), { target: { value: '30000' } })
      fireEvent.change(screen.getByLabelText(/Credit limit \(MYR\)/i), { target: { value: '500000' } })
      fireEvent.click(screen.getByRole('button', { name: 'Add account' }))

      await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
        kind: 'CreditCard',
        openingAmount: -300,
        creditLimit: 5000,
      })))
    })

    it('shows the owed amount when editing and saves a new one as a negative balance', async () => {
      const onSave = vi.fn()
      render(
        <AccountFormSheet
          isOpen={true}
          account={mockCard}
          bucketAccounts={[mockAccount, mockCard]}
          currency="MYR"
          onClose={vi.fn()}
          onSave={onSave}
        />,
      )

      const owedInput = screen.getByLabelText(/Owed today \(MYR\)/i) as HTMLInputElement
      expect(owedInput.value).toBe('300.00')
      fireEvent.change(owedInput, { target: { value: '25000' } })
      expect(screen.getByText(/Was .*300\.00 owed/)).toBeDefined()
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

      await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
        targetBalance: -250,
        creditLimit: 5000,
      })))
    })

    it('keeps the recorded statement day when saving, and sends none for a card without one', async () => {
      const onSave = vi.fn()
      const { rerender } = render(
        <AccountFormSheet isOpen={true} account={{ ...mockCard, statementDay: 15 }} currency="MYR" onClose={vi.fn()} onSave={onSave} />,
      )
      expect(screen.getByText('15th of the month')).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
      await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ statementDay: 15 })))

      rerender(<AccountFormSheet isOpen={true} account={{ ...mockCard, id: 'acct-amex' }} currency="MYR" onClose={vi.fn()} onSave={onSave} />)
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
      await waitFor(() => expect(onSave).toHaveBeenLastCalledWith(expect.objectContaining({ statementDay: null })))
    })

    it('will not close a card that still owes money', () => {
      render(
        <AccountFormSheet
          isOpen={true}
          account={mockCard}
          currency="MYR"
          onClose={vi.fn()}
          onSave={vi.fn()}
        />,
      )

      const archive = screen.getByLabelText(/Mark account as closed/i) as HTMLInputElement
      expect(archive.disabled).toBe(true)
      expect(screen.getByText('Pay off this card before closing it.')).toBeDefined()
    })

    it('rejects a limit of zero', () => {
      const onSave = vi.fn()
      render(
        <AccountFormSheet
          isOpen={true}
          account={mockCard}
          currency="MYR"
          onClose={vi.fn()}
          onSave={onSave}
        />,
      )

      fireEvent.change(screen.getByLabelText(/Credit limit \(MYR\)/i), { target: { value: '0' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

      expect(screen.getByText('Enter a credit limit above zero, or leave it blank.')).toBeDefined()
      expect(onSave).not.toHaveBeenCalled()
    })
  })

  describe('Rewards editing', () => {
    const mockRewardsBank: LedgerAccount = {
      ...mockAccount,
      id: 'acct-ryt',
      name: 'RYT Reward',
      bucket: 'Rewards',
      kind: 'Bank',
      remaining: 1052.43,
    }
    const mockRewardsCash: LedgerAccount = {
      ...mockAccount,
      id: 'acct-rewards-cash',
      name: 'Rewards cash',
      bucket: 'Rewards',
      kind: 'Cash',
      remaining: 100,
    }

    it('renders Committed as fixed with breakdown, allows editing Free to spend, and previews account + pool totals', async () => {
      const onSave = vi.fn()
      render(
        <AccountFormSheet
          isOpen={true}
          account={mockRewardsBank}
          bucketAccounts={[mockRewardsBank, mockRewardsCash]}
          bucketTotal={1152.43}
          splitsCommitted
          availability={{ committed: 487.25, freeToSpend: 665.18 }}
          breakdown={{ goals: 400, bills: 87.25 }}
          currency="MYR"
          onClose={vi.fn()}
          onSave={onSave}
        />,
      )

      expect(screen.getByRole('dialog', { name: 'Edit Rewards account' })).toBeDefined()
      expect(screen.getByText('Fixed')).toBeDefined()
      expect(screen.getByText(/400\.00 in commitments · .*87\.25 in pending bills/)).toBeDefined()
      expect(screen.getByText('Other Rewards account')).toBeDefined()
      expect(screen.getByText(/100\.00 \(unchanged\)/)).toBeDefined()
      expect(screen.queryByLabelText(/Balance today/i)).toBeNull()

      const freeInput = screen.getByRole('textbox', { name: /^Free to spend/ }) as HTMLInputElement
      expect(freeInput.value).toBe('665.18')

      fireEvent.change(freeInput, { target: { value: '300.00' } })
      expect(screen.getByText(/Was .*665\.18 · −.*365\.18 on RYT Reward/)).toBeDefined()

      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
      await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({
        targetBalance: 687.25,
        expectedCommitted: 487.25,
      })))
    })

    it('rejects a Free to spend reduction larger than the selected Rewards account holds', () => {
      const onSave = vi.fn()
      render(
        <AccountFormSheet
          isOpen={true}
          account={mockRewardsCash}
          bucketAccounts={[mockRewardsBank, mockRewardsCash]}
          bucketTotal={1152.43}
          splitsCommitted
          availability={{ committed: 487.25, freeToSpend: 665.18 }}
          currency="MYR"
          onClose={vi.fn()}
          onSave={onSave}
        />,
      )

      const freeInput = screen.getByRole('textbox', { name: /^Free to spend/ })
      fireEvent.change(freeInput, { target: { value: '400.00' } })
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

      expect(screen.getByText(/This account does not hold enough to make that correction/)).toBeDefined()
      expect(onSave).not.toHaveBeenCalled()
    })

    it('shows shortfall guidance when commitments exceed Rewards balance', () => {
      render(
        <AccountFormSheet
          isOpen={true}
          account={{ ...mockRewardsBank, remaining: 300 }}
          bucketAccounts={[{ ...mockRewardsBank, remaining: 300 }]}
          bucketTotal={300}
          splitsCommitted
          availability={{ committed: 500, freeToSpend: 0 }}
          currency="MYR"
          onClose={vi.fn()}
          onSave={vi.fn()}
        />,
      )

      expect(screen.getByText(/Commitments and bills exceed Rewards by .*200\.00/)).toBeDefined()
    })

    it('blocks changing an owing Rewards credit card to Bank with a clear error', () => {
      const onSave = vi.fn()
      const rewardsCard: LedgerAccount = {
        ...mockAccount,
        id: 'acct-rewards-card',
        name: 'Rewards Card',
        bucket: 'Rewards',
        kind: 'CreditCard',
        remaining: -200,
      }
      render(
        <AccountFormSheet
          isOpen={true}
          account={rewardsCard}
          bucketAccounts={[mockRewardsBank, rewardsCard]}
          bucketTotal={852.43}
          splitsCommitted
          availability={{ committed: 300, freeToSpend: 552.43 }}
          currency="MYR"
          onClose={vi.fn()}
          onSave={onSave}
        />,
      )

      expect(screen.getByText(/Owed .*200\.00/)).toBeDefined()
      fireEvent.click(screen.getByRole('combobox', { name: 'Account type' }))
      fireEvent.click(screen.getByRole('option', { name: 'Bank account' }))
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

      expect(screen.getByText('Pay off what is owed on this card before changing its account type.')).toBeDefined()
      expect(onSave).not.toHaveBeenCalled()
    })

    it('lets an overdrawn Rewards bank account save without calling it a card', async () => {
      const onSave = vi.fn()
      const overdrawnBank: LedgerAccount = { ...mockRewardsBank, remaining: -40 }
      render(
        <AccountFormSheet
          isOpen={true}
          account={overdrawnBank}
          bucketAccounts={[overdrawnBank, { ...mockRewardsBank, id: 'acct-rewards-2', name: 'Spare', remaining: 500 }]}
          bucketTotal={460}
          splitsCommitted
          availability={{ committed: 0, freeToSpend: 460 }}
          currency="MYR"
          onClose={vi.fn()}
          onSave={onSave}
        />,
      )

      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

      await waitFor(() => expect(onSave).toHaveBeenCalled())
      expect(screen.queryByText('Pay off what is owed on this card before changing its account type.')).toBeNull()
    })

    it('keeps typed edits intact when background sync refreshes the open account or Rewards availability', () => {
      const { rerender } = render(
        <AccountFormSheet
          isOpen={true}
          account={mockRewardsBank}
          bucketAccounts={[mockRewardsBank, mockRewardsCash]}
          bucketTotal={1152.43}
          splitsCommitted
          availability={{ committed: 487.25, freeToSpend: 665.18 }}
          breakdown={{ goals: 400, bills: 87.25 }}
          currency="MYR"
          onClose={vi.fn()}
          onSave={vi.fn()}
        />,
      )

      const nameInput = screen.getByPlaceholderText('Name this account') as HTMLInputElement
      const freeInput = screen.getByRole('textbox', { name: /^Free to spend/ }) as HTMLInputElement
      fireEvent.change(nameInput, { target: { value: 'Renamed Rewards' } })
      fireEvent.change(freeInput, { target: { value: '700.00' } })

      // Simulate background sync supplying fresh object identities with the same account id.
      rerender(
        <AccountFormSheet
          isOpen={true}
          account={{ ...mockRewardsBank, updatedAt: '2026-08-02T00:00:00.000Z' }}
          bucketAccounts={[{ ...mockRewardsBank }, { ...mockRewardsCash }]}
          bucketTotal={1152.43}
          splitsCommitted
          availability={{ committed: 487.25, freeToSpend: 665.18 }}
          breakdown={{ goals: 400, bills: 87.25 }}
          currency="MYR"
          onClose={vi.fn()}
          onSave={vi.fn()}
        />,
      )

      expect(nameInput.value).toBe('Renamed Rewards')
      expect(freeInput.value).toBe('700.00')
    })
  })
})
