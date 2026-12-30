import React, { useState } from 'react'
import type { LedgerAccount, Loan, RecurringPayment, RecurringFrequency, RecurringPaymentMode, TransactionCategory } from '../../types'
import { maskCurrencyInput } from '../../lib/utils'
import { useSyncStatus } from '../../lib/useOptimisticList'
import { useAutoOpenModal } from '../../lib/useAutoOpenModal'
import { canOpenBlankMutationForm } from '../../lib/quickAddAvailability'
import { buildRecurringYearProjection, computeOccurrenceOnOrAfter, normalizeRecurringFrequency } from '../../lib/recurringPayments'
import { financialDate, isCalendarDate } from '../../lib/financialDate'
import { useFinancialToday } from '../../lib/useFinancialToday'
import { formatDateForApi } from '../../lib/cycle'
import { formatSensitiveAmount, formatCurrencyAmount } from './formatters'
import { MAX_MONEY_AMOUNT, MAX_MONEY_AMOUNT_LABEL } from '../../lib/moneyLimits'
import { focusFirstInvalidField } from '../ui/formValidation'
import type { SensitivePreferenceStatus } from '../../app/useAppPreferences'
import { isRecurringLedgerCategory, type RecurringLedgerCategory } from '../../lib/ledgerCategories'
import { isSelectableTransactionCategory } from '../../lib/categoryFlow'
import { typedAmount } from '../../lib/math'

export type { RecurringLedgerCategory } from '../../lib/ledgerCategories'

// '' is the "not chosen yet" state of the add form's payment-mode select. There is deliberately no
// default: guessing wrong here silently offers Pay Early on a direct debit, or hides it from a bill
// the user does pay by hand, so the choice is made explicitly once per subscription.
export type RecurringPaymentModeSelection = RecurringPaymentMode | ''

function isRecurringPaymentMode(value: string): value is RecurringPaymentMode {
  return value === 'AutoDeduct' || value === 'Manual'
}

function nextDate(date: string): string {
  const [year, month, day] = date.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + 1)).toISOString().slice(0, 10)
}

export interface UseRecurringPaymentsViewOptions {
  payments: RecurringPayment[]
  /** Loans say when the bills that repay them stop. */
  loans?: Loan[]
  accounts: LedgerAccount[]
  categories: TransactionCategory[]
  hideSensitive: boolean
  sensitivePreferenceStatus?: SensitivePreferenceStatus
  currency: string
  activeSyncId: string | null
  activeSyncIds?: ReadonlyArray<string>
  deletingId: string | null
  onAddPayment: (payment: Omit<RecurringPayment, 'id'>) => void
  onUpdatePayment: (id: string, payment: RecurringPayment, opened?: RecurringPayment) => void
  autoOpenAddForm?: boolean
  onResetAutoOpen?: () => void
  aiDraft?: { nonce: number; fields: Record<string, unknown> } | null
  aiEditDraft?: { nonce: number; id: string; changes: Record<string, unknown> } | null
  onAiDraftConsumed?: () => void
  onAiEditDraftConsumed?: () => void
}

export function useRecurringPaymentsView(options: UseRecurringPaymentsViewOptions) {
  const {
    payments,
    loans,
    accounts,
    categories,
    hideSensitive,
    sensitivePreferenceStatus,
    currency,
    activeSyncId,
    activeSyncIds,
    deletingId,
    onAddPayment,
    onUpdatePayment,
    autoOpenAddForm,
    onResetAutoOpen,
    aiDraft = null,
    aiEditDraft = null,
    onAiDraftConsumed,
    onAiEditDraftConsumed,
  } = options

  const effectiveActiveSyncIds = activeSyncIds?.length ? activeSyncIds : activeSyncId
  const { isSyncing: isPaymentSyncing, isDeleting: isPaymentDeleting } = useSyncStatus(payments, effectiveActiveSyncIds, deletingId)
  const [showAddForm, setShowAddForm] = useState(false)
  const [editingPayment, setEditingPayment] = useState<RecurringPayment | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('')
  const defaultBillCategory = categories.find(c => isSelectableTransactionCategory(c, 'outflow'))?.name ?? ''

  const handleAmountChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setAmount(maskCurrencyInput(e.target.value, amount));
  };
  const [ledgerCategory, setLedgerCategory] = useState<RecurringLedgerCategory>('Essentials')
  const [frequency, setFrequency] = useState<RecurringFrequency>('Monthly')
  const [startDateInput, setStartDateInput] = useState('')
  const [endDateInput, setEndDateInput] = useState('')
  const [amountMode, setAmountMode] = useState<NonNullable<RecurringPayment['amountMode']>>('Fixed')
  const [paymentMode, setPaymentMode] = useState<RecurringPaymentModeSelection>('')
  const [accountId, setAccountId] = useState('')

  // Only an open account in the bill's bucket can pay it. With one there is nothing to choose, and an
  // account closed since the bill was saved has to be chosen again.
  const bucketAccounts = accounts.filter(account => account.bucket === ledgerCategory && !account.isArchived)
  const payingAccountId = bucketAccounts.some(account => account.id === accountId)
    ? accountId
    : bucketAccounts.length === 1 ? bucketAccounts[0].id : ''

  const firstInputRef = React.useRef<HTMLInputElement>(null)

  const resetForm = React.useCallback(() => {
    setEditingPayment(null)
    setName('')
    setAmount('')
    setCategory(defaultBillCategory)
    setLedgerCategory('Essentials')
    setFrequency('Monthly')
    setStartDateInput('')
    setEndDateInput('')
    setAmountMode('Fixed')
    setPaymentMode('')
    setAccountId('')
    setErrors({})
  }, [defaultBillCategory])

  const fillForm = React.useCallback((payment: RecurringPayment) => {
    setEditingPayment(payment)
    setName(payment.name)
    setAmount(Math.abs(payment.amount).toFixed(2))
    setCategory(payment.category)
    setLedgerCategory(isRecurringLedgerCategory(payment.ledgerCategory) ? payment.ledgerCategory : 'Essentials')
    setFrequency(normalizeRecurringFrequency(payment.frequency))
    setStartDateInput(payment.startDate)
    setEndDateInput(payment.endDate || '')
    setAmountMode(payment.amountMode ?? 'Fixed')
    setPaymentMode(payment.paymentMode)
    setAccountId(payment.accountId)
    setErrors({})
  }, [])

  const applyAiRecurringFields = React.useCallback((fields: Record<string, unknown>) => {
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

    const nextName = getString('name')
    if (nextName !== null) setName(nextName)
    const nextAmount = getNumber('amount')
    if (nextAmount !== null) setAmount(Math.abs(nextAmount).toFixed(2))
    const nextCategory = getString('category')
    if (nextCategory !== null) {
      setCategory(categories.find(item => item.name.toLowerCase() === nextCategory.toLowerCase())?.name ?? nextCategory)
    }
    const nextLedgerCategory = getString('ledgerCategory')
    if (nextLedgerCategory && isRecurringLedgerCategory(nextLedgerCategory)) setLedgerCategory(nextLedgerCategory)
    const nextFrequency = getString('frequency')
    if (nextFrequency !== null) setFrequency(normalizeRecurringFrequency(nextFrequency))
    const nextStartDate = getString('startDate')
    if (nextStartDate !== null) setStartDateInput(nextStartDate)
    const nextEndDate = getString('endDate')
    if (nextEndDate !== null) setEndDateInput(nextEndDate)
    // A draft that names no mode (or an unrecognised one) leaves the select empty rather than
    // picking for the user -- the assistant does not know how the bill leaves the account.
    const nextPaymentMode = getString('paymentMode')
    if (nextPaymentMode && isRecurringPaymentMode(nextPaymentMode)) setPaymentMode(nextPaymentMode)
  }, [categories])

  React.useEffect(() => {
    if (!aiDraft) return
    if (hideSensitive) {
      onAiDraftConsumed?.()
      return
    }
    resetForm()
    applyAiRecurringFields(aiDraft.fields)
    setShowAddForm(true)
    onAiDraftConsumed?.()
  }, [aiDraft?.nonce, hideSensitive, onAiDraftConsumed])

  React.useEffect(() => {
    if (!hideSensitive || sensitivePreferenceStatus === 'pending') return
    setShowAddForm(false)
    resetForm()
  }, [hideSensitive, sensitivePreferenceStatus, resetForm])

  React.useEffect(() => {
    if (!aiEditDraft) return
    if (hideSensitive) {
      onAiEditDraftConsumed?.()
      return
    }
    const payment = payments.find(p => String(p.id) === String(aiEditDraft.id))
    if (!payment) {
      onAiEditDraftConsumed?.()
      return
    }
    fillForm(payment)
    applyAiRecurringFields(aiEditDraft.changes)
    setShowAddForm(true)
    onAiEditDraftConsumed?.()
  }, [aiEditDraft?.nonce])

  // Filter & Sorting state
  const [selectedCategories, setSelectedCategories] = useState<string[]>([])
  const [preferredSort, setSortOrder] = useState<string>('amount-desc')
  const sortOrder = hideSensitive && preferredSort.startsWith('amount-') ? 'name-asc' : preferredSort

  // Toggle filter on or off
  const handleToggleCategoryFilter = (cat: string) => {
    setSelectedCategories(prev => {
      if (prev.includes(cat)) {
        return prev.filter(c => c !== cat)
      } else {
        return [...prev, cat]
      }
    })
  }

  const clearCategoryFilters = React.useCallback(() => setSelectedCategories([]), [])

  // Filter and Sort payments
  const filteredAndSortedPayments = React.useMemo(() => {
    let result = [...payments]

    // Filter by category (OR condition)
    if (selectedCategories.length > 0) {
      result = result.filter(p => selectedCategories.includes(p.ledgerCategory))
    }

    // Sort
    if (sortOrder === 'amount-desc') {
      result.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
    } else if (sortOrder === 'amount-asc') {
      result.sort((a, b) => Math.abs(a.amount) - Math.abs(b.amount))
    } else if (sortOrder === 'name-asc') {
      result.sort((a, b) => a.name.localeCompare(b.name))
    } else if (sortOrder === 'due-date') {
      result.sort((a, b) => a.dueDate - b.dueDate)
    }
    return result
  }, [payments, selectedCategories, sortOrder])

  // Deferred so the sheet's entrance animation doesn't start on the contended
  // tab-switch/mount frame (which made the slide occasionally skip). See
  // lib/useAutoOpenModal.
  useAutoOpenModal(autoOpenAddForm, () => {
    if (canOpenBlankMutationForm(hideSensitive, sensitivePreferenceStatus)) setShowAddForm(true)
  }, onResetAutoOpen)


  React.useEffect(() => {
    // A bill is an outflow, so its default must be a category the form's own list offers.
    // Decided on the latest value: a draft from Ask AI fills the form in the same pass when it is what
    // opens this page, and its category gave way to the first one on the list.
    if (defaultBillCategory && !category) setCategory(current => current || defaultBillCategory)
  }, [defaultBillCategory, category])

  const today = formatDateForApi(useFinancialToday())
  const recurringYear = React.useMemo(() => buildRecurringYearProjection(payments, today, loans), [payments, today, loans])

  const handleSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (hideSensitive || sensitivePreferenceStatus === 'pending') return

    const newErrors: Record<string, string> = {}
    if (!name.trim()) {
      newErrors.name = 'Bill name is required.'
    }
    const parsedAmount = typedAmount(amount)
    if (!amount.trim()) {
      newErrors.amount = 'Billing amount is required.'
    } else if (isNaN(parsedAmount) || parsedAmount <= 0) {
      newErrors.amount = 'Please enter a valid amount greater than 0.'
    } else if (parsedAmount > MAX_MONEY_AMOUNT) {
      newErrors.amount = `Amount cannot exceed ${MAX_MONEY_AMOUNT_LABEL}.`
    }
    // Ask AI can name a category that isn't on the list, or a day that isn't on the calendar.
    const isOffered = categories.some(item => item.name === category && isSelectableTransactionCategory(item, 'outflow'))
    if (!isOffered && category !== editingPayment?.category) {
      newErrors.category = 'Choose a category from the list.'
    }
    if (!startDateInput) {
      newErrors.startDate = 'Start billing date is required.'
    } else if (!isCalendarDate(startDateInput)) {
      newErrors.startDate = 'Choose a date on the calendar.'
    }
    if (!paymentMode) {
      newErrors.paymentMode = 'Choose whether this bill is auto deducted or paid manually.'
    }
    if (endDateInput && !isCalendarDate(endDateInput)) {
      newErrors.endDate = 'Choose a date on the calendar.'
    } else if (endDateInput && startDateInput && endDateInput < startDateInput) {
      newErrors.endDate = 'End date cannot be before start date.'
    }
    if (!payingAccountId) {
      newErrors.accountId = 'Choose the account this bill is paid from.'
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors)
      focusFirstInvalidField(e.currentTarget)
      return
    }
    // Reported above already; repeated here so the type narrows to a real mode rather than needing
    // a cast on the payload.
    if (!paymentMode) return
    setErrors({})

    // Parse the start date to extract the day of the month as DueDate
    // HTML date inputs are yyyy-MM-dd
    const dateParts = startDateInput.split('-')
    const parsedDueDay = dateParts.length === 3 ? Number.parseInt(dateParts[2], 10) : Number.NaN
    const dueDay = Number.isFinite(parsedDueDay) ? Math.min(31, Math.max(1, parsedDueDay)) : 1

    const schedule = {
      frequency,
      dueDate: dueDay,
      startDate: startDateInput,
      endDate: endDateInput || undefined,
    }
    const trackingStart = editingPayment ? nextDate(financialDate()) : financialDate()
    // A bill paid ahead is next due later than its schedule alone says. Only a new schedule changes that.
    const keepsSchedule = editingPayment != null
      && normalizeRecurringFrequency(editingPayment.frequency) === frequency
      && editingPayment.dueDate === dueDay
      && editingPayment.startDate === startDateInput
      && (editingPayment.endDate || '') === endDateInput
      && editingPayment.nextDueDate != null && editingPayment.nextDueDate >= trackingStart
    const paymentData = {
      name: name.trim(),
      amount: -Math.abs(parsedAmount), // Excel outlays are stored as negative
      frequency,
      category,
      ledgerCategory,
      nextDueDate: editingPayment?.active === false ? null
        : keepsSchedule ? editingPayment.nextDueDate
          : computeOccurrenceOnOrAfter(schedule, trackingStart),
      dueDate: dueDay,
      startDate: startDateInput,
      endDate: endDateInput || undefined,
      // Narrowed by the validation above: an empty selection never reaches here.
      ...(amountMode === 'Fixed' && !editingPayment?.amountMode ? {} : { amountMode }),
      paymentMode,
      accountId: payingAccountId,
    }

    if (editingPayment) {
      onUpdatePayment(editingPayment.id, {
        ...editingPayment,
        ...paymentData,
        active: editingPayment.active
      }, editingPayment)
    } else {
      onAddPayment({
        ...paymentData,
        active: true
      })
    }

    setShowAddForm(false)
    resetForm()
  }

  const handleCancelForm = () => {
    setShowAddForm(false)
    resetForm()
  }

  // Header "New Subscription"/"Cancel" toggle
  const toggleAddForm = () => {
    if (!canOpenBlankMutationForm(hideSensitive, sensitivePreferenceStatus)) return
    if (showAddForm) {
      handleCancelForm()
    } else {
      setShowAddForm(true)
    }
  }

  // Prefill the form from an existing payment (card Edit button)
  const beginEditPayment = (rp: RecurringPayment) => {
    if (hideSensitive) return
    fillForm(rp)
    setShowAddForm(true)
  }

  // Form field change handlers (each clears its own validation error)
  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setName(e.target.value)
    if (errors.name) {
      setErrors(prev => ({ ...prev, name: '' }))
    }
  }

  const handleAmountFieldChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    handleAmountChange(e)
    if (errors.amount) {
      setErrors(prev => ({ ...prev, amount: '' }))
    }
  }

  const handlePaymentModeChange = (value: RecurringPaymentModeSelection) => {
    setPaymentMode(value)
    if (errors.paymentMode) {
      setErrors(prev => ({ ...prev, paymentMode: '' }))
    }
  }

  const handleLedgerCategoryChange = (value: RecurringLedgerCategory) => {
    setLedgerCategory(value)
    setAccountId('')
    if (errors.accountId) setErrors(previous => ({ ...previous, accountId: '' }))
  }

  const handleCategoryChange = (value: string) => {
    setCategory(value)
    if (errors.category) setErrors(previous => ({ ...previous, category: '' }))
  }

  const handleAccountChange = (value: string) => {
    setAccountId(value)
    if (errors.accountId) setErrors(previous => ({ ...previous, accountId: '' }))
  }

  const handleEndDateChange = (value: string) => {
    setEndDateInput(value)
    if (errors.endDate) setErrors(previous => ({ ...previous, endDate: '' }))
  }

  const handleStartDateChange = (value: string) => {
    setStartDateInput(value)
    if (errors.startDate) {
      setErrors(prev => ({ ...prev, startDate: '' }))
    }
  }

  const formatCurrency = React.useCallback(
    (val: number) => formatCurrencyAmount(val, currency),
    [currency]
  )

  const formatSensitive = React.useCallback(
    (val: number) => formatSensitiveAmount(val, hideSensitive, currency),
    [hideSensitive, currency]
  )

  return {
    // sync status
    isPaymentSyncing,
    isPaymentDeleting,
    // form state
    showAddForm,
    editingPayment,
    errors,
    name,
    amount,
    category,
    ledgerCategory,
    accountId: payingAccountId,
    frequency,
    startDateInput,
    endDateInput,
    paymentMode,
    firstInputRef,
    // form handlers
    toggleAddForm,
    beginEditPayment,
    handleSubmit,
    handleCancelForm,
    handleNameChange,
    handleAmountFieldChange,
    handleStartDateChange,
    amountMode, setAmountMode,
    handlePaymentModeChange,
    setCategory: handleCategoryChange,
    setLedgerCategory: handleLedgerCategoryChange,
    setAccountId: handleAccountChange,
    setFrequency,
    setEndDateInput: handleEndDateChange,
    // filter & sort
    selectedCategories,
    sortOrder,
    setSortOrder,
    handleToggleCategoryFilter,
    clearCategoryFilters,
    filteredAndSortedPayments,
    // derived stats
    recurringYear,
    // formatters
    formatCurrency,
    formatSensitive,
  }
}
