import type { ToastAction, ToastMessage } from '../components/ui/ToastViewport'
import type { AppTab } from '../types'

export function scanReviewAction(
  setActiveTab: (tab: AppTab) => void,
  setAutoOpen: (open: boolean) => void,
  tab: AppTab,
): ToastAction {
  return {
    label: 'Review',
    opensFormOn: tab,
    onAction: () => {
      setActiveTab(tab)
      setAutoOpen(true)
    },
  }
}

/** An offer to review a scan is spent once its form is open, and would only cover that form. */
export const withoutOpenedReviews = (tab: AppTab) => (toasts: ToastMessage[]): ToastMessage[] =>
  toasts.some(toast => toast.action?.opensFormOn === tab)
    ? toasts.filter(toast => toast.action?.opensFormOn !== tab)
    : toasts
