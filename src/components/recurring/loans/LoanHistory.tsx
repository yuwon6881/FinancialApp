import { useState, type ReactNode } from 'react'
import type { LoanPaymentSplit } from '../../../types'
import { CustomSelect } from '../../ui/CustomSelect'
import { DataTablePagination } from '../../ui/DataTable'
import { useClientPagination } from '../../ui/useClientPagination'

export function LoanHistory({ payments, money, children }: {
  money: (value: number) => ReactNode
  payments: LoanPaymentSplit[]
  children: (rows: LoanPaymentSplit[]) => ReactNode
}) {
  const [selected, setSelected] = useState('all')
  const yearOf = (row: LoanPaymentSplit) => (row.paidDate ?? row.occurrenceDate).slice(0, 4)
  const years = [...new Set(payments.map(yearOf))].sort().reverse()
  const year = years.includes(selected) ? selected : 'all'
  const rows = year === 'all' ? payments : payments.filter(row => yearOf(row) === year)
  const pages = useClientPagination(rows.length, 24)
  return (
    <div className="space-y-3">
      {years.length > 1 && (
        <CustomSelect ariaLabel="Payment year" value={year} className="w-full sm:w-48"
          options={[{ value: 'all', label: 'All years' }, ...years.map(value => ({ value, label: value }))]}
          onChange={value => { setSelected(value); pages.setPage(1) }} />
      )}
      {year !== 'all' && (
        <p className="text-label tabular-nums">
          Paid {money(rows.reduce((sum, row) => sum + row.payment, 0))}
          {rows.every(row => !row.isSettlement && row.interest != null && row.principal != null) && <>
            {' · Interest '}{money(rows.reduce((sum, row) => sum + row.interest!, 0))}
            {' · Principal '}{money(rows.reduce((sum, row) => sum + row.principal!, 0))}
          </>}
        </p>
      )}
      {rows.some(row => row.isSettlement) && (
        <p className="text-caption text-muted-foreground">The settlement closes the loan. Its interest and principal breakdown was not recorded.</p>
      )}
      {children(rows.slice(pages.start, pages.end))}
      {pages.totalPages > 1 && (
        <DataTablePagination centerOnMobile currentPage={pages.page} pageSize={pages.pageSize}
          totalItems={rows.length} totalPages={pages.totalPages} showPageSize={false}
          onPageChange={pages.setPage} onPageSizeChange={() => undefined} />
      )}
    </div>
  )
}
