import { createContext } from 'react'

export const HighlightNavigationContext = createContext<{ revision: number; onMiss: () => void } | null>(null)
