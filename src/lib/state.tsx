import { createContext, useCallback, useContext, useEffect, useState, type DependencyList, type ReactNode } from 'react'
import { api, type Shop, type User } from './api'

interface Ctx { user: User | null; ready: boolean; refresh: () => Promise<User | null> }
const UserContext = createContext<Ctx>(null!)
export const useUser = () => useContext(UserContext)

export function UserProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [ready, setReady] = useState(false)
  const refresh = useCallback(async () => {
    const { user } = await api<{ user: User | null }>('/me').catch(() => ({ user: null }))
    setUser(user)
    setReady(true)
    return user
  }, [])
  useEffect(() => { void refresh() }, [refresh])
  return <UserContext value={{ user, ready, refresh }}>{children}</UserContext>
}

export function useLoad<T>(path: string | null, deps: DependencyList = []) {
  const [state, set] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: !!path })
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    if (!path) return set({ loading: false })
    const stop = new AbortController()
    set((s) => ({ data: s.data, loading: true }))
    api<T>(path, { signal: stop.signal })
      .then((data) => set({ data, loading: false }))
      .catch((e) => { if (!stop.signal.aborted) set({ error: e.message, loading: false }) })
    return () => stop.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, turn, ...deps])
  return { ...state, reload: () => setTurn((t) => t + 1) }
}

export const useShop = () => useLoad<Shop>('/public')

/** Executa uma ação mostrando espera e erro. */
export function useAction() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const run = async (fn: () => Promise<unknown>) => {
    if (busy) return
    setBusy(true); setError('')
    try { await fn() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  return { busy, error, run, setError }
}
