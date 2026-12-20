import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { LedgerAccount } from '../../../types'
import { BucketAccountSetupSheet } from './BucketAccountSetupSheet'

beforeEach(() => {
  global.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

const mockAccounts: LedgerAccount[] = [
  {
    id: 'acct-essentials-1',
    name: 'Main Checking',
    bucket: 'Essentials',
    kind: 'Bank',
    isArchived: false,
    remaining: 100,
    createdAt: '2026-08-01T00:00:00.000Z',
    updatedAt: '2026-08-01T00:00:00.000Z',
  },
]

describe('BucketAccountSetupSheet', () => {
  it('renders existing bucket accounts with balance inputs', () => {
    render(
      <BucketAccountSetupSheet
        isOpen={true}
        bucket="Essentials"
        accounts={mockAccounts}
        bucketTotal={100}
        currency="MYR"
        hideSensitive={false}
        onClose={vi.fn()}
        onReconcileAccounts={vi.fn()}
      />,
    )

    expect(screen.getByText('Update your Essentials account balances')).toBeDefined()
    expect(screen.getByText('Main Checking')).toBeDefined()
    expect(screen.getByRole('button', { name: 'Review changes' })).toBeDefined()
  })

  it('allows adding a new account draft and triggers review modal upon valid input', async () => {
    const onReconcileAccounts = vi.fn().mockResolvedValue(undefined)
    render(
      <BucketAccountSetupSheet
        isOpen={true}
        bucket="Essentials"
        accounts={mockAccounts}
        bucketTotal={100}
        currency="MYR"
        hideSensitive={false}
        onClose={vi.fn()}
        onReconcileAccounts={onReconcileAccounts}
      />,
    )

    // Update existing account balance to 60
    const mainInput = screen.getByLabelText(/Current balance for Main Checking/i)
    fireEvent.change(mainInput, { target: { value: '6000' } })

    // Add draft account
    const addAccountBtn = screen.getByRole('button', { name: 'Add account' })
    fireEvent.click(addAccountBtn)

    const nameInput = screen.getByLabelText(/Account name/)
    fireEvent.change(nameInput, { target: { value: 'Cash jar' } })

    const targetInput = screen.getByLabelText(/Current balance \(MYR\)/i)
    fireEvent.change(targetInput, { target: { value: '4000' } })

    const reviewBtn = screen.getByRole('button', { name: 'Review changes' }) as HTMLButtonElement
    expect(reviewBtn.disabled).toBe(false)
    fireEvent.click(reviewBtn)

    // Confirmation modal should now be open
    expect(screen.getByText(/Confirm (account setup|bucket adjustment)/i)).toBeDefined()

    const confirmBtn = screen.getByRole('button', { name: 'Apply account setup' })
    fireEvent.click(confirmBtn)

    await waitFor(() => expect(onReconcileAccounts).toHaveBeenCalledWith(
      expect.objectContaining({
          bucket: 'Essentials',
          expectedBucketTotal: 100,
          targets: expect.arrayContaining([
            expect.objectContaining({ id: 'acct-essentials-1', target: 60 }),
            expect.objectContaining({ name: 'Cash jar', target: 40 }),
          ]),
        }),
      ))
  })

  it('allows setting account balance to 0 and proceeding with review', async () => {
    const onReconcileAccounts = vi.fn().mockResolvedValue(undefined)
    render(
      <BucketAccountSetupSheet
        isOpen={true}
        bucket="Essentials"
        accounts={mockAccounts}
        bucketTotal={100}
        currency="MYR"
        hideSensitive={false}
        onClose={vi.fn()}
        onReconcileAccounts={onReconcileAccounts}
      />,
    )

    // Update existing account balance to 0
    const mainInput = screen.getByLabelText(/Current balance for Main Checking/i)
    fireEvent.change(mainInput, { target: { value: '0' } })

    const reviewBtn = screen.getByRole('button', { name: 'Review changes' }) as HTMLButtonElement
    expect(reviewBtn.disabled).toBe(false)
    fireEvent.click(reviewBtn)

    expect(screen.getByText(/Confirm (account setup|bucket adjustment)/i)).toBeDefined()

    const confirmBtn = screen.getByRole('button', { name: 'Apply account setup' })
    fireEvent.click(confirmBtn)

    await waitFor(() => expect(onReconcileAccounts).toHaveBeenCalledWith(
      expect.objectContaining({
        bucket: 'Essentials',
        expectedBucketTotal: 100,
        targets: expect.arrayContaining([
          expect.objectContaining({ id: 'acct-essentials-1', target: 0 }),
        ]),
      }),
    ))
  })

  it('disallows review when account balance is negative', () => {
    render(
      <BucketAccountSetupSheet
        isOpen={true}
        bucket="Essentials"
        accounts={mockAccounts}
        bucketTotal={100}
        currency="MYR"
        hideSensitive={false}
        onClose={vi.fn()}
        onReconcileAccounts={vi.fn()}
      />,
    )

    const mainInput = screen.getByLabelText(/Current balance for Main Checking/i)
    fireEvent.change(mainInput, { target: { value: '-50' } })

    const reviewBtn = screen.getByRole('button', { name: 'Review changes' }) as HTMLButtonElement
    expect(reviewBtn.disabled).toBe(true)
  })

  it('allows updating a credit card when an untouched non-card sibling already has a negative balance', async () => {
    const onReconcileAccounts = vi.fn().mockResolvedValue(undefined)
    const accountsWithNegativeBank: LedgerAccount[] = [
      {
        ...mockAccounts[0],
        remaining: -50,
      },
      {
        id: 'acct-essentials-card',
        name: 'Visa',
        bucket: 'Essentials',
        kind: 'CreditCard',
        isArchived: false,
        remaining: -1000,
        createdAt: '2026-08-01T00:00:00.000Z',
        updatedAt: '2026-08-01T00:00:00.000Z',
      },
    ]

    render(
      <BucketAccountSetupSheet
        isOpen={true}
        bucket="Essentials"
        accounts={accountsWithNegativeBank}
        bucketTotal={-1050}
        currency="MYR"
        hideSensitive={false}
        onClose={vi.fn()}
        onReconcileAccounts={onReconcileAccounts}
      />,
    )

    const cardInput = screen.getByLabelText(/Amount owed for Visa/i)
    fireEvent.change(cardInput, { target: { value: '125000' } })

    const reviewBtn = screen.getByRole('button', { name: 'Review changes' }) as HTMLButtonElement
    expect(reviewBtn.disabled).toBe(false)
    fireEvent.click(reviewBtn)

    const confirmBtn = screen.getByRole('button', { name: 'Apply account setup' })
    fireEvent.click(confirmBtn)

    await waitFor(() => expect(onReconcileAccounts).toHaveBeenCalledWith(
      expect.objectContaining({
        bucket: 'Essentials',
        expectedBucketTotal: -1050,
        targets: expect.arrayContaining([
          expect.objectContaining({ id: 'acct-essentials-1', expectedCurrent: -50, target: -50 }),
          expect.objectContaining({ id: 'acct-essentials-card', expectedCurrent: -1000, target: -1250 }),
        ]),
      }),
    ))
  })
})
