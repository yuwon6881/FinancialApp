import { describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { LedgerAccount, RecurringPayment } from '../../../types'
import { buildAccountBillRosters } from '../../../lib/accountBillRoster'
import { AccountDetailSheet } from './AccountDetailSheet'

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
const makeCard = (partial: Partial<LedgerAccount>) => makeAccount({ id: 'acc-visa', name: 'Visa', kind: 'CreditCard', ...partial })

const renderSheet = (account: LedgerAccount, props: Partial<React.ComponentProps<typeof AccountDetailSheet>> = {}) => {
  render(
    <AccountDetailSheet
      account={account}
      currency="MYR"
      hideSensitive={false}
      disabled={false}
      isSyncing={false}
      onClose={vi.fn()}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
      {...props}
    />,
  )
  return within(screen.getByRole('dialog', { name: account.name }))
}

describe('AccountDetailSheet', () => {
  it('leads with the balance, says what kind of account it is, and ends with its actions', () => {
    const onEdit = vi.fn()
    const onDelete = vi.fn()
    const account = makeAccount({})
    const sheet = renderSheet(account, { onEdit, onDelete })
    expect(sheet.getByText('Bank account · Essentials')).toBeTruthy()
    expect(sheet.getByText('Balance').parentElement?.textContent).toMatch(/1,500\.00/)
    fireEvent.click(sheet.getByRole('button', { name: 'Edit Everyday Checking' }))
    expect(onEdit).toHaveBeenCalledWith(account)
    fireEvent.click(sheet.getByRole('button', { name: 'Delete Everyday Checking' }))
    expect(onDelete).toHaveBeenCalledWith('acc-1')
  })

  // Enter straight after opening must not land on Delete, the first button of a plain account.
  it('puts focus on the balance, not on an action', async () => {
    renderSheet(makeAccount({}))
    await waitFor(() => expect(document.activeElement?.textContent).toMatch(/Balance.*1,500\.00/))
  })

  it('names the balance for what it is', () => {
    expect(renderSheet(makeAccount({ name: 'Short', remaining: -20 })).getByText('Overdrawn').parentElement?.textContent).toMatch(/20\.00/)
    expect(renderSheet(makeCard({ name: 'Owing', remaining: -280 })).getByText('Owed').parentElement?.textContent).toMatch(/280\.00/)
    // An overpaid card owes nothing: the balance is the bank's money held on the card.
    const overpaid = renderSheet(makeCard({ name: 'Overpaid', remaining: 50, creditLimit: 5000 }))
    expect(overpaid.getByText('In credit')).toBeTruthy()
    expect(overpaid.queryByText('Owed')).toBeNull()
    expect(renderSheet(makeAccount({ name: 'Old', isArchived: true })).getByText('Bank account · Essentials · Closed')).toBeTruthy()
  })

  it('gives nothing about the balance away while amounts are hidden', () => {
    const sheet = renderSheet(makeCard({ remaining: -5100, creditLimit: 5000 }), { hideSensitive: true, disabled: true, onClearCard: vi.fn() })
    expect(sheet.getByText('Balance')).toBeTruthy()
    expect(sheet.queryByText(/Owed|Over limit|5,?\d00/)).toBeNull()
    for (const name of ['Pay Visa', 'Edit Visa', 'Delete Visa']) {
      expect(sheet.getByRole('button', { name })).toHaveProperty('disabled', true)
    }
  })

  // A card charged past its limit has no credit left; a negative "available" reads as nonsense.
  it('says how far a card is over its limit instead of showing negative credit', () => {
    const sheet = renderSheet(makeCard({ remaining: -5100, creditLimit: 5000 }))
    expect(sheet.getByText('Over limit by')).toBeTruthy()
    expect(sheet.queryByText('Available credit')).toBeNull()
  })

  // With nothing owed the usage bar has no fill, so it only read as an empty strip across the block.
  it('shows the credit-used bar only while a card owes something', () => {
    const paid = renderSheet(makeCard({ name: 'Paid', remaining: 0, creditLimit: 4000 }))
    expect(paid.getByText('Available credit')).toBeTruthy()
    expect(paid.queryByRole('progressbar')).toBeNull()
    const owing = renderSheet(makeCard({ name: 'Owing', remaining: -280, creditLimit: 4000 }))
    expect(owing.getByRole('progressbar', { name: 'Owing credit used' })).toBeTruthy()
  })

  it('offers Pay card only on an open card that owes something', () => {
    const onClearCard = vi.fn()
    const owing = makeCard({ remaining: -280 })
    fireEvent.click(renderSheet(owing, { onClearCard }).getByRole('button', { name: 'Pay Visa' }))
    expect(onClearCard).toHaveBeenCalledWith(owing)
    expect(renderSheet(makeCard({ name: 'Amex', remaining: 0 }), { onClearCard }).queryByRole('button', { name: 'Pay Amex' })).toBeNull()
    expect(renderSheet(makeCard({ name: 'Shut', remaining: -5, isArchived: true }), { onClearCard }).queryByRole('button', { name: 'Pay Shut' })).toBeNull()
  })

  it('lists the bills paid from the account and leads to each one', () => {
    const onNavigateToRecurring = vi.fn()
    const bill = {
      id: 'net', name: 'Fibre internet', amount: 149, frequency: 'Monthly', category: 'Utilities', ledgerCategory: 'Essentials',
      accountId: 'acc-1', dueDate: 3, startDate: '2026-01-01', nextDueDate: '2026-08-03', active: true, paymentMode: 'AutoDeduct',
    } as RecurringPayment
    const sheet = renderSheet(makeAccount({}), { roster: buildAccountBillRosters([bill]).get('acc-1'), onNavigateToRecurring })
    expect(sheet.getByText(/1 bill paid from here/)).toBeTruthy()
    fireEvent.click(sheet.getByRole('button', { name: 'View Fibre internet in recurring bills' }))
    expect(onNavigateToRecurring).toHaveBeenCalledWith('net')
  })
})
