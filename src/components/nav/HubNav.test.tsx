import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HubNav } from './HubNav'
import { destinationForTab, rememberSection } from './navModel'

const plan = destinationForTab('budget')!
const names = (nav: HTMLElement) => within(nav).getAllByRole('button').map(button => button.textContent)

describe('HubNav', () => {
  afterEach(() => sessionStorage.clear())

  it('names the page in the inner row and its group in the outer one', () => {
    render(<HubNav destination={plan} activeSectionId="commitments" onSelect={vi.fn()} />)
    const outer = screen.getByRole('navigation', { name: 'Plan sections' })
    const inner = screen.getByRole('navigation', { name: 'Savings pages' })
    expect(names(outer)).toEqual(['Budget', 'Bills', 'Savings'])
    expect(names(inner)).toEqual(['Stability fund', 'Commitments', 'Rewards'])
    expect(within(outer).getByRole('button', { name: 'Savings' }).getAttribute('aria-current')).toBe('true')
    expect(within(inner).getByRole('button', { name: 'Commitments' }).getAttribute('aria-current')).toBe('page')
  })

  it('shows no inner row for an entry that is a single page', () => {
    render(<HubNav destination={plan} activeSectionId="budget" onSelect={vi.fn()} />)
    expect(screen.getAllByRole('navigation')).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Budget' }).getAttribute('aria-current')).toBe('page')
  })

  it('returns to the page last used in a group and stays put on the open one', () => {
    rememberSection('plan', 'rewards')
    const onSelect = vi.fn()
    render(<HubNav destination={plan} activeSectionId="loans" onSelect={onSelect} />)
    const outer = screen.getByRole('navigation', { name: 'Plan sections' })
    fireEvent.click(within(outer).getByRole('button', { name: 'Bills' }))
    expect(onSelect).not.toHaveBeenCalled()
    fireEvent.click(within(outer).getByRole('button', { name: 'Savings' }))
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'rewards' }))
    fireEvent.click(within(screen.getByRole('navigation', { name: 'Bills pages' })).getByRole('button', { name: 'Bills' }))
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'bills' }))
  })
})
