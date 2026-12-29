import { apiFetch, throwApiError } from './client'
import { getStatus } from '../errors'
import { isNetworkFailure, isServiceWakeFailure } from '../outboxDrainHelpers'
import {
  deletePendingScanUpload,
  getCurrentScanUploadOwner,
  listPendingScanUploads,
  normalizeScanUploadOwner,
  savePendingScanUpload,
  type PendingScanUpload,
  type ScanUploadKind,
} from '../scanUploadStore'

export type { ScanUploadKind } from '../scanUploadStore'

/** Mirrors `GcsReceiptImageStore.MaxImageBytes`; the endpoints also cap the request at 11 MiB. */
const MAX_SCAN_IMAGE_BYTES = 10 * 1024 * 1024

const SCAN_ENDPOINTS: Record<ScanUploadKind, string> = {
  receipt: '/ocr/scan-receipt/jobs',
  'receipt-split': '/ocr/scan-receipt-split/jobs',
  investment: '/ocr/scan-investment/jobs',
}

const START_FAILURE_MESSAGES: Record<ScanUploadKind, string> = {
  receipt: 'Could not start receipt scan. Please try again.',
  'receipt-split': 'Could not start receipt split scan. Please try again.',
  investment: 'Could not start investment scan. Please try again.',
}

const TOO_LARGE_MESSAGES: Record<ScanUploadKind, string> = {
  receipt: 'Receipt image is too large. Please use an image under 10 MB.',
  'receipt-split': 'Receipt image is too large. Please use an image under 10 MB.',
  investment: 'Statement image is too large. Please use an image under 10 MB.',
}

const HEIC_MESSAGES: Record<ScanUploadKind, string> = {
  receipt: 'This photo is saved as HEIC, which this browser can\'t convert for the scanner. Take the photo with Take Photo, or save it as a JPEG and upload that.',
  'receipt-split': 'This photo is saved as HEIC, which this browser can\'t convert for the scanner. Take the photo with Take Photo, or save it as a JPEG and upload that.',
  investment: 'This image is saved as HEIC, which this browser can\'t convert for the scanner. Save it as a JPEG or PNG and upload that.',
}

const QUEUED_MESSAGES: Record<ScanUploadKind, string> = {
  receipt: 'No connection. This receipt is saved and will scan itself once you are back online.',
  'receipt-split': 'No connection. This receipt is saved and will scan itself once you are back online.',
  investment: 'No connection. This statement is saved and will scan itself once you are back online.',
}

/**
 * A camera photo routinely lands well past the 10 MB the scan endpoints accept, and the whole
 * file has to cross a phone connection before the job can even start. Downscale it the way the
 * document vault does, but with a longer edge and less loss, because small print on a receipt is
 * the thing being read. Non-images, already-small files and any decode failure come back
 * untouched, so this can only ever shrink a real photo.
 *
 * What survives compression still has to fit. Rejecting it here keeps the reason truthful: past
 * the request cap the server answers 413 with a non-JSON body, and the generic start-scan
 * fallback would tell the user to try a clearer photo when the problem is the file size.
 */
async function prepareScanImage(kind: ScanUploadKind, imageFile: File): Promise<File> {
  const { compressImageFile, isHeicFile, prepareUploadFile } = await import('../imageCompression')
  // The scanner reads JPEG, PNG and WebP. An iPhone photo in HEIC is turned into a JPEG first, where
  // this browser can open it (Safari can). One it cannot open is refused here, before the upload,
  // rather than sent to fail on the server.
  const readable = await prepareUploadFile(imageFile)
  if (isHeicFile(readable)) throw new Error(HEIC_MESSAGES[kind])
  const compressed = await compressImageFile(readable, { maxEdge: 2400, quality: 0.85 })
  if (compressed.size > MAX_SCAN_IMAGE_BYTES) throw new Error(TOO_LARGE_MESSAGES[kind])
  return compressed
}

async function postScanImage(
  kind: ScanUploadKind,
  image: File,
): Promise<{ scanId: string; status: string }> {
  const formData = new FormData()
  // Appended without an explicit filename on purpose: passing one makes FormData wrap the value
  // in a fresh File. A retried upload rebuilds its File from the stored bytes and name instead,
  // so the part still looks like the file the user picked.
  formData.append('image', image)
  const response = await apiFetch(SCAN_ENDPOINTS[kind], { method: 'POST', body: formData })
  if (!response.ok) await throwApiError(response, START_FAILURE_MESSAGES[kind])
  return response.json()
}

/**
 * Whether the upload is worth keeping for a later attempt.
 *
 * A phone that sleeps, loses signal, or is swiped away mid-upload aborts the request with no
 * response at all, and Cloud Run answers a cold start with a 5xx. None of those say anything about
 * the image. A refusal that does — too large, wrong type, malformed, rate-limited — is the user's
 * to act on now, so the bytes are dropped rather than re-sent on every wake.
 *
 * A locked or expired session counts as retryable: the same image is still wanted the moment the
 * user unlocks. Unresolved images remain until accepted or explicitly cleared by the user.
 */
function isWorthRetrying(error: unknown, online: boolean): boolean {
  const status = getStatus(error)
  if (status === undefined) return isNetworkFailure(error, online)
  if (status === 0) return true
  if (status === 401 || status === 423) return true
  if (status === 408 || status === 425 || status === 429) return true
  return isServiceWakeFailure(status) || status >= 500
}

const inFlightUploadIds = new Set<string>()

function newUploadId(): string {
  return `scan-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
}

/**
 * Start a scan, keeping the picked image until the server has accepted it.
 *
 * The upload is the fragile half of scanning: once a job id exists the result survives anything,
 * because the work is server-side and the id is persisted — but the seconds spent pushing a
 * multi-megabyte photo up a phone connection are exactly when a PWA gets suspended, backgrounded
 * or killed, and the bytes only ever lived in a closure. Writing them down first turns that from
 * silent loss into a retry.
 *
 * The in-memory image is what gets posted, never a copy read back out of storage, so the happy
 * path costs one extra write and no extra decode.
 */
export async function startScanUpload(
  kind: ScanUploadKind,
  imageFile: File,
  ownerId: string | null = getCurrentScanUploadOwner(),
): Promise<{ scanId: string; status: string }> {
  const owner = normalizeScanUploadOwner(ownerId)
  if (!owner) throw new Error('Sign in again before scanning so the saved image stays with your account.')
  const image = await prepareScanImage(kind, imageFile)
  const record: PendingScanUpload = {
    uploadId: newUploadId(),
    ownerId: owner,
    kind,
    blob: image,
    fileName: image.name || imageFile.name || 'receipt',
    fileType: image.type || imageFile.type,
    createdAt: Date.now(),
  }
  const persisted = await savePendingScanUpload(record)

  // A sign-out or account switch can happen while image compression is running. Keep the bytes
  // under the account that picked them, but never send them with the replacement account's token.
  if (getCurrentScanUploadOwner() !== owner) {
    throw new Error('Your account changed before the scan started. Sign in as the account that selected this image to continue.')
  }

  inFlightUploadIds.add(record.uploadId)
  try {
    const started = await postScanImage(kind, image)
    await deletePendingScanUpload(record.uploadId)
    return started
  } catch (error: unknown) {
    const online = typeof navigator === 'undefined' || navigator.onLine
    if (!persisted || !isWorthRetrying(error, online)) {
      await deletePendingScanUpload(record.uploadId)
      throw error
    }
    // Held for the next wake-up. Said plainly, because the raw failure here is a browser's
    // "Failed to fetch" and the picker's fallback blames the photo.
    throw new Error(QUEUED_MESSAGES[kind], { cause: error })
  } finally {
    inFlightUploadIds.delete(record.uploadId)
  }
}

interface DrainedScanUpload {
  kind: ScanUploadKind
  scanId: string
}

export interface ScanUploadDrainResult {
  started: DrainedScanUpload[]
  /** Uploads the server refused outright, so the user knows those images are not coming back. */
  discarded: ScanUploadKind[]
  remaining: number
}

/**
 * Push everything the queue still owes, oldest first.
 *
 * Stops at the first upload that fails for a reason worth retrying: one dead connection means the
 * next attempt will fail the same way, and draining the rest would burn the user's data allowance
 * re-sending photos that cannot land yet.
 */
export async function drainPendingScanUploads(ownerId: string): Promise<ScanUploadDrainResult> {
  const owner = normalizeScanUploadOwner(ownerId)
  if (!owner) return { started: [], discarded: [], remaining: 0 }
  const pending = await listPendingScanUploads(owner)
  const started: DrainedScanUpload[] = []
  const discarded: ScanUploadKind[] = []

  for (const record of pending) {
    if (getCurrentScanUploadOwner() !== owner) break
    if (inFlightUploadIds.has(record.uploadId)) continue
    const image = new File([record.blob], record.fileName, { type: record.fileType || record.blob.type })
    inFlightUploadIds.add(record.uploadId)
    try {
      const result = await postScanImage(record.kind, image)
      await deletePendingScanUpload(record.uploadId)
      started.push({ kind: record.kind, scanId: result.scanId })
    } catch (error: unknown) {
      const online = typeof navigator === 'undefined' || navigator.onLine
      // Left exactly as it is: the record is already stored, and the next wake-up tries again.
      if (isWorthRetrying(error, online)) break
      await deletePendingScanUpload(record.uploadId)
      discarded.push(record.kind)
    } finally {
      inFlightUploadIds.delete(record.uploadId)
    }
  }

  return { started, discarded, remaining: pending.length - started.length - discarded.length }
}
