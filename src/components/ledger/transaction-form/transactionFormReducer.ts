import type { StabilityReloadIntent, Transaction } from '../../../types'

export type TransactionType = 'inflow' | 'outflow' | 'transfer'
export type TransferBucket = 'Essentials' | 'Growth' | 'Stability' | 'Rewards'
export type SelectableLedgerCategory = 'Income' | TransferBucket | 'AccountMove'


export interface TransactionFormState {
  captureId?: string | null
  captureSource?: string
  captureNotices?: string[]
  captureExcerpt?: string
  showAddForm: boolean
  mode: 'create' | 'edit' | 'draft'
  editingId: string | null
  /** Original posting date for edit/draft cycle-change validation. */
  originalDate: string | null
  originalTransaction?: Transaction
  description: string
  amount: string
  transactionType: TransactionType
  category: string
  /** Empty on a new entry until the user picks a bucket; nothing is chosen for them. */
  ledgerCategory: SelectableLedgerCategory | ''
  transferSource: TransferBucket | ''
  transferTarget: TransferBucket | ''
  /** The selected account for the bucket leg; empty/null means the user must choose one. */
  accountId: string | null
  /** Destination account for an in-bucket AccountMove row. */
  counterAccountId: string | null
  /** Destination accounts per bucket for income allocation splits. */
  splitAccountIds: Record<TransferBucket, string>
  date: string
  /**
   * Whether the user opted this salary into putting money back into the emergency fund.
   *
   * Reset by every action that opens or repopulates the form, never carried between openings and
   * never persisted with the draft: the offer is a per-salary decision, and an AI draft or a
   * scanned receipt must not arrive with it already ticked.
   */
  stabilityTopUpAccepted: boolean
  /**
   * How much to put back, as typed. Empty means "use the offer's default", so the amount tracks a
   * changing salary until the user overrides it and then stops moving under them.
   */
  stabilityTopUpAmount: string
  /** Required only when the transaction takes money out of Stability. */
  stabilityRepaymentCycles?: number
  stabilityReloadIntent: StabilityReloadIntent
  /** A card purchase made just before a statement close that the bank posted on the next statement. */
  postsNextStatement: boolean
  /** True when category was explicitly supplied by an OCR scan or AI draft. */
  categoryFromReceipt: boolean
  sessionNonce: number
  errors: Record<string, string>
}

export type TransactionFormAction =
  | { type: 'OPEN_CREATE'; payload?: { defaultCategory: string; todayDate: string } }
  | { type: 'OPEN_EDIT'; payload: { originalTransaction?: Transaction; id: string; description: string; amount: string; date: string; category: string; ledgerCategory: string; txType: TransactionType; transferSource?: TransferBucket | ''; transferTarget?: TransferBucket | ''; accountId?: string | null; counterAccountId?: string | null; splitAccountIds?: Record<string, string> | null; stabilityRecoveryTopUpAmount?: number | null; stabilityRepaymentCycles?: number | null; stabilityReloadIntent?: StabilityReloadIntent; postsNextStatement?: boolean } }
  | { type: 'OPEN_DRAFT'; payload: { id: string; description: string; amount: string; date: string; category: string; ledgerCategory: string; txType: TransactionType; transferSource?: TransferBucket | ''; transferTarget?: TransferBucket | ''; accountId?: string | null; counterAccountId?: string | null; splitAccountIds?: Record<string, string> | null; stabilityRecoveryTopUpAmount?: number | null; stabilityRepaymentCycles?: number | null; stabilityReloadIntent?: StabilityReloadIntent; postsNextStatement?: boolean } }
  | { type: 'SET_FIELD'; field: keyof TransactionFormState; value: any }
  | { type: 'SET_SPLIT_ACCOUNT'; bucket: TransferBucket; accountId: string }
  | { type: 'SWAP_TRANSFER' }
  | { type: 'APPLY_RECEIPT'; payload: { description?: string; amount?: string | number | null; date?: string | null; txType?: TransactionType; ledgerCategory?: SelectableLedgerCategory; category?: string }; todayDate: string }
  | { type: 'APPLY_AI_DRAFT'; payload: Record<string, any>; todayDate: string }
  | { type: 'CHANGE_TYPE'; transactionType: TransactionType; clearGeneratedDescription?: boolean }
  | { type: 'RESET'; todayDate: string; defaultCategory: string }
  | { type: 'SET_ERRORS'; errors: Record<string, string> }
  | { type: 'CLOSE' }

export const getInitialState = (todayDate: string, defaultCategory: string): TransactionFormState => ({
  showAddForm: false,
  mode: 'create',
  editingId: null,
  originalDate: null,
  description: '',
  amount: '',
  transactionType: 'outflow',
  category: defaultCategory,
  categoryFromReceipt: false,
  ledgerCategory: '',
  transferSource: 'Essentials',
  transferTarget: 'Rewards',
  accountId: '',
  counterAccountId: null,
  splitAccountIds: {
    Essentials: '',
    Growth: '',
    Stability: '',
    Rewards: '',
  },
  date: todayDate,
  stabilityTopUpAccepted: false,
  stabilityTopUpAmount: '',
  stabilityReloadIntent: 'Unanswered',
  postsNextStatement: false,
  sessionNonce: 0,
  errors: {},
})

const normalizeReloadIntent = (value: StabilityReloadIntent | undefined): StabilityReloadIntent =>
  value === 'Required' || value === 'NotRequired' ? value : 'Unanswered'

const normalizeIncomeLedgerCategory = (value: string): SelectableLedgerCategory =>
  value.toLowerCase().startsWith('incomesplit:') ? 'Income' : value as SelectableLedgerCategory

export function transactionFormReducer(state: TransactionFormState, action: TransactionFormAction): TransactionFormState {
  switch (action.type) {
    case 'OPEN_CREATE':
      return {
        ...state,
        showAddForm: true,
        mode: 'create',
        editingId: null,
        captureId: null,
        captureSource: undefined,
        captureNotices: undefined,
        captureExcerpt: undefined,
        originalDate: null,
        originalTransaction: undefined,
        description: '',
        amount: '',
        transactionType: 'outflow',
        // A new entry starts with no bucket and no category: a guessed default was easy to save
        // unread, filing the money somewhere the user never chose.
        ledgerCategory: '',
        transferSource: 'Essentials',
        transferTarget: 'Rewards',
        accountId: '',
        counterAccountId: null,
        splitAccountIds: {
          Essentials: '',
          Growth: '',
          Stability: '',
          Rewards: '',
        },
        date: action.payload?.todayDate ?? state.date,
        category: action.payload?.defaultCategory ?? state.category,
        categoryFromReceipt: false,
        stabilityTopUpAccepted: false,
        stabilityTopUpAmount: '',
        stabilityRepaymentCycles: undefined,
        stabilityReloadIntent: 'Unanswered',
        postsNextStatement: false,
        sessionNonce: state.sessionNonce + 1,
        errors: {},
      }
    case 'OPEN_EDIT':
    case 'OPEN_DRAFT':
      return {
        ...state,
        showAddForm: true,
        mode: action.type === 'OPEN_DRAFT' ? 'draft' : 'edit',
        sessionNonce: state.sessionNonce + 1,
        editingId: action.payload.id,
        captureId: null,
        captureSource: undefined,
        captureNotices: undefined,
        captureExcerpt: undefined,
        originalDate: action.payload.date,
        originalTransaction: action.type === 'OPEN_EDIT' ? action.payload.originalTransaction : undefined,
        description: action.payload.description,
        amount: action.payload.amount,
        date: action.payload.date,
        transactionType: action.payload.txType,
        category: action.payload.category,
        categoryFromReceipt: false,
        ledgerCategory: normalizeIncomeLedgerCategory(action.payload.ledgerCategory),
        transferSource: action.payload.transferSource ?? state.transferSource,
        transferTarget: action.payload.transferTarget ?? state.transferTarget,
        accountId: action.payload.accountId ?? null,
        counterAccountId: action.payload.counterAccountId ?? null,
        splitAccountIds: {
          Essentials: action.payload.splitAccountIds?.Essentials ?? state.splitAccountIds.Essentials,
          Growth: action.payload.splitAccountIds?.Growth ?? state.splitAccountIds.Growth,
          Stability: action.payload.splitAccountIds?.Stability ?? state.splitAccountIds.Stability,
          Rewards: action.payload.splitAccountIds?.Rewards ?? state.splitAccountIds.Rewards,
        },
        stabilityTopUpAccepted: (action.payload.stabilityRecoveryTopUpAmount ?? 0) > 0,
        stabilityTopUpAmount: (action.payload.stabilityRecoveryTopUpAmount ?? 0) > 0
          ? action.payload.stabilityRecoveryTopUpAmount!.toFixed(2)
          : '',
        stabilityReloadIntent: normalizeReloadIntent(action.payload.stabilityReloadIntent),
        stabilityRepaymentCycles: action.payload.stabilityRepaymentCycles ?? undefined,
        postsNextStatement: action.payload.postsNextStatement === true,
        errors: {},
      }
    case 'SET_FIELD': {
      const leavingTransfer = action.field === 'transactionType' && state.transactionType === 'transfer' &&
        action.value !== 'transfer' && state.mode !== 'create'
      return {
        ...state,
        ...(leavingTransfer ? {
          ledgerCategory: action.value === 'inflow' ? 'Income' : '',
          accountId: null,
          counterAccountId: null,
        } : {}),
        [action.field]: action.value,
        categoryFromReceipt: action.field === 'category' || action.field === 'transactionType' ? false : state.categoryFromReceipt,
        errors: { ...state.errors, [action.field]: '' }, // clear error when typing
      }
    }
    case 'SET_SPLIT_ACCOUNT':
      return {
        ...state,
        splitAccountIds: {
          ...state.splitAccountIds,
          [action.bucket]: action.accountId,
        },
      }
    case 'SWAP_TRANSFER':
      return {
        ...state,
        transferSource: state.transferTarget,
        transferTarget: state.transferSource,
        accountId: state.counterAccountId,
        counterAccountId: state.accountId,
        errors: {
          ...state.errors,
          accountId: '',
          counterAccountId: '',
          transferTarget: '',
        },
      }
    case 'APPLY_RECEIPT': {
      if (state.mode === 'edit' && state.transactionType === 'transfer') return state
      const { description, amount, date, txType, ledgerCategory, category } = action.payload
      const normalizedAmount = typeof amount === 'number'
        ? Number.isFinite(amount) ? Math.abs(amount).toFixed(2) : state.amount
        : amount ?? state.amount
      return {
        ...state,
        description: description ?? state.description,
        amount: normalizedAmount,
        date: date ?? action.todayDate,
        transactionType: txType ?? state.transactionType,
        ledgerCategory: ledgerCategory ?? state.ledgerCategory,
        category: category ?? state.category,
        categoryFromReceipt: Boolean(category),
        accountId: null,
        counterAccountId: null,
        stabilityTopUpAccepted: false,
        stabilityTopUpAmount: '',
        stabilityRepaymentCycles: undefined,
        stabilityReloadIntent: 'Unanswered',
        postsNextStatement: false,
        errors: {},
      }
    }
    case 'APPLY_AI_DRAFT': {
      const { fields } = action.payload
      const getString = (key: string) => {
        const value = fields[key]
        return typeof value === 'string' && value.trim() ? value.trim() : null
      }
      const getNumber = (key: string) => {
        const value = fields[key]
        if (typeof value === 'number' && Number.isFinite(value)) return value
        if (typeof value === 'string' && value.trim()) {
          const parsed = Number(value)
          return Number.isFinite(parsed) ? parsed : null
        }
        return null
      }

      const nextDescription = getString('description')
      const nextAmount = getNumber('amount')
      const nextDate = getString('date')
      const nextCategory = getString('category')
      const nextLedgerCategory = getString('ledgerCategory')
      const nextTxType = getString('txType')
      const nextTransferSource = getString('transferSource')
      const nextTransferTarget = getString('transferTarget')

      return {
        ...state,
        description: nextDescription !== null ? nextDescription : state.description,
        amount: nextAmount !== null ? Math.abs(nextAmount).toFixed(2) : state.amount,
        date: nextDate !== null ? nextDate : state.date,
        category: nextCategory !== null ? nextCategory : state.category,
        categoryFromReceipt: Boolean(nextCategory),
        ledgerCategory: (nextLedgerCategory && ['Income', 'Essentials', 'Growth', 'Stability', 'Rewards'].includes(nextLedgerCategory))
          ? (nextLedgerCategory as SelectableLedgerCategory)
          : state.ledgerCategory,
        transactionType: (nextTxType === 'inflow' || nextTxType === 'outflow' || nextTxType === 'transfer')
          ? nextTxType
          : state.transactionType,
        transferSource: (nextTransferSource && ['Essentials', 'Growth', 'Stability', 'Rewards'].includes(nextTransferSource))
          ? (nextTransferSource as TransferBucket)
          : state.transferSource,
        transferTarget: (nextTransferTarget && ['Essentials', 'Growth', 'Stability', 'Rewards'].includes(nextTransferTarget))
          ? (nextTransferTarget as TransferBucket)
          : state.transferTarget,
        accountId: null,
        counterAccountId: null,
        // The assistant does not know how much the user can spare this cycle, so a draft never
        // arrives pre-accepted.
        stabilityTopUpAccepted: false,
        stabilityTopUpAmount: '',
        stabilityRepaymentCycles: undefined,
        stabilityReloadIntent: 'Unanswered',
        postsNextStatement: false,
        errors: {},
      }
    }
    case 'CHANGE_TYPE': {
      if (state.mode === 'edit' || action.transactionType === state.transactionType) {
        return state
      }
      // Detected alerts and saved drafts never preselect transfer buckets behind the user's back.
      const preserveTransferBuckets = !state.captureId && state.mode === 'create'
      return {
        ...state,
        transactionType: action.transactionType,
        description: action.clearGeneratedDescription ? '' : state.description,
        category: '',
        categoryFromReceipt: false,
        ledgerCategory: '',
        transferSource: preserveTransferBuckets ? 'Essentials' : '',
        transferTarget: preserveTransferBuckets ? 'Rewards' : '',
        accountId: state.mode === 'create' && !state.captureId ? '' : null,
        counterAccountId: null,
        stabilityTopUpAccepted: false,
        stabilityTopUpAmount: '',
        stabilityRepaymentCycles: undefined,
        stabilityReloadIntent: 'Unanswered',
        postsNextStatement: false,
        errors: {},
      }
    }
    case 'RESET':
      return {
        ...getInitialState(action.todayDate, action.defaultCategory),
        sessionNonce: state.sessionNonce + 1,
      }
    case 'SET_ERRORS':
      return {
        ...state,
        errors: action.errors,
      }
    case 'CLOSE':
      return {
        ...state,
        showAddForm: false,
      }
    default:
      return state
  }
}
