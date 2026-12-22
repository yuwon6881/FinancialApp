import { useEffect, useMemo, useRef, useState } from 'react'
import type { LedgerAccount, LedgerAccountKind } from '../../../../types'
import { createFinalId } from '../../../../lib/outbox'
import { formatCurrencyVal, maskCurrencyInput } from '../../../../lib/utils'
import {
  ACCOUNT_RECONCILIATION_EPSILON,
  calculateBucketAccountReconciliation,
  type BucketAccountReconciliation,
} from '../../../../lib/accountReconciliation'
import { roundMoney } from '../../../../lib/money'
import { MAX_MONEY_AMOUNT, MAX_MONEY_AMOUNT_LABEL } from '../../../../lib/moneyLimits'
import { isCreditCardKind } from '../../../../lib/creditCards'

export interface BucketSetupPrefill {
  name: string
  kind: LedgerAccountKind
  target: number
  creditLimit?: number | null
}

export interface BucketSetupDraftAccount {
  id: string
  name: string
  kind: LedgerAccountKind
  target: string
  creditLimit?: number | null
}

export interface BucketSetupPendingReview {
  preview: BucketAccountReconciliation
  drafts: BucketSetupDraftAccount[]
}

export interface BucketSetupAccountSnapshot {
  id: string
  name: string
  kind: LedgerAccountKind
  isArchived: boolean
  remaining: number
}

export interface BucketSetupSessionSnapshot {
  bucketTotal: number
  accounts: ReadonlyArray<BucketSetupAccountSnapshot>
}

export function hasBucketAccountSetupChanged(
  snapshot: BucketSetupSessionSnapshot | null,
  bucketTotal: number,
  accounts: ReadonlyArray<BucketSetupAccountSnapshot>,
) {
  if (!snapshot) return false
  if (Math.abs(roundMoney(snapshot.bucketTotal) - roundMoney(bucketTotal)) >= ACCOUNT_RECONCILIATION_EPSILON) return true
  if (snapshot.accounts.length !== accounts.length) return true
  const currentById = new Map(accounts.map(account => [account.id, account]))
  return snapshot.accounts.some(account => {
    const current = currentById.get(account.id)
    return !current
      || current.name !== account.name
      || current.kind !== account.kind
      || current.isArchived !== account.isArchived
      || Math.abs(roundMoney(current.remaining) - roundMoney(account.remaining)) >= ACCOUNT_RECONCILIATION_EPSILON
  })
}

export const canReviewBucketAccountSetup = (
  preview: BucketAccountReconciliation | null,
  draftCount: number,
) => Boolean(preview && (
  preview.hasChanges
  || draftCount > 0
  || !preview.isCurrentTotalTally
  || !preview.isAdjustmentTally
))

interface UseBucketAccountSetupViewOptions {
  isOpen: boolean
  bucket: LedgerAccount['bucket'] | null
  accounts: LedgerAccount[]
  bucketTotal: number
  currency?: string
  /** What commitments and unpaid bills hold in this bucket; undefined when nothing does, or it is not known. */
  committed?: number
  initialDraft?: BucketSetupPrefill | null
}

const parseAmount = (value: string) => {
  const trimmed = value.trim()
  if (!trimmed) return 0
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) ? parsed : Number.NaN
}

const NEGATIVE_BALANCE_ERROR = 'Account balance cannot be negative.'

// A credit card's balance is below zero while money is owed on it; every other account is held at
// zero or above, except an existing account that already sits below zero and is left unchanged.
const isNegativeBalanceAllowed = (kind: LedgerAccountKind) => isCreditCardKind(kind)
const isUnchangedBalance = (target: number, current: number) =>
  Math.abs(roundMoney(target) - roundMoney(current)) < ACCOUNT_RECONCILIATION_EPSILON
const isInvalidTarget = (value: number, kind: LedgerAccountKind, unchanged = false) =>
  Number.isNaN(value) || Math.abs(value) > MAX_MONEY_AMOUNT || (value < 0 && !isNegativeBalanceAllowed(kind) && !unchanged)

// Review stays disabled while a balance is negative, so the reason must appear
// as the user types. A half-entered calculator expression is not flagged here.
const liveTargetError = (value: string, kind: LedgerAccountKind, currentBalance?: number) => {
  const parsed = parseAmount(value)
  if (Math.abs(parsed) > MAX_MONEY_AMOUNT) return `Account balance cannot exceed ${MAX_MONEY_AMOUNT_LABEL}.`
  const unchanged = currentBalance !== undefined && isUnchangedBalance(parsed * balanceSign(kind) + 0, currentBalance)
  return parsed < 0 && !isNegativeBalanceAllowed(kind) && !unchanged ? NEGATIVE_BALANCE_ERROR : ''
}

// A card row is typed as the amount owed, a positive number, while its stored balance sits below
// zero by that amount. The flip happens only here, at the input boundary.
const balanceSign = (kind: LedgerAccountKind) => isCreditCardKind(kind) ? -1 : 1
const toBalanceInput = (balance: number, kind: LedgerAccountKind) =>
  (roundMoney(balance * balanceSign(kind)) + 0).toFixed(2)
const fromBalanceInput = (value: string, kind: LedgerAccountKind) => parseAmount(value) * balanceSign(kind) + 0

const createDraft = (prefill?: BucketSetupPrefill): BucketSetupDraftAccount => ({
  id: createFinalId('ledgerAccount'),
  name: prefill?.name ?? '',
  kind: prefill?.kind ?? 'Bank',
  target: prefill ? toBalanceInput(prefill.target, prefill.kind) : '0.00',
  ...(prefill?.creditLimit !== undefined ? { creditLimit: prefill.creditLimit } : {}),
})

export function useBucketAccountSetupView({
  isOpen,
  bucket,
  accounts,
  bucketTotal,
  currency = 'MYR',
  committed,
  initialDraft = null,
}: UseBucketAccountSetupViewOptions) {
  const bucketAccounts = useMemo(
    () => bucket ? accounts.filter(account => account.bucket === bucket) : [],
    [accounts, bucket],
  )
  const [targetInputs, setTargetInputs] = useState<Record<string, string>>({})
  const [drafts, setDrafts] = useState<BucketSetupDraftAccount[]>([])
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [pending, setPending] = useState<BucketSetupPendingReview | null>(null)
  const initializationKeyRef = useRef<string | null>(null)
  const sessionSnapshotRef = useRef<BucketSetupSessionSnapshot | null>(null)
  const initializationKey = isOpen && bucket ? JSON.stringify([bucket, initialDraft]) : null

  useEffect(() => {
    if (!initializationKey || !bucket) {
      initializationKeyRef.current = null
      sessionSnapshotRef.current = null
      return
    }
    if (initializationKeyRef.current === initializationKey) return
    initializationKeyRef.current = initializationKey
    sessionSnapshotRef.current = {
      bucketTotal: roundMoney(bucketTotal),
      accounts: bucketAccounts.map(account => ({
        id: account.id,
        name: account.name,
        kind: account.kind,
        isArchived: account.isArchived,
        remaining: roundMoney(account.remaining),
      })),
    }
    setTargetInputs(Object.fromEntries(bucketAccounts.map(account => [account.id, toBalanceInput(account.remaining, account.kind)])))
    setDrafts(initialDraft ? [createDraft(initialDraft)] : [])
    setErrors({})
    setPending(null)
  }, [bucket, bucketAccounts, bucketTotal, initialDraft, initializationKey])

  const updateTarget = (id: string, rawValue: string) => {
    const nextValue = maskCurrencyInput(rawValue, targetInputs[id] ?? '')
    setTargetInputs(previous => ({ ...previous, [id]: nextValue }))
    const account = bucketAccounts.find(candidate => candidate.id === id)
    const kind = account?.kind ?? 'Bank'
    setErrors(previous => ({ ...previous, [id]: liveTargetError(nextValue, kind, account?.remaining) }))
  }

  const updateDraft = (id: string, change: Partial<Omit<BucketSetupDraftAccount, 'id'>>) => {
    const draft = drafts.find(candidate => candidate.id === id)
    // Moving a row in or out of the card kind re-expresses the same balance (owed vs held) rather
    // than silently flipping its sign.
    const balance = draft ? fromBalanceInput(draft.target, draft.kind) : Number.NaN
    const reexpressed = change.kind && draft && change.target === undefined && Number.isFinite(balance)
      && balanceSign(change.kind) !== balanceSign(draft.kind)
      ? { target: toBalanceInput(balance, change.kind) }
      : {}
    const next = { ...change, ...reexpressed }
    setDrafts(previous => previous.map(candidate => candidate.id === id ? { ...candidate, ...next } : candidate))
    // Whether a negative balance is allowed depends on the type, so a type change re-judges it.
    const targetError = change.kind && draft
      ? { [`${id}-target`]: liveTargetError(next.target ?? draft.target, change.kind) }
      : {}
    setErrors(previous => ({ ...previous, [id]: '', ...targetError }))
  }

  const updateDraftTarget = (id: string, rawValue: string) => {
    const nextValue = maskCurrencyInput(rawValue, drafts.find(draft => draft.id === id)?.target ?? '')
    setDrafts(previous => previous.map(draft => draft.id === id ? { ...draft, target: nextValue } : draft))
    const kind = drafts.find(draft => draft.id === id)?.kind ?? 'Bank'
    setErrors(previous => ({ ...previous, [`${id}-target`]: liveTargetError(nextValue, kind) }))
  }

  const addDraft = () => setDrafts(previous => [...previous, createDraft()])

  const removeDraft = (id: string) => {
    setDrafts(previous => previous.filter(draft => draft.id !== id))
    setErrors(previous => ({ ...previous, [id]: '', form: '' }))
  }

  const parsedExistingTargets = useMemo(() => bucketAccounts.map(account => ({
    ...account,
    target: account.isArchived ? account.remaining : fromBalanceInput(targetInputs[account.id] ?? '', account.kind),
  })), [bucketAccounts, targetInputs])
  const parsedDraftTargets = useMemo(() => drafts.map(draft => ({ ...draft, targetValue: fromBalanceInput(draft.target, draft.kind) })), [drafts])
  const hasInvalidTarget = useMemo(
    () => parsedExistingTargets.some(account => !account.isArchived
        && isInvalidTarget(account.target, account.kind, isUnchangedBalance(account.target, account.remaining)))
      || parsedDraftTargets.some(draft => isInvalidTarget(draft.targetValue, draft.kind)),
    [parsedDraftTargets, parsedExistingTargets],
  )
  const preview = useMemo<BucketAccountReconciliation | null>(() => {
    if (!bucket || hasInvalidTarget) return null
    return calculateBucketAccountReconciliation({
      bucket,
      bucketTotal,
      existingAccounts: parsedExistingTargets.map(account => ({
        id: account.id,
        name: account.name,
        kind: account.kind,
        current: account.remaining,
        target: account.target,
        isArchived: account.isArchived,
      })),
      newAccounts: parsedDraftTargets.map(draft => ({
        id: draft.id,
        name: draft.name.trim(),
        target: draft.targetValue,
      })),
    })
  }, [bucket, bucketTotal, hasInvalidTarget, parsedDraftTargets, parsedExistingTargets])

  const canReview = canReviewBucketAccountSetup(preview, drafts.length)

  const prepareReview = () => {
    if (!bucket) return
    const nextErrors: Record<string, string> = {}
    const hasExternalChanges = hasBucketAccountSetupChanged(sessionSnapshotRef.current, bucketTotal, bucketAccounts)
    const names = new Set(accounts.map(account => account.name.trim().toLowerCase()))
    for (const draft of drafts) {
      const name = draft.name.trim()
      if (!name) nextErrors[draft.id] = 'Enter an account name.'
      else if (names.has(name.toLowerCase())) nextErrors[draft.id] = 'This account name is already in use.'
      else names.add(name.toLowerCase())
      const draftTarget = fromBalanceInput(draft.target, draft.kind)
      if (Number.isNaN(draftTarget)) nextErrors[`${draft.id}-target`] = 'Enter a valid balance.'
      else if (Math.abs(draftTarget) > MAX_MONEY_AMOUNT) nextErrors[`${draft.id}-target`] = `Account balance cannot exceed ${MAX_MONEY_AMOUNT_LABEL}.`
      else if (draftTarget < 0 && !isNegativeBalanceAllowed(draft.kind)) nextErrors[`${draft.id}-target`] = NEGATIVE_BALANCE_ERROR
    }
    for (const account of parsedExistingTargets) {
      if (!account.isArchived) {
        const unchanged = isUnchangedBalance(account.target, account.remaining)
        if (Number.isNaN(account.target)) nextErrors[account.id] = 'Enter a valid balance.'
        else if (Math.abs(account.target) > MAX_MONEY_AMOUNT) nextErrors[account.id] = `Account balance cannot exceed ${MAX_MONEY_AMOUNT_LABEL}.`
        else if (account.target < 0 && !isNegativeBalanceAllowed(account.kind) && !unchanged) nextErrors[account.id] = NEGATIVE_BALANCE_ERROR
      }
    }
    if (!bucketAccounts.some(account => !account.isArchived) && drafts.length === 0) {
      nextErrors.form = 'Add at least one open account to this bucket.'
    }
    if (preview && !preview.hasChanges && drafts.length === 0) {
      nextErrors.form = 'Change an account balance or add a new account before reviewing.'
    }
    // The server refuses the same correction. One that keeps or raises the total stays allowed even
    // while the bucket is already short, so the shortfall can be put right a step at a time.
    if (preview && committed !== undefined
      && preview.bucketDifference <= -ACCOUNT_RECONCILIATION_EPSILON
      && committed - preview.targetAccountTotal >= ACCOUNT_RECONCILIATION_EPSILON) {
      nextErrors.form = `Commitments and unpaid bills need ${formatCurrencyVal(committed, currency)} of ${bucket}. Keep at least that much here, or release money from a commitment first.`
    }
    if (hasExternalChanges) {
      nextErrors.form = 'The bucket or account balances changed while this form was open. Close and reopen the setup before reviewing.'
    }
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0 || !preview) return
    setPending({
      preview,
      drafts: drafts.map(draft => ({ ...draft, name: draft.name.trim() })),
    })
  }

  return {
    bucketAccounts,
    targetInputs,
    drafts,
    errors,
    preview,
    pending,
    canReview,
    updateTarget,
    updateDraft,
    updateDraftTarget,
    addDraft,
    removeDraft,
    prepareReview,
    clearPending: () => setPending(null),
    epsilon: ACCOUNT_RECONCILIATION_EPSILON,
  }
}
