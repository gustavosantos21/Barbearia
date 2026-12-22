import { expect, it } from 'vitest'
import { lapsed } from '../src/lib/format.ts'

const DAY = 864e5
const period = (from: number, to: number) => ({ name: 'Corte ilimitado', services: ['corte'], starts_at: from * DAY, ends_at: to * DAY })

it('avisa só quando a última assinatura não alcança a data do corte', () => {
  expect(lapsed([], 50 * DAY)).toBeNull()
  expect(lapsed([period(40, 70)], 50 * DAY)).toBeNull()
  expect(lapsed([period(40, 70), period(10, 40)], 69 * DAY)).toBeNull()
  expect(lapsed([period(40, 70), period(10, 40)], 70 * DAY)?.ends_at).toBe(70 * DAY)
  expect(lapsed([period(60, 90)], 50 * DAY)).toBeNull() // já pago, começa depois
  expect(lapsed([period(10, 40)], 131 * DAY)).toBeNull() // parou faz tempo
})
