import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DraftStagingView } from './DraftStagingView'
import type { DraftTransaction, Transaction } from '../types'
import { financialDate } from '../lib/financialDate'
import { SENSITIVE_AMOUNT_MASK } from '../lib/utils'
import { clearSessionSafeDrafts, markSessionSafeDrafts } from '../lib/sessionSafeDrafts'

const draft: Transaction = {
  id: 'draft-1',
  description: 'Car Fuel',
  amount: -30,
  date: '2026-07-13',
  category: 'Transport',
  ledgerCategory: 'Essentials',
  accountId: 'acct-essentials',
  stabilityReloadIntent: 'NotRequired',
  isPendingSync: true,
}

const editorProps = {
  autocompleteSuggestions: [],
  transactions: [],
  essentialsAlloc: 0.5,
  growthAlloc: 0.25,
  stabilityAlloc: 0.15,
  rewardsAlloc: 0.1,
  cycleDay: 28,
  stabilityBalance: 1000,
  stabilityTarget: 10000,
  stabilityOverflowRedirect: '',
}

function renderView(overrides: Partial<React.ComponentProps<typeof DraftStagingView>> = {}) {
  const props: React.ComponentProps<typeof DraftStagingView> = {
    draftTransactions: [draft],
    categories: [{ id: 'transport', name: 'Transport', type: 'outflow' }],
    onUpdateDraftTransaction: vi.fn(),
    onLoadDraftDocumentChanges: vi.fn().mockResolvedValue({ pending: [], unlinkIds: [] }),
    onCountDraftDocuments: vi.fn().mockResolvedValue({}),
    onDeleteDraftTransaction: vi.fn(),
    onReorderDraftTransactions: vi.fn(),
    onSyncDraftBatch: vi.fn(),
    hideSensitive: false,
    onCancel: vi.fn(),
    editorProps,
    ...overrides,
  }
  render(<DraftStagingView {...props} />)
  return props
}

/** The page's action stays off until every draft's attachments have been read back. */
const waitForAttachmentCheck = (action: string) => waitFor(() =>
  expect((screen.getByRole('button', { name: action }) as HTMLButtonElement).disabled).toBe(false))

describe('DraftStagingView', () => {
  beforeEach(() => {
    clearSessionSafeDrafts()
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    })
  })

  it('opens the shared transaction sheet in draft mode', async () => {
    renderView()

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit Car Fuel' })[0])

    expect(await screen.findByRole('heading', { name: 'Edit Draft' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save Draft' })).toBeTruthy()
    expect((screen.getByRole('radio', { name: /outflow/i }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('keeps the draft card opaque while its swipe actions sit behind it', async () => {
    window.innerWidth = 500
    renderView()

    await waitFor(() => {
      const surface = document.querySelector('[data-swipe-content]')
      expect(surface?.className).toContain('bg-card')
      expect(surface?.className).not.toContain('bg-card/92')
    })
  })

  it('keeps long draft wording and amounts contained in the primary row', async () => {
    window.innerWidth = 500
    renderView({
      draftTransactions: [{
        ...draft,
        description: 'Monthly household essentials and school supplies',
        category: 'Household essentials and school supplies',
      }],
    })

    await waitFor(() => {
      const surface = document.querySelector('[data-swipe-content]')
      expect(surface?.firstElementChild?.className).toContain('items-start')
      expect(surface?.firstElementChild?.querySelector('.amount-text')?.className).toContain('max-w-[45%]')
      expect(screen.getByText('Household essentials and school supplies').className).toContain('truncate')
    })
  })

  it('lets keyboard users move a draft with the same reorder grip used by Investment Settings', async () => {
    const onReorderDraftTransactions = vi.fn()
    const secondDraft = { ...draft, id: 'draft-2', description: 'Groceries' }
    renderView({
      draftTransactions: [draft, secondDraft],
      onReorderDraftTransactions,
    })
    await screen.findByText('No attachments')

    const firstGrip = screen.getByRole('button', { name: /Reorder Car Fuel\. Position 1 of 2/i })
    expect(firstGrip.className).toContain('touch-none')
    expect(firstGrip.className).toContain('size-11')
    fireEvent.keyDown(firstGrip, { key: 'ArrowDown' })

    expect(onReorderDraftTransactions).toHaveBeenCalledWith([secondDraft, draft])
  })

  it('labels the recording position and explains the reversed newest-first Ledger order', async () => {
    renderView({
      draftTransactions: [draft, { ...draft, id: 'draft-2', description: 'Groceries' }],
    })
    await screen.findByText('No attachments')

    expect(screen.getByRole('button', { name: /Reorder Car Fuel\. Position 1 of 2/i }).textContent).toContain('1')
    expect(screen.getByRole('button', { name: /Reorder Groceries\. Position 2 of 2/i }).textContent).toContain('2')
    expect(screen.getByText(/same-day drafts appear in reverse order/i)).toBeTruthy()
  })

  it('summarizes a queue, and leaves a single draft to its own card', async () => {
    window.innerWidth = 500
    renderView({ draftTransactions: [draft, { ...draft, id: 'draft-2', description: 'Groceries', amount: -45 }] })

    const summary = screen.getByRole('region', { name: 'Queue summary' })
    expect(summary.textContent).toContain('75.00')
    expect(screen.getByText('All ready')).toBeTruthy()
    expect(screen.getAllByText('Ready')).toHaveLength(2)
    await screen.findByText('No attachments')
  })

  it('shows one draft with one title and one action', async () => {
    window.innerWidth = 500
    renderView({ draftTransactions: [{ ...draft, ledgerCategory: 'Stability', stabilityReloadIntent: 'Unanswered' }], onAddAnother: vi.fn() })
    await waitForAttachmentCheck('Review Car Fuel')

    expect(screen.getAllByText('Review drafts')).toHaveLength(1)
    expect(screen.queryByRole('region', { name: 'Queue summary' })).toBeNull()
    expect(screen.queryByText(/same-day drafts appear in reverse order/i)).toBeNull()
    expect(screen.queryByRole('button', { name: /Reorder/ })).toBeNull()
    expect(screen.getAllByText('Review')).toHaveLength(1)
  })

  it('opens a draft from anywhere on its card on a phone', async () => {
    window.innerWidth = 500
    renderView()
    await waitForAttachmentCheck('Add 1 draft to Ledger')

    fireEvent.click(screen.getByText('Transport'))
    expect(await screen.findByRole('heading', { name: 'Edit Draft' })).toBeTruthy()
  })

  it('says how many files are attached on the card itself', async () => {
    renderView({ onCountDraftDocuments: vi.fn(async (ids: string[]) => Object.fromEntries(ids.map(id => [id, 1]))) })

    expect(await screen.findByText('1 attachment')).toBeTruthy()
  })

  it('uses one Add draft action across responsive layouts', async () => {
    const onAddAnother = vi.fn()
    renderView({ onAddAnother })
    await waitForAttachmentCheck('Add 1 draft to Ledger')

    const addDraft = screen.getByRole('button', { name: 'Add draft' })
    expect(addDraft.className).not.toContain('hidden')
    expect(screen.getAllByRole('button', { name: 'Add draft' })).toHaveLength(1)
    fireEvent.click(addDraft)
    expect(onAddAnother).toHaveBeenCalledTimes(1)
  })

  it('uses an onboarding empty state without hiding the Ledger exit', () => {
    const onAddAnother = vi.fn()
    renderView({ draftTransactions: [], onAddAnother })

    expect(screen.getByRole('heading', { name: 'Your draft queue is clear' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Post Transaction' }))
    expect(onAddAnother).toHaveBeenCalledTimes(1)
    // The Activity section row is the way back; the empty state keeps its own exit.
    expect(screen.getAllByRole('button', { name: 'Back to Ledger' })).toHaveLength(1)
  })

  it('routes an incomplete Stability drawdown to review instead of syncing', async () => {
    const onSyncDraftBatch = vi.fn()
    renderView({
      draftTransactions: [{ ...draft, ledgerCategory: 'Stability', stabilityReloadIntent: 'Unanswered' }],
      onSyncDraftBatch,
    })

    expect(screen.getAllByText('Needs review').length).toBeGreaterThan(0)
    fireEvent.click(await screen.findByRole('button', { name: 'Review Car Fuel' }))

    expect(await screen.findByRole('heading', { name: 'Edit Draft' })).toBeTruthy()
    expect(onSyncDraftBatch).not.toHaveBeenCalled()
  })

  describe('against the buckets', () => {
    const summaries = [
      { name: 'Essentials', remaining: 100 }, { name: 'Growth', remaining: 0 }, { name: 'Stability', remaining: 0 }, { name: 'Rewards', remaining: 300 },
    ] as unknown as React.ComponentProps<typeof DraftStagingView>['editorProps']['ledgerSummaries']
    const accounts = [
      { id: 'acct-essentials', name: 'Main', bucket: 'Essentials', isArchived: false },
      { id: 'acct-rewards', name: 'Fun', bucket: 'Rewards', isArchived: false },
      { id: 'acct-growth', name: 'Broker', bucket: 'Growth', isArchived: false },
    ] as unknown as React.ComponentProps<typeof DraftStagingView>['editorProps']['accounts']
    const holiday = { id: 1, name: 'Holiday', fundingBucket: 'Rewards', earmarkedAmount: 280, targetAmount: 500, status: 'active' }
    const withBuckets = {
      ...editorProps, stabilityTarget: 0, accounts, ledgerSummaries: summaries, savingsGoals: [holiday], reservedBills: {}, activeRecurringPayments: [],
    } as unknown as React.ComponentProps<typeof DraftStagingView>['editorProps']
    const today = financialDate()
    const spend = (id: string, amount: number): DraftTransaction => ({ ...draft, id, description: id, amount, date: today })
    const transfer: DraftTransaction = {
      ...draft, id: 'move', description: 'Invest a bit', amount: 50, date: today, category: 'Transfer',
      ledgerCategory: 'Transfer:Rewards->Growth', accountId: 'acct-rewards', counterAccountId: 'acct-growth',
    }

    it('says which draft the queue runs short at, and still lets a spend be added', async () => {
      const props = renderView({ draftTransactions: [spend('Fuel', -60), spend('Groceries', -70)], editorProps: withBuckets })
      await waitForAttachmentCheck('Add 2 drafts to Ledger')

      expect(screen.getAllByText(/below zero/)).toHaveLength(1)
      expect(screen.getByText(/Takes Essentials .*30\.00 below zero/)).toBeTruthy()
      fireEvent.click(screen.getByRole('button', { name: 'Add 2 drafts to Ledger' }))
      await waitFor(() => expect(props.onSyncDraftBatch).toHaveBeenCalled())
    })

    it('asks before a transfer takes commitment money, in the queue and in the form it opens', async () => {
      const props = renderView({ draftTransactions: [transfer], editorProps: withBuckets })
      await waitForAttachmentCheck('Review Invest a bit')
      expect(screen.getByText(/This takes money set aside for commitments/)).toBeTruthy()

      fireEvent.click(screen.getByRole('button', { name: 'Review Invest a bit' }))
      fireEvent.click(await screen.findByRole('checkbox', { name: 'Move it anyway' }))
      fireEvent.click(screen.getByRole('button', { name: 'Save Draft' }))

      await waitFor(() => expect(props.onUpdateDraftTransaction).toHaveBeenCalled())
      expect(vi.mocked(props.onUpdateDraftTransaction).mock.calls[0][1].confirmedCommitmentMove)
        .toEqual({ source: 'Rewards', amount: 50, shortfall: 30 })
    })

    it('does not ask again for the transfer already agreed to', async () => {
      renderView({
        draftTransactions: [{ ...transfer, confirmedCommitmentMove: { source: 'Rewards', amount: 50, shortfall: 30 } }],
        editorProps: withBuckets,
      })
      await waitForAttachmentCheck('Add 1 draft to Ledger')
      expect(screen.getByText(/Leaves Rewards .*30\.00 short for commitments/)).toBeTruthy()

      fireEvent.click(screen.getAllByRole('button', { name: 'Edit Invest a bit' })[0])
      expect((await screen.findByRole('checkbox', { name: 'Move it anyway' }) as HTMLInputElement).checked).toBe(true)
    })

    it('shows the open draft what the drafts before it leave', async () => {
      renderView({ draftTransactions: [spend('Fuel', -60), spend('Groceries', -30)], editorProps: withBuckets })
      fireEvent.click(screen.getAllByRole('button', { name: 'Edit Groceries' })[0])
      const impact = await screen.findByText(/left this cycle/)
      expect(impact.closest('[role="status"]')?.textContent).toMatch(/40\.00.*10\.00/)
    })

    it('hides every amount it adds when balances are hidden', async () => {
      renderView({ draftTransactions: [spend('Fuel', -160), transfer], editorProps: withBuckets, hideSensitive: true })
      expect(screen.queryByText(/below zero|short for/)).toBeNull()
      await screen.findByText('No attachments')
    })
  })

  it('totals spending, income and transfers separately', async () => {
    renderView({ draftTransactions: [
      draft, { ...draft, id: 'in', amount: 500, ledgerCategory: 'Rewards' }, { ...draft, id: 'move', amount: 20, ledgerCategory: 'Transfer:Rewards->Growth' },
    ] })
    const summary = screen.getByRole('region', { name: 'Queue summary' })
    expect(summary.textContent).toMatch(/Money out.*30\.00.*Money in.*500\.00.*Moved.*20\.00/)
    await screen.findByText('No attachments')
  })

  it('points out a draft of something already recorded, without blocking it', async () => {
    renderView({ editorProps: { ...editorProps, transactions: [{ ...draft, id: 'tx-1', description: 'PETRONAS' }] } })
    await waitForAttachmentCheck('Add 1 draft to Ledger')
    expect(screen.getByText('PETRONAS is already in the Ledger for the same amount on this day.')).toBeTruthy()
  })

  it('adds a valid reviewed batch to the Ledger', async () => {
    const onSyncDraftBatch = vi.fn().mockResolvedValue(undefined)
    renderView({ onSyncDraftBatch })

    fireEvent.click(await screen.findByRole('button', { name: 'Add 1 draft to Ledger' }))

    await waitFor(() => expect(onSyncDraftBatch).toHaveBeenCalledTimes(1))
  })

  it('blocks the batch when attachment hydration fails', async () => {
    const onSyncDraftBatch = vi.fn()
    renderView({
      onCountDraftDocuments: vi.fn().mockRejectedValue(new Error('IndexedDB unavailable')),
      onSyncDraftBatch,
    })

    expect((await screen.findByRole('alert')).textContent).toContain('Draft attachments could not be checked')
    expect((screen.getByRole('button', { name: 'Add 1 draft to Ledger' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('checks the whole queue for files once, and not again when it is reordered', async () => {
    const onCountDraftDocuments = vi.fn().mockResolvedValue({})
    const secondDraft = { ...draft, id: 'draft-2', description: 'Groceries' }
    const { rerender } = render(
      <DraftStagingView
        draftTransactions={[draft, secondDraft]}
        categories={[{ id: 'transport', name: 'Transport', type: 'outflow' }]}
        onUpdateDraftTransaction={vi.fn()}
        onLoadDraftDocumentChanges={vi.fn()}
        onCountDraftDocuments={onCountDraftDocuments}
        onDeleteDraftTransaction={vi.fn()}
        onReorderDraftTransactions={vi.fn()}
        onSyncDraftBatch={vi.fn()}
        hideSensitive={false}
        onCancel={vi.fn()}
        editorProps={editorProps}
      />,
    )

    await screen.findByText('No attachments')
    expect(onCountDraftDocuments).toHaveBeenCalledTimes(1)

    rerender(
      <DraftStagingView
        draftTransactions={[secondDraft, draft]}
        categories={[{ id: 'transport', name: 'Transport', type: 'outflow' }]}
        onUpdateDraftTransaction={vi.fn()}
        onLoadDraftDocumentChanges={vi.fn()}
        onCountDraftDocuments={onCountDraftDocuments}
        onDeleteDraftTransaction={vi.fn()}
        onReorderDraftTransactions={vi.fn()}
        onSyncDraftBatch={vi.fn()}
        hideSensitive={false}
        onCancel={vi.fn()}
        editorProps={editorProps}
      />,
    )

    expect(screen.queryByText('Checking attachments…')).toBeNull()
    expect(screen.getByText('No attachments')).toBeTruthy()
    expect(onCountDraftDocuments).toHaveBeenCalledTimes(1)
  })

  it('allows adding, reordering, deleting, editing current-session drafts, and submitting while sensitive mode masks amounts', async () => {
    const onReorderDraftTransactions = vi.fn()
    const onDeleteDraftTransaction = vi.fn()
    const onSyncDraftBatch = vi.fn().mockResolvedValue(undefined)
    const onAddAnother = vi.fn()
    const secondDraft = { ...draft, id: 'draft-2', description: 'Groceries', amount: -45 }
    markSessionSafeDrafts([draft.id, secondDraft.id])

    renderView({
      draftTransactions: [draft, secondDraft],
      hideSensitive: true,
      onReorderDraftTransactions,
      onDeleteDraftTransaction,
      onSyncDraftBatch,
      onAddAnother,
    })

    await screen.findByText('No attachments')
    expect(screen.getAllByText(SENSITIVE_AMOUNT_MASK).length).toBeGreaterThanOrEqual(2)
    expect(document.body.textContent).not.toContain('30.00')
    expect(document.body.textContent).not.toContain('45.00')

    const addDraft = screen.getByRole('button', { name: 'Add draft' }) as HTMLButtonElement
    expect(addDraft.disabled).toBe(false)
    fireEvent.click(addDraft)
    expect(onAddAnother).toHaveBeenCalledTimes(1)

    const firstGrip = screen.getByRole('button', { name: /Reorder Car Fuel\. Position 1 of 2/i }) as HTMLButtonElement
    expect(firstGrip.disabled).toBe(false)
    fireEvent.keyDown(firstGrip, { key: 'ArrowDown' })
    expect(onReorderDraftTransactions).toHaveBeenCalledWith([secondDraft, draft])

    fireEvent.click(screen.getAllByRole('button', { name: 'Delete Car Fuel' })[0])
    expect(onDeleteDraftTransaction).toHaveBeenCalledWith(draft.id)

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit Car Fuel' })[0])
    expect(await screen.findByRole('heading', { name: 'Edit Draft' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Cancel$/ }))

    fireEvent.click(screen.getByRole('button', { name: 'Add 2 drafts to Ledger' }))
    await waitFor(() => expect(onSyncDraftBatch).toHaveBeenCalledTimes(1))
  })

  it('keeps earlier-session draft editing and invalid review blocked while hideSensitive is true', async () => {
    const onDeleteDraftTransaction = vi.fn()
    const onReorderDraftTransactions = vi.fn()
    const onSyncDraftBatch = vi.fn()
    renderView({
      draftTransactions: [
        { ...draft, ledgerCategory: 'Stability', stabilityReloadIntent: 'Unanswered' },
        { ...draft, id: 'draft-2', description: 'Groceries' },
      ],
      hideSensitive: true,
      onDeleteDraftTransaction,
      onReorderDraftTransactions,
      onSyncDraftBatch,
    })
    await screen.findByText('No attachments')

    for (const editButton of screen.getAllByRole('button', { name: 'Edit Car Fuel' })) {
      expect((editButton as HTMLButtonElement).disabled).toBe(true)
    }
    const review = screen.getByText('Review').closest('button')!
    expect(review.disabled).toBe(true)
    // The bar says what to do about it; a dead button on its own reads as broken.
    expect(screen.getByText('Reveal sensitive data first')).toBeTruthy()
    fireEvent.click(screen.getAllByText('Transport')[0])
    expect(screen.queryByRole('heading', { name: 'Edit Draft' })).toBeNull()
    expect((screen.getAllByRole('button', { name: 'Delete Car Fuel' })[0] as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: /Reorder Car Fuel/i }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.keyDown(screen.getByRole('button', { name: /Reorder Car Fuel/i }), { key: 'ArrowDown' })
    fireEvent.click(screen.getAllByRole('button', { name: 'Delete Car Fuel' })[0])
    expect(onDeleteDraftTransaction).not.toHaveBeenCalled()
    expect(onReorderDraftTransactions).not.toHaveBeenCalled()
    expect(onSyncDraftBatch).not.toHaveBeenCalled()
  })

  it('blocks submitting an earlier-session draft even when it is already valid', async () => {
    const onSyncDraftBatch = vi.fn()
    renderView({ hideSensitive: true, onSyncDraftBatch })
    await screen.findByText('Reveal sensitive data first')

    const addToLedger = screen.getByRole('button', { name: 'Reveal sensitive data to add earlier drafts to Ledger' }) as HTMLButtonElement
    expect(addToLedger.disabled).toBe(true)
    fireEvent.click(addToLedger)
    expect(onSyncDraftBatch).not.toHaveBeenCalled()
  })

  it('lets current-session drafts submit while earlier drafts remain in the queue', async () => {
    const earlierDraft = { ...draft, id: 'draft-earlier', description: 'Earlier purchase' }
    const currentDraft = { ...draft, id: 'draft-current', description: 'Current purchase' }
    markSessionSafeDrafts([currentDraft.id])
    const onSyncDraftBatch = vi.fn()
    renderView({
      draftTransactions: [earlierDraft, currentDraft],
      hideSensitive: true,
      onSyncDraftBatch,
    })
    await screen.findByText('No attachments')

    const addToLedger = screen.getByRole('button', { name: 'Add 1 draft to Ledger' }) as HTMLButtonElement
    expect(addToLedger.disabled).toBe(false)
    expect((screen.getAllByRole('button', { name: 'Delete Earlier purchase' })[0] as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getAllByRole('button', { name: 'Delete Current purchase' })[0] as HTMLButtonElement).disabled).toBe(false)

    fireEvent.click(addToLedger)
    await waitFor(() => expect(onSyncDraftBatch).toHaveBeenCalledTimes(1))
  })

  it('blocks adding to Ledger while hideSensitive is true and an earlier draft is invalid', async () => {
    const invalidEarlierDraft: Transaction = {
      ...draft,
      id: 'draft-earlier-invalid',
      description: 'Earlier Stability draw',
      ledgerCategory: 'Stability',
      stabilityReloadIntent: 'Unanswered',
    }
    const validCurrentDraft: Transaction = {
      ...draft,
      id: 'draft-current-valid',
      description: 'Current purchase',
    }
    markSessionSafeDrafts([validCurrentDraft.id])
    const onSyncDraftBatch = vi.fn()
    renderView({
      draftTransactions: [invalidEarlierDraft, validCurrentDraft],
      hideSensitive: true,
      onSyncDraftBatch,
    })
    await screen.findByText('No attachments')

    const addToLedger = screen.getByRole('button', { name: 'Reveal sensitive data to add earlier drafts to Ledger' }) as HTMLButtonElement
    expect(addToLedger.disabled).toBe(true)
    fireEvent.click(addToLedger)
    expect(onSyncDraftBatch).not.toHaveBeenCalled()
  })

  it('closes an open Edit Draft sheet if session-safe draft authorization is cleared while sensitive mode is active', async () => {
    markSessionSafeDrafts([draft.id])
    const props: React.ComponentProps<typeof DraftStagingView> = {
      draftTransactions: [draft],
      categories: [{ id: 'transport', name: 'Transport', type: 'outflow' }],
      onUpdateDraftTransaction: vi.fn(),
      onLoadDraftDocumentChanges: vi.fn().mockResolvedValue({ pending: [], unlinkIds: [] }),
      onCountDraftDocuments: vi.fn().mockResolvedValue({}),
      onDeleteDraftTransaction: vi.fn(),
      onReorderDraftTransactions: vi.fn(),
      onSyncDraftBatch: vi.fn(),
      hideSensitive: true,
      sensitivePreferenceStatus: 'pending',
      onCancel: vi.fn(),
      editorProps,
    }
    const { rerender } = render(<DraftStagingView {...props} />)
    await waitForAttachmentCheck('Add 1 draft to Ledger')

    fireEvent.click(screen.getAllByRole('button', { name: 'Edit Car Fuel' })[0])
    expect(await screen.findByRole('heading', { name: 'Edit Draft' })).toBeTruthy()

    rerender(<DraftStagingView {...props} sensitivePreferenceStatus="resolved" />)
    expect(screen.getByRole('heading', { name: 'Edit Draft' })).toBeTruthy()

    act(() => {
      clearSessionSafeDrafts()
    })
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Edit Draft' })).toBeNull())
  })
})
