import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { AccountCoverageGatewayProps } from './AccountCoverageGateway'

vi.mock('../components/FailedSyncModal', () => ({
  FailedSyncModal: ({ isOpen }: { isOpen: boolean }) => (isOpen ? <div role="dialog" aria-label="Failed changes" /> : null),
}))
vi.mock('../components/AccountPlacementReviewSheet', () => ({
  AccountPlacementReviewSheet: () => null,
}))
vi.mock('../components/AccountCoverageGate', async () => {
  const { Button } = await import('../components/ui/Button')
  return {
    AccountCoverageGate: ({ onSignOut }: { onSignOut: () => void }) => <Button onClick={onSignOut}>Sign out</Button>,
  }
})

import { AccountCoverageGateway } from './AccountCoverageGateway'

function props(overrides: { showFailedOpsModal?: boolean; activeOps?: unknown[] } = {}): AccountCoverageGatewayProps {
  return {
    session: { handleLogout: vi.fn() },
    prefs: { hideSensitive: false },
    dialogs: {
      toasts: [],
      dismissToast: vi.fn(),
      showFailedOpsModal: overrides.showFailedOpsModal ?? false,
      setShowFailedOpsModal: vi.fn(),
    },
    financial: {
      allAccounts: [],
      optimisticDashboardData: null,
      loading: false,
      error: null,
      formatSensitive: (value: number) => String(value),
      handleAddAccount: vi.fn(),
      handleUpdateAccount: vi.fn(),
      loadAll: vi.fn(),
      failedOps: [],
      discardFailedOp: vi.fn(),
      discardAllFailedOps: vi.fn(),
      retryFailedOp: vi.fn(),
      resolveAccountPlacementOps: vi.fn(),
      allRecurringPayments: [],
      activeOps: overrides.activeOps ?? [],
      isOffline: true,
      syncIssue: null,
      syncCountdownMs: 0,
      isBackgroundSyncing: false,
      editingPendingId: null,
      pendingOps: [],
      retrySync: vi.fn(),
    },
    nav: { selectedMonth: 'Nov', selectedYear: 2026 },
  } as unknown as AccountCoverageGatewayProps
}

describe('AccountCoverageGateway', () => {
  it('mounts the failed-changes dialog the outbox toast opens, while the first-run gate is shown', async () => {
    // The gate used to be a bare return beside the toast host, so a rejected account write offered
    // "Review" and the click opened nothing.
    render(<AccountCoverageGateway {...props({ showFailedOpsModal: true })} />)

    expect(await screen.findByRole('dialog', { name: 'Failed changes' })).toBeTruthy()
  })

  it('removes failed-change details when Sensitive Mode turns on', async () => {
    const gateway = props({ showFailedOpsModal: true })
    const { rerender } = render(<AccountCoverageGateway {...gateway} />)
    expect(await screen.findByRole('dialog', { name: 'Failed changes' })).toBeTruthy()

    rerender(<AccountCoverageGateway {...gateway} prefs={{ hideSensitive: true }} />)

    expect(screen.queryByRole('dialog', { name: 'Failed changes' })).toBeNull()
    expect(gateway.dialogs.setShowFailedOpsModal).toHaveBeenCalledWith(false)
  })

  it('shows that a queued change is waiting to sync', async () => {
    render(<AccountCoverageGateway {...props({ activeOps: [{ id: 'op' }] })} />)

    expect(await screen.findByRole('region', { name: 'Sync pending' })).toBeTruthy()
  })

  it('lets the user sign out of the first-run setup', async () => {
    const gateway = props()
    render(<AccountCoverageGateway {...gateway} />)

    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }))
    expect(gateway.session.handleLogout).toHaveBeenCalled()
  })
})
