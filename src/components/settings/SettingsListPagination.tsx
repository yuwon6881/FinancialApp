import { DataTablePagination } from '../ui/DataTable'
import type { useClientPagination } from '../ui/useClientPagination'

export const SETTINGS_LIST_PAGE_SIZE = 10

interface SettingsListPaginationProps {
  label: string
  totalItems: number
  pagination: ReturnType<typeof useClientPagination>
}

export function SettingsListPagination({ label, totalItems, pagination }: SettingsListPaginationProps) {
  if (pagination.totalPages <= 1) return null

  return (
    <nav aria-label={label} className="border-t border-border/60 px-4 py-3 sm:px-5">
      <DataTablePagination
        currentPage={pagination.page}
        pageSize={pagination.pageSize}
        totalItems={totalItems}
        totalPages={pagination.totalPages}
        onPageChange={pagination.setPage}
        onPageSizeChange={() => undefined}
        showPageSize={false}
        centerOnMobile
      />
    </nav>
  )
}
