-- Adiciona coluna estruturada para turnos e quantidade de funcionários por turno
ALTER TABLE questionnaire_responses
  ADD COLUMN IF NOT EXISTS shifts_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb;
