import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { StabilityTopUpOffer } from './StabilityTopUpOffer'

const offer = {
  coveredBySalaryShare: 0,
  requestedTopUp: 0,
  proposedTopUp: 0,
  maxTopUp: 600,
  safeCap: 500,
  isReduced: false,
  isDeferred: false,
  draws: [],
}

const income = {
  amount: 1000, essentialsAlloc: 0.5, growthAlloc: 0.25, stabilityAlloc: 0.15, rewardsAlloc: 0.1,
  stabilityBalance: 8000, stabilityTarget: 10000, stabilityOverflowRedirect: 'Growth 100%',
}

describe('StabilityTopUpOffer', () => {
  it('does not call the payment covered when committed money held the suggestion at zero', () => {
    render(
      <StabilityTopUpOffer
        offer={{ ...offer, requestedTopUp: 100, coveredBySalaryShare: 0, isReduced: true, limitedBy: 'Essentials' }}
        accepted={false}
        onToggle={vi.fn()}
        amount=""
        onAmountChange={vi.fn()}
        income={income}
        currency="USD"
        hideSensitive={false}
      />,
    )

    expect(screen.getByText(/Bills and savings goals already need the rest of this income/)).toBeTruthy()
    expect(screen.queryByText(/covered/)).toBeNull()
  })

  it('says when this income\'s usual share already covers the payment', () => {
    render(
      <StabilityTopUpOffer
        offer={{ ...offer, coveredBySalaryShare: 150 }}
        accepted={false}
        onToggle={vi.fn()}
        amount=""
        onAmountChange={vi.fn()}
        income={income}
        currency="USD"
        hideSensitive={false}
      />,
    )

    expect(screen.getByText(/Your usual share \(\$150\.00\) already covers this cycle’s payment/)).toBeTruthy()
  })

  it('keeps a no-default optional reimbursement visible after the cycle plan is covered', () => {
    const onToggle = vi.fn()
    render(
      <StabilityTopUpOffer
        offer={offer}
        accepted={false}
        onToggle={onToggle}
        amount=""
        onAmountChange={vi.fn()}
        income={income}
        currency="USD"
        hideSensitive={false}
      />,
    )

    expect(screen.getByText(/This cycle’s payment is covered/i)).toBeTruthy()
    expect(screen.queryByText(/Suggested:/i)).toBeNull()
    fireEvent.click(screen.getByRole('checkbox'))
    expect(onToggle).toHaveBeenCalledWith(true)
  })

  // Same zero suggestion, a different reason: calling a plan that has not started "covered" told
  // the user they had already put money back when they had not.
  it('says a plan that has not started rather than calling it covered', () => {
    render(
      <StabilityTopUpOffer
        offer={{ ...offer, isDeferred: true }}
        accepted={false}
        onToggle={vi.fn()}
        amount=""
        onAmountChange={vi.fn()}
        income={income}
        currency="USD"
        hideSensitive={false}
      />,
    )

    expect(screen.getByText(/Putting this back starts next cycle/i)).toBeTruthy()
    expect(screen.queryByText(/planned amount is covered/i)).toBeNull()
    // The option itself stays available, so an early put-back is still possible.
    expect(screen.getByRole('checkbox')).toBeTruthy()
  })

  it('requires an entered amount when there is no suggested default', () => {
    render(
      <StabilityTopUpOffer
        offer={offer}
        accepted
        onToggle={vi.fn()}
        amount=""
        onAmountChange={vi.fn()}
        income={income}
        currency="USD"
        hideSensitive={false}
      />,
    )

    expect(screen.getByPlaceholderText('Enter an amount').getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('Enter a valid amount to see the updated split.')).toBeTruthy()
    expect(screen.getAllByText('—')).toHaveLength(8)
  })

  it('shows a "Put back RM x" button when unticked with a proposal and clicking it calls onToggle(true) and onAmountChange("")', () => {
    const onToggle = vi.fn()
    const onAmountChange = vi.fn()
    render(
      <StabilityTopUpOffer
        offer={{ ...offer, proposedTopUp: 100, maxTopUp: 200 }}
        accepted={false}
        onToggle={onToggle}
        amount=""
        onAmountChange={onAmountChange}
        income={income}
        currency="MYR"
        hideSensitive={false}
      />,
    )

    const button = screen.getByRole('button', { name: /Put back/i })
    expect(button.textContent).toMatch(/Put back RM\s*100\.00/)
    expect(screen.getByText(/of the RM\s*200\.00 still to go\./i)).toBeTruthy()
    expect(screen.getByText(/Up to RM\s*200\.00 can go back from this income\./i)).toBeTruthy()

    fireEvent.click(button)
    expect(onToggle).toHaveBeenCalledWith(true)
    expect(onAmountChange).toHaveBeenCalledWith('')
  })

  it('shows Suggested chip pressed when amount is empty and clicking All calls onAmountChange(maxTopUp.toFixed(2))', () => {
    const onAmountChange = vi.fn()
    render(
      <StabilityTopUpOffer
        offer={{ ...offer, proposedTopUp: 100, maxTopUp: 300 }}
        accepted
        onToggle={vi.fn()}
        amount=""
        onAmountChange={onAmountChange}
        income={income}
        currency="MYR"
        hideSensitive={false}
      />,
    )

    const suggestedChip = screen.getByRole('button', { name: /^Suggested/i })
    const allChip = screen.getByRole('button', { name: /^All/i })

    expect(suggestedChip.getAttribute('aria-pressed')).toBe('true')
    expect(allChip.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(allChip)
    expect(onAmountChange).toHaveBeenCalledWith('300.00')
  })

  it('omits the All chip when maxTopUp === proposedTopUp', () => {
    render(
      <StabilityTopUpOffer
        offer={{ ...offer, proposedTopUp: 250, maxTopUp: 250 }}
        accepted
        onToggle={vi.fn()}
        amount=""
        onAmountChange={vi.fn()}
        income={income}
        currency="USD"
        hideSensitive={false}
      />,
    )

    expect(screen.getByRole('button', { name: /^Suggested/i })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /^All/i })).toBeNull()
  })

  it('omits the Suggested chip when proposedTopUp <= 0', () => {
    render(
      <StabilityTopUpOffer
        offer={{ ...offer, proposedTopUp: 0, maxTopUp: 300 }}
        accepted
        onToggle={vi.fn()}
        amount=""
        onAmountChange={vi.fn()}
        income={income}
        currency="USD"
        hideSensitive={false}
      />,
    )

    expect(screen.queryByRole('button', { name: /^Suggested/i })).toBeNull()
    expect(screen.getByRole('button', { name: /^All/i })).toBeTruthy()
  })

  it('never prints a digit inside chips or result line when hideSensitive is true', () => {
    render(
      <StabilityTopUpOffer
        offer={{ ...offer, proposedTopUp: 150, maxTopUp: 450, safeCap: 500 }}
        accepted
        onToggle={vi.fn()}
        amount=""
        onAmountChange={vi.fn()}
        income={income}
        currency="USD"
        hideSensitive
      />,
    )

    const chipGroup = screen.getByRole('group', { name: 'Amount to put back' })
    expect(chipGroup.textContent).not.toMatch(/\d/)

    const resultLine = screen.getByText(/goes back into your emergency fund/i)
    expect(resultLine.textContent).not.toMatch(/\d/)
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('prevents All chip, placeholder, and over-max/safe-cap threshold oracles when hideSensitive is true', () => {
    const onAmountChange = vi.fn()
    render(
      <StabilityTopUpOffer
        offer={{ ...offer, proposedTopUp: 150, maxTopUp: 450, safeCap: 300 }}
        accepted
        onToggle={vi.fn()}
        amount="999"
        onAmountChange={onAmountChange}
        income={income}
        currency="USD"
        hideSensitive
      />,
    )

    const allChip = screen.getByRole('button', { name: /^All/i }) as HTMLButtonElement
    expect(allChip.disabled).toBe(true)
    fireEvent.click(allChip)
    expect(onAmountChange).not.toHaveBeenCalled()

    const input = screen.getByPlaceholderText('Enter an amount')
    expect(input.getAttribute('aria-invalid')).not.toBe('true')
    expect(screen.queryByText(/That is more than/i)).toBeNull()
    expect(screen.queryByText(/bills or commitments may be short/i)).toBeNull()
  })

  it('shows the result line for a valid amount and hides it for an over-max amount', () => {
    const { rerender } = render(
      <StabilityTopUpOffer
        offer={{ ...offer, proposedTopUp: 100, maxTopUp: 200 }}
        accepted
        onToggle={vi.fn()}
        amount="150"
        onAmountChange={vi.fn()}
        income={income}
        currency="USD"
        hideSensitive={false}
      />,
    )

    expect(screen.getByText(/150\.00 goes back into your emergency fund\./i)).toBeTruthy()

    rerender(
      <StabilityTopUpOffer
        offer={{ ...offer, proposedTopUp: 100, maxTopUp: 200 }}
        accepted
        onToggle={vi.fn()}
        amount="250"
        onAmountChange={vi.fn()}
        income={income}
        currency="USD"
        hideSensitive={false}
      />,
    )

    expect(screen.queryByText(/goes back into your emergency fund\./i)).toBeNull()
    expect(screen.getByText(/That is more than the .* this pay packet can put back\./i)).toBeTruthy()
  })

  it('renders "Where it comes from" open by default so content is visible without clicking', () => {
    render(
      <StabilityTopUpOffer
        offer={{ ...offer, proposedTopUp: 100, maxTopUp: 200 }}
        accepted
        onToggle={vi.fn()}
        amount="100"
        onAmountChange={vi.fn()}
        income={income}
        currency="USD"
        hideSensitive={false}
      />,
    )

    const details = screen.getByText('Where it comes from').closest('details')
    expect(details?.hasAttribute('open')).toBe(true)
    expect(screen.getByRole('table', { name: /Estimated split of this income/ })).toBeTruthy()
    const rows = screen.getAllByRole('row').map(row =>
      Array.from(row.querySelectorAll('td')).map(cell => cell.textContent?.replace(/\s/g, '')))
    expect(rows.slice(1)).toEqual([
      ['500.00', '−58.82', '441.18'],
      ['250.00', '−29.41', '220.59'],
      ['150.00', '+100.00', '250.00'],
      ['100.00', '−11.77', '88.23'],
    ])
  })
})
