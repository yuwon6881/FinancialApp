import { useState, useRef, useEffect, useCallback } from 'react'
import { startReceiptScan } from '../../../lib/api'
import type { ReceiptScanResult } from '../../../lib/api'
import { getErrorMessage } from '../../../lib/errors'

export interface UseReceiptScanDraftOptions {
  autoOpenAddForm?: boolean
  /** True when autoOpenAddForm targets a notification prefill or explicit Quick Add type instead of a receipt scan. */
  hasExplicitOpenTarget?: boolean
  /** True while a detected-purchase review or edit sheet owns the form so background scans wait to apply. */
  isBlockedByActiveForm?: boolean
  /**
   * The opening of the form a scan would be started from. A scan started from an open edit or draft
   * belongs to that entry, so it is applied there instead of waiting for the sheet to close.
   */
  formSession?: number
  /** Whether a blank create form may be opened at all; see the draft effect below. */
  canOpenForm?: boolean
  receiptScanDraft?: { jobId: string; result: ReceiptScanResult } | null
  activeScanJobIds?: string[]
  failedScanJob?: { jobId: string; errorMessage: string } | null
  onReceiptScanStarted?: (scanId: string) => void
  onReceiptScanCleared?: (scanId: string) => void | Promise<void>
  applyReceiptScanResult: (result: ReceiptScanResult) => void
  openTransactionForm: () => void
  onStartEditPending?: (id: string | null) => void
}

export function useReceiptScanDraft(options: UseReceiptScanDraftOptions) {
  const {
    autoOpenAddForm,
    hasExplicitOpenTarget = false,
    isBlockedByActiveForm: isAnotherEntryOpen = false,
    formSession = 0,
    canOpenForm = true,
    receiptScanDraft,
    activeScanJobIds = [],
    failedScanJob,
    onReceiptScanStarted,
    onReceiptScanCleared,
    applyReceiptScanResult,
    openTransactionForm,
    onStartEditPending,
  } = options

  const [isScanning, setIsScanning] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)
  const [showScanBanner, setShowScanBanner] = useState(false)
  const [activeReceiptScanJobId, setActiveReceiptScanJobIdState] = useState<string | null>(null)
  const [showScanPicker, setShowScanPicker] = useState(false)

  const scanFileInputRef = useRef<HTMLInputElement>(null)
  const scanGalleryInputRef = useRef<HTMLInputElement>(null)
  const appliedReceiptScanJobRef = useRef<string | null>(null)
  const locallyStartedReceiptScanJobsRef = useRef<Set<string>>(new Set<string>())
  const scanFormSessionsRef = useRef<Map<string, number>>(new Map<string, number>())
  const activeReceiptScanJobIdRef = useRef<string | null>(null)

  const setActiveReceiptScanJobId = useCallback((scanId: string | null) => {
    activeReceiptScanJobIdRef.current = scanId
    setActiveReceiptScanJobIdState(scanId)
  }, [])

  const isBlockedFor = useCallback((scanId: string) =>
    isAnotherEntryOpen && scanFormSessionsRef.current.get(scanId) !== formSession,
  [formSession, isAnotherEntryOpen])

  const clearScan = useCallback(() => {
    setScanError(null)
    setShowScanBanner(false)
    setIsScanning(false)
    const scanJobToClear = activeReceiptScanJobIdRef.current
    const isUnappliedBlockedScan = scanJobToClear !== null
      && appliedReceiptScanJobRef.current !== scanJobToClear
      && (isBlockedFor(scanJobToClear) || Boolean(autoOpenAddForm && hasExplicitOpenTarget))
    if (isUnappliedBlockedScan) return
    // Clear the ref synchronously so repeated close/submit events cannot issue
    // duplicate delete requests before React commits the state update.
    setActiveReceiptScanJobId(null)
    if (scanJobToClear) {
      locallyStartedReceiptScanJobsRef.current.delete(scanJobToClear)
      scanFormSessionsRef.current.delete(scanJobToClear)
      void onReceiptScanCleared?.(scanJobToClear)
    }
  }, [autoOpenAddForm, hasExplicitOpenTarget, isBlockedFor, onReceiptScanCleared, setActiveReceiptScanJobId])

  const handleScanReceipt = useCallback(async (file: File) => {
    setIsScanning(true)
    setScanError(null)
    setShowScanBanner(false)
    appliedReceiptScanJobRef.current = null
    try {
      const started = await startReceiptScan(file)
      locallyStartedReceiptScanJobsRef.current.add(started.scanId)
      scanFormSessionsRef.current.set(started.scanId, formSession)
      onReceiptScanStarted?.(started.scanId)
      setActiveReceiptScanJobId(started.scanId)
      setShowScanBanner(false)
    } catch (err: unknown) {
      setScanError(getErrorMessage(err, 'Could not read the receipt. Please try a clearer photo.'))
      setIsScanning(false)
    } finally {
      if (scanFileInputRef.current) scanFileInputRef.current.value = ''
      if (scanGalleryInputRef.current) scanGalleryInputRef.current.value = ''
    }
  }, [formSession, onReceiptScanStarted, setActiveReceiptScanJobId])

  useEffect(() => {
    if (!receiptScanDraft) return
    if (appliedReceiptScanJobRef.current === receiptScanDraft.jobId) return

    const isLocallyStarted = locallyStartedReceiptScanJobsRef.current.has(receiptScanDraft.jobId)
    const canAutoOpenFromRequest = Boolean(autoOpenAddForm && !hasExplicitOpenTarget)

    // Explicit quick-add types and notification prefills own the form when autoOpenAddForm fires,
    // even if a locally started scan finished in the background; otherwise this effect would claim
    // the scan and the next close would delete it unreviewed. Active capture/edit reviews also wait.
    if ((autoOpenAddForm && hasExplicitOpenTarget) || isBlockedFor(receiptScanDraft.jobId)) return

    // A draft only opens the form for the tab that started the scan, or when the app was
    // explicitly asked to open it (the completion toast's review action).
    if (!isLocallyStarted && !canAutoOpenFromRequest) return
    // Privacy mode closes any create-mode form on the next commit, and closing one clears its
    // scan job. Applying here would flash the scanned amount past the mask and then delete the
    // scan, so the draft waits — deliberately without recording itself as applied.
    if (!canOpenForm) return

    appliedReceiptScanJobRef.current = receiptScanDraft.jobId
    // Keep the completed job id until the user submits or cancels so that
    // consuming the draft also clears backend and persisted tracking state.
    setActiveReceiptScanJobId(receiptScanDraft.jobId)
    setIsScanning(false)
    // Applied inside the entry it was scanned from, that entry is still being edited.
    if (!isAnotherEntryOpen) onStartEditPending?.(null)
    openTransactionForm()
    applyReceiptScanResult(receiptScanDraft.result)
    setShowScanBanner(true)
  }, [receiptScanDraft, autoOpenAddForm, hasExplicitOpenTarget, isAnotherEntryOpen, isBlockedFor, canOpenForm, openTransactionForm, applyReceiptScanResult, onStartEditPending, setActiveReceiptScanJobId])

  useEffect(() => {
    if (failedScanJob && (
      failedScanJob.jobId === activeReceiptScanJobId
      || locallyStartedReceiptScanJobsRef.current.has(failedScanJob.jobId)
    )) {
      setScanError(failedScanJob.errorMessage)
      setIsScanning(false)
      locallyStartedReceiptScanJobsRef.current.delete(failedScanJob.jobId)
      setActiveReceiptScanJobId(null)
      return
    }

    if (!activeReceiptScanJobId) return

    if (
      !activeScanJobIds.includes(activeReceiptScanJobId)
      && receiptScanDraft?.jobId !== activeReceiptScanJobId
      // A job started from this form may not have reached the parent's tracked
      // list yet; dropping it here would silently orphan the scan so a later
      // cancel could never issue its clear callback. Locally-started jobs are
      // cleared via the draft, failed-job, or clearScan paths instead.
      && !locallyStartedReceiptScanJobsRef.current.has(activeReceiptScanJobId)
    ) {
      setIsScanning(false)
      setActiveReceiptScanJobId(null)
    }
  }, [activeReceiptScanJobId, activeScanJobIds, failedScanJob, receiptScanDraft, setActiveReceiptScanJobId])

  return {
    isScanning,
    setIsScanning,
    scanError,
    setScanError,
    showScanBanner,
    setShowScanBanner,
    activeReceiptScanJobId,
    setActiveReceiptScanJobId,
    showScanPicker,
    setShowScanPicker,
    scanFileInputRef,
    scanGalleryInputRef,
    handleScanReceipt,
    clearScan,
    appliedReceiptScanJobRef,
  }
}
