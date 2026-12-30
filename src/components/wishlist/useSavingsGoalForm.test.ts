import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { FormEvent } from 'react'
import type { SavingsGoal } from '../../types'
import { useSavingsGoalForm } from './useSavingsGoalForm'

const goal: SavingsGoal = {
  id: 7,
  name: 'Car Maintenance',
  fundingBucket: 'Rewards',
  targetAmount: 1200,
  earmarkedAmount: 400,
  targetDate: '2030-09-20',
  priority: 'Medium',
  status: 'active',
  isRecurring: false,
  recurrenceMonths: 12,
  cycleFundedAmount: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
}

function setup(freeInBucket: (bucket: string) => number = () => 0) {
  const onAddGoal = vi.fn()
  const onUpdateGoal = vi.fn()
  const view = renderHook(() => useSavingsGoalForm({
    goals: [goal],
    hideSensitive: false,
    cycleDay: 1,
    freeInBucket,
    onAddGoal,
    onUpdateGoal,
  }))
  return { ...view, onAddGoal, onUpdateGoal }
}

// A form event stands in for the submit; the hook only reads currentTarget to move focus.
const submitEvent = () => ({
  preventDefault: () => undefined,
  currentTarget: document.createElement('form'),
}) as unknown as FormEvent<HTMLFormElement>

const typeAmount = (
  form: ReturnType<typeof useSavingsGoalForm>,
  amount: string,
) => {
  form.handleTargetChange({ target: { value: amount } } as never)
}

describe('useSavingsGoalForm', () => {
  it('saves the whole of a sum typed as the target, and passes on what the form was opened with', async () => {
    const { result, onAddGoal, onUpdateGoal } = setup(() => 10_000)
    act(() => { result.current.handleOpenAddModal() })
    act(() => {
      result.current.setNameInput('Trip')
      typeAmount(result.current, '1000+250')
    })
    await act(async () => { await result.current.handleSaveAdd(submitEvent()) })
    expect(onAddGoal).toHaveBeenCalledWith(expect.objectContaining({ targetAmount: 1250 }))

    act(() => { result.current.handleOpenEditModal(goal) })
    act(() => { typeAmount(result.current, '1200+') })
    await act(async () => { await result.current.handleSaveEdit(submitEvent()) })
    expect(onUpdateGoal).not.toHaveBeenCalled()
    expect(result.current.errors.target).toBeTruthy()
    act(() => { typeAmount(result.current, '1300') })
    await act(async () => { await result.current.handleSaveEdit(submitEvent()) })
    expect(onUpdateGoal).toHaveBeenCalledWith(7, expect.objectContaining({ targetAmount: 1300 }), goal)
  })

  it('keeps the day a commitment repeats on until its deadline is changed', async () => {
    const recurring = { ...goal, isRecurring: true, recurrenceMonths: 1, targetDate: '2027-02-28', recurrenceDayOfMonth: 31 }
    const { result, onUpdateGoal } = setup(() => 10_000)
    act(() => { result.current.handleOpenEditModal(recurring) })
    act(() => { result.current.setNameInput('Renamed') })
    await act(async () => { await result.current.handleSaveEdit(submitEvent()) })
    expect(onUpdateGoal.mock.calls[0][1]).toMatchObject({ name: 'Renamed', recurrenceDayOfMonth: 31 })

    act(() => { result.current.handleOpenEditModal(recurring) })
    act(() => { result.current.setDateInput('2027-03-05') })
    await act(async () => { await result.current.handleSaveEdit(submitEvent()) })
    expect(onUpdateGoal.mock.calls[1][1]).toMatchObject({ targetDate: '2027-03-05', recurrenceDayOfMonth: null })
  })

  it('only moves a commitment to a bucket with room for what is already set aside', async () => {
    const { result, onUpdateGoal } = setup(bucket => bucket === 'Essentials' ? 399.99 : 400)
    act(() => { result.current.handleOpenEditModal(goal) })
    act(() => { result.current.setFundingBucketInput('Essentials') })
    await act(async () => { await result.current.handleSaveEdit(submitEvent()) })
    expect(result.current.errors.fundingBucket).toBe('Essentials does not have enough free money for what is already set aside.')
    expect(onUpdateGoal).not.toHaveBeenCalled()

    // Lowering the target shrinks what has to move with it.
    act(() => { typeAmount(result.current, '390') })
    await act(async () => { await result.current.handleSaveEdit(submitEvent()) })
    expect(onUpdateGoal).toHaveBeenCalledWith(7, expect.objectContaining({ fundingBucket: 'Essentials', targetAmount: 390 }), goal)
  })

  it('opens an Ask AI draft that names Stability on Rewards instead', () => {
    // Built once, as the app hands it over: a new draft on every render would open it again each time.
    const options = {
      goals: [goal], hideSensitive: false, cycleDay: 1, freeInBucket: () => 0, onAddGoal: vi.fn(), onUpdateGoal: vi.fn(),
      aiDraft: { nonce: 1, fields: { name: 'Road tax', targetAmount: 300, fundingBucket: 'Stability' } },
    }
    const view = renderHook(() => useSavingsGoalForm(options))
    expect(view.result.current.fundingBucketInput).toBe('Rewards')
  })

  it('asks a commitment saved in Growth before the rule to move before an edit saves', async () => {
    const { result, onUpdateGoal } = setup(() => 400)
    // One saved in Growth before the rule opens as it is, and has to move before an edit saves.
    act(() => { result.current.handleOpenEditModal({ ...goal, fundingBucket: 'Growth' }) })
    expect(result.current.fundingBucketInput).toBe('Growth')
    await act(async () => { await result.current.handleSaveEdit(submitEvent()) })
    expect(result.current.errors.fundingBucket).toBe('Commitments can only be funded from Essentials or Rewards.')
    expect(onUpdateGoal).not.toHaveBeenCalled()

    act(() => { result.current.setFundingBucketInput('Rewards') })
    await act(async () => { await result.current.handleSaveEdit(submitEvent()) })
    expect(onUpdateGoal).toHaveBeenCalledWith(7, expect.objectContaining({ fundingBucket: 'Rewards' }), expect.objectContaining({ fundingBucket: 'Growth' }))
  })

  // Lowering the target releases the surplus — SavingsGoalService.UpdateGoalAsync clamps the
  // earmark and reopens the cycle tally. As a validation error this refused the only path to the
  // behaviour its own message described, so the target could never be lowered once money was in.
  it('saves a target below what is already set aside, and reports what that releases', async () => {
    const { result, onUpdateGoal } = setup()

    act(() => { result.current.handleOpenEditModal(goal) })
    act(() => { typeAmount(result.current, '250') })

    expect(result.current.releasedByLowerTarget).toBe(150)

    await act(async () => { await result.current.handleSaveEdit(submitEvent()) })

    expect(result.current.errors.target).toBeFalsy()
    expect(onUpdateGoal).toHaveBeenCalledWith(7, expect.objectContaining({ targetAmount: 250 }), goal)
  })

  // The server keeps the clamped earmark and moves it; the surplus stays in the bucket it came from.
  it('names the bucket the surplus returns to, not the one the goal is moving to', () => {
    const { result } = setup()

    act(() => { result.current.handleOpenEditModal({ ...goal, fundingBucket: 'Essentials' }) })
    act(() => { typeAmount(result.current, '250') })
    act(() => { result.current.setFundingBucketInput('Growth') })

    expect(result.current.releasedByLowerTarget).toBe(150)
    expect(result.current.releasedToBucket).toBe('Essentials')
  })

  it('has nothing to release while the target still covers the money set aside', () => {
    const { result } = setup()

    act(() => { result.current.handleOpenEditModal(goal) })
    act(() => { typeAmount(result.current, '900') })

    expect(result.current.releasedByLowerTarget).toBe(0)
  })

  it('still refuses an empty target, which is a half-typed field rather than a release', async () => {
    const { result, onUpdateGoal } = setup()

    act(() => { result.current.handleOpenEditModal(goal) })
    act(() => { typeAmount(result.current, '') })
    await act(async () => { await result.current.handleSaveEdit(submitEvent()) })

    expect(result.current.errors.target).toBeTruthy()
    expect(onUpdateGoal).not.toHaveBeenCalled()
  })

  it('closes and clears an open goal workflow when sensitive mode activates', () => {
    const onAddGoal = vi.fn()
    const onUpdateGoal = vi.fn()
    const { result, rerender } = renderHook(
      ({ hideSensitive }) => useSavingsGoalForm({
        goals: [goal],
        hideSensitive,
        cycleDay: 1,
        freeInBucket: () => 0,
        onAddGoal,
        onUpdateGoal,
      }),
      { initialProps: { hideSensitive: false } },
    )

    act(() => {
      result.current.handleOpenEditModal(goal)
      result.current.setNameInput('Unsaved private value')
    })
    expect(result.current.showEditModal).toBe(true)

    rerender({ hideSensitive: true })

    expect(result.current.showEditModal).toBe(false)
    expect(result.current.editingGoal).toBeNull()
    expect(result.current.nameInput).toBe('')
    expect(onUpdateGoal).not.toHaveBeenCalled()
  })
})
