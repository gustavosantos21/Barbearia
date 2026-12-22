export interface Env {
  DB: D1Database
  ENCRYPTION_KEYS: string
  HASH_KEY: string
  SETUP_TOKEN: string
  GOOGLE_SERVICE_ACCOUNT?: string
  /** Entrar com o Google. Sem os dois, o botão não aparece. */
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  /** Lembrete no WhatsApp. Sem os quatro, nada é enviado nem oferecido ao cliente. */
  WHATSAPP_TOKEN?: string
  WHATSAPP_PHONE_ID?: string
  WHATSAPP_APP_SECRET?: string
  WHATSAPP_VERIFY_TOKEN?: string
}

export const MIN = 60_000
export const DAY = 24 * 60 * MIN

export const SHOP = {
  name: 'Barbearia Santos',
  address: 'Rua Joaquim Nabuco, 865, São Cristóvão, São José dos Pinhais, PR',
  phone: '5541998176216',
  timeZone: 'America/Sao_Paulo',
}

export const RULES = {
  slotMin: 15,
  /** Antecedência mínima para o cliente marcar. */
  leadMin: 30,
  /** Até quantos dias à frente dá para marcar. */
  horizonDays: 30,
  /** Até quanto tempo antes o cliente pode cancelar ou remarcar sozinho. */
  changeMin: 120,
  /** Quanto antes do horário o lembrete sai. */
  reminderMin: 24 * 60,
  /** Lembrete atrasado só sai se ainda der tempo de o cliente cancelar pelo site. */
  reminderLastMin: 150,
  maxOpenPerClient: 3,
  sessionDays: 30,
  minimumAge: 16,
}

/** Mude ao alterar o texto de privacidade: fica gravado qual versão a pessoa aceitou. */
export const CONSENT_VERSION = '2026-12-21.2'

/** Horário do Instagram: seg. a sex. 10h às 20h, sáb. 9h às 19h. */
export const DEFAULT_HOURS = [
  ...[1, 2, 3, 4, 5].map((weekday) => ({ weekday, opens: 600, closes: 1200 })),
  { weekday: 6, opens: 540, closes: 1140 },
]
