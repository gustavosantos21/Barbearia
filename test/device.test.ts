import { expect, it } from 'vitest'
import { browserOf } from '../src/lib/device.ts'

const ios = (os: string, rest: string) => `Mozilla/5.0 (iPhone; CPU iPhone OS ${os} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ${rest}`

it('reconhece o navegador do celular para mostrar o caminho certo', () => {
  expect(browserOf(ios('18_7', 'Version/27.1 Mobile/15E148 Safari/604.1'))).toBe('safari27')
  expect(browserOf(ios('18_7', 'Version/26.0 Mobile/15E148 Safari/604.1'))).toBe('safari26')
  expect(browserOf(ios('17_5', 'Version/17.5 Mobile/15E148 Safari/604.1'))).toBe('safari')
  expect(browserOf(ios('18_7', 'CriOS/140.0.0.0 Mobile/15E148 Safari/604.1'))).toBe('chrome')
  expect(browserOf(ios('18_7', 'Mobile/15E148 Instagram 400.0.0'))).toBe('inapp')
  expect(browserOf(ios('18_7', 'FxiOS/140.0 Mobile/15E148 Safari/604.1'))).toBeNull()
  const android = (rest: string) => `Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) ${rest}`
  expect(browserOf(android('Chrome/143.0.0.0 Mobile Safari/537.36'))).toBe('android')
  expect(browserOf(android('SamsungBrowser/29.0 Chrome/136.0.0.0 Mobile Safari/537.36'))).toBe('samsung')
  expect(browserOf(android('Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36 Instagram 400.0.0'))).toBe('inapp-android')
  expect(browserOf(android('Chrome/143.0.0.0 Mobile Safari/537.36 EdgA/143.0'))).toBeNull()
  expect(browserOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0.0.0 Safari/537.36')).toBeNull()
})
