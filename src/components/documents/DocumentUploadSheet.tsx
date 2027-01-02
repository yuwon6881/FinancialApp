import { Input } from '../ui/Input'
import { useEffect, useRef, useState } from 'react'
import { CheckCircle2, FileImage, FileText, UploadCloud, X, XCircle } from 'lucide-react'
import { BottomSheet } from '../ui/BottomSheet'
import { Button } from '../ui/Button'
import { IconButton } from '../ui/IconButton'
import { CustomSelect } from '../ui/CustomSelect'
import { compressImageFile, prepareUploadFile } from '../../lib/imageCompression'
import { getErrorMessage } from '../../lib/errors'
import { buildMutationSuccessToast, buildUndoSuccessToast } from '../../lib/mutationToast'
import * as api from '../../lib/api/documents'
import { useAppUi } from '../../contexts/AppContext'
import { cn, formatCurrencyVal } from '../../lib/utils'
import { formatBytes } from './view/formatters'
import type { TaxReliefCategoryDefinition } from '../../types'
import { FormField } from '../ui/FormField'
import { AlertBanner } from '../ui/AlertBanner'
import { ModalActions } from '../ui/ModalActions'
import { mapServerErrorToField, type ServerFieldRule } from '../../lib/formErrors'
import { focusFirstInvalidField } from '../ui/formValidation'
import { isDragWithin } from '../ui/dragEvents'
import { openNativeFilePicker } from '../../lib/native/systemHandoff'
import { financialDate } from '../../lib/financialDate'

import {
  FALLBACK_DOCUMENT_CONSTRAINTS as FALLBACK_CONSTRAINTS,
  UNSUPPORTED_DOCUMENT_TYPE_MESSAGE,
  buildDocumentAcceptAttribute,
  formatUploadMegabytes as formatMb,
  isSupportedDocumentUpload,
  normalizeDocumentConstraints,
  TAX_YEAR_LOOKBACK,
} from '../../lib/documentUploadTypes'

interface Props {
  currentYear?: number
  isOpen: boolean
  onClose: () => void
  onSuccess: () => void
  initialTaxYear?: number
  defaultTransactionId?: string
  currency: string
  /**
   * Hands a fully saved batch straight to the amount review, so the figures the AI just read are
   * checked while the receipts are still in mind rather than found row by row later.
   */
  onReviewUploaded?: (documentIds: number[], taxYear: number) => void
  /** The batch was taken back, so anything open on those documents has nothing left to show. */
  onUploadUndone?: (documentIds: number[]) => void
}

type UploadValidationErrors = { taxYear?: string; reliefCategory?: string; files?: string }

const UPLOAD_ERROR_RULES: ServerFieldRule<'taxYear' | 'reliefCategory' | 'files'>[] = [
  { field: 'taxYear', match: ['tax year must be between'] },
  { field: 'reliefCategory', match: ['tax relief category is required', 'category is not configured'] },
  { field: 'files', match: ['exceeds the maximum allowed size', 'unsupported file type', 'storage quota exceeded', 'upload a photo or a pdf'] },
]

export function DocumentUploadSheet({ currentYear = Number(financialDate().slice(0, 4)), isOpen, onClose, onSuccess, initialTaxYear, defaultTransactionId, onReviewUploaded, onUploadUndone }: Props) {
  const minimumTaxYear = currentYear - TAX_YEAR_LOOKBACK
  const safeInitialTaxYear = initialTaxYear !== undefined && Number.isInteger(initialTaxYear) && initialTaxYear >= minimumTaxYear && initialTaxYear <= currentYear
    ? initialTaxYear
    : currentYear
  const [files, setFiles] = useState<File[]>([])
  const [taxYear, setTaxYear] = useState(String(safeInitialTaxYear))
  const [reliefCategory, setReliefCategory] = useState('')
  const [reliefCategories, setReliefCategories] = useState<TaxReliefCategoryDefinition[]>([])
  const [categoriesLoading, setCategoriesLoading] = useState(false)
  const [categoryLoadFailed, setCategoryLoadFailed] = useState(false)
  const [categoryRetryAttempt, setCategoryRetryAttempt] = useState(0)
  const [constraints, setConstraints] = useState(FALLBACK_CONSTRAINTS)
  const [isPreparing, setIsPreparing] = useState(false)
  const [isUploading, setIsUploading] = useState(false)
  const [results, setResults] = useState<api.BulkDocumentResult[] | null>(null)
  const [validationErrors, setValidationErrors] = useState<UploadValidationErrors>({})
  const [selectionNotice, setSelectionNotice] = useState<string | null>(null)
  const [isDragging, setIsDragging] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const sheetBodyRef = useRef<HTMLDivElement>(null)
  // Preparing photos takes a moment, and only the latest pick (or none, once reopened) may land.
  const selectionIdRef = useRef(0)
  const { showToast } = useAppUi()

  useEffect(() => {
    selectionIdRef.current++
    setIsPreparing(false)
    if (!isOpen) return
    setFiles([])
    setTaxYear(String(safeInitialTaxYear))
    setReliefCategory('')
    setResults(null)
    setValidationErrors({})
    setSelectionNotice(null)
    let active = true
    api.getDocumentConstraints()
      // Normalized, not taken as-is: a response missing `maxDocumentBytes` made every
      // `file.size > max` comparison false, so the size guard below silently passed everything.
      .then(loaded => { if (active) setConstraints(normalizeDocumentConstraints(loaded)) })
      .catch(() => { if (active) setConstraints(FALLBACK_CONSTRAINTS) })
    return () => { active = false }
  }, [isOpen, safeInitialTaxYear])

  useEffect(() => {
    if (!isOpen) return
    const year = Number(taxYear)
    if (!Number.isFinite(year)) return
    let active = true
    setReliefCategory('')
    setReliefCategories([])
    setCategoriesLoading(true)
    setCategoryLoadFailed(false)
    void api.getTaxReliefCategories(year, true)
      .then(categories => {
        if (!active) return
        setReliefCategories(categories)
        // One category leaves nothing to choose.
        if (categories.length === 1) setReliefCategory(categories[0].id)
      })
      .catch(() => {
        if (active) {
          setReliefCategories([])
          setCategoryLoadFailed(true)
        }
      })
      .finally(() => {
        if (active) setCategoriesLoading(false)
      })
    return () => { active = false }
  }, [isOpen, taxYear, categoryRetryAttempt])

  const chooseFiles = async (selected: File[]) => {
    if (selected.length === 0) return
    const selectionId = ++selectionIdRef.current
    setIsPreparing(false)
    setResults(null)
    setValidationErrors({})
    setSelectionNotice(null)
    const unsupported = selected.find(file => !isSupportedDocumentUpload(file, constraints.acceptedUploadTypes))
    if (unsupported) {
      setValidationErrors({ files: UNSUPPORTED_DOCUMENT_TYPE_MESSAGE })
      focusFirstInvalidField(sheetBodyRef)
      return
    }
    const limited = selected.slice(0, constraints.maxBulkDocuments)
    setIsPreparing(true)
    try {
      const prepared = await Promise.all(limited.map(async picked => {
        const file = await prepareUploadFile(picked)
        return file.size > constraints.maxDocumentBytes
          ? compressImageFile(file, { maxEdge: 2000, quality: 0.8 })
          : file
      }))
      if (selectionId !== selectionIdRef.current) return
      setFiles(prepared)
      if (selected.length > constraints.maxBulkDocuments) {
        setSelectionNotice(`You selected ${selected.length} files, so only the first ${constraints.maxBulkDocuments} were kept.`)
      }
    } finally {
      if (selectionId === selectionIdRef.current) setIsPreparing(false)
    }
  }

  const upload = async () => {
    if (isPreparing || isUploading) return
    const selectedTaxYear = Number(taxYear)
    const errors: UploadValidationErrors = {}
    if (files.length === 0) errors.files = 'Choose at least one document.'
    else if (files.some(file => file.size > constraints.maxDocumentBytes))
      errors.files = 'Remove the files that exceed the upload size limit.'
    if (!Number.isInteger(selectedTaxYear) || selectedTaxYear < minimumTaxYear || selectedTaxYear > currentYear) {
      errors.taxYear = `Choose a tax year from ${minimumTaxYear} to ${currentYear}.`
    }
    if (!reliefCategory) {
      errors.reliefCategory = 'Choose a tax relief category before uploading.'
    } else if (!reliefCategories.some(category => category.id === reliefCategory)) {
      errors.reliefCategory = 'Choose a valid category for the selected tax year.'
    }
    if (Object.keys(errors).length > 0) {
      setValidationErrors(errors)
      focusFirstInvalidField(sheetBodyRef)
      return
    }
    setValidationErrors({})
    setIsUploading(true)
    try {
      const uploadResults = defaultTransactionId && files.length === 1
        ? [await api.uploadDocument(files[0], selectedTaxYear, defaultTransactionId, undefined, reliefCategory || undefined)
            .then(value => ({ fileName: files[0].name, uploaded: true, id: value.id }))]
        : await api.uploadDocuments(files, selectedTaxYear, reliefCategory || undefined)
      setResults(uploadResults)
      const successCount = uploadResults.filter(result => result.uploaded).length
      if (successCount > 0) onSuccess()
      if (uploadResults.every(result => result.uploaded)) {
        const uploadedIds = uploadResults.flatMap(result => result.uploaded && typeof result.id === 'number' ? [result.id] : [])
        const handOff = Boolean(onReviewUploaded) && uploadedIds.length === successCount
        const copy = buildMutationSuccessToast({
          entity: 'Documents',
          action: 'Added',
          message: handOff
            ? `${successCount} document${successCount === 1 ? '' : 's'} were added.`
            : `${successCount} document${successCount === 1 ? '' : 's'} were added. Review the extracted amount${successCount === 1 ? '' : 's'} in the Vault.`,
        })
        if (handOff) {
          onClose()
          onReviewUploaded?.(uploadedIds, selectedTaxYear)
        }
        showToast(copy.message, copy.title, copy.tone, uploadedIds.length === successCount ? {
          label: 'Undo',
          onAction: () => {
            void (async () => {
              if (typeof navigator !== 'undefined' && !navigator.onLine) {
                showToast('Undoing an upload needs a live connection because the stored files must be removed from the Vault.', 'Available online only', 'warning')
                return
              }
              try {
                // One bulk call, not a delete per file: this undoes a batch upload, so the
                // fan-out was a burst of requests the vault already has a single endpoint for.
                // It also reports per-file outcomes, so a partial removal is stated rather than
                // hidden behind whichever promise happened to reject first.
                const results = await api.bulkDeleteDocuments(uploadedIds)
                const removed = results.filter(result => result.deleted)
                onUploadUndone?.(removed.map(result => result.id))
                onSuccess()
                if (removed.length === uploadedIds.length) {
                  const undoCopy = buildUndoSuccessToast(`${uploadedIds.length} document${uploadedIds.length === 1 ? '' : 's'}`, 'Vault upload')
                  showToast(undoCopy.message, undoCopy.title, undoCopy.tone)
                } else {
                  const failed = results.find(result => !result.deleted)
                  showToast(
                    `${removed.length} of ${uploadedIds.length} documents were removed; the rest are still in the Vault.${failed?.message ? ` ${failed.message}` : ''}`,
                    'Undo Incomplete',
                    'error',
                  )
                }
              } catch (error) {
                showToast(getErrorMessage(error, 'The uploaded documents could not be removed.'), 'Undo Failed', 'error')
              }
            })()
          },
        } : undefined)
      }
    } catch (error) {
      // A rejected tax year or category is answerable inside the sheet; storage
      // and transport failures are not, so those still surface as a toast.
      const mapped = mapServerErrorToField(error, UPLOAD_ERROR_RULES)
      if (mapped) {
        setValidationErrors({ [mapped.field]: mapped.message })
        focusFirstInvalidField(sheetBodyRef)
        return
      }
      showToast(getErrorMessage(error, 'The documents could not be uploaded.'), 'Upload Failed', 'error')
    } finally {
      setIsUploading(false)
    }
  }

  const failedCount = results?.filter(result => !result.uploaded).length ?? 0
  const taxYearOptions = Array.from({ length: TAX_YEAR_LOOKBACK + 1 }, (_, index) => currentYear - index)
    .map(year => ({ value: String(year), label: String(year) }))
  // Only what an Upload press found wrong. Flagging the category the moment a file was chosen put an
  // error under a field the user had simply not reached yet.
  const reliefCategoryError = validationErrors.reliefCategory
  const savedIds = results?.flatMap(result => result.uploaded && typeof result.id === 'number' ? [result.id] : []) ?? []

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} maxWidthClassName="max-w-2xl"
      title={<span className="flex items-center gap-2"><UploadCloud className="size-4" />Upload tax documents</span>}
      footer={<ModalActions>
        <Button variant="secondary" type="button" onClick={onClose}>{results ? 'Done' : 'Cancel'}</Button>
        {results && savedIds.length > 0 && onReviewUploaded && (
          <Button type="button" onClick={() => { onClose(); onReviewUploaded(savedIds, Number(taxYear)) }}>
            Check {savedIds.length} amount{savedIds.length === 1 ? '' : 's'}
          </Button>
        )}
        {/* Deliberately not disabled on missing files/category: an inert button
            explains nothing, while submitting surfaces the reason on the field. */}
        {!results && <Button type="button" onClick={upload} disabled={isPreparing || isUploading}>
          {isPreparing ? 'Preparing…' : isUploading ? 'Uploading and reading amounts…' : `Upload ${files.length || ''}`}
        </Button>}
      </ModalActions>}>
      <div className="space-y-4" ref={sheetBodyRef}>
        {results ? (
          <div className="space-y-3" role="status">
            <div className={`rounded-control p-3 ${failedCount ? 'bg-amber-500/10' : 'bg-emerald-500/10'}`}>
              <p className="text-body font-semibold text-foreground">{results.filter(result => result.uploaded).length} saved · {failedCount} failed</p>
            </div>
            {results.map((result, index) => <div key={`${index}:${result.fileName}`} className="flex items-start gap-2 rounded-control inset-group p-3">
              {result.uploaded ? <CheckCircle2 className="mt-0.5 size-4 text-emerald-500" /> : <XCircle className="mt-0.5 size-4 text-destructive" />}
              <div className="min-w-0"><p className="truncate text-body font-semibold">{result.fileName}</p>
                <p className="text-caption text-muted-foreground">{result.uploaded ? 'Saved. Amount extraction is ready for review.' : result.message || 'Upload failed.'}</p></div>
            </div>)}
          </div>
        ) : <>
          <FormField label="Documents" required error={validationErrors.files}>
            {/* Tap to pick, or drop files onto it on a desktop. */}
            <div
              onDragOver={event => { event.preventDefault(); setIsDragging(true) }}
              onDragLeave={event => { if (!isDragWithin(event)) setIsDragging(false) }}
              onDrop={event => {
                event.preventDefault()
                setIsDragging(false)
                void chooseFiles(Array.from(event.dataTransfer.files ?? []).slice(0, defaultTransactionId ? 1 : undefined))
              }}
            >
              <Button
                variant="tertiary"
                type="button"
                onClick={() => openNativeFilePicker(inputRef.current)}
                className={cn(
                  'mt-1.5 flex w-full flex-col items-center rounded-panel border border-dashed border-border px-4 py-8 hover:border-foreground/30 hover:bg-surface-2/60',
                  isDragging && 'border-primary bg-primary/8 hover:bg-primary/8',
                )}
              >
                <span className="mb-3 grid size-12 place-items-center rounded-full bg-surface-2 text-muted-foreground dark:bg-surface-3">
                  <UploadCloud className="size-5" aria-hidden="true" />
                </span>
                <span className="text-body font-semibold text-foreground">{isDragging ? 'Drop to add' : 'Choose files or drop them here'}</span>
                <span className="mt-1 text-caption font-normal text-muted-foreground">
                  Photos or PDFs · up to {constraints.maxBulkDocuments} files · {formatMb(constraints.maxDocumentBytes)} each
                </span>
              </Button>
            </div>
            <Input ref={inputRef} type="file" multiple={!defaultTransactionId} className="hidden"
              accept={buildDocumentAcceptAttribute(constraints.acceptedUploadTypes)}
              onChange={event => {
                const picked = Array.from(event.target.files ?? [])
                event.target.value = ''
                void chooseFiles(picked)
              }} />
          </FormField>
          {selectionNotice && (
            <AlertBanner variant="warning">{selectionNotice}</AlertBanner>
          )}
          {files.length > 0 && <ul aria-label="Files to upload" className="max-h-56 divide-y divide-foreground/10 overflow-y-auto rounded-control bg-surface-2/50 ring-1 ring-border/60 dark:bg-surface-2/70">
            {files.map((file, index) => {
              const tooLarge = file.size > constraints.maxDocumentBytes
              const Icon = file.type.startsWith('image/') ? FileImage : FileText
              return <li key={`${file.name}-${index}`} className={cn('flex items-center gap-3 px-3 py-2', tooLarge && 'bg-destructive/5')}>
                <span className="grid size-9 shrink-0 place-items-center rounded-control bg-surface-2 text-muted-foreground dark:bg-surface-3"><Icon className="size-4" aria-hidden="true" /></span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body font-medium text-foreground">{file.name}</p>
                  <p className={cn('text-caption tabular-nums', tooLarge ? 'text-destructive' : 'text-muted-foreground')}>
                    {formatBytes(file.size)}{tooLarge ? ` · exceeds ${formatMb(constraints.maxDocumentBytes)}` : ''}
                  </p>
                </div>
                <IconButton label={`Remove ${file.name}`} tooltip="Remove" onClick={() => setFiles(current => current.filter((_, itemIndex) => itemIndex !== index))} className="shrink-0 text-muted-foreground hover:text-destructive"><X className="size-4" aria-hidden="true" /></IconButton>
              </li>
            })}
          </ul>}
          <div className="grid gap-3 sm:grid-cols-2">
            <FormField label="Tax year" error={validationErrors.taxYear}>
              <CustomSelect
                value={taxYear}
                onChange={value => {
                  setTaxYear(String(value))
                  setValidationErrors(current => ({ ...current, taxYear: undefined, reliefCategory: undefined }))
                }}
                options={taxYearOptions}
                ariaLabel="Tax year"
                className="w-full"
              />
            </FormField>
            <FormField label="Tax relief category" required error={reliefCategoryError}>
              <CustomSelect
                value={reliefCategory}
                onChange={value => {
                  setReliefCategory(String(value))
                  setValidationErrors(current => ({ ...current, reliefCategory: undefined }))
                }}
                options={[{ value: '', label: categoriesLoading ? 'Loading categories…' : 'Choose tax relief category', disabled: true }, ...reliefCategories.map(category => ({ value: category.id, label: `${category.name} · ${formatCurrencyVal(category.limit, 'MYR')}` }))]}
                ariaLabel="Tax relief category"
                className="w-full"
                required
                invalid={Boolean(reliefCategoryError)}
                disabled={categoriesLoading || reliefCategories.length === 0}
              />
            </FormField>
          </div>
          {!categoriesLoading && reliefCategories.length === 0 && (
            <div className="-mt-2 flex flex-wrap items-center gap-2 text-caption leading-relaxed text-muted-foreground">
              <span>
                {categoryLoadFailed
                  ? 'Tax relief categories could not be loaded. Try again before uploading.'
                  : 'Add a tax relief category in Tax relief → Manage limits before uploading.'}
              </span>
              {categoryLoadFailed && (
                <Button type="button" variant="secondary" size="sm" onClick={() => setCategoryRetryAttempt(value => value + 1)}>
                  Retry
                </Button>
              )}
            </div>
          )}
        </>}
      </div>
    </BottomSheet>
  )
}
