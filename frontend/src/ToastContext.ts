import { createContext, useContext } from 'react'

export type ToastKind = 'success' | 'error' | 'warning' | 'info' | 'loading'

type ToastContextValue = {
  notify: (kind: ToastKind, message: string) => number
  dismiss: (id: number) => void
}

export const ToastContext = createContext<ToastContextValue | null>(null)

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast must be used inside ToastProvider')
  return context
}
