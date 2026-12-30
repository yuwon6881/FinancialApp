import { SegmentedChoice, type SegmentedChoiceOption } from '../ui/SegmentedChoice'

interface ReportSegmentedProps<T extends string> {
  value: T
  onChange: (value: T) => void
  options: readonly SegmentedChoiceOption<T>[]
  /** Names the group, e.g. "Breakdown range". */
  label: string
  className?: string
}

/** The range and mode switches on Insights: each one re-draws the same chart, so a toggle group. */
export function ReportSegmented<T extends string>(props: ReportSegmentedProps<T>) {
  return <SegmentedChoice {...props} />
}
