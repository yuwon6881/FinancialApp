import { useEffect, useRef, useState } from 'react'
import * as api from '../../../lib/api'
import type { InvestmentActivityScanResult } from '../../../lib/api'
import { getErrorMessage } from '../../../lib/errors'

export interface InvestmentScanProps {
  scanDraft?: { jobId: string; result: InvestmentActivityScanResult } | null
  failedScanJob?: { jobId: string; errorMessage: string } | null
  activeScanJobIds?: string[]
  onScanStarted?: (scanId: string) => void
  onScanCleared?: (scanId: string) => void | Promise<void>
}

/**
 * The scan half of an investment form: starting one, following it, and handing its result over once.
 * Both investment forms use it, so a scan behaves the same whichever one is open.
 */
export function useInvestmentScan({
  scanDraft, failedScanJob, activeScanJobIds = [], onScanStarted, onScanCleared, accepts, mismatchMessage, failureMessage, onResult,
}: InvestmentScanProps & {
  accepts: (type: InvestmentActivityScanResult['type']) => boolean
  mismatchMessage: string
  failureMessage: string
  /** Called for a scan that finishes while the form is open. One that was ready before is read at mount. */
  onResult: (result: InvestmentActivityScanResult) => void
}) {
  const ready = scanDraft && accepts(scanDraft.result.type) ? scanDraft : null
  const [result, setResult] = useState<InvestmentActivityScanResult | null>(ready?.result ?? null)
  const [isScanning, setIsScanning] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)
  const [showScanPicker, setShowScanPicker] = useState(false)
  const [activeScanJobId, setActiveScanJobId] = useState<string | null>(scanDraft?.jobId ?? null)
  const scanFileInputRef = useRef<HTMLInputElement>(null)
  const scanGalleryInputRef = useRef<HTMLInputElement>(null)
  const appliedJobRef = useRef<string | null>(ready?.jobId ?? null)
  const trackedJobsRef = useRef<Set<string>>(new Set())

  const clearScan = () => {
    const jobId = activeScanJobId
    setActiveScanJobId(null)
    setIsScanning(false)
    setScanError(null)
    setResult(null)
    if (jobId) {
      trackedJobsRef.current.delete(jobId)
      void onScanCleared?.(jobId)
    }
  }
  const handleScan = async (file: File) => {
    const previousJobId = activeScanJobId
    setIsScanning(true)
    setScanError(null)
    setResult(null)
    try {
      const started = await api.startInvestmentScan(file)
      if (previousJobId && previousJobId !== started.scanId) {
        trackedJobsRef.current.delete(previousJobId)
        void onScanCleared?.(previousJobId)
      }
      setActiveScanJobId(started.scanId)
      onScanStarted?.(started.scanId)
    } catch (error) {
      setScanError(getErrorMessage(error, failureMessage))
      setIsScanning(false)
    } finally {
      if (scanFileInputRef.current) scanFileInputRef.current.value = ''
      if (scanGalleryInputRef.current) scanGalleryInputRef.current.value = ''
    }
  }

  useEffect(() => {
    if (!scanDraft || appliedJobRef.current === scanDraft.jobId) return
    appliedJobRef.current = scanDraft.jobId
    setActiveScanJobId(scanDraft.jobId)
    setIsScanning(false)
    if (!accepts(scanDraft.result.type)) {
      setScanError(mismatchMessage)
      return
    }
    setResult(scanDraft.result)
    onResult(scanDraft.result)
  }, [scanDraft, accepts, mismatchMessage, onResult])
  useEffect(() => {
    if (!failedScanJob || failedScanJob.jobId !== activeScanJobId) return
    setScanError(failedScanJob.errorMessage)
    setIsScanning(false)
    trackedJobsRef.current.delete(failedScanJob.jobId)
    setActiveScanJobId(null)
  }, [failedScanJob, activeScanJobId])
  useEffect(() => {
    if (!activeScanJobId) return
    if (activeScanJobIds.includes(activeScanJobId)) {
      trackedJobsRef.current.add(activeScanJobId)
      return
    }
    if (scanDraft?.jobId === activeScanJobId || !trackedJobsRef.current.has(activeScanJobId)) return
    trackedJobsRef.current.delete(activeScanJobId)
    setIsScanning(false)
    setActiveScanJobId(null)
  }, [activeScanJobId, activeScanJobIds, scanDraft])

  return {
    /** The scan being reviewed; null before one arrives and once its card is dismissed. */
    result,
    dismissResult: () => setResult(null),
    isScanning,
    scanError,
    setScanError,
    showScanPicker,
    setShowScanPicker,
    scanFileInputRef,
    scanGalleryInputRef,
    handleScan,
    clearScan,
  }
}
