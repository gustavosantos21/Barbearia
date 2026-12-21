/** Onde a pessoa está: o caminho até o atalho muda conforme o celular, o navegador e a versão dele. */
export type Browser = 'safari27' | 'safari26' | 'safari' | 'chrome' | 'inapp' | 'android' | 'samsung' | 'inapp-android'

/** `null` fora do celular, ou num navegador que não sabemos explicar. */
export function browserOf(ua: string): Browser | null {
  const inapp = /Instagram|FBAN|FBAV/.test(ua)
  if (/Android/.test(ua)) {
    if (inapp) return 'inapp-android'
    if (/SamsungBrowser/.test(ua)) return 'samsung'
    return /Chrome\/[\d.]+ Mobile/.test(ua) && !/EdgA|OPR|; wv\)/.test(ua) ? 'android' : null
  }
  if (!/iPhone|iPod/.test(ua)) return null
  if (inapp) return 'inapp'
  if (/CriOS/.test(ua)) return 'chrome'
  // O número do iOS vem congelado no Safari novo. O que acompanha a versão é o Version/.
  const version = Number(/Version\/(\d+)[\d.]* .*Safari/.exec(ua)?.[1])
  return !version ? null : version >= 27 ? 'safari27' : version === 26 ? 'safari26' : 'safari'
}

/** Já abriu pelo atalho, sem a barra do navegador. */
export const fromIcon = () => matchMedia('(display-mode: standalone)').matches

const KEY = 'atalho'
/** Só lembra que o tutorial já foi mostrado. Se o aparelho não deixar guardar, não insiste. */
export const wasShown = () => { try { return !!localStorage.getItem(KEY) } catch { return true } }
export const markShown = () => { try { localStorage.setItem(KEY, '1') } catch { /* sem armazenamento */ } }

/** No Android o próprio navegador pode oferecer a instalação. O aviso dele chega cedo e fica guardado aqui. */
interface InstallEvent extends Event { prompt: () => Promise<unknown> }
let install: InstallEvent | null = null
const waiting = new Set<() => void>()
const setInstall = (e: InstallEvent | null) => { install = e; waiting.forEach((f) => f()) }
export function listenInstall() {
  if (!/Android/.test(navigator.userAgent)) return
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); setInstall(e as InstallEvent) })
  addEventListener('appinstalled', () => { markShown(); setInstall(null) })
}
export const installReady = () => !!install
export const onInstallChange = (f: () => void) => { waiting.add(f); return () => { waiting.delete(f) } }
/** O navegador só deixa usar cada aviso uma vez. */
export async function askInstall() {
  const e = install
  setInstall(null)
  await e?.prompt()
}
