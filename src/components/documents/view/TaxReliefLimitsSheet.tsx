import { useRef, useState } from 'react'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import type { TaxReliefCategoryDefinition, TaxReliefSharedCap } from '../../../types'
import { BottomSheet } from '../../ui/BottomSheet'
import { Button } from '../../ui/Button'
import { IconButton } from '../../ui/IconButton'
import { Badge } from '../../ui/Badge'
import { ModalActions } from '../../ui/ModalActions'
import { RowSyncStatus } from '../../ui/RowSyncBadge'
import { focusFirstInvalidField } from '../../ui/formValidation'
import { useAppUi } from '../../../contexts/AppContext'
import { getErrorMessage } from '../../../lib/errors'
import { mapServerErrorToField, type ServerFieldRule } from '../../../lib/formErrors'
import { roundMoney } from '../../../lib/money'
import { MAX_MONEY_AMOUNT } from '../../../lib/moneyLimits'
import { useSyncStatus } from '../../../lib/useOptimisticList'
import { cn } from '../../../lib/utils'
import { sharedCapOf } from '../../../lib/taxReliefTotals'
import { LimitFields, type LimitDraft, type LimitDraftErrors } from './TaxReliefFields'
import { TaxReliefSharedCaps, type SharedCapInput } from './TaxReliefSharedCaps'

type CategoryInput = { name: string; limit: number }

const EMPTY_DRAFT: LimitDraft = { name: '', limit: '' }
const MAX_CATEGORY_NAME_LENGTH = 120
const MAX_CATEGORY_LIMIT = MAX_MONEY_AMOUNT

const SAVE_ERROR_RULES: ServerFieldRule<'name' | 'limit'>[] = [
  { field: 'name', match: ['already exists'], status: 409 },
  { field: 'name', match: ['details are invalid'], status: 400, message: 'Check the category name and limit, then try again.' },
]

const DELETE_ERROR_RULES: ServerFieldRule<'category'>[] = [
  { field: 'category', match: ['before deleting'], status: 409 },
  { field: 'category', match: [], status: 404, message: 'This category has already been removed. Close and reopen to refresh the list.' },
]

/** What can be changed about a year's limits. The page queues each change, so it also works offline. */
export interface TaxReliefEditing {
  onAddCategory: (input: CategoryInput) => Promise<unknown>
  onUpdateCategory: (categoryId: string, input: CategoryInput) => Promise<unknown>
  onDeleteCategory: (categoryId: string) => Promise<unknown>
  /** Limits that several reliefs share. Left out while the server has none to offer. */
  sharedCaps?: TaxReliefSharedCap[]
  onSaveSharedCap?: (capId: string | null, input: SharedCapInput) => Promise<unknown>
  onDeleteSharedCap?: (capId: string) => Promise<unknown>
  activeSyncIds?: ReadonlyArray<string | number>
  deletingId?: string | number | null
}

export interface TaxReliefLimitsSheetProps extends TaxReliefEditing {
  onClose: () => void
  selectedYear: number
  /** Why this year can only be read, or null while it can be changed. */
  readOnlyReason: string | null
  categories: TaxReliefCategoryDefinition[]
  /** Why a relief cannot be deleted yet, for the ones that still hold documents. */
  deleteBlockedById: Map<string, string | null>
  /** The most the year's reliefs allow, shared caps included. */
  totalLimit: number
  currency: string
  money: (value: number) => string
}

/**
 * The reliefs a tax year tracks and the limit of each. One list, one row per relief: a row reads as
 * its name and limit until it is edited in place, and adding a relief is the list's last row rather
 * than a separate form above it.
 */
export function TaxReliefLimitsSheet({
  onClose,
  selectedYear,
  readOnlyReason,
  categories,
  deleteBlockedById,
  totalLimit,
  currency,
  money,
  onAddCategory,
  onUpdateCategory,
  onDeleteCategory,
  sharedCaps,
  onSaveSharedCap,
  onDeleteSharedCap,
  activeSyncIds = [],
  deletingId: activeDeletingId,
}: TaxReliefLimitsSheetProps) {
  // Opened now and then for one edit: the compiler's memo cache would cost every install more than it saves here.
  'use no memo'
  const { showToast } = useAppUi()
  const [editingId, setEditingId] = useState<string | null>(null)
  const [draft, setDraft] = useState<LimitDraft>(EMPTY_DRAFT)
  const [newCategory, setNewCategory] = useState<LimitDraft>(EMPTY_DRAFT)
  const [draftErrors, setDraftErrors] = useState<LimitDraftErrors>({})
  const [newCategoryErrors, setNewCategoryErrors] = useState<LimitDraftErrors>({})
  const [isAdding, setIsAdding] = useState(false)
  const [isAddingBusy, setIsAddingBusy] = useState(false)
  const [savingId, setSavingId] = useState<string | null>(null)
  const [confirmingDeleteId, setConfirmingDeleteId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<{ id: string; message: string } | null>(null)
  const sheetBodyRef = useRef<HTMLDivElement>(null)
  const { isSyncing: isCategorySyncing, isDeleting: isCategoryDeleting } = useSyncStatus(categories, activeSyncIds, activeDeletingId)

  const beginEdit = (category: TaxReliefCategoryDefinition) => {
    setEditingId(category.id)
    setDraft({ name: category.name, limit: String(category.limit) })
    setDraftErrors({})
    setConfirmingDeleteId(null)
    setDeleteError(null)
  }

  const validate = (input: LimitDraft, editingCategoryId?: string): { value: CategoryInput | null; errors: LimitDraftErrors } => {
    const name = input.name.trim()
    const errors: LimitDraftErrors = {}
    if (!name) errors.name = 'Category name is required.'
    else if (name.length > MAX_CATEGORY_NAME_LENGTH) errors.name = `Category names must be ${MAX_CATEGORY_NAME_LENGTH} characters or fewer.`

    const rawLimit = input.limit.trim()
    const limit = roundMoney(Number(rawLimit))
    if (!rawLimit || !Number.isFinite(limit) || limit <= 0) errors.limit = 'Enter a limit greater than zero.'
    else if (limit > MAX_CATEGORY_LIMIT) errors.limit = 'That limit is larger than this tracker supports.'

    if (readOnlyReason) {
      errors.form = readOnlyReason
    }

    const normalizedName = name.toLowerCase()
    if (
      name
      && categories.some(category => category.id !== editingCategoryId && category.name.trim().toLowerCase() === normalizedName)
    ) {
      errors.name = 'A category with this name already exists.'
    }

    return Object.keys(errors).length > 0 ? { value: null, errors } : { value: { name, limit }, errors: {} }
  }

  const saveEdit = async (categoryId: string) => {
    const validation = validate(draft, categoryId)
    if (!validation.value) {
      setDraftErrors(validation.errors)
      focusFirstInvalidField(sheetBodyRef)
      return
    }
    const input = validation.value
    setDraftErrors({})
    setSavingId(categoryId)
    try {
      await onUpdateCategory(categoryId, input)
      setEditingId(null)
    } catch (error) {
      const mapped = mapServerErrorToField(error, SAVE_ERROR_RULES)
      if (mapped) {
        setDraftErrors({ [mapped.field]: mapped.message })
        focusFirstInvalidField(sheetBodyRef)
        return
      }
      showToast(getErrorMessage(error, 'The tax relief category could not be updated.'), 'Tax relief update failed', 'error')
    } finally {
      setSavingId(null)
    }
  }

  const addCategory = async () => {
    const validation = validate(newCategory)
    if (!validation.value) {
      setNewCategoryErrors(validation.errors)
      focusFirstInvalidField(sheetBodyRef)
      return
    }
    const input = validation.value
    setNewCategoryErrors({})
    setIsAddingBusy(true)
    try {
      await onAddCategory(input)
      setNewCategory(EMPTY_DRAFT)
    } catch (error) {
      const mapped = mapServerErrorToField(error, SAVE_ERROR_RULES)
      if (mapped) {
        setNewCategoryErrors({ [mapped.field]: mapped.message })
        focusFirstInvalidField(sheetBodyRef)
        return
      }
      showToast(getErrorMessage(error, 'The tax relief category could not be added.'), 'Tax relief add failed', 'error')
    } finally {
      setIsAddingBusy(false)
    }
  }

  const deleteCategory = async (category: TaxReliefCategoryDefinition) => {
    const blocked = deleteBlockedById.get(category.id) ?? readOnlyReason
    if (blocked) {
      setDeleteError({ id: category.id, message: blocked })
      return
    }
    setDeleteError(null)
    setDeletingId(category.id)
    try {
      await onDeleteCategory(category.id)
      setConfirmingDeleteId(null)
      if (editingId === category.id) setEditingId(null)
    } catch (error) {
      const mapped = mapServerErrorToField(error, DELETE_ERROR_RULES)
      if (mapped) {
        setDeleteError({ id: category.id, message: mapped.message })
        focusFirstInvalidField(sheetBodyRef)
        return
      }
      showToast(getErrorMessage(error, 'The tax relief category could not be deleted.'), 'Tax relief delete failed', 'error')
    } finally {
      setDeletingId(null)
    }
  }

  const closeAdd = () => { setIsAdding(false); setNewCategory(EMPTY_DRAFT); setNewCategoryErrors({}) }

  return (
    <BottomSheet
      isOpen
      onClose={onClose}
      title={`Tax relief limits · YA ${selectedYear}`}
      description={categories.length > 0
        ? `${categories.length} relief${categories.length === 1 ? '' : 's'} · ${money(totalLimit)} in total`
        : 'Add the reliefs you claim and the most each one allows.'}
      maxWidthClassName="max-w-2xl"
      footer={<ModalActions><Button variant="secondary" onClick={onClose}>Done</Button></ModalActions>}
    >
      <div ref={sheetBodyRef}>
        {readOnlyReason && <p className="mb-3 text-caption text-muted-foreground">{readOnlyReason}</p>}
        <ul aria-label={`Tax relief categories for YA ${selectedYear}`} className="divide-y divide-border/60 overflow-hidden rounded-control ring-1 ring-border/60">
          {categories.map(category => {
            const isEditing = editingId === category.id
            const isDraftChanged = isEditing && (
              draft.name.trim() !== category.name ||
              (draft.limit.trim() !== '' && !Number.isNaN(Number(draft.limit)) && Number(draft.limit) !== category.limit)
            )
            const blocked = deleteBlockedById.get(category.id)
            const cap = sharedCapOf(category, sharedCaps ?? [])

            return (
              <li
                key={category.id}
                className={cn('px-3 py-2.5 transition-colors sm:px-4', isEditing && 'bg-surface-2/60 dark:bg-surface-3/40', isDraftChanged && 'ring-2 ring-inset ring-primary/50')}
              >
                {isEditing ? (
                  <div className="grid gap-3 py-1 sm:grid-cols-2">
                    <LimitFields
                      draft={draft}
                      errors={draftErrors}
                      currency={currency}
                      onChange={(field, value) => {
                        setDraft(current => ({ ...current, [field]: value }))
                        setDraftErrors(current => ({ ...current, [field]: undefined }))
                      }}
                    />
                    <div className="flex items-center justify-end gap-2 sm:col-span-2">
                      {isDraftChanged && (
                        <span className="mr-auto flex items-center gap-1.5 text-caption font-semibold text-accent-ink">
                          <span className="inline-block size-1.5 rounded-full bg-primary" aria-hidden="true" />
                          Unsaved changes
                        </span>
                      )}
                      <Button variant="tertiary" size="sm" onClick={() => setEditingId(null)} aria-label="Close category editor">Cancel</Button>
                      <Button size="sm" onClick={() => void saveEdit(category.id)} loading={savingId === category.id}>Save</Button>
                    </div>
                  </div>
                ) : confirmingDeleteId === category.id ? (
                  <div className="space-y-2 py-0.5">
                    <p className="text-body text-foreground">
                      Delete <span className="font-semibold">{category.name}</span> from YA {selectedYear}?
                    </p>
                    <p className="text-caption text-muted-foreground">
                      Later years that carry their limits forward from YA {selectedYear} lose it too. Earlier years keep it.
                    </p>
                    {(deleteError?.id === category.id ? deleteError.message : blocked) && (
                      <p role="alert" className="text-caption font-semibold text-destructive">
                        {deleteError?.id === category.id ? deleteError.message : blocked}
                      </p>
                    )}
                    <div className="flex items-center justify-end gap-2">
                      <Button variant="tertiary" size="sm" className="shrink-0 whitespace-nowrap" onClick={() => { setConfirmingDeleteId(null); setDeleteError(null) }}>Cancel</Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        className="shrink-0 whitespace-nowrap"
                        onClick={() => void deleteCategory(category)}
                        disabled={deletingId === category.id || Boolean(blocked)}
                        title={blocked ?? undefined}
                      >
                        <Trash2 className="size-3.5 shrink-0" aria-hidden="true" /> Delete
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex min-w-0 items-center gap-2">
                        <p className="truncate text-body font-medium text-foreground">{category.name}</p>
                        {category.isInherited && <Badge className="shrink-0">{category.inheritedFromYear ? `From YA ${category.inheritedFromYear}` : 'Default'}</Badge>}
                        <RowSyncStatus
                          entityLabel="tax relief category"
                          isDeleting={isCategoryDeleting(category.id)}
                          isSyncing={isCategorySyncing(category.id)}
                          isPending={category.isPendingSync && !isCategorySyncing(category.id)}
                        />
                      </div>
                      <p className="mt-0.5 text-caption text-muted-foreground tabular-nums">Up to {money(category.limit)}{cap && ` · shares ${cap.name}`}</p>
                    </div>
                    {!readOnlyReason && <div className="flex shrink-0 items-center gap-0.5">
                      <Button variant="tertiary" size="sm" onClick={() => beginEdit(category)} className="text-muted-foreground hover:text-foreground">
                        <Pencil className="size-3.5" aria-hidden="true" /> Edit
                      </Button>
                      <IconButton
                        label={`Delete ${category.name}`}
                        onClick={() => { setEditingId(null); setDeleteError(null); setConfirmingDeleteId(category.id) }}
                        className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-4" aria-hidden="true" />
                      </IconButton>
                    </div>}
                  </div>
                )}
              </li>
            )
          })}

          {!readOnlyReason && <li className={cn('px-3 py-2.5 sm:px-4', isAdding && 'bg-primary/5')}>
            {isAdding ? (
              <div className="grid gap-3 py-1 sm:grid-cols-2">
                <LimitFields
                  draft={newCategory}
                  errors={newCategoryErrors}
                  currency={currency}
                  autoFocus
                  onChange={(field, value) => {
                    setNewCategory(current => ({ ...current, [field]: value }))
                    setNewCategoryErrors(current => ({ ...current, [field]: undefined }))
                  }}
                />
                <div className="flex items-center justify-end gap-2 sm:col-span-2">
                  <Button variant="tertiary" size="sm" className="shrink-0 whitespace-nowrap" onClick={closeAdd} aria-label="Close add category form">Cancel</Button>
                  <Button size="sm" className="shrink-0 whitespace-nowrap" onClick={() => void addCategory()} loading={isAddingBusy}>Add</Button>
                </div>
              </div>
            ) : (
              <Button variant="tertiary" size="sm" onClick={() => setIsAdding(true)} className="-ml-2 text-accent-ink">
                <Plus className="size-4" aria-hidden="true" /> Add category
              </Button>
            )}
          </li>}
        </ul>
        {sharedCaps && onSaveSharedCap && onDeleteSharedCap && (
          <TaxReliefSharedCaps
            caps={sharedCaps}
            onSave={onSaveSharedCap}
            onDelete={onDeleteSharedCap}
            activeSyncIds={activeSyncIds}
            deletingId={activeDeletingId}
            categories={categories}
            selectedYear={selectedYear}
            isReadOnly={Boolean(readOnlyReason)}
            currency={currency}
            money={money}
          />
        )}
      </div>
    </BottomSheet>
  )
}
