import type { CategoryBreakdown } from '../types'
import { roundMoney } from './money'

export interface RankedCategory {
  category: string
  amount: number
  /** Share of everything spent, as it is read: a small category is "<1%", never "0%". */
  share: string
  /** Length of its bar, 0-100, against the largest category. */
  barPercent: number
}

const shareLabel = (share: number) => {
  const percent = share * 100
  if (percent > 0 && percent < 1) return '<1%'
  if (percent > 99 && percent < 100) return '>99%'
  return `${Math.round(percent)}%`
}

/** What was spent, largest category first. */
export function rankCategoryOutflow(items: readonly CategoryBreakdown[]): { total: number; rows: RankedCategory[] } {
  const total = roundMoney(items.reduce((sum, item) => sum + item.amount, 0))
  const sorted = [...items].sort((left, right) => right.amount - left.amount)
  const largest = sorted[0]?.amount ?? 0
  return {
    total,
    rows: sorted.map(({ category, amount }) => ({
      category,
      amount,
      share: shareLabel(total > 0 ? amount / total : 0),
      barPercent: largest > 0 ? Math.max(0, amount / largest * 100) : 0,
    })),
  }
}
