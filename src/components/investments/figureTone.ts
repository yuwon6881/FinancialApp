/** The colour of a gain or loss. An unknown or flat figure stays plain: nothing is wrong. */
export const figureTone = (value?: number) => value !== undefined && value > 0
  ? 'text-emerald-600 dark:text-emerald-400'
  : value !== undefined && value < 0 ? 'text-red-600 dark:text-red-400' : 'text-foreground'
