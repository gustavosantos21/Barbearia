-- Club Santos. Preços do Instagram da barbearia (21/12/2026).
CREATE TABLE plans (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  price_cents INTEGER NOT NULL,
  services TEXT NOT NULL, -- lista JSON com os ids dos serviços liberados
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);
INSERT INTO plans (id, name, price_cents, services, sort) VALUES
  ('corte', 'Corte ilimitado', 8990, '["corte"]', 1),
  ('barba', 'Barba ilimitada', 9990, '["barba"]', 2),
  ('completo', 'Corte e barba ilimitado', 15990, '["corte","barba"]', 3);

-- Cada pagamento libera um período. Estar em dia é ter um período valendo, então não há
-- uma situação guardada à parte que possa ficar desatualizada.
CREATE TABLE plan_payments (
  id TEXT PRIMARY KEY,
  client_id TEXT NOT NULL REFERENCES users (id),
  plan_id TEXT NOT NULL REFERENCES plans (id),
  plan_name TEXT NOT NULL, services TEXT NOT NULL, -- o plano como era ao pagar
  amount_cents INTEGER NOT NULL, payment TEXT NOT NULL, note TEXT,
  starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL CHECK (ends_at > starts_at),
  created_by TEXT REFERENCES users (id), -- NULL fica reservado para o pagamento pelo site
  created_at INTEGER NOT NULL,
  voided_by TEXT REFERENCES users (id), voided_at INTEGER, void_note TEXT
);
-- Dois toques no botão não viram dois meses.
CREATE UNIQUE INDEX plan_payments_period ON plan_payments (client_id, starts_at) WHERE voided_at IS NULL;
CREATE INDEX plan_payments_created ON plan_payments (created_at);
CREATE TRIGGER plan_payments_no_delete BEFORE DELETE ON plan_payments
BEGIN SELECT RAISE(ABORT, 'pagamento nao pode ser apagado'); END;

ALTER TABLE appointment_items ADD COLUMN covered INTEGER NOT NULL DEFAULT 0;

-- HMAC do identificador da conta Google.
ALTER TABLE users ADD COLUMN google_idx TEXT;
CREATE UNIQUE INDEX users_google ON users (google_idx);
