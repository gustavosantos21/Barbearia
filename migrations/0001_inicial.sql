-- Colunas *_enc guardam AES-256-GCM; colunas *_idx guardam HMAC para busca exata.
-- Datas são milissegundos desde 1970 (UTC).

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  role TEXT NOT NULL CHECK (role IN ('client', 'barber', 'admin')),
  name_enc TEXT, email_enc TEXT, phone_enc TEXT, cpf_enc TEXT, birth_enc TEXT,
  email_idx TEXT UNIQUE, phone_idx TEXT, cpf_idx TEXT UNIQUE,
  password_salt TEXT, password_hash TEXT,
  consent_version TEXT, consent_at INTEGER,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);
CREATE INDEX users_phone ON users (phone_idx);
CREATE INDEX users_role ON users (role, created_at);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE password_links (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  expires_at INTEGER NOT NULL
);

CREATE TABLE rate_limits (
  key TEXT PRIMARY KEY,
  resets_at INTEGER NOT NULL,
  hits INTEGER NOT NULL
);

CREATE TABLE barbers (
  id TEXT PRIMARY KEY,
  user_id TEXT UNIQUE REFERENCES users (id),
  display_name TEXT NOT NULL,
  calendar_enc TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE TABLE barber_hours (
  barber_id TEXT NOT NULL REFERENCES barbers (id),
  weekday INTEGER NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  opens INTEGER NOT NULL, closes INTEGER NOT NULL,
  break_start INTEGER, break_end INTEGER,
  PRIMARY KEY (barber_id, weekday)
);

CREATE TABLE time_off (
  id TEXT PRIMARY KEY,
  barber_id TEXT REFERENCES barbers (id), -- NULL fecha a barbearia inteira
  starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL,
  reason TEXT
);
CREATE INDEX time_off_period ON time_off (starts_at, ends_at);

CREATE TABLE services (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('corte', 'barba', 'bigode', 'outro')),
  duration_min INTEGER NOT NULL CHECK (duration_min > 0),
  price_cents INTEGER, -- NULL aparece como "consulte"
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0
);
INSERT INTO services (id, name, kind, duration_min, price_cents, sort) VALUES
  ('corte', 'Corte', 'corte', 45, NULL, 1),
  ('barba', 'Barba', 'barba', 30, NULL, 2),
  ('bigode', 'Bigode', 'bigode', 15, NULL, 3);

CREATE TABLE appointments (
  id TEXT PRIMARY KEY,
  client_id TEXT REFERENCES users (id), -- NULL é encaixe sem cadastro
  guest_enc TEXT,
  barber_id TEXT NOT NULL REFERENCES barbers (id),
  starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('scheduled', 'done', 'no_show', 'cancelled')),
  revision INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL REFERENCES users (id),
  created_at INTEGER NOT NULL,
  closed_by TEXT REFERENCES users (id), closed_at INTEGER,
  list_cents INTEGER, total_cents INTEGER, payment TEXT, note TEXT
);
CREATE INDEX appointments_barber ON appointments (barber_id, starts_at);
CREATE INDEX appointments_client ON appointments (client_id, starts_at);
CREATE INDEX appointments_start ON appointments (starts_at);

-- Serviços reservados (revision 1) e realizados (revision do fechamento).
CREATE TABLE appointment_items (
  appointment_id TEXT NOT NULL REFERENCES appointments (id),
  revision INTEGER NOT NULL,
  phase TEXT NOT NULL CHECK (phase IN ('booked', 'performed')),
  service_id TEXT NOT NULL,
  service_name TEXT NOT NULL,
  duration_min INTEGER NOT NULL,
  price_cents INTEGER,
  PRIMARY KEY (appointment_id, revision, service_id)
);

-- Uma linha por mudança. A chave primária impede duas mudanças simultâneas.
CREATE TABLE appointment_revisions (
  appointment_id TEXT NOT NULL REFERENCES appointments (id),
  revision INTEGER NOT NULL,
  PRIMARY KEY (appointment_id, revision)
);

-- Cada bloco de 15 minutos ocupado. A chave primária impede horário duplicado.
CREATE TABLE slots (
  barber_id TEXT NOT NULL,
  slot_at INTEGER NOT NULL,
  appointment_id TEXT NOT NULL REFERENCES appointments (id),
  PRIMARY KEY (barber_id, slot_at)
);
CREATE INDEX slots_appointment ON slots (appointment_id);

-- Fila do Google Agenda. O estado desejado é lido do agendamento na hora do envio.
CREATE TABLE calendar_jobs (
  appointment_id TEXT NOT NULL REFERENCES appointments (id),
  barber_id TEXT NOT NULL REFERENCES barbers (id),
  version INTEGER NOT NULL DEFAULT 1,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_at INTEGER NOT NULL,
  leased_until INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  PRIMARY KEY (appointment_id, barber_id)
);

-- Auditoria: só aceita inclusão. Cada linha é selada com o selo da anterior.
CREATE TABLE audit_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  actor_id TEXT, actor_role TEXT NOT NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL, entity_id TEXT,
  data TEXT NOT NULL,
  prev_hash TEXT NOT NULL UNIQUE,
  hash TEXT NOT NULL
);
CREATE INDEX audit_entity ON audit_log (entity_id, seq);

CREATE TRIGGER audit_log_no_update BEFORE UPDATE ON audit_log
BEGIN SELECT RAISE(ABORT, 'auditoria nao pode ser alterada'); END;
CREATE TRIGGER audit_log_no_delete BEFORE DELETE ON audit_log
BEGIN SELECT RAISE(ABORT, 'auditoria nao pode ser apagada'); END;
CREATE TRIGGER items_no_update BEFORE UPDATE ON appointment_items
BEGIN SELECT RAISE(ABORT, 'servico prestado nao pode ser alterado'); END;
CREATE TRIGGER items_no_delete BEFORE DELETE ON appointment_items
BEGIN SELECT RAISE(ABORT, 'servico prestado nao pode ser apagado'); END;
CREATE TRIGGER appointments_no_delete BEFORE DELETE ON appointments
BEGIN SELECT RAISE(ABORT, 'agendamento nao pode ser apagado'); END;
