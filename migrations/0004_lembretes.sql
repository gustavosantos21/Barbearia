-- Quando a pessoa autorizou o lembrete no WhatsApp. NULL é não.
ALTER TABLE users ADD COLUMN reminders_at INTEGER;

-- Um lembrete por horário marcado. Remarcar cria outra linha, e a antiga deixa de valer.
CREATE TABLE reminders (
  appointment_id TEXT NOT NULL REFERENCES appointments (id),
  starts_at INTEGER NOT NULL,
  next_at INTEGER NOT NULL, -- quando enviar ou tentar de novo
  status TEXT NOT NULL DEFAULT 'waiting'
    CHECK (status IN ('waiting', 'skipped', 'sent', 'delivered', 'read', 'failed')),
  message_idx TEXT UNIQUE, -- HMAC: o código da mensagem no WhatsApp contém o celular
  error TEXT,
  PRIMARY KEY (appointment_id, starts_at)
);
CREATE INDEX reminders_queue ON reminders (next_at) WHERE status = 'waiting';

INSERT INTO reminders (appointment_id, starts_at, next_at)
  SELECT id, starts_at, starts_at - 86400000 FROM appointments
  WHERE status = 'scheduled' AND client_id IS NOT NULL AND starts_at - 86400000 > unixepoch() * 1000;
