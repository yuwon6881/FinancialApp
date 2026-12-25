import { useState } from 'react'
import type { TaxReliefCategoryDefinition, VaultDocument } from '../../../types'
import { BottomSheet } from '../../ui/BottomSheet'
import { Button } from '../../ui/Button'
import { CustomSelect } from '../../ui/CustomSelect'
import { FormField } from '../../ui/FormField'
import { ModalActions } from '../../ui/ModalActions'

interface DocumentMoveSheetProps {
  documents: VaultDocument[]
  reliefCategoriesByTaxYear: Readonly<Record<number, TaxReliefCategoryDefinition[]>>
  onClose: () => void
  onMove: (reliefCategory: TaxReliefCategoryDefinition) => Promise<void>
}

/** Files everything selected under one relief. Reliefs belong to a tax year, so the documents must share one. */
export function DocumentMoveSheet({ documents, reliefCategoriesByTaxYear, onClose, onMove }: DocumentMoveSheetProps) {
  const [reliefId, setReliefId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [isMoving, setIsMoving] = useState(false)
  const years = [...new Set(documents.map(document => document.taxYear))].sort()
  const categories = years.length === 1 ? reliefCategoriesByTaxYear[years[0]] : undefined
  const count = `${documents.length} document${documents.length === 1 ? '' : 's'}`

  const move = async () => {
    const relief = categories?.find(category => category.id === reliefId)
    if (!relief) {
      setError('Choose a tax relief category.')
      return
    }
    setIsMoving(true)
    try {
      await onMove(relief)
    } finally {
      setIsMoving(false)
    }
  }

  return (
    <BottomSheet
      isOpen
      onClose={isMoving ? () => undefined : onClose}
      title={`Move ${count}`}
      maxWidthClassName="max-w-md"
      footer={
        <ModalActions>
          <Button variant="secondary" onClick={onClose} disabled={isMoving}>{years.length === 1 ? 'Cancel' : 'Close'}</Button>
          {years.length === 1 && <Button onClick={() => void move()} loading={isMoving}>Move {count}</Button>}
        </ModalActions>
      }
    >
      {years.length === 1 ? (
        <FormField label="Tax relief category" required error={error ?? undefined}>
          <CustomSelect
            value={reliefId}
            onChange={value => { setReliefId(String(value)); setError(null) }}
            options={[
              { value: '', label: categories ? 'Choose tax relief category' : 'Loading categories…', disabled: true },
              ...(categories ?? []).map(category => ({ value: category.id, label: category.name })),
            ]}
            ariaLabel="Tax relief category to move to"
            disabled={!categories || categories.length === 0}
            invalid={Boolean(error)}
            className="w-full"
          />
        </FormField>
      ) : (
        <p className="text-body text-muted-foreground">
          These are from {years.join(', ')}, and each tax year has its own reliefs. Select documents from one year at a time.
        </p>
      )}
    </BottomSheet>
  )
}
