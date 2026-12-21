/** Onde a pessoa está: o caminho até "Adicionar à Tela de Início" muda conforme o navegador e a versão do Safari. */
export type Browser = 'safari27' | 'safari26' | 'safari' | 'chrome' | 'inapp'

/** `null` fora do iPhone, ou num navegador que não sabemos explicar. */
export function browserOf(ua: string): Browser | null {
  if (!/iPhone|iPod/.test(ua)) return null
  if (/Instagram|FBAN|FBAV/.test(ua)) return 'inapp'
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
