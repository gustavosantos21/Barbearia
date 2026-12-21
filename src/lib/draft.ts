/** O que o cliente já escolheu. Sobrevive à ida até o cadastro e volta. */
export interface Draft { services: string[]; barber: string; at: number | null }
const KEY = 'agendamento'

export function readDraft(): Draft {
  try {
    const d = JSON.parse(sessionStorage.getItem(KEY) ?? '')
    if (Array.isArray(d.services)) return d
  } catch { /* começa vazio */ }
  return { services: [], barber: 'any', at: null }
}
export const saveDraft = (d: Draft) => sessionStorage.setItem(KEY, JSON.stringify(d))
export const clearDraft = () => sessionStorage.removeItem(KEY)
