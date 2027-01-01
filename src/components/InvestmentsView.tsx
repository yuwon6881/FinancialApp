import React, { useEffect, useMemo, useRef, useState } from 'react'
import { CloudOff, Info } from 'lucide-react'
import { PriceFreshness } from './investments/PriceFreshness'
import type {
  AppTab,
  InvestmentActivity,
  InvestmentCashFlow,
  InvestmentRange,
} from '../types'
import { updateAppSearch, type AppNavigationOptions } from '../lib/appLocation'
import { useAppLocationKey } from '../lib/useAppLocationKey'
import { useAppContext } from '../contexts/AppContext'
import { Button } from './ui/Button'
import { AskAiButton } from './ui/AskAiButton'
import { PageHeader } from './ui/PageHeader'
import { BottomSheet } from './ui/BottomSheet'
import { CycleSkeleton } from './ui/CycleSkeleton'
import { useInvestmentPortfolio } from './investments/useInvestmentPortfolio'
import { applyOpsToList } from '../lib/outbox'
import type { PendingInvestmentActivity, PendingInvestmentCashFlow } from '../lib/investmentValidation'
import { InvestmentPlanPanel } from './investments/InvestmentPlanPanel'
import { ValueChart } from './investments/InvestmentCharts'
import { hasActiveGroups } from '../lib/investmentGroups'
import { projectPortfolioAllocation } from '../lib/investmentAllocationProjection'
import { HoldingsTable, PagedActivityTable } from './investments/InvestmentTables'
import { HoldingDetailSheet } from './investments/HoldingDetailSheet'
import { InvestmentForecastPanel } from './investments/forecast/InvestmentForecastPanel'
import { AccountForm, ActivityForm, CashForm, InstrumentForm } from './investments/InvestmentForms'
import type { ActivityDraft } from './investments/ActivityForm'
import { useAutoOpenModal } from '../lib/useAutoOpenModal'
import { isActivityScan, isCashMovementScan } from '../lib/investmentScanKind'
import type { InvestmentSuggestion } from '../lib/investmentScanReview'
import type { InvestmentActivityScanResult } from '../lib/api'
import { SummaryCards } from './investments/SummaryCards'
import { InvestmentHistoryPanel } from './investments/InvestmentHistoryPanel'
import { AccountsAndInstruments } from './investments/AccountsAndInstruments'
import { ActionToolbar, EmptyState } from './investments/InvestmentToolbars'
import { CalculationWarnings } from './investments/CalculationWarnings'
import { InvestmentViewTabs, type InvestmentView } from './investments/InvestmentViewTabs'
import { usePanelSwitchHold } from './ui/usePanelSwitchHold'
import { cn } from '../lib/utils'
import { PANEL_TONES, panelClass } from './ui/panelStyles'

interface InvestmentsViewProps {
  onNavigate: (tab: AppTab, options?: AppNavigationOptions) => void
  autoOpenAddForm?: boolean
  onResetAutoOpen?: () => void
  onAddFormOpenChange?: (open: boolean) => void
  investmentScanDraft?: { jobId: string; result: InvestmentActivityScanResult } | null
  failedScanJob?: { jobId: string; errorMessage: string } | null
  activeScanJobIds?: string[]
  onInvestmentScanStarted?: (scanId: string) => void
  onInvestmentScanCleared?: (scanId: string) => void | Promise<void>
  onExplainWithAi?: (range: InvestmentRange) => void
}

type Panel = 'account' | 'instrument' | 'activity' | 'cash' | null

export const InvestmentsView: React.FC<InvestmentsViewProps> = ({
  onNavigate,
  autoOpenAddForm,
  onResetAutoOpen,
  onAddFormOpenChange,
  investmentScanDraft,
  failedScanJob,
  activeScanJobIds,
  onInvestmentScanStarted,
  onInvestmentScanCleared,
  onExplainWithAi,
}) => {
  const { hideSensitive, maskPassiveFinancialFigures, isOffline, confirm, activeSyncId, activeSyncIds = [], operations = [], queueMutation = () => false } = useAppContext()
  const passiveMask = maskPassiveFinancialFigures ?? hideSensitive
  const investmentOps = useMemo(
    () => operations.filter(operation => operation.entity.startsWith('investment')),
    [operations],
  )
  const {
    activityRevision,
    isBackgroundRefreshing,
    load,
    loadError,
    loading,
    portfolio: serverPortfolio,
    range,
    refreshing,
    setRange,
    updatePrices,
  } = useInvestmentPortfolio()
  const portfolio = useMemo(() => serverPortfolio ? projectPortfolioAllocation(serverPortfolio, investmentOps) : null,
    [serverPortfolio, investmentOps])
  const [panel, setPanel] = useState<Panel>(null)
  const [editingActivity, setEditingActivity] = useState<InvestmentActivity | null>(null)
  const [editingCashFlow, setEditingCashFlow] = useState<InvestmentCashFlow | null>(null)
  const [formKey, setFormKey] = useState(0)
  // Set while an investment is being added for the activity form, which reopens as it was left.
  const [addingFor, setAddingFor] = useState<{ suggestion: InvestmentSuggestion | null; draft: ActivityDraft | null } | null>(null)
  const [activityDraft, setActivityDraft] = useState<React.ComponentProps<typeof ActivityForm>['resume']>(null)
  const busy = false
  const [view, setView] = useState<InvestmentView>('portfolio')
  const { areaRef: viewAreaRef, stickyRef: viewTabsRef, style: viewAreaStyle, change: changeView } = usePanelSwitchHold<InvestmentView>(setView)
  const [detailHoldingKey, setDetailHoldingKey] = useState<{ accountId: string; instrumentId: string } | null>(null)

  const detailHolding = useMemo(() => detailHoldingKey
    ? portfolio?.holdings.find(holding =>
      holding.accountId === detailHoldingKey.accountId
      && holding.instrumentId === detailHoldingKey.instrumentId) ?? null
    : null, [detailHoldingKey, portfolio])
  const openHolding = (holding: { accountId: string; instrumentId: string }) =>
    setDetailHoldingKey({ accountId: holding.accountId, instrumentId: holding.instrumentId })
  const [manageRequest, setManageRequest] = useState<React.ComponentProps<typeof AccountsAndInstruments>['request']>(null)

  const setupPortfolio = useMemo(() => portfolio ? {
    ...portfolio,
    accounts: applyOpsToList(portfolio.accounts, investmentOps, 'investmentAccount'),
    instruments: applyOpsToList(portfolio.instruments, investmentOps, 'investmentInstrument'),
  } : null, [portfolio, investmentOps])

  // A link from search names one fund or one account. It is answered once there is something to
  // answer it from, and then taken out of the address, or coming back to this page would open it again.
  const locationKey = useAppLocationKey()
  useEffect(() => {
    if (!setupPortfolio) return
    const link = new URLSearchParams(window.location.search)
    const instrumentId = link.get('holding')
    const accountId = link.get('brokerage')
    if (!instrumentId && !accountId) return
    updateAppSearch({ holding: null, brokerage: null })
    setView('portfolio')
    const holding = setupPortfolio.holdings.find(item => item.instrumentId === instrumentId)
    if (holding) {
      openHolding(holding)
      return
    }
    // Nothing is held of it, or it is an account: both are listed under Manage portfolio.
    const instrument = setupPortfolio.instruments.find(item => item.id === instrumentId)
    const account = setupPortfolio.accounts.find(item => item.id === accountId)
    if (instrument) setManageRequest({ tab: 'investments', query: instrument.symbol })
    else if (account) setManageRequest({ tab: 'accounts', query: account.name })
  }, [locationKey, setupPortfolio])

  const pendingCashFlows = useMemo<PendingInvestmentCashFlow[]>(() => investmentOps
    .filter(operation => operation.entity === 'investmentCashFlow' && ['add', 'update'].includes(operation.type) && operation.payload)
    .map(operation => {
      const current = {
        ...(operation.payload as unknown as InvestmentCashFlow),
        id: operation.targetId,
        isPendingSync: true,
      }
      const original = operation.type === 'update' && operation.payload?.undoSnapshot && typeof operation.payload.undoSnapshot === 'object'
        ? operation.payload.undoSnapshot as unknown as InvestmentCashFlow
        : undefined
      return original ? { ...current, pendingOriginal: original } : current
    }), [investmentOps])
  const pendingActivities = useMemo<PendingInvestmentActivity[]>(() => investmentOps
    .filter(operation => operation.entity === 'investmentActivity' && ['add', 'update'].includes(operation.type) && operation.payload)
    .map(operation => {
      const current = {
        ...(operation.payload as unknown as InvestmentActivity),
        id: operation.targetId,
        isPendingSync: true,
      }
      const original = operation.type === 'update' && operation.payload?.undoSnapshot && typeof operation.payload.undoSnapshot === 'object'
        ? operation.payload.undoSnapshot as unknown as InvestmentActivity
        : undefined
      return original ? { ...current, pendingOriginal: original } : current
    }), [investmentOps])
  const queueInvestment = async (
    entity: 'investmentAccount' | 'investmentInstrument' | 'investmentActivity' | 'investmentCashFlow',
    type: 'add' | 'update' | 'delete' | 'restore',
    targetId: string,
    payload: Record<string, unknown> | undefined,
  ) => {
    if (!queueMutation(entity, type, targetId, payload)) return false
    closePanel()
    return true
  }

  const openPanel = (next: Exclude<Panel, null>, activity: InvestmentActivity | null = null) => {
    if (hideSensitive) return
    setEditingActivity(activity)
    setEditingCashFlow(null)
    setAddingFor(null)
    setActivityDraft(null)
    setFormKey(value => value + 1)
    setPanel(next)
  }
  const openCashPanel = (flow: InvestmentCashFlow | null = null) => {
    if (hideSensitive) return
    setEditingActivity(null)
    setEditingCashFlow(flow)
    setFormKey(value => value + 1)
    setPanel('cash')
  }
  const addInvestmentForActivity = (suggestion: InvestmentSuggestion | null = null, draft: ActivityDraft | null = null) => {
    openPanel('instrument')
    setAddingFor({ suggestion, draft })
  }
  const returnToActivity = (instrumentId?: string) => {
    const draft = addingFor?.draft ?? null
    openPanel('activity')
    setActivityDraft(instrumentId ? { ...draft, instrumentId } : draft)
  }
  const closePanel = () => {
    setPanel(null)
    setAddingFor(null)
    setActivityDraft(null)
    setEditingActivity(null)
    setEditingCashFlow(null)
  }
  useEffect(() => {
    if (!hideSensitive) return
    setPanel(null)
    setEditingActivity(null)
    setEditingCashFlow(null)
    setDetailHoldingKey(null)
  }, [hideSensitive])
  useAutoOpenModal(
    autoOpenAddForm,
    () => {
      if (investmentScanDraft && isCashMovementScan(investmentScanDraft.result.type)) {
        openCashPanel()
      } else {
        openPanel('activity')
      }
    },
    onResetAutoOpen
  )
  // A scan moves the open form to the one it belongs in once, so changing it back by hand sticks.
  const routedScanRef = useRef<string | null>(null)
  useEffect(() => {
    if (!investmentScanDraft) {
      routedScanRef.current = null
      return
    }
    const { jobId, result } = investmentScanDraft
    if (routedScanRef.current === jobId) return
    // Adding an account or investment, or correcting an entry, is a step the user chose; the scan waits for it.
    if (panel === 'account' || panel === 'instrument' || editingActivity || editingCashFlow) return
    routedScanRef.current = jobId
    // With nothing open, the notice on the page offers the right form.
    if (panel === null) return
    if (isCashMovementScan(result.type) && panel !== 'cash') {
      setFormKey(value => value + 1)
      setPanel('cash')
    } else if (isActivityScan(result.type) && panel !== 'activity') {
      setFormKey(value => value + 1)
      setPanel('activity')
    }
  }, [investmentScanDraft, panel, editingActivity, editingCashFlow])
  useEffect(() => {
    onAddFormOpenChange?.((panel === 'activity' && !editingActivity) || (panel === 'cash' && !editingCashFlow))
  }, [panel, editingActivity, editingCashFlow, onAddFormOpenChange])

  if (loading && !portfolio) return <CycleSkeleton variant="investments" />

  return (
    <div className="@container min-w-0 max-w-full space-y-6 overflow-x-clip">
      <PageHeader
        title="Growth Investments"
        // Only when there is a freshness to state: an empty description row still takes its margin.
        description={isBackgroundRefreshing || portfolio?.holdings.some(holding => holding.priceFetchedAt)
          ? <PriceFreshness holdings={portfolio?.holdings ?? []} isRefreshing={isBackgroundRefreshing} />
          : undefined}
        titleActions={onExplainWithAi && (
          <AskAiButton label="Explain my portfolio" onClick={() => onExplainWithAi(range)} />
        )}
      />

      {investmentScanDraft && panel === null && (
        <section aria-labelledby="investment-scan-ready-title" className={cn(panelClass, PANEL_TONES.info, 'p-4')}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 id="investment-scan-ready-title" className="text-subsection text-foreground">Investment scan ready for review</h2>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={hideSensitive}
              onClick={() => isCashMovementScan(investmentScanDraft.result.type) ? openCashPanel() : openPanel('activity')}
            >
              Review scan
            </Button>
          </div>
        </section>
      )}

      {(isOffline || loadError) && (
        <div role="status" className="flex flex-wrap items-center justify-end gap-2 rounded-control bg-amber-500/10 px-4 py-3 text-caption text-amber-700 dark:text-amber-300">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            {isOffline && <CloudOff className="size-4 shrink-0" />}
            <span>{isOffline ? 'Offline: showing saved data. Edits queue; prices cannot refresh.' : loadError}</span>
          </div>
          {!isOffline && loadError && (
            <Button type="button" variant="secondary" size="sm" onClick={() => void load(range)} className="shrink-0">
              Retry
            </Button>
          )}
        </div>
      )}

      {!portfolio?.marketDataConfigured && (
        <div className="flex items-start gap-2 rounded-control inset-group px-4 py-3 text-caption text-muted-foreground">
          <Info className="mt-px size-4 shrink-0" aria-hidden="true" />
          Live prices are unavailable. You can still record activity; values update when market data is configured.
        </div>
      )}

      <BottomSheet isOpen={panel === 'account'} title="Add investment account" onClose={closePanel} maxWidthClassName="max-w-lg">
        <AccountForm key={`account-${formKey}`} appCurrency={portfolio?.appCurrency} existingAccounts={setupPortfolio?.accounts ?? []} busy={busy} onCancel={closePanel} onSave={value => {
          const id = crypto.randomUUID()
          return queueInvestment('investmentAccount', 'add', id, { ...value, id })
        }} />
      </BottomSheet>
      <BottomSheet isOpen={panel === 'instrument'} title="Add investment" onClose={closePanel} maxWidthClassName="max-w-2xl">
        <InstrumentForm key={`instrument-${formKey}`} busy={busy} offline={isOffline} existingInstruments={setupPortfolio?.instruments ?? []} suggestion={addingFor?.suggestion} onCancel={() => addingFor?.draft ? returnToActivity() : closePanel()} onSave={async value => {
          const id = crypto.randomUUID()
          const saved = await queueInvestment('investmentInstrument', 'add', id, { ...value, id })
          if (saved && addingFor) returnToActivity(id)
          return saved
        }} />
      </BottomSheet>
      <BottomSheet isOpen={panel === 'activity'} title={editingActivity ? 'Edit investment activity' : 'Add activity'} onClose={closePanel} maxWidthClassName="max-w-3xl">
        <ActivityForm key={`activity-${formKey}`} portfolio={setupPortfolio} initial={editingActivity} resume={activityDraft} pendingActivities={pendingActivities} busy={busy} scanDraft={editingActivity ? null : investmentScanDraft} failedScanJob={failedScanJob} activeScanJobIds={activeScanJobIds} onScanStarted={onInvestmentScanStarted} onScanCleared={onInvestmentScanCleared} onCancel={closePanel} onSave={value => {
          const id = editingActivity?.id ?? crypto.randomUUID()
          return queueInvestment(
            'investmentActivity',
            editingActivity ? 'update' : 'add',
            id,
            { ...value, id, undoSnapshot: editingActivity ?? undefined },
          )
        }} onNeedAccount={() => openPanel('account')} onNeedInstrument={addInvestmentForActivity} />
      </BottomSheet>
      <BottomSheet isOpen={panel === 'cash'} title={editingCashFlow ? 'Edit cash movement' : 'Record cash movement'} onClose={closePanel} maxWidthClassName="max-w-lg">
        <CashForm key={`cash-${formKey}`} portfolio={setupPortfolio} initial={editingCashFlow} pendingCashFlows={pendingCashFlows} busy={busy} scanDraft={editingCashFlow ? null : investmentScanDraft} failedScanJob={failedScanJob} activeScanJobIds={activeScanJobIds} onScanStarted={onInvestmentScanStarted} onScanCleared={onInvestmentScanCleared} onCancel={closePanel} onSave={value => {
          const id = editingCashFlow?.id ?? crypto.randomUUID()
          const amount = value.type === 'Deposit' ? Math.abs(value.amount) : -Math.abs(value.amount)
          return queueInvestment(
            'investmentCashFlow',
            editingCashFlow ? 'update' : 'add',
            id,
            { ...value, amount, id, undoSnapshot: editingCashFlow ?? undefined },
          )
        }} onNeedAccount={() => openPanel('account')} />
      </BottomSheet>

      {!portfolio && loadError ? null : !portfolio || ((setupPortfolio?.accounts.length ?? 0) === 0 && (setupPortfolio?.instruments.length ?? 0) === 0 && (portfolio.activityCount ?? portfolio.activity.length) === 0 && (portfolio.cashFlowCount ?? portfolio.cashFlows.length) === 0) ? (
        <EmptyState
          onAddAccount={() => openPanel('account')}
          onAddInvestment={() => openPanel('instrument')}
          mutationsDisabled={hideSensitive}
        />
      ) : (
        <>
          <SummaryCards
            portfolio={portfolio}
            masked={passiveMask}
            chart={<ValueChart portfolio={portfolio} masked={passiveMask} range={range} isFetching={loading} onRangeChange={setRange} />}
            actions={<ActionToolbar
              portfolio={setupPortfolio ?? portfolio}
              isOffline={isOffline}
              refreshing={refreshing}
              mutationsDisabled={hideSensitive}
              onAddActivity={() => openPanel('activity')}
              onManageCash={() => openPanel('cash')}
              onAddAccount={() => openPanel('account')}
              onAddInvestment={() => openPanel('instrument')}
              onUpdatePrices={() => void updatePrices()}
            />}
          />
          <InvestmentViewTabs value={view} onValueChange={changeView} stickyRef={viewTabsRef} />
          {/* Scroll anchoring must not latch onto a panel that is about to be swapped out. */}
          <div ref={viewAreaRef} style={viewAreaStyle} className="[overflow-anchor:none]">
          {view === 'portfolio' && (
            <div role="tabpanel" id="investment-view-portfolio-panel" aria-labelledby="investment-view-portfolio" className="space-y-6">
              <InvestmentPlanPanel
                allocation={portfolio.allocation}
                holdings={portfolio.holdings}
                cashBalances={portfolio.cashBalances}
                instruments={portfolio.instruments}
                fxRates={portfolio.planFxRates}
                masked={passiveMask}
                onNavigate={onNavigate}
                onSelectHolding={openHolding}
              />
              <HoldingsTable
                portfolio={portfolio}
                masked={passiveMask}
                onSelectHolding={openHolding}
              />
              <HoldingDetailSheet
                holding={detailHolding}
                appCurrency={portfolio.appCurrency}
                masked={passiveMask}
                portfolioUpdatedAt={portfolio.pricesUpdatedAt}
                refreshToken={activityRevision}
                onClose={() => setDetailHoldingKey(null)}
              />
              {/* Each fund's gain already sits in What you hold, so the tools close the view. */}
              <section aria-label="Portfolio tools" className={cn(panelClass, 'divide-y divide-border/60 overflow-hidden')}>
                <InvestmentForecastPanel
                  portfolio={portfolio}
                  masked={passiveMask}
                />
                <AccountsAndInstruments
                  portfolio={setupPortfolio ?? portfolio}
                  request={manageRequest}
                  mutationsDisabled={hideSensitive}
                  onArchiveAccount={id => {
                    const account = (setupPortfolio ?? portfolio).accounts.find(a => a.id === id)
                    if (account) queueInvestment('investmentAccount', 'update', id, { name: account.name, baseCurrency: account.baseCurrency, isArchived: true, undoSnapshot: account })
                  }}
                  onUnarchiveAccount={(id, name, currency) => {
                    const account = setupPortfolio?.accounts.find(value => value.id === id)
                    return queueInvestment('investmentAccount', 'update', id, {
                      name,
                      baseCurrency: currency,
                      isArchived: false,
                      undoSnapshot: account,
                    })
                  }}
                  onDeleteAccount={id => {
                    const account = (setupPortfolio ?? portfolio).accounts.find(a => a.id === id)
                    confirm({
                      title: 'Delete investment account?',
                      message: 'Only accounts without activity can be deleted.',
                      confirmText: 'Delete',
                      onConfirm: () => { queueInvestment('investmentAccount', 'delete', id, { undoSnapshot: account }) },
                    })
                  }}
                  onDeleteInstrument={id => {
                    const instrument = (setupPortfolio ?? portfolio).instruments.find(i => i.id === id)
                    confirm({
                      title: 'Delete investment?',
                      message: 'Only investments without activity can be deleted.',
                      confirmText: 'Delete',
                      onConfirm: () => { queueInvestment('investmentInstrument', 'delete', id, { undoSnapshot: instrument }) },
                    })
                  }}
                  onArchiveInstrument={id => {
                    const instrument = (setupPortfolio ?? portfolio).instruments.find(value => value.id === id)
                    if (instrument) queueInvestment('investmentInstrument', 'update', id, {
                      ...instrument,
                      isArchived: true,
                      undoSnapshot: instrument,
                    })
                  }}
                  onUnarchiveInstrument={id => {
                    const instrument = (setupPortfolio ?? portfolio).instruments.find(value => value.id === id)
                    if (instrument) queueInvestment('investmentInstrument', 'update', id, {
                      ...instrument,
                      isArchived: false,
                      undoSnapshot: instrument,
                    })
                  }}
                  activeSyncIds={activeSyncIds.length > 0 ? activeSyncIds : activeSyncId ? [activeSyncId] : []}
                />
                <CalculationWarnings warnings={portfolio.warnings} />
              </section>
            </div>
          )}
          {view === 'history' && (
            <div role="tabpanel" id="investment-view-history-panel" aria-labelledby="investment-view-history">
              <InvestmentHistoryPanel instruments={portfolio.instruments} groups={portfolio.allocation.plan.groups}
                showGroups={hasActiveGroups(portfolio.allocation.plan)} masked={passiveMask} refreshToken={activityRevision}
                expectedCurrency={portfolio.appCurrency} />
            </div>
          )}
          {view === 'activity' && (
            <div role="tabpanel" id="investment-view-activity-panel" aria-labelledby="investment-view-activity">
              <PagedActivityTable
                portfolio={setupPortfolio ?? portfolio}
                masked={passiveMask}
                refreshToken={activityRevision}
                operations={investmentOps}
                activeSyncId={activeSyncId}
                onEdit={activity => openPanel('activity', activity)}
                onDelete={activity => confirm({
                  title: 'Delete investment activity?',
                  message: 'All later holding results will be recalculated.',
                  confirmText: 'Delete',
                  onConfirm: () => { queueInvestment('investmentActivity', 'delete', activity.id, { undoSnapshot: { transactions: [activity] } }) },
                })}
                onEditCashFlow={flow => openCashPanel(flow)}
                onDeleteCashFlow={flow => confirm({
                  title: flow.type === 'Conversion'
                    ? 'Delete conversion?'
                    : flow.type === 'Withdrawal' ? 'Delete withdrawal?' : 'Delete deposit?',
                  message: 'The cash balance and total portfolio value will be recalculated.',
                  confirmText: 'Delete',
                  onConfirm: () => { queueInvestment('investmentCashFlow', 'delete', flow.id, { undoSnapshot: flow }) },
                })}
              />
            </div>
          )}
          </div>
        </>
      )}
    </div>
  )
}

