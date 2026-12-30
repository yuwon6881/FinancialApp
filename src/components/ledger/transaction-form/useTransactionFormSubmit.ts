import type React from 'react'
import { useRef, useState, type Dispatch, type RefObject } from 'react'
import type { TransactionFormAction, TransactionFormState } from './transactionFormReducer'
import { validateTransactionForm } from './transactionFormValidation'
import { mapFormToTransaction } from './transactionFormMapping'
import { focusFirstInvalidField } from '../../ui/formValidation'
import { getErrorMessage } from '../../../lib/errors'
import { getTransactionCyclePlacement, isTransactionOutsideCycle } from '../../../lib/transactionCyclePlacement'
import type { TransactionDocumentsFieldRef } from './TransactionDocumentsField'
import type { IncomeSplitPlan } from '../../../lib/incomeSplit'
import type { RecoveryOffer } from '../../../lib/stabilityRecovery'
import type { UseTransactionFormOptions } from './useTransactionFormOptions'
import { usePurchaseCaptureActions } from '../../../contexts/PurchaseCaptureContext'
import { isSessionSafeDraft } from '../../../lib/sessionSafeDrafts'
import { formCardStatementClose } from './cardStatementForm'
import type { DraftTransaction } from '../../../types'
import type { ConfirmedCommitmentMove } from '../../../lib/draftQueue'

export interface UseTransactionFormSubmitOptions extends Pick<
  UseTransactionFormOptions,
  | 'cycleDay'
  | 'selectedMonth'
  | 'selectedYear'
  | 'onAddTransaction'
  | 'onUpdateTransaction'
  | 'onUpdateDraftTransaction'
  | 'onOutsideCycleSave'
  | 'hideSensitive'
  | 'sensitivePreferenceStatus'
  | 'accounts'
> {
  state: TransactionFormState
  dispatch: Dispatch<TransactionFormAction>
  accountsLoading: boolean
  resolveAcceptedTopUp: () => number | undefined
  savedTopUpMovedAcrossCycles: boolean
  topUpOffer: RecoveryOffer | null
  incomeSplitPlan: IncomeSplitPlan
  todayDate: string
  documentsFieldRef: RefObject<TransactionDocumentsFieldRef | null>
  clearFormDraft: () => void
  scanner: { clearScan: () => void }
  /** Reopens a blank entry after a "Save & new" create, keeping the type and date. */
  reopenForAnother?: (date: string, transactionType: TransactionFormState['transactionType']) => void
  /** A transfer takes money set aside for commitments and has not been confirmed yet. */
  commitmentTransferUnconfirmed?: boolean
  /** The tick given for this transfer, which stays with its draft until the draft is recorded. */
  confirmedCommitmentMove?: ConfirmedCommitmentMove | null
}

/** The submit control that asks to keep the sheet open for the next entry carries this attribute. */
export const ADD_ANOTHER_ATTRIBUTE = 'data-add-another'

export function useTransactionFormSubmit(options: UseTransactionFormSubmitOptions) {
  const capture = usePurchaseCaptureActions()
  const {
    state,
    dispatch,
    accountsLoading,
    accounts = [],
    hideSensitive,
    sensitivePreferenceStatus,
    resolveAcceptedTopUp,
    savedTopUpMovedAcrossCycles,
    topUpOffer,
    documentsFieldRef,
    incomeSplitPlan,
    onUpdateTransaction,
    onUpdateDraftTransaction,
    onAddTransaction,
    selectedMonth,
    selectedYear,
    cycleDay,
    onOutsideCycleSave,
    todayDate,
    clearFormDraft,
    scanner,
    reopenForAnother,
    commitmentTransferUnconfirmed = false,
    confirmedCommitmentMove = null,
  } = options

  // Saving is not always instant — attached documents upload before the transaction resolves — and
  // the submit button carried no busy state, so a second tap posted the whole transaction again.
  const [isSubmitting, setIsSubmitting] = useState(false)
  // The state above only reads true on the next render; two submits inside one would both pass it.
  const submittingRef = useRef(false)

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (submittingRef.current) return
    const submitter = (e.nativeEvent as SubmitEvent | undefined)?.submitter
    const addAnother = state.mode === 'create' && !state.captureId && Boolean(reopenForAnother)
      && submitter?.getAttribute(ADD_ANOTHER_ATTRIBUTE) === 'true'
    const isRestrictedDraft = state.mode === 'draft' && (!state.editingId || !isSessionSafeDraft(state.editingId))
    if ((state.mode === 'edit' && (hideSensitive || sensitivePreferenceStatus === 'pending'))
      || (isRestrictedDraft && hideSensitive)) {
      dispatch({
        type: 'SET_ERRORS',
        errors: {
          submit: state.mode === 'edit' && sensitivePreferenceStatus === 'pending'
            ? 'Finishing security check…'
            : 'Reveal sensitive data before saving financial changes.',
        },
      })
      return
    }
    if (accountsLoading) {
      dispatch({ type: 'SET_ERRORS', errors: { submit: 'Loading accounts… Please wait a moment before saving.' } })
      return
    }
    const validationErrors = validateTransactionForm({
      description: state.description,
      amount: state.amount,
      date: state.date,
      transactionType: state.transactionType,
      ledgerCategory: state.ledgerCategory,
      category: state.category,
      transferSource: state.transferSource,
      transferTarget: state.transferTarget,
      accountId: state.accountId,
      counterAccountId: state.counterAccountId,
      splitAccountIds: state.splitAccountIds,
      accounts,
      stabilityReloadIntent: state.stabilityReloadIntent,
    })

    if (Object.keys(validationErrors).length > 0) {
      dispatch({ type: 'SET_ERRORS', errors: validationErrors })
      focusFirstInvalidField(e.currentTarget)
      return
    }

    if (commitmentTransferUnconfirmed) {
      dispatch({
        type: 'SET_ERRORS',
        errors: { submit: 'This transfer takes money set aside for commitments. Tick "Move it anyway" to go ahead, or move less.' },
      })
      return
    }

    if (state.stabilityTopUpAccepted) {
      const chosenTopUp = resolveAcceptedTopUp()
      if (savedTopUpMovedAcrossCycles) {
        dispatch({
          type: 'SET_ERRORS',
          errors: {
            stabilityTopUpAmount: 'Remove this Stability fund put-back before moving the salary to another cycle.',
          },
        })
        focusFirstInvalidField(e.currentTarget)
        return
      }
      if (!topUpOffer || !Number.isFinite(chosenTopUp) || chosenTopUp === undefined || chosenTopUp <= 0 || chosenTopUp > topUpOffer.maxTopUp) {
        dispatch({
          type: 'SET_ERRORS',
          errors: {
            stabilityTopUpAmount: 'Enter a valid put-back amount within the available maximum.',
          },
        })
        focusFirstInvalidField(e.currentTarget)
        return
      }
    }

    const documentValidationError = documentsFieldRef.current?.getValidationError()
    if (documentValidationError) {
      dispatch({
        type: 'SET_ERRORS',
        errors: {
          submit: documentValidationError,
        },
      })
      focusFirstInvalidField(e.currentTarget)
      return
    }

    const mapped = mapFormToTransaction(state, {
      ...incomeSplitPlan,
      recoveryTopUp: resolveAcceptedTopUp(),
      cardNearClose: formCardStatementClose(state, accounts) !== null,
    })

    const draft: Omit<DraftTransaction, 'id'> = confirmedCommitmentMove ? { ...mapped, confirmedCommitmentMove } : mapped

    const documentChanges = documentsFieldRef.current?.getChanges() ?? { pending: [], unlinkIds: [] }

    submittingRef.current = true
    setIsSubmitting(true)
    try {
      if (state.mode === 'edit' && state.editingId) {
        await onUpdateTransaction?.(state.editingId, mapped, documentChanges, state.originalTransaction)
      } else if (state.mode === 'draft' && state.editingId) {
        await onUpdateDraftTransaction?.(state.editingId, draft, documentChanges)
      } else if (state.captureId) {
        if (!capture) throw new Error('Transaction detection is unavailable. Close and reopen the review.')
        await capture.save(state.captureId, mapped)
      } else {
        await onAddTransaction(draft, documentChanges, { addAnother })
      }
      // Everything else only reaches the review queue, and says where it went once it is confirmed.
      // An edit that leaves the transaction in the cycle it was already in moved nothing.
      const cycleOf = (date: string) => getTransactionCyclePlacement(date, cycleDay)?.label
      const enteredCycle = state.mode === 'edit'
        ? !state.originalTransaction || cycleOf(state.originalTransaction.date.slice(0, 10)) !== cycleOf(mapped.date)
        : state.captureId != null
      if (enteredCycle && isTransactionOutsideCycle(mapped.date, selectedMonth, selectedYear, cycleDay)) {
        onOutsideCycleSave?.(mapped.date)
      }
      dispatch({ type: 'RESET', todayDate, defaultCategory: '' })
      clearFormDraft()
      if (!state.captureId) scanner.clearScan()
      if (addAnother) reopenForAnother?.(state.date, state.transactionType)
    } catch (error) {
      dispatch({
        type: 'SET_ERRORS',
        errors: { submit: getErrorMessage(error, 'This transaction could not be saved. Please try again.') },
      })
      return
    } finally {
      submittingRef.current = false
      setIsSubmitting(false)
    }

    documentsFieldRef.current?.reset()
  }

  return { handleSubmit, isSubmitting }
}
