import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import type { LedgerAccount, TransactionCategory } from '../../../types'
import { ClearCardBalanceSheet } from './ClearCardBalanceSheet'
import { financialDate } from '../../../lib/financialDate'

const account = (overrides: Partial<LedgerAccount>): LedgerAccount => ({
  id: 'acct',
  name: 'Account',
  bucket: 'Essentials',
  kind: 'Bank',
  isArchived: false,
  remaining: 0,
  createdAt: '2026-08-01T00:00:00Z',
  updatedAt: '2026-08-01T00:00:00Z',
  ...overrides,
})

const visa = account({ id: 'visa', name: 'Visa', kind: 'CreditCard', remaining: -280 })
const bank = account({ id: 'bank', name: 'Main bank', remaining: 2000 })
const categories: TransactionCategory[] = [
  { id: 'food', name: 'Food', type: 'outflow' },
  { id: 'other', name: 'Other', type: 'both' },
  { id: 'cashback', name: 'Cashback', type: 'inflow' },
]

function selectSource(name = /Main bank/) {
  fireEvent.click(screen.getByRole('combobox', { name: 'Account the payment comes from' }))
  fireEvent.click(screen.getByRole('option', { name }))
}

const renderSheet = (overrides: Partial<React.ComponentProps<typeof ClearCardBalanceSheet>> = {}) => {
  const onConfirm = vi.fn()
  const onClose = vi.fn()
  render(
    <ClearCardBalanceSheet
      card={visa}
      accounts={[bank, visa]}
      categories={categories}
      currency="MYR"
      onClose={onClose}
      onConfirm={onConfirm}
      {...overrides}
    />,
  )
  return { onConfirm, onClose }
}

describe('ClearCardBalanceSheet', () => {
  it('asks again before treating newly arrived card debt as a bank rebate', () => {
    const props = { card: visa, accounts: [bank, visa], categories, currency: 'MYR', onClose: vi.fn(), onConfirm: vi.fn() }
    const { rerender } = render(<ClearCardBalanceSheet {...props} />)
    selectSource()
    fireEvent.change(screen.getByLabelText(/Amount paid \(MYR\)/i), { target: { value: '250' } })
    fireEvent.click(screen.getByRole('radio', { name: /The bank took it off/ }))
    const updatedCard = { ...visa, remaining: -330 }
    rerender(<ClearCardBalanceSheet {...props} card={updatedCard} accounts={[bank, updatedCard]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(props.onConfirm).not.toHaveBeenCalled()
    expect(screen.getByText('Choose what happened to the rest.')).toBeTruthy()
  })
  it('does not queue a rebate into a category that was deleted while the sheet was open', () => {
    const props = { card: visa, accounts: [bank, visa], categories, currency: 'MYR', onClose: vi.fn(), onConfirm: vi.fn() }
    const { rerender } = render(<ClearCardBalanceSheet {...props} />)
    selectSource()
    fireEvent.change(screen.getByLabelText(/Amount paid \(MYR\)/i), { target: { value: '250' } })
    fireEvent.click(screen.getByRole('radio', { name: /The bank took it off/ }))
    rerender(<ClearCardBalanceSheet {...props} categories={categories.filter(category => category.name !== 'Cashback')} />)
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(props.onConfirm).not.toHaveBeenCalled()
    expect(screen.getByText('Choose a category for the rebate.')).toBeTruthy()
  })
  it('leaves the source unchosen, without an error, when no account in the bucket can cover the payment', () => {
    const { onConfirm } = renderSheet({ accounts: [visa, { ...bank, remaining: 20 }] })
    expect(screen.getByRole('combobox', { name: 'Account the payment comes from' }).textContent).toContain('Choose an account')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Record payment' }).disabled).toBe(true)
    selectSource()
    expect(screen.getByText('Main bank does not hold that much.')).toBeTruthy()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  // An empty or overdrawn account can pay no part of the card, so it is shown but not choosable.
  it('lists empty and overdrawn accounts as unavailable sources', () => {
    renderSheet({ accounts: [visa, bank, { ...bank, id: 'cash', name: 'Cash', remaining: 0 }, { ...bank, id: 'old', name: 'Old bank', remaining: -40 }] })
    fireEvent.click(screen.getByRole('combobox', { name: 'Account the payment comes from' }))

    const disabledOf = (name: RegExp) => screen.getByRole('option', { name }).getAttribute('aria-disabled')
    expect(disabledOf(/Main bank/)).not.toBe('true')
    expect(disabledOf(/Cash/)).toBe('true')
    expect(disabledOf(/Old bank/)).toBe('true')
  })

  it('prefills the full amount owed and pays it in one move after the user chooses a source', () => {
    const { onConfirm, onClose } = renderSheet()

    expect((screen.getByLabelText(/Amount paid \(MYR\)/i) as HTMLInputElement).value).toBe('280.00')
    expect(screen.queryByRole('radiogroup')).toBeNull()
    selectSource()
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))

    expect(onConfirm).toHaveBeenCalledWith([
      expect.objectContaining({ ledgerCategory: 'AccountMove', amount: 280, accountId: 'bank', counterAccountId: 'visa' }),
    ])
    expect(onClose).toHaveBeenCalled()
  })

  // Paying 250 against 280 is either a rebate or a part payment, and only the user knows which.
  it('asks what happened to the rest, then records a rebate in a cashback category', () => {
    const { onConfirm } = renderSheet()
    selectSource()

    fireEvent.change(screen.getByLabelText(/Amount paid \(MYR\)/i), { target: { value: '250' } })
    expect(screen.getByText(/What about the other/)).toBeDefined()

    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(onConfirm).not.toHaveBeenCalled()
    expect(screen.getByText('Choose what happened to the rest.')).toBeDefined()

    fireEvent.click(screen.getByRole('radio', { name: /The bank took it off/ }))
    expect(screen.getByText('The card will be fully paid off.', { exact: false })).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))

    expect(onConfirm).toHaveBeenCalledWith([
      expect.objectContaining({ ledgerCategory: 'AccountMove', amount: 250 }),
      expect.objectContaining({ ledgerCategory: 'Essentials', category: 'Cashback', amount: 30, accountId: 'visa' }),
    ])
  })

  it('records a part payment without a rebate when the rest is still owed', () => {
    const { onConfirm } = renderSheet()
    selectSource()

    fireEvent.change(screen.getByLabelText(/Amount paid \(MYR\)/i), { target: { value: '100' } })
    fireEvent.click(screen.getByRole('radio', { name: /I still owe it/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))

    expect(onConfirm).toHaveBeenCalledWith([expect.objectContaining({ amount: 100 })])
  })

  it('takes more than the card owes and says the rest is credit', () => {
    const { onConfirm } = renderSheet()

    fireEvent.change(screen.getByLabelText(/Amount paid \(MYR\)/i), { target: { value: '300' } })
    expect(screen.getByText(/20\.00 more than you owe/)).toBeDefined()
    expect(screen.queryByText(/What about the other/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))

    expect(onConfirm).toHaveBeenCalledWith([expect.objectContaining({ amount: 300 })])
  })

  it('starts on the fullest account in the card\'s bucket, dated today', () => {
    const { onConfirm } = renderSheet({ accounts: [visa, account({ id: 'wallet', name: 'Wallet', remaining: 290 }), bank, account({ id: 'fun', name: 'Fun', bucket: 'Rewards', remaining: 9000 })] })
    expect(screen.getByRole('combobox', { name: 'Account the payment comes from' }).textContent).toContain('Main bank')
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(onConfirm).toHaveBeenCalledWith([expect.objectContaining({ accountId: 'bank', date: financialDate() })])
  })

  // Rewards keeps money for its goals, so a card paid out of it has to say what that leaves.
  it('shows what paying from another bucket leaves there', () => {
    renderSheet({
      accounts: [visa, account({ id: 'fun', name: 'Fun', bucket: 'Rewards', remaining: 400 })],
      bucketContext: { categories: [{ name: 'Rewards', remaining: 400 }], reservedBills: { Rewards: 200 } },
    })
    expect(screen.queryByText(/left this cycle/)).toBeNull()
    selectSource(/Fun/)
    expect(screen.getByText(/left this cycle/)).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toMatch(/80\.00 short for bills/)
  })

  describe('with a statement', () => {
    // Owes 450: 370 was on the statement that closed 15 Nov, and 80 was bought since.
    const statementCard = account({
      id: 'visa', name: 'Visa', kind: 'CreditCard', remaining: -450,
      statementDay: 15, statementDate: '2026-11-15', chargedSinceStatement: 80,
    })
    const renderStatementSheet = () => renderSheet({ card: statementCard, accounts: [bank, statementCard] })

    it('starts at the statement balance and pays it without asking about the newer purchases', () => {
      const { onConfirm } = renderStatementSheet()
      selectSource()

      expect((screen.getByLabelText(/Amount paid \(MYR\)/i) as HTMLInputElement).value).toBe('370.00')
      expect(screen.getByRole('radio', { name: /Statement balance/ }).getAttribute('aria-checked')).toBe('true')
      expect(screen.getByText(/Closed 15 Nov/)).toBeTruthy()
      expect(screen.queryByText(/What about the other/)).toBeNull()
      fireEvent.click(screen.getByRole('button', { name: 'Pay statement' }))

      expect(onConfirm).toHaveBeenCalledWith([
        expect.objectContaining({ ledgerCategory: 'AccountMove', amount: 370, accountId: 'bank', counterAccountId: 'visa' }),
      ])
    })

    it('switches to the full balance in one tap', () => {
      const { onConfirm } = renderStatementSheet()
      selectSource()

      fireEvent.click(screen.getByRole('radio', { name: /Full balance/ }))
      expect((screen.getByLabelText(/Amount paid \(MYR\)/i) as HTMLInputElement).value).toBe('450.00')
      fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))

      expect(onConfirm).toHaveBeenCalledWith([expect.objectContaining({ amount: 450 })])
    })

    it('still asks about the rest when the amount is neither choice', () => {
      renderStatementSheet()

      fireEvent.change(screen.getByLabelText(/Amount paid \(MYR\)/i), { target: { value: '300' } })

      expect(screen.getByText(/What about the other/)).toBeTruthy()
      expect(screen.getByRole('radio', { name: /Statement balance/ }).getAttribute('aria-checked')).toBe('true')
    })

    it('limits a statement rebate to the unpaid statement and leaves newer purchases owed', () => {
      const { onConfirm } = renderStatementSheet()
      selectSource()
      fireEvent.change(screen.getByLabelText(/Amount paid \(MYR\)/i), { target: { value: '350' } })
      expect(screen.getByText(/What about the other RM 20.00/)).toBeTruthy()
      fireEvent.click(screen.getByRole('radio', { name: /The bank took it off/ }))
      fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))
      expect(onConfirm).toHaveBeenCalledWith([
        expect.objectContaining({ amount: 350, counterAccountId: 'visa' }),
        expect.objectContaining({ amount: 20, category: 'Cashback', accountId: 'visa' }),
      ])
    })

    it('offers no statement choice once the statement is paid', () => {
      renderSheet({ card: { ...statementCard, remaining: -80 }, accounts: [bank, { ...statementCard, remaining: -80 }] })

      expect(screen.queryByRole('radio', { name: /Statement balance/ })).toBeNull()
      expect((screen.getByLabelText(/Amount paid \(MYR\)/i) as HTMLInputElement).value).toBe('80.00')
    })
  })

  it('points to the card settings when no statement day is recorded', () => {
    renderSheet()

    expect(screen.getByText(/set the day it closes in this card's settings/)).toBeTruthy()
    expect(screen.queryByRole('radio', { name: /Statement balance/ })).toBeNull()
  })

  it('explains where to pay from when there is no cash account at all', () => {
    renderSheet({ accounts: [visa] })

    expect(screen.getByRole('alert').textContent).toMatch(/Add an account to pay this card from/)
    expect((screen.getByRole('button', { name: 'Record payment' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('pays from Stability only after the put-back question is answered', () => {
    const { onConfirm } = renderSheet({ accounts: [visa, account({ id: 'reserve', name: 'Reserve', bucket: 'Stability', remaining: 5000 })] })

    selectSource(/Reserve/)
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(onConfirm).not.toHaveBeenCalled()
    expect(screen.getByText('Choose whether you will put this money back.')).toBeTruthy()

    fireEvent.click(screen.getByRole('radio', { name: "This one's spent for good" }))
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(onConfirm).toHaveBeenCalledWith([expect.objectContaining({
      ledgerCategory: 'Transfer:Stability->Essentials',
      accountId: 'reserve',
      stabilityReloadIntent: 'NotRequired',
    })])
  })
})
