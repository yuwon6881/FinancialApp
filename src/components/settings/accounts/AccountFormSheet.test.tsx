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

  it('keeps what another device changed while the sheet was open', async () => {
    const onSave = vi.fn()
    const sheet = (account: LedgerAccount) => (
      <AccountFormSheet isOpen account={account} existingAccounts={[account]} currency="MYR" onClose={vi.fn()} onSave={onSave} />
    )
    const card: LedgerAccount = { ...mockAccount, name: 'Visa', kind: 'CreditCard', remaining: -40, creditLimit: 5000, statementDay: 12 }
    const { rerender } = render(sheet(card))
    fireEvent.change(screen.getByPlaceholderText('Name this account'), { target: { value: 'Visa Gold' } })
    // A refresh brings in a limit raised on another device.
    rerender(sheet({ ...card, creditLimit: 8000 }))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0]).toMatchObject({ name: 'Visa Gold', creditLimit: 8000, statementDay: 12, targetBalance: undefined })
  })

  it('works out a sum that is still being typed when Save is tapped', async () => {
    const onSave = vi.fn()
    render(<AccountFormSheet isOpen account={null} existingAccounts={[]} currency="MYR" onClose={vi.fn()} onSave={onSave} />)
    fireEvent.change(screen.getByPlaceholderText('Name this account'), { target: { value: 'Coin jar' } })
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '100.00+20.50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add account' }))

    await waitFor(() => expect(onSave).toHaveBeenCalled())
    expect(onSave.mock.calls[0][0]).toMatchObject({ name: 'Coin jar', openingAmount: 120.5 })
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
        bucketInfo={() => ({ total: 400 })}
        currency="MYR"
        onClose={onClose}
        onSave={onSave}
      />,
    )

    const balanceInput = screen.getByLabelText(/Balance today \(MYR\)/i)
    fireEvent.change(balanceInput, { target: { value: '25000' } }) // 250.00

    expect(screen.getByText(/^.*100\.00 more$/)).toBeDefined()
    expect(screen.getByText('Essentials total').parentElement?.textContent).toMatch(/400\.00.*500\.00/)
    expect(screen.getByRole('combobox', { name: 'Account bucket' })).toHaveProperty('disabled', true)
    expect(screen.getByText('Save the new balance first, then move the account.')).toBeDefined()
    expect(screen.getByText('Save the new balance first.')).toBeDefined()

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
          currency="MYR"
          onClose={vi.fn()}
          onSave={onSave}
        />,
      )

      const owedInput = screen.getByLabelText(/Owed today \(MYR\)/i) as HTMLInputElement
      expect(owedInput.value).toBe('300.00')
      fireEvent.change(owedInput, { target: { value: '25000' } })
      expect(screen.getByText(/50\.00 less/).parentElement?.textContent).toMatch(/50\.00 less than .*300\.00 owed/)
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

  // The user types what the bank shows. What goals and bills hold never has to be worked out by hand,
  // and the sheet says what the new balance leaves free.
  describe('a bucket with money held for goals and bills', () => {
    const rewardsBank: LedgerAccount = { ...mockAccount, id: 'acct-ryt', name: 'RYT Reward', bucket: 'Rewards', remaining: 1052.43 }
    const hold = { goals: 400, bills: 87.25, committed: 487.25 }
    const setup = (account = rewardsBank, total = 1152.43, held = hold) => {
      const onSave = vi.fn()
      const view = (current: LedgerAccount) => (
        <AccountFormSheet isOpen={true} account={current} bucketInfo={() => ({ total, hold: held })} currency="MYR" onClose={vi.fn()} onSave={onSave} />
      )
      const { rerender } = render(view(account))
      return { onSave, refresh: (current: LedgerAccount) => rerender(view(current)) }
    }
    const balance = () => screen.getByRole('textbox', { name: /^Balance today/ }) as HTMLInputElement
    const freeToSpend = () => screen.getByText('Free to spend').parentElement?.textContent

    it('edits the real balance and shows what is held and what stays free', async () => {
      const { onSave } = setup()
      expect(screen.getByRole('dialog', { name: 'Edit account' })).toBeDefined()
      expect(balance().value).toBe('1052.43')
      expect(screen.getByText('Reserved for bills and goals').parentElement?.textContent).toMatch(/487\.25/)
      expect(freeToSpend()).toMatch(/665\.18/)

      fireEvent.change(balance(), { target: { value: '900.00' } })
      expect(freeToSpend()).toMatch(/665\.18.*512\.75/)
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
      await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ targetBalance: 900 })))
    })

    it('says how much a balance would take from what is held, and does not save it', () => {
      const { onSave } = setup()
      fireEvent.change(balance(), { target: { value: '300.00' } })
      expect(screen.getByRole('alert').textContent).toMatch(/Rewards needs .*487\.25 for its bills and goals, and this leaves it .*87\.25 short/)
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
      expect(onSave).not.toHaveBeenCalled()
    })

    it('says a bucket is already short without blocking other edits', async () => {
      const { onSave } = setup({ ...rewardsBank, remaining: 300 }, 300, { goals: 500, bills: 0, committed: 500 })
      expect(screen.getByText(/Rewards is still .*200\.00 short of what its goals need/)).toBeDefined()
      fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
      await waitFor(() => expect(onSave).toHaveBeenCalled())
    })

    it('keeps what was typed when a sync refreshes the open account', () => {
      const { refresh } = setup()
      const name = screen.getByPlaceholderText('Name this account') as HTMLInputElement
      fireEvent.change(name, { target: { value: 'Renamed Rewards' } })
      fireEvent.change(balance(), { target: { value: '700.00' } })
      refresh({ ...rewardsBank, updatedAt: '2026-08-02T00:00:00.000Z' })
      expect(name.value).toBe('Renamed Rewards')
      expect(balance().value).toBe('700.00')
    })
  })

  // Moving an account and changing its balance at once used to drop the move without a word.
  it('asks for a bucket move to be saved before the balance is corrected', async () => {
    const onSave = vi.fn()
    render(<AccountFormSheet isOpen={true} account={mockAccount} currency="MYR" onClose={vi.fn()} onSave={onSave} />)
    fireEvent.click(screen.getByRole('combobox', { name: 'Account bucket' }))
    fireEvent.click(screen.getByRole('option', { name: 'Rewards' }))
    expect(screen.getByLabelText(/Balance today/)).toHaveProperty('disabled', true)
    expect(screen.getByText('Save the move out of Essentials first, then correct the balance.')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ bucket: 'Rewards', targetBalance: undefined })))
  })

  it('stays open with everything typed when the change could not be queued', async () => {
    const onClose = vi.fn()
    const onSave = vi.fn(() => false)
    render(<AccountFormSheet isOpen={true} account={mockAccount} currency="MYR" onClose={onClose} onSave={onSave} />)
    fireEvent.change(screen.getByLabelText(/Balance today/), { target: { value: '250.00' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(onSave).toHaveBeenCalledOnce())
    expect(onClose).not.toHaveBeenCalled()
    expect((screen.getByLabelText(/Balance today/) as HTMLInputElement).value).toBe('250.00')
  })
})
