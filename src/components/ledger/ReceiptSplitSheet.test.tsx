import React from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ReceiptSplitScanResult } from '../../lib/api'
import { ReceiptSplitSheet } from './ReceiptSplitSheet'

vi.mock('../ui/BottomSheet', () => ({
  // The real sheet routes a swipe-down, the back button, Escape and any tab navigation to onClose,
  // so the mock exposes it as a plain dismiss control.
  BottomSheet: ({
    isOpen,
    title,
    children,
    footer,
    onClose,
  }: {
    isOpen: boolean
    title: React.ReactNode
    children: React.ReactNode
    footer?: React.ReactNode
    onClose: () => void
  }) => isOpen ? (
    <section>
      <h1>{title}</h1>
      <button type="button" onClick={onClose}>dismiss sheet</button>
      {children}
      {footer}
    </section>
  ) : null,
}))

vi.mock('../ui/DatePicker', () => ({
  DatePicker: ({ value }: { value: string }) => <span>{value}</span>,
}))

vi.mock('../ui/SwipeableRow', () => ({
  SwipeableRow: ({ children, desktopActions }: { children: React.ReactNode; desktopActions: React.ReactNode }) => (
    <div>{children}{desktopActions}</div>
  ),
}))

function result(): ReceiptSplitScanResult {
  return {
    description: 'Shared Dinner',
    date: '2026-07-28',
    currency: 'MYR',
    subtotal: 20,
    total: 23.2,
    category: 'Food',
    ledgerCategory: 'Essentials',
    items: [
      { name: 'Food', quantity: 1, unitPrice: 16, lineTotal: 16, confidence: 1 },
      { name: 'Water', quantity: 1, unitPrice: 4, lineTotal: 4, confidence: 1 },
    ],
    charges: [
      { label: 'Tax', kind: 'tax', operation: 'add', basis: 'subtotal', amount: null, ratePercent: 10, sequence: 0, eligibleItemIndexes: [], confidence: 1 },
      { label: 'Service', kind: 'service', operation: 'add', basis: 'subtotal', amount: null, ratePercent: 6, sequence: 1, eligibleItemIndexes: [], confidence: 1 },
    ],
    fieldConfidence: { description: 1, date: 1, currency: 1, subtotal: 1, total: 1 },
    truncated: false,
    warnings: [],
    confidence: 1,
  }
}

function renderSheet(scanResult = result(), currency = 'MYR') {
  const onUseResult = vi.fn()
  const onClear = vi.fn()
  const onClose = vi.fn()
  render(
    <ReceiptSplitSheet
      isOpen
      currency={currency}
      draft={{ jobId: 'split-1', result: scanResult }}
      onClear={onClear}
      onClose={onClose}
      onUseResult={onUseResult}
    />,
  )
  return { onUseResult, onClear, onClose }
}

const mine = (index: number) => fireEvent.click(screen.getAllByRole('button', { name: 'Mine' })[index])
const useButton = () => screen.getByRole('button', { name: /^(Use|Enter the rate)/ }) as HTMLButtonElement

describe('ReceiptSplitSheet', () => {
  // Starting from the whole bill made the first figure on a split sheet "100% of the receipt".
  it('starts with nothing marked, so the first figure is never the whole bill', () => {
    renderSheet()

    expect(screen.getByTestId('receipt-share-total').textContent).toBe('Pick your items')
    expect(useButton().disabled).toBe(true)
    expect(screen.getAllByText('Not yours')).toHaveLength(2)
  })

  it('saves only the calculated ledger fields for what was marked', () => {
    const { onUseResult, onClear } = renderSheet()
    fireEvent.click(screen.getByRole('button', { name: 'All mine' }))
    fireEvent.click(useButton())

    expect(onUseResult).toHaveBeenCalledWith({
      description: 'Shared Dinner',
      amount: 23.2,
      date: '2026-07-28',
      category: 'Food',
      ledgerCategory: 'Essentials',
      txType: 'outflow',
    })
    expect(onClear).toHaveBeenCalledWith('split-1')
  })

  it('renders scanned item names as titles instead of editable fields', () => {
    renderSheet()

    expect(screen.getByRole('heading', { name: 'Food' })).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Item 1 name' })).toBeNull()
  })

  it('shows a readable price as printed until Edit is pressed', () => {
    renderSheet()
    expect(screen.queryByLabelText('Item 1 price')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Edit price for item 1' }))
    const price = screen.getByLabelText('Item 1 price') as HTMLInputElement
    fireEvent.change(price, { target: { value: '1.' } })
    expect(price.value).toBe('1.')
    fireEvent.change(price, { target: { value: '20' } })
    mine(0)

    // 20 plus 10% tax and 6% service.
    expect(useButton().textContent).toMatch(/23\.20$/)
  })

  it('keeps the price box in place when focus leaves it, so the switch below never jumps', () => {
    renderSheet()
    fireEvent.click(screen.getByRole('button', { name: 'Edit price for item 1' }))
    const price = screen.getByLabelText('Item 1 price')
    fireEvent.blur(price)
    expect(screen.getByLabelText('Item 1 price')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByLabelText('Item 1 price')).toBeNull()
  })

  it('asks for a missing price right on the line', () => {
    renderSheet({
      ...result(),
      items: [
        { name: 'Mine', quantity: 1, unitPrice: 16, lineTotal: 16, confidence: 1 },
        { name: 'Unreadable', quantity: 1, unitPrice: null, lineTotal: null, confidence: 0.2 },
      ],
      charges: [],
    })

    expect(screen.getByLabelText('Item 2 price')).toBeTruthy()
    mine(1)
    expect(screen.getAllByText('Price needed')).toHaveLength(2)
    expect(screen.getByTestId('receipt-share-total').textContent).toBe('Price needed')
    expect(useButton().disabled).toBe(true)
  })

  it('counts how many of a grouped line are yours, up to what the receipt shows', () => {
    const scanResult = result()
    scanResult.items[0].quantity = 3
    scanResult.items[0].lineTotal = 48
    renderSheet(scanResult)

    mine(0)
    expect(screen.getByLabelText('Quantity for item 1').textContent).toBe('1 of 3')
    fireEvent.click(screen.getByRole('button', { name: 'Increase quantity for item 1' }))
    fireEvent.click(screen.getByRole('button', { name: 'Increase quantity for item 1' }))
    expect(screen.getByLabelText('Quantity for item 1').textContent).toBe('3 of 3')
    expect((screen.getByRole('button', { name: 'Increase quantity for item 1' }) as HTMLButtonElement).disabled).toBe(true)
  })

  // "Not mine" keeps the line on the receipt, so the printed charges keep being spread over the
  // whole bill rather than piling onto what is left.
  it('charges a single line only its own tax and service', () => {
    const { onUseResult } = renderSheet()

    mine(1)
    fireEvent.click(useButton())

    // Water alone: 4.00 plus its own 10% tax and 6% service.
    expect(onUseResult).toHaveBeenCalledWith(expect.objectContaining({ amount: 4.64 }))
  })

  it('splits a shared dish between the people who ate it', () => {
    const { onUseResult } = renderSheet()

    fireEvent.click(screen.getAllByRole('button', { name: 'Shared' })[0])
    expect(screen.getByLabelText('People sharing item 1').textContent).toBe('2')
    expect(useButton().textContent).toMatch(/9\.28$/)

    fireEvent.click(screen.getByRole('button', { name: 'More people sharing item 1' }))
    fireEvent.click(useButton())

    // A third of 16, plus a third of its 16% in charges.
    expect(onUseResult).toHaveBeenCalledWith(expect.objectContaining({ amount: 6.19 }))
  })

  it('splits the whole bill evenly, tax and service included', () => {
    const { onUseResult } = renderSheet()

    fireEvent.click(screen.getByRole('tab', { name: 'Split evenly' }))
    expect(screen.getByTestId('receipt-share-total').textContent).toMatch(/11\.60$/)

    fireEvent.click(screen.getByRole('button', { name: 'More people' }))
    expect(screen.getByText(/left over from rounding/)).toBeTruthy()
    fireEvent.click(useButton())

    expect(onUseResult).toHaveBeenCalledWith(expect.objectContaining({ amount: 7.73 }))
  })

  it('says what the others owe if you paid the bill', () => {
    renderSheet()

    mine(1)

    expect(screen.getByTestId('receipt-split-settle').textContent).toMatch(/owe you RM.18\.56/)
  })

  it('says so when the scanned lines do not add up to the printed total', () => {
    renderSheet({ ...result(), total: 30 })

    expect(screen.getByText(/but the receipt says/)).toBeTruthy()
  })

  it('warns that an unreadable price on any line inflates your cut of a printed charge', () => {
    renderSheet({
      ...result(),
      total: 25,
      items: [
        { name: 'Mine', quantity: 1, unitPrice: 16, lineTotal: 16, confidence: 1 },
        { name: 'Unreadable', quantity: 1, unitPrice: null, lineTotal: null, confidence: 0.2 },
      ],
      charges: [
        { label: 'Service', kind: 'service', operation: 'add', basis: 'subtotal', amount: 5, ratePercent: null, sequence: 0, eligibleItemIndexes: [], confidence: 1 },
      ],
    })

    mine(0)

    expect(screen.getByText(/overstates your\s+share of it/)).toBeTruthy()
  })

  it('drops item-exclusive charges and remaps indexes when an item is deleted', () => {
    const scanResult = result()
    scanResult.items = [
      { name: 'Food', quantity: 1, unitPrice: 16, lineTotal: 16, confidence: 1 },
      { name: 'Water', quantity: 1, unitPrice: 4, lineTotal: 4, confidence: 1 },
      { name: 'Coffee', quantity: 1, unitPrice: 5, lineTotal: 5, confidence: 1 },
    ]
    scanResult.charges = [
      { label: 'Water Tax', kind: 'tax', operation: 'add', basis: 'subtotal', amount: null, ratePercent: 10, sequence: 0, eligibleItemIndexes: [1], confidence: 1 },
      { label: 'Coffee Fee', kind: 'other', operation: 'add', basis: 'subtotal', amount: null, ratePercent: 20, sequence: 1, eligibleItemIndexes: [2], confidence: 1 },
    ]
    const { onUseResult } = renderSheet(scanResult)

    fireEvent.click(screen.getByRole('button', { name: 'Delete Water' }))
    fireEvent.click(screen.getByRole('button', { name: 'All mine' }))

    expect(screen.queryByRole('heading', { name: 'Water' })).toBeNull()
    // Food (16) + Coffee (5) + Coffee Fee (20% of 5 = 1) = 22.00. Water Tax was Water's alone.
    fireEvent.click(useButton())
    expect(onUseResult).toHaveBeenCalledWith(expect.objectContaining({ amount: 22 }))
  })

  // A downward flick anywhere on the sheet, the Android back button and any tab navigation all
  // reach onClose. Deleting the scan there threw away the whole itemised receipt on a mis-swipe.
  it('keeps the scan when the sheet is dismissed rather than discarded', () => {
    const { onClear, onClose } = renderSheet()

    fireEvent.click(screen.getByRole('button', { name: 'dismiss sheet' }))

    expect(onClose).toHaveBeenCalled()
    expect(onClear).not.toHaveBeenCalled()
  })

  it('clears the scan only when it is explicitly discarded', () => {
    const { onClear, onClose } = renderSheet()

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }))

    expect(onClear).toHaveBeenCalledWith('split-1')
    expect(onClose).toHaveBeenCalled()
  })

  // A THB 23.20 share is not RM 23.20. The sheet asks for the rate and records the converted figure.
  it('records a foreign receipt only once a rate is entered', () => {
    const { onUseResult } = renderSheet({ ...result(), currency: 'THB' }, 'MYR')
    expect(screen.getByText(/printed in THB/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'All mine' }))
    expect(useButton().disabled).toBe(true)
    expect(useButton().textContent).toBe('Enter the rate first')

    fireEvent.change(screen.getByLabelText('MYR for 1 THB'), { target: { value: '0.13' } })
    fireEvent.click(useButton())

    expect(onUseResult).toHaveBeenCalledWith(expect.objectContaining({ amount: 3.02 }))
  })

  it('stays quiet when the receipt currency matches the account', () => {
    renderSheet({ ...result(), currency: 'myr' }, 'MYR')

    expect(screen.queryByText(/printed in/)).toBeNull()
  })

  it('marks or clears every line at once', () => {
    renderSheet()

    fireEvent.click(screen.getByRole('button', { name: 'All mine' }))
    expect(screen.getAllByRole('button', { name: 'Mine' }).every(button => button.getAttribute('aria-pressed') === 'true')).toBe(true)

    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(screen.getAllByText('Not yours')).toHaveLength(2)
  })

  it('shows the printed receipt total beside your share for context', () => {
    renderSheet()

    expect(screen.getByTestId('receipt-share-context').textContent).toMatch(/23\.20/)
  })
  it('shows the receipt date in words on the closed details row', () => {
    renderSheet()
    expect(screen.getByText(/Shared Dinner · (Jul 28,|28 Jul) 2026/)).toBeTruthy()
  })
})
