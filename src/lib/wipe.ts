import { useLayoutEffect } from 'react'
import { flushSync } from 'react-dom'

export type Tone = 'paper' | 'ink' | 'gold'

/** Troca de tela: a nova sobe por cima da antiga, que recua. Sem suporte ou com movimento reduzido, troca direto. */
export function wipe(change: () => void, back = false) {
  if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return change()
  document.documentElement.dataset.way = back ? 'back' : 'next'
  document.startViewTransition(() => flushSync(change))
}

/** Cor de fundo da tela. Volta ao claro quando a tela sai. */
export function useTone(tone: Tone) {
  useLayoutEffect(() => {
    document.documentElement.dataset.tone = tone
    return () => { document.documentElement.dataset.tone = 'paper' }
  }, [tone])
}
