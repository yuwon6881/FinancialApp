import { useState, useMemo, useEffect, useRef } from 'react'
import { useFinancialCatchUpTick } from '../../../lib/financialCatchUpEvents'
import type { DashboardData, TransactionCategory } from '../../../types'
import { rebalanceAllocations, type AllocationKey } from '../../../lib/allocations'
import { getStartOfNCyclesAgo, getCycleRangeDates, formatDateForApi, getCurrentCycleYearAndMonth } from '../../../lib/cycle'
import * as api from '../../../lib/api'
import type { CategoryCleanupSuggestion } from '../../../lib/api'
import { dismissReviewSuggestion, visibleReviewSuggestions } from '../../../lib/categoryReviewDismissals'
import { getErrorMessage } from '../../../lib/errors'
import { focusFirstInvalidField } from '../../ui/formValidation'
import { MAX_MONEY_AMOUNT, MAX_MONEY_AMOUNT_LABEL } from '../../../lib/moneyLimits'
import { useSyncStatus } from '../../../lib/useOptimisticList'
import { isSystemCategoryName } from '../../../lib/categoryFlow'
// Static, from inside the already-lazy Settings chunk: the delete confirmation's only
// interactive control must be present the moment the modal renders. Behind a runtime import it
// could sit on a "Loading categories..." fallback forever, and the eager shell must not carry it.
import { CategoryReplacementSelect } from '../../ui/CategoryReplacementSelect'
import type { RequestDeleteCategoryOptions } from '../../../app/financialData/categoryActions'
import { useIsCompact } from '../../../lib/breakpoints'

export interface UseSettingsViewOptions {
  dashboardData: DashboardData | null
  categoriesList: TransactionCategory[]
  darkMode: boolean
  hideSensitive: boolean
  onUpdateSettings: (settings: any) => void
  onAddCategory: (category: any) => void
  onDeleteCategory: (id: string, options: RequestDeleteCategoryOptions) => void | Promise<void>
  onApplyCategoryCleanupSuggestion?: (suggestion: CategoryCleanupSuggestion, targetCategoryOverride?: string) => Promise<void> | void
  onToast: (message: string, title?: string, tone?: any) => void
  activeSyncId?: string | null
  activeSyncIds?: ReadonlyArray<string>
  deletingId?: string | null
  loadCategoryUsage?: boolean
}

const USAGE_LOOKBACK_CYCLES = 6
// A category used this many times or fewer (but at least once) over the lookback window is
// surfaced as a "rarely used" removal candidate. Above this, the exact count is noise for the
// decision at hand ("what can I safely remove?"), so we don't show it.
const RARELY_USED_MAX_COUNT = 2

/** A saved share as a percentage, without what the arithmetic adds: 0.07 is 7, not 7.000000000000001. */
export const shareInput = (share: number) => String(Math.round(share * 1_000_000) / 10_000)
const typedShare = (percent: string) => Math.round((parseFloat(percent) || 0) * 10_000) / 1_000_000

export function useSettingsView(options: UseSettingsViewOptions) {
  const isCompact = useIsCompact()
  const {
    dashboardData,
    categoriesList,
    darkMode,
    hideSensitive,
    onUpdateSettings,
    onAddCategory,
    onDeleteCategory,
    onApplyCategoryCleanupSuggestion,
    onToast,
    activeSyncId,
    activeSyncIds,
    deletingId,
    loadCategoryUsage = true,
  } = options

  const { isSyncing: isCatSyncing, isDeleting: isCatDeleting } = useSyncStatus(
    categoriesList,
    activeSyncIds?.length ? activeSyncIds : activeSyncId,
    deletingId,
  )

  const activeSettings = dashboardData?.setting || {
    targetStabilityFund: 10000,
    selectedMonth: 'Jun',
    selectedYear: 2026,
    essentialsAlloc: 0.5,
    growthAlloc: 0.25,
    stabilityAlloc: 0.15,
    rewardsAlloc: 0.1,
    cycleDay: 28,
    darkMode,
    hideSensitive,
    currency: 'USD'
  }

  const [targetInput, setTargetInput] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [essentialsAllocInput, setEssentialsAllocInput] = useState('')
  const [growthAllocInput, setGrowthAllocInput] = useState('')
  const [stabilityAllocInput, setStabilityAllocInput] = useState('')
  const [rewardsAllocInput, setRewardsAllocInput] = useState('')
  const [stabilityOverflowRedirectInput, setStabilityOverflowRedirectInput] = useState('Split: Growth 50%, Rewards 50%')
  const [cycleDayInput, setCycleDayInput] = useState('28')
  const [currencyInput, setCurrencyInput] = useState('USD')
  const [newCatName, setNewCatName] = useState('')
  const [lockedAllocations, setLockedAllocations] = useState<AllocationKey[]>([])
  const [globalAllocLock, setGlobalAllocLock] = useState(true)

  const toggleLock = (key: AllocationKey) => {
    setLockedAllocations(prev => {
      if (prev.includes(key)) return prev.filter(k => k !== key)
      if (prev.length >= 2) return prev
      return [...prev, key]
    })
  }

  const [showUsageDetails, setShowUsageDetails] = useState(false)
  const [categoriesOpen, setCategoriesOpen] = useState(() => {
    if (typeof window !== 'undefined') {
      return !isCompact
    }
    return true
  })
  const [usageCounts, setUsageCounts] = useState<Map<string, number> | null>(null)
  const [usageError, setUsageError] = useState<string | null>(null)
  const [cleanupSuggestions, setCleanupSuggestions] = useState<CategoryCleanupSuggestion[]>([])
  const [cleanupReviewOpen, setCleanupReviewOpen] = useState(false)
  const [isReviewingCleanup, setIsReviewingCleanup] = useState(false)
  const [applyingCleanupId, setApplyingCleanupId] = useState<string | null>(null)
  const [cleanupReviewError, setCleanupReviewError] = useState<string | null>(null)
  const [consolidateTargets, setConsolidateTargets] = useState<Record<string, string>>({})
  const catchUpTick = useFinancialCatchUpTick()
  const usageCycleDayRef = useRef<number | null>(null)

  useEffect(() => {
    if (!loadCategoryUsage) return
    let cancelled = false
    // A catch-up reload keeps the counts on screen until the new ones arrive.
    if (usageCycleDayRef.current !== activeSettings.cycleDay) setUsageCounts(null)
    usageCycleDayRef.current = activeSettings.cycleDay
    setUsageError(null)
    const { year: activeYear, monthIndex: activeMonthIdx } = getCurrentCycleYearAndMonth(activeSettings.cycleDay)

    const startDate = getStartOfNCyclesAgo(activeYear, activeMonthIdx, activeSettings.cycleDay, USAGE_LOOKBACK_CYCLES)
    const endDate = getCycleRangeDates(activeYear, activeMonthIdx, activeSettings.cycleDay).end

    api.fetchCategoryUsage(formatDateForApi(startDate), formatDateForApi(endDate))
      .then(result => {
        if (!cancelled) setUsageCounts(new Map(result.map(item => [item.categoryKey, item.count])))
      })
      .catch(() => {
        if (!cancelled) setUsageError('Could not load category usage.')
      })
    return () => { cancelled = true }
    // Transactions added or recategorised on another device change these counts.
  }, [activeSettings.cycleDay, catchUpTick, loadCategoryUsage])

  // One effect a setting: a change that arrives from another device fills in its own field, and
  // what is being edited in the others stays.
  useEffect(() => {
    setTargetInput(activeSettings.targetStabilityFund.toString())
  }, [activeSettings.targetStabilityFund])
  useEffect(() => {
    setEssentialsAllocInput(shareInput(activeSettings.essentialsAlloc))
    setGrowthAllocInput(shareInput(activeSettings.growthAlloc))
    setStabilityAllocInput(shareInput(activeSettings.stabilityAlloc))
    setRewardsAllocInput(shareInput(activeSettings.rewardsAlloc))
  }, [activeSettings.essentialsAlloc, activeSettings.growthAlloc, activeSettings.stabilityAlloc, activeSettings.rewardsAlloc])
  useEffect(() => {
    setCycleDayInput(activeSettings.cycleDay.toString())
  }, [activeSettings.cycleDay])
  useEffect(() => {
    setStabilityOverflowRedirectInput(activeSettings.stabilityOverflowRedirect || 'Split: Growth 50%, Rewards 50%')
  }, [activeSettings.stabilityOverflowRedirect])
  useEffect(() => {
    setCurrencyInput(activeSettings.currency || 'USD')
  }, [activeSettings.currency])

  const allocSum = useMemo(() => {
    const e = parseFloat(essentialsAllocInput) || 0
    const g = parseFloat(growthAllocInput) || 0
    const s = parseFloat(stabilityAllocInput) || 0
    const r = parseFloat(rewardsAllocInput) || 0
    // Two places, not whole points: the server accepts a total within 0.01 points of 100, and a
    // whole-point round let 99.67% through here only for the save to be rejected.
    return Math.round((e + g + s + r) * 100) / 100
  }, [essentialsAllocInput, growthAllocInput, stabilityAllocInput, rewardsAllocInput])

  const handleAllocationChange = (changedKey: AllocationKey, newValue: number) => {
    if (hideSensitive) return
    const current = {
      essentials: parseFloat(essentialsAllocInput) || 0,
      growth: parseFloat(growthAllocInput) || 0,
      stability: parseFloat(stabilityAllocInput) || 0,
      rewards: parseFloat(rewardsAllocInput) || 0
    }

    const newAlloc = rebalanceAllocations(current, changedKey, newValue, lockedAllocations)
    if (!newAlloc) return

    setEssentialsAllocInput(newAlloc.essentials.toString())
    setGrowthAllocInput(newAlloc.growth.toString())
    setStabilityAllocInput(newAlloc.stability.toString())
    setRewardsAllocInput(newAlloc.rewards.toString())
  }

  const handleSaveSettings = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (hideSensitive) return
    const newErrors: Record<string, string> = {}

    const target = parseFloat(targetInput)
    if (!targetInput.trim()) {
      newErrors.target = 'Target Stability Fund Limit is required.'
    } else if (isNaN(target) || target < 0) {
      newErrors.target = 'Please enter a valid target limit.'
    } else if (target > MAX_MONEY_AMOUNT) {
      newErrors.target = `Target stability fund cannot exceed ${MAX_MONEY_AMOUNT_LABEL}.`
    }

    if (!essentialsAllocInput.trim()) newErrors.essentials = 'Essentials allocation is required.'
    if (!growthAllocInput.trim()) newErrors.growth = 'Growth allocation is required.'
    if (!stabilityAllocInput.trim()) newErrors.stability = 'Stability allocation is required.'
    if (!rewardsAllocInput.trim()) newErrors.rewards = 'Rewards allocation is required.'

    if (allocSum !== 100) {
      newErrors.allocationSum = `Allocations must total exactly 100% (currently ${allocSum}%).`
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors)
      focusFirstInvalidField(e.currentTarget)
      return
    }
    setErrors({})

    const parsedCycle = Number.parseInt(cycleDayInput, 10)
    const cycle = Number.isFinite(parsedCycle) ? Math.min(31, Math.max(1, parsedCycle)) : Number.NaN
    if (isNaN(cycle)) return

    onUpdateSettings({
      targetStabilityFund: target,
      essentialsAlloc: typedShare(essentialsAllocInput),
      growthAlloc: typedShare(growthAllocInput),
      stabilityAlloc: typedShare(stabilityAllocInput),
      rewardsAlloc: typedShare(rewardsAllocInput),
      stabilityOverflowRedirect: stabilityOverflowRedirectInput,
      cycleDay: cycle,
      currency: currencyInput
    })
  }

  const handleAddCategory = () => {
    if (hideSensitive) return
    const trimmed = newCatName.trim()
    if (!trimmed) return

    const lower = trimmed.toLowerCase()
    if (isSystemCategoryName(lower)) return
    if (categoriesList.some(c => c.name.trim().toLowerCase() === lower)) return

    onAddCategory({ name: trimmed })
    setNewCatName('')
  }

  const trimmedCatName = newCatName.trim()
  const isCatEmpty = trimmedCatName.length === 0
  const isCatDuplicate = useMemo(() => {
    if (isCatEmpty) return false
    return categoriesList.some(c => c.name.trim().toLowerCase() === trimmedCatName.toLowerCase())
  }, [categoriesList, trimmedCatName, isCatEmpty])

  const isCatReserved = useMemo(() => {
    const lower = trimmedCatName.toLowerCase()
    return isSystemCategoryName(lower)
  }, [trimmedCatName])

  const isCatValid = !isCatEmpty && !isCatDuplicate && !isCatReserved && !hideSensitive

  const [checkingDeleteId, setCheckingDeleteId] = useState<string | null>(null)
  const handleDeleteCategory = async (id: string) => {
    if (hideSensitive || checkingDeleteId) return
    // requestDeleteCategory looks up transaction usage before opening the
    // confirm modal, so surface a spinner on the row while that check runs.
    setCheckingDeleteId(id)
    try {
      await onDeleteCategory(id, { ReplacementSelect: CategoryReplacementSelect })
    } finally {
      setCheckingDeleteId(null)
    }
  }

  const handleAiCleanupReview = async () => {
    if (hideSensitive || isReviewingCleanup) return
    setCategoriesOpen(true)
    setCleanupReviewOpen(true)
    setCleanupReviewError(null)
    setIsReviewingCleanup(true)
    try {
      const result = await api.reviewCategoryCleanup()
      setCleanupSuggestions(result.suggestions)
      if (visibleReviewSuggestions(result.suggestions).length === 0) {
        onToast('AI did not find category cleanup changes worth proposing.', 'AI Review Complete', 'info')
      }
    } catch (err: unknown) {
      setCleanupReviewError(getErrorMessage(err, 'Could not review categories.'))
      onToast(getErrorMessage(err, 'Could not review categories.'), 'AI Review Failed', 'error')
    } finally {
      setIsReviewingCleanup(false)
    }
  }

  const handleApplyCleanupSuggestion = async (suggestion: CategoryCleanupSuggestion) => {
    if (hideSensitive || applyingCleanupId) return
    if (suggestion.type === 'consolidate' && !consolidateTargets[suggestion.id]) return
    setApplyingCleanupId(suggestion.id)
    try {
      await onApplyCategoryCleanupSuggestion?.(suggestion, consolidateTargets[suggestion.id])
      setCleanupSuggestions(prev => prev.filter(item => item.id !== suggestion.id))
      setConsolidateTargets(prev => {
        const next = { ...prev }
        delete next[suggestion.id]
        return next
      })
    } finally {
      setApplyingCleanupId(null)
    }
  }

  const handleDismissCleanupSuggestion = (suggestion: CategoryCleanupSuggestion) => {
    dismissReviewSuggestion(suggestion)
    setCleanupSuggestions(prev => [...prev])
  }
  const visibleCleanupSuggestions = visibleReviewSuggestions(cleanupSuggestions)

  // Only show categories that the user can change and manage; the app-owned names
  // (Transfer, Adjustment) are hidden from the categories list.
  const editableCategories = useMemo(
    () => categoriesList.filter(category => !isSystemCategoryName(category.name)),
    [categoriesList],
  )
  const visibleCategories = editableCategories

  const categoryUsage = useMemo(() => {
    if (!usageCounts) return null

    const countByName = new Map<string, number>()
    for (const cat of visibleCategories) {
      countByName.set(cat.name.trim().toLowerCase(), 0)
    }

    for (const [key, count] of usageCounts) {
      if (countByName.has(key)) countByName.set(key, count)
    }

    return visibleCategories
      .map(cat => ({ category: cat, count: countByName.get(cat.name.trim().toLowerCase())! }))
      .sort((a, b) => a.count - b.count)
  }, [usageCounts, visibleCategories])

  const unusedCategoryCount = categoryUsage ? categoryUsage.filter(c => c.count === 0).length : 0
  const rarelyUsedCategoryCount = categoryUsage
    ? categoryUsage.filter(c => c.count > 0 && c.count <= RARELY_USED_MAX_COUNT).length
    : 0
  const isLoadingUsage = usageCounts === null && usageError === null

  return {
    visibleCleanupSuggestions,
    handleDismissCleanupSuggestion,
    activeSettings,
    targetInput,
    setTargetInput,
    errors,
    setErrors,
    essentialsAllocInput,
    growthAllocInput,
    stabilityAllocInput,
    rewardsAllocInput,
    stabilityOverflowRedirectInput,
    setStabilityOverflowRedirectInput,
    cycleDayInput,
    setCycleDayInput,
    currencyInput,
    setCurrencyInput,
    newCatName,
    setNewCatName,
    lockedAllocations,
    globalAllocLock,
    setGlobalAllocLock,
    toggleLock,
    showUsageDetails,
    setShowUsageDetails,
    categoriesOpen,
    setCategoriesOpen,
    isLoadingUsage,
    usageError,
    cleanupSuggestions,
    setCleanupSuggestions,
    cleanupReviewOpen,
    setCleanupReviewOpen,
    isReviewingCleanup,
    applyingCleanupId,
    cleanupReviewError,
    consolidateTargets,
    setConsolidateTargets,
    allocSum,
    handleAllocationChange,
    handleSaveSettings,
    handleAddCategory,
    isCatValid,
    isCatDuplicate,
    isCatReserved,
    handleDeleteCategory,
    checkingDeleteId,
    handleAiCleanupReview,
    handleApplyCleanupSuggestion,
    visibleCategories,
    editableCategories,
    categoryUsage,
    unusedCategoryCount,
    rarelyUsedCategoryCount,
    RARELY_USED_MAX_COUNT,
    USAGE_LOOKBACK_CYCLES,
    isCatSyncing,
    isCatDeleting,
    setEssentialsAllocInput,
    setGrowthAllocInput,
    setStabilityAllocInput,
    setRewardsAllocInput,
  }
}
