import { render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { UnfinishedEntryOffer } from './UnfinishedEntryOffer'
import type { UnfinishedEntry } from './useUnfinishedEntry'

const entry = (over: Partial<UnfinishedEntry>) => ({ description: '', amount: '', transactionType: 'outflow', ...over }) as UnfinishedEntry

it('keeps the amount in view beside a name of any length', () => {
  render(<UnfinishedEntryOffer entry={entry({ description: 'Team lunch at the new place beside the office', amount: '48.90' })} currency="MYR" onResume={vi.fn()} />)
  expect(screen.getByText('Team lunch at the new place beside the office').className).toContain('truncate')
  expect(screen.getByText(/48\.90/).className).toContain('shrink-0')
})

it('shows what there is when only one of them was typed', () => {
  const { container, rerender } = render(<UnfinishedEntryOffer entry={entry({ amount: '12' })} currency="MYR" onResume={vi.fn()} />)
  expect(container.textContent).not.toContain('·')
  rerender(<UnfinishedEntryOffer entry={entry({ description: 'Lunch' })} currency="MYR" onResume={vi.fn()} />)
  expect(container.textContent).not.toContain('·')
})
