import { Input } from '../ui/Input'
import { Button } from '../ui/Button'
import { CollapsibleBody } from '../ui/CollapsibleBody'
import { MutationStatusAnnouncement } from '../ui/MutationButtonContent'
import { Loader2, Lock, Pencil, Plus, Search, Trash2, X } from 'lucide-react'
import { useEffect, useId, useMemo, useState } from 'react'
import { cn } from '../../lib/utils'
import type { ReactNode } from 'react'
import { useClientPagination } from '../ui/useClientPagination'
import { SETTINGS_LIST_PAGE_SIZE, SettingsListPagination } from './SettingsListPagination'

export interface ManageableNameItem {
  id: string
  name: string
  count?: number | null
}

interface ManageableNameListProps<T extends ManageableNameItem> {
  items: T[]
  duplicateItems?: T[]
  itemLabel: string
  addPlaceholder: string
  addFormTitle?: string
  addFormDescription?: string
  addFormFields?: ReactNode
  /**
   * An extra control for the toolbar row, sitting between search and Add. Consumers own their own
   * filtering; this exists so a filter does not have to be stacked as a separate labelled row
   * above the list, which is what made three unrelated control clusters out of one toolbar.
   */
  filterSlot?: ReactNode
  /** Reset the page when an external filter changes, even if the number of matches stays the same. */
  filterKey?: string
  /** Optional feature-specific empty state shown when there is no active search. */
  emptyState?: ReactNode
  /** Allows a feature to give its rows a little more room without replacing the list primitive. */
  itemClassName?: string | ((item: T) => string)
  listClassName?: string
  /** Lets dense feature rows move their action cluster below the content on narrow phones. */
  stackActionsOnMobile?: boolean
  /** Keeps app-managed rows visible for context without offering user mutations. */
  isItemReadOnly?: (item: T) => boolean
  disabled?: boolean
  isLoading?: boolean
  onAdd: (name: string) => Promise<void> | void
  onAddClick?: () => void
  onDelete: (item: T) => Promise<void> | void
  onEdit?: (item: T) => void
  renderName?: (item: T) => ReactNode
  renderStatus?: (item: T) => ReactNode
  validateName?: (name: string) => string | null
}

export function ManageableNameList<T extends ManageableNameItem>({
  items,
  duplicateItems = items,
  itemLabel,
  addPlaceholder,
  addFormTitle,
  addFormDescription,
  addFormFields,
  filterSlot,
  filterKey,
  emptyState,
  itemClassName,
  listClassName,
  stackActionsOnMobile = false,
  isItemReadOnly,
  disabled = false,
  isLoading = false,
  onAdd,
  onAddClick,
  onDelete,
  onEdit,
  renderName,
  renderStatus,
  validateName,
}: ManageableNameListProps<T>) {
  const [newName, setNewName] = useState('')
  const [search, setSearch] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [emptyError, setEmptyError] = useState(false)
  // Adding is occasional; searching and scanning the list is what this panel is opened for. The
  // add form was permanently expanded above the search box, so the first thing on screen was a
  // form for something the user was usually not doing, and the three controls read as three
  // unrelated blocks rather than one toolbar over one list.
  const [isAddOpen, setIsAddOpen] = useState(false)
  const addInputId = useId()
  const addPanelId = useId()
  const lowerItemLabel = itemLabel.toLowerCase()
  const pluralItemLabel = /[^aeiou]y$/i.test(lowerItemLabel)
    ? `${lowerItemLabel.slice(0, -1)}ies`
    : `${lowerItemLabel}s`
  const trimmedName = newName.trim()
  const duplicate = duplicateItems.some(item => item.name.trim().toLowerCase() === trimmedName.toLowerCase())
  const validationError = trimmedName && !duplicate ? validateName?.(trimmedName) ?? null : null
  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return query ? items.filter(item => item.name.toLowerCase().includes(query)) : items
  }, [items, search])
  const pagination = useClientPagination(filtered.length, SETTINGS_LIST_PAGE_SIZE)
  const { setPage } = pagination
  useEffect(() => { setPage(1) }, [filterKey, setPage])

  const changeSearch = (value: string) => {
    setSearch(value)
    setPage(1)
  }

  const add = async () => {
    if (!trimmedName) {
      setEmptyError(true)
      return
    }
    if (duplicate || validationError || disabled || busyId) return
    setEmptyError(false)
    setBusyId('new')
    try {
      await onAdd(trimmedName)
      setNewName('')
    } finally {
      setBusyId(null)
    }
  }

  // Leaving the panel discards the half-typed name, so the way out and the way in are the same
  // control rather than a second one appearing beside it.
  const toggleAdd = () => {
    setEmptyError(false)
    setIsAddOpen(open => {
      if (open) setNewName('')
      return !open
    })
  }

  return (
    <div className="space-y-3">
      {/* One toolbar: search takes the row and wraps the filter and Add under it when the
          container is too narrow for all three. Padded here, so the list below can run edge to edge
          as a flush grouped list inside its panel. */}
      <div className="flex flex-wrap items-center gap-2 px-4 sm:px-5">
        <label className="group relative block min-w-0 flex-[1_1_12rem]">
          <Search className="pointer-events-none absolute z-10 left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground transition-colors group-focus-within:text-foreground" />
          <Input
            type="text"
            role="searchbox"
            value={search}
            onChange={event => changeSearch(event.target.value)}
            placeholder={`Search ${pluralItemLabel}`}
            aria-label={`Search ${pluralItemLabel}`}
            controlSize="sm"
            className="pl-9 pr-11 lg:pr-9"
          />
          {search && (
            <Button size="icon" variant="tertiary"
              type="button"
              onClick={() => changeSearch('')}
              aria-label={`Clear ${lowerItemLabel} search`}
              className="absolute right-0 top-1/2 -translate-y-1/2 rounded-full text-muted-foreground hover:text-foreground lg:size-9"
            >
              <X className="size-3.5" />
            </Button>
          )}
        </label>

        <div className="flex min-w-0 flex-[1_1_auto] items-center justify-between gap-2">
          {filterSlot ? (
            <div className="min-w-0">{filterSlot}</div>
          ) : <div />}

          <Button
            variant={isAddOpen ? 'secondary' : 'primary'}
            size="sm"
            type="button"
            onClick={onAddClick ?? toggleAdd}
            disabled={disabled}
            aria-expanded={isAddOpen}
            aria-controls={onAddClick ? undefined : addPanelId}
            className="shrink-0 whitespace-nowrap"
          >
            {isAddOpen ? <X className="size-3.5" /> : <Plus className="size-3.5" />}
            {isAddOpen ? 'Cancel' : 'Add'}
          </Button>
        </div>
      </div>

      {!onAddClick && <div id={addPanelId} className="px-4 sm:px-5">
        <CollapsibleBody open={isAddOpen}>
          <div className="space-y-3 rounded-control inset-group p-3">
            {addFormTitle && (
              <div className="space-y-0.5">
                <p className="text-caption font-semibold text-foreground">{addFormTitle}</p>
                {addFormDescription && <p className="text-caption text-muted-foreground">{addFormDescription}</p>}
              </div>
            )}
            {addFormFields}
            <div className="space-y-1.5">
              {addFormTitle && <label htmlFor={addInputId} className="block text-caption font-semibold text-muted-foreground">{itemLabel} name</label>}
              <div className="flex gap-2">
                <Input
                  id={addInputId}
                  type="text"
                  value={newName}
                  onChange={event => {
                    setNewName(event.target.value)
                    if (emptyError) setEmptyError(false)
                  }}
                  onKeyDown={event => { if (event.key === 'Enter') void add() }}
                  placeholder={addPlaceholder}
                  aria-label={`New ${lowerItemLabel} name`}
                  aria-invalid={Boolean(duplicate || validationError || emptyError) || undefined}
                  disabled={disabled}
                  maxLength={40}
                  controlSize="sm"
                  className="min-w-0 flex-1"
                />
                <Button size="icon" variant="tertiary"
                  type="button"
                  onClick={() => void add()}
                  disabled={duplicate || Boolean(validationError) || disabled || busyId !== null}
                  aria-label={`Add ${itemLabel}`}
                  aria-busy={busyId === 'new'}
                  className="shrink-0 rounded-full bg-foreground text-background hover:bg-foreground/90 disabled:bg-surface-3 disabled:text-muted-foreground"
                >
                  {busyId === 'new' ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
                  <MutationStatusAnnouncement state={busyId === 'new' ? 'saving' : null} entityLabel={lowerItemLabel} />
                </Button>
              </div>
            </div>
            {emptyError && <p role="alert" className="text-caption font-medium text-destructive">{itemLabel} name is required.</p>}
            {duplicate && <p className="text-caption font-medium text-destructive">{itemLabel} already exists.</p>}
            {validationError && <p className="text-caption font-medium text-destructive">{validationError}</p>}
          </div>
        </CollapsibleBody>
      </div>}

      <div
        className={cn('divide-y divide-border/60 border-t border-border/60', listClassName)}
        aria-busy={isLoading}
      >
        {isLoading ? (
          <div role="status" className="flex min-h-24 items-center justify-center gap-2 text-caption font-medium text-muted-foreground">
            <Loader2 className="size-4 animate-spin text-accent-ink" />
            Loading…
          </div>
        ) : filtered.length === 0 ? (
          search || !emptyState ? (
            <p className="px-4 py-6 text-center text-caption text-muted-foreground">
              {search ? `No ${pluralItemLabel} match your search.` : `No ${pluralItemLabel} yet.`}
            </p>
          ) : emptyState
        ) : filtered.slice(pagination.start, pagination.end).map(item => {
          const itemReadOnly = isItemReadOnly?.(item) ?? false
          return (
            <div
              key={item.id}
              className={cn(
                'flex min-h-14 justify-between gap-2 py-2 pl-4 pr-2 sm:pl-5 sm:pr-3',
                stackActionsOnMobile ? 'flex-col items-stretch sm:flex-row sm:items-center' : 'items-center',
                typeof itemClassName === 'function' ? itemClassName(item) : itemClassName,
              )}
            >
              <div className="flex min-w-0 flex-1 items-center gap-2">
                {renderName ? renderName(item) : <span className="truncate text-body font-medium text-foreground">{item.name}</span>}
              </div>
              <div className={cn('flex shrink-0 items-center gap-1', stackActionsOnMobile && 'self-end sm:self-auto')}>
                {renderStatus?.(item)}
                {onEdit && !itemReadOnly && (
                  <Button size="icon" variant="tertiary"
                    type="button"
                    disabled={disabled || busyId !== null}
                    onClick={() => onEdit(item)}
                    aria-label={`Edit ${item.name}`}
                    className="shrink-0 rounded-full text-muted-foreground hover:text-foreground lg:size-8"
                  >
                    <Pencil className="size-3.5" />
                  </Button>
                )}
                {itemReadOnly ? (
                  <span
                    role="img"
                    aria-label={`${item.name} is managed by FinancialApp`}
                    title={`${item.name} is managed by FinancialApp`}
                    className="inline-grid size-11 shrink-0 place-items-center text-muted-foreground lg:size-8"
                  >
                    <Lock className="size-3.5" aria-hidden="true" />
                  </span>
                ) : (
                  <Button size="icon" variant="tertiary"
                    type="button"
                    disabled={disabled || busyId !== null}
                    onClick={async () => {
                      setBusyId(item.id)
                      try {
                        await onDelete(item)
                      } finally {
                        setBusyId(null)
                      }
                    }}
                    aria-label={`Delete ${item.name}`}
                    aria-busy={busyId === item.id}
                    className="shrink-0 rounded-full text-muted-foreground hover:text-destructive lg:size-8"
                  >
                    {busyId === item.id ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />}
                    <MutationStatusAnnouncement state={busyId === item.id ? 'deleting' : null} entityLabel={item.name} />
                  </Button>
                )}
              </div>
            </div>
          )
        })}
      </div>
      {!isLoading && <SettingsListPagination label={`${pluralItemLabel[0].toUpperCase()}${pluralItemLabel.slice(1)} pagination`} totalItems={filtered.length} pagination={pagination} />}
    </div>
  )
}
