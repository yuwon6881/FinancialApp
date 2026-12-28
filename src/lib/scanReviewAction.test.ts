import { expect, it, vi } from 'vitest'
import { scanReviewAction, withoutOpenedReviews } from './scanReviewAction'

it('withdraws only the review offer whose form is now open', () => {
  const review = { id: '1', message: 'Scanned', action: scanReviewAction(vi.fn(), vi.fn(), 'investments') }
  const undo = { id: '2', message: 'Added', action: { label: 'Undo', onAction: vi.fn() } }
  const toasts = [review, undo]
  expect(withoutOpenedReviews('investments')(toasts)).toEqual([undo])
  // The same list back, so a form opening with nothing to withdraw renders nothing again.
  expect(withoutOpenedReviews('ledger')(toasts)).toBe(toasts)
})
