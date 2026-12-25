import { useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Plus, Trash2 } from 'lucide-react'
import type { LedgerAccount, LedgerAccountKind } from '../../../types'
import type { LedgerAccountReconcileInput } from '../../../lib/api/accounts'
import { formatCurrencyVal } from '../../../lib/utils'
import { BottomSheet } from '../../ui/BottomSheet'
import { Button } from '../../ui/Button'
import { IconButton } from '../../ui/IconButton'
import { CustomConfirmModal } from '../../ui/CustomConfirmModal'
import { CustomSelect } from '../../ui/CustomSelect'
import { FormField } from '../../ui/FormField'
import { Input } from '../../ui/Input'
import { ModalActions } from '../../ui/ModalActions'
import { SensitiveAmount } from '../../ui/SensitiveAmount'
import { SmartAmountInput } from '../../ui/SmartAmountInput'
import { accountKindOptionsFor } from './accountOptions'
import { isCreditCardKind } from '../../../lib/creditCards'
import {
  useBucketAccountSetupView,
  type BucketSetupDraftAccount,
  type BucketSetupPrefill,
} from './view/useBucketAccountSetupView'
import { EmptyState } from '../../ui/EmptyState'

interface BucketAccountSetupSheetProps {
  isOpen: boolean
  bucket: LedgerAccount['bucket'] | null
  accounts: LedgerAccount[]
  bucketTotal: number
  /** What commitments and unpaid bills hold in the bucket; a correction may not take it below this. */
  committed?: number
  currency: string
  hideSensitive: boolean
  disabled?: boolean
  initialDraft?: BucketSetupPrefill | null
  onClose: () => void
  onReconcileAccounts: (input: LedgerAccountReconcileInput) => Promise<void> | void
}

// Card rows are typed as what is owed; the view hook turns that into the below-zero balance.
const balanceLabel = (kind: LedgerAccountKind) => isCreditCardKind(kind) ? 'Amount owed' : 'Current balance'

function SignedAmount({ value, currency, hideSensitive }: { value: number; currency: string; hideSensitive: boolean }) {
  if (Math.abs(value) < 0.005) return <span className="text-muted-foreground">No change</span>
  return (
    <span className={value > 0 ? 'text-accent-ink' : 'text-destructive'}>
      {value > 0 ? '+' : '−'}
      <SensitiveAmount
        value={Math.abs(value)}
        isMasked={hideSensitive}
        formatFn={amount => formatCurrencyVal(amount, currency)}
        className="font-semibold"
      />
    </span>
  )
}

function NewAccountRow({
  draft,
  bucket,
  currency,
  error,
  targetError,
  onChange,
  onTargetChange,
  onRemove,
}: {
  draft: BucketSetupDraftAccount
  bucket: LedgerAccount['bucket']
  currency: string
  error?: string
  targetError?: string
  onChange: (change: Partial<Omit<BucketSetupDraftAccount, 'id'>>) => void
  onTargetChange: (rawValue: string) => void
  onRemove: () => void
}) {
  return (
    <div className="space-y-3 rounded-2xl border border-accent-ink/20 bg-accent/10 p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-caption font-semibold text-foreground">New account row</p>
        </div>
        <IconButton type="button" onClick={onRemove} label={`Remove ${draft.name || 'new account row'}`}>
          <Trash2 className="size-4 text-destructive" aria-hidden="true" />
        </IconButton>
      </div>
      <FormField label="Account name" required error={error}>
        <Input value={draft.name} onChange={event => onChange({ name: event.target.value })} maxLength={200} autoComplete="off" />
      </FormField>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="Account type" required>
          <CustomSelect value={draft.kind} onChange={(value: LedgerAccountKind) => onChange({ kind: value })} options={accountKindOptionsFor(bucket)} ariaLabel={`${draft.name || 'New'} account type`} className="w-full" />
        </FormField>
        <FormField label={`${balanceLabel(draft.kind)} (${currency})`} required error={targetError}>
          <SmartAmountInput value={draft.target} onChange={event => onTargetChange(event.target.value)} placeholder="0.00" />
        </FormField>
      </div>
    </div>
  )
}

export function BucketAccountSetupSheet({
  isOpen,
  bucket,
  accounts,
  bucketTotal,
  committed,
  currency,
  hideSensitive,
  disabled = false,
  initialDraft = null,
  onClose,
  onReconcileAccounts,
}: BucketAccountSetupSheetProps) {
  const view = useBucketAccountSetupView({ isOpen, bucket, accounts, bucketTotal, currency, committed, initialDraft })
  const isBusy = disabled || hideSensitive
  const [isApplying, setIsApplying] = useState(false)
  const operationIdRef = useRef<string | null>(null)

  const handleConfirm = async () => {
    if (!view.pending || !bucket) return
    const pending = view.pending
    setIsApplying(true)
    try {
        const draftsById = new Map(pending.drafts.map(draft => [draft.id, draft]))
        const targets = pending.preview.lines.map(line => {
          const draft = draftsById.get(line.id)
          const account = accounts.find(candidate => candidate.id === line.id)
          return {
            id: line.id,
            name: line.name,
            kind: draft?.kind ?? account?.kind ?? 'Other',
            isArchived: line.isArchived,
            ...(account ? {
              expectedName: account.name,
              expectedKind: account.kind,
              expectedIsArchived: account.isArchived,
            } : {}),
            expectedCurrent: line.current,
            target: line.target,
            ...(draft && draft.creditLimit !== undefined ? { creditLimit: draft.creditLimit } : {}),
          }
        })
        const operationId = operationIdRef.current ?? `reconcile-${bucket.toLowerCase()}-${Date.now()}`
        operationIdRef.current = operationId
        await onReconcileAccounts({
          operationId,
          bucket,
          expectedBucketTotal: pending.preview.bucketTotal,
          targets,
        })
      view.clearPending()
      operationIdRef.current = null
      onClose()
    } finally {
      setIsApplying(false)
    }
  }

  const formatAmount = (value: number) => <SensitiveAmount value={value} isMasked={hideSensitive} formatFn={amount => formatCurrencyVal(amount, currency)} className="font-semibold text-foreground" />

  const handleClose = () => {
    operationIdRef.current = null
    onClose()
  }

  return (
    <>
      <BottomSheet
        isOpen={isOpen && !view.pending}
        title={bucket ? `Update your ${bucket} account balances` : 'Update account balances'}
        onClose={handleClose}
        maxWidthClassName="max-w-2xl"
        footer={<ModalActions><Button variant="secondary" type="button" onClick={handleClose} disabled={isBusy}>Cancel</Button><Button type="button" onClick={view.prepareReview} disabled={isBusy || !view.canReview}>Review changes</Button></ModalActions>}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="rounded-control inset-group p-3"><span className="block text-xs font-semibold text-muted-foreground">Current bucket total</span><span className="mt-1 block text-sm">{formatAmount(bucketTotal)}</span></div>
            <div className="rounded-control inset-group p-3"><span className="block text-xs font-semibold text-muted-foreground">Current account total</span><span className="mt-1 block text-sm">{view.preview ? formatAmount(view.preview.currentAccountTotal) : 'Enter balances'}</span></div>
            <div className={`rounded-xl border p-3 ${view.preview?.bucketDifference && Math.abs(view.preview.bucketDifference) >= view.epsilon ? 'border-accent-ink/30 bg-accent/15' : 'border-transparent inset-group'}`}><span className="block text-xs font-semibold text-muted-foreground">Change to {bucket ?? 'bucket'} total</span><span className="mt-1 block text-sm">{view.preview ? <SignedAmount value={view.preview.bucketDifference} currency={currency} hideSensitive={hideSensitive} /> : 'Enter balances'}</span></div>
          </div>
          {view.errors.form && <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/10 p-3 text-xs leading-relaxed text-destructive"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" /><p>{view.errors.form}</p></div>}
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3"><div><h4 className="text-sm font-semibold text-foreground">Accounts in {bucket}</h4></div><Button variant="secondary" size="sm" type="button" onClick={view.addDraft} disabled={isBusy}><Plus className="size-3.5" aria-hidden="true" />Add account</Button></div>
            {view.bucketAccounts.map(account => (
              <div key={account.id} className="grid grid-cols-1 items-center gap-2.5 rounded-2xl border border-border/60 bg-card/70 p-3 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,12rem)] sm:gap-3">
                <div className="min-w-0">
                  <p title={account.name} className={`truncate text-xs font-semibold ${account.isArchived ? 'text-muted-foreground line-through' : 'text-foreground'}`}>{account.name}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{account.isArchived ? 'Closed account · kept for history' : 'Open account'}</p>
                </div>
                {account.isArchived ? <div className="text-right text-xs">{formatAmount(account.remaining)}</div> : (
                  <FormField label={<>{balanceLabel(account.kind)}<span className="sr-only"> for {account.name}</span></>} error={view.errors[account.id]}>
                    <SmartAmountInput value={hideSensitive ? '' : view.targetInputs[account.id] ?? ''} disabled={isBusy} onChange={event => view.updateTarget(account.id, event.target.value)} placeholder={hideSensitive ? 'Hidden' : '0.00'} />
                  </FormField>
                )}
              </div>
            ))}
            {bucket && view.drafts.map(draft => <NewAccountRow key={draft.id} draft={draft} bucket={bucket} currency={currency} error={view.errors[draft.id]} targetError={view.errors[`${draft.id}-target`]} onChange={change => view.updateDraft(draft.id, change)} onTargetChange={value => view.updateDraftTarget(draft.id, value)} onRemove={() => view.removeDraft(draft.id)} />)}
            {view.bucketAccounts.length === 0 && view.drafts.length === 0 && <EmptyState density="compact" className="rounded-2xl bg-card/40" title="Add at least one account row to start this bucket." />}
          </div>
          {view.preview && view.preview.accountAdjustments.length > 0 && <div className="space-y-2 rounded-control inset-group p-3.5"><div className="flex items-center gap-2 text-caption font-semibold text-foreground"><CheckCircle2 className="size-4 text-accent-ink" aria-hidden="true" />Planned balance changes</div>{view.preview.accountAdjustments.map(account => <div key={account.id} className="flex items-center justify-between gap-3 text-xs"><span className="min-w-0 truncate">{account.name}</span><SignedAmount value={account.diff} currency={currency} hideSensitive={hideSensitive} /></div>)}</div>}
        </div>
      </BottomSheet>
      <CustomConfirmModal
        isOpen={Boolean(view.pending)}
        title={view.pending?.preview.bucketDifference && Math.abs(view.pending.preview.bucketDifference) >= view.epsilon ? 'Confirm bucket adjustment' : 'Confirm account setup'}
        confirmText="Apply account setup"
        cancelText="Go back"
        variant="primary"
        message={view.pending && <div className="space-y-3"><div className="space-y-1.5 rounded-control inset-group p-3"><div className="flex items-center justify-between gap-3"><span>Current bucket total</span><span>{formatAmount(view.pending.preview.bucketTotal)}</span></div><div className="flex items-center justify-between gap-3"><span>Target account total</span><span>{formatAmount(view.pending.preview.targetAccountTotal)}</span></div><div className="flex items-center justify-between gap-3 border-t border-border/50 pt-1.5"><span>Net bucket change</span><SignedAmount value={view.pending.preview.bucketDifference} currency={currency} hideSensitive={hideSensitive} /></div></div><p className="text-xs text-muted-foreground">A real transfer between accounts remains a separate Transfer entry in the Ledger.</p></div>}
        onCancel={() => {
          operationIdRef.current = null
          view.clearPending()
        }}
        onConfirm={() => { void handleConfirm() }}
        isConfirming={isApplying}
        confirmingText="Applying..."
      />
    </>
  )
}
