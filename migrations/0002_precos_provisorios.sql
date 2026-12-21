-- Valores FICTÍCIOS para testar o site. O painel avisa enquanto houver algum:
-- salvar o serviço em Serviços confirma o preço e a duração e tira a marca.
ALTER TABLE services ADD COLUMN provisional INTEGER NOT NULL DEFAULT 0;
UPDATE services SET price_cents = 4500, provisional = 1 WHERE id = 'corte' AND price_cents IS NULL;
UPDATE services SET price_cents = 3500, provisional = 1 WHERE id = 'barba' AND price_cents IS NULL;
UPDATE services SET price_cents = 1500, provisional = 1 WHERE id = 'bigode' AND price_cents IS NULL;
