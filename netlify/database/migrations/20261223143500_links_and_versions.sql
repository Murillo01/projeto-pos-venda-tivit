-- ID sequencial único por cliente/projeto (01, 02, 03...)
ALTER TABLE projects ADD COLUMN IF NOT EXISTS code TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_projects_code ON projects (code) WHERE code IS NOT NULL;

-- Links de uso único e histórico de versões do questionário

CREATE TABLE IF NOT EXISTS questionnaire_links (
  token       TEXT PRIMARY KEY,
  phase_id    TEXT NOT NULL REFERENCES phases(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  used_at     TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_qlinks_phase ON questionnaire_links (phase_id, created_at DESC);

CREATE TABLE IF NOT EXISTS questionnaire_versions (
  id               TEXT PRIMARY KEY,
  phase_id         TEXT NOT NULL REFERENCES phases(id) ON DELETE CASCADE,
  version          INT NOT NULL,
  source           TEXT NOT NULL DEFAULT 'edicao_manual',
  token            TEXT,
  answers          JSONB NOT NULL DEFAULT '{}'::jsonb,
  custom_qs        JSONB NOT NULL DEFAULT '[]'::jsonb,
  shifts_breakdown JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_qversions_phase ON questionnaire_versions (phase_id, version DESC);
