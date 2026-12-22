-- Estrutura inicial do Sistema Pós-Venda RFID

CREATE TABLE IF NOT EXISTS projects (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  logo        TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS phases (
  id          TEXT PRIMARY KEY,
  project_id  TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('poc', 'final')),
  demand      TEXT NOT NULL DEFAULT '',
  reqs        JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (project_id, kind)
);

CREATE TABLE IF NOT EXISTS questionnaire_responses (
  phase_id    TEXT PRIMARY KEY REFERENCES phases(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'enviado', 'respondido')),
  raw_payload JSONB,
  answers     JSONB NOT NULL DEFAULT '{}'::jsonb,
  custom_qs   JSONB NOT NULL DEFAULT '[]'::jsonb,
  sent_at     TIMESTAMPTZ,
  answered_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_questionnaire_answers_gin ON questionnaire_responses USING GIN (answers);

CREATE TABLE IF NOT EXISTS phase_components (
  id          TEXT PRIMARY KEY,
  phase_id    TEXT NOT NULL REFERENCES phases(id) ON DELETE CASCADE,
  category    TEXT NOT NULL DEFAULT '',
  name        TEXT NOT NULL,
  qty         INT NOT NULL DEFAULT 1 CHECK (qty > 0),
  area        TEXT NOT NULL DEFAULT '',
  supplier    TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  position    INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS read_points (
  id          TEXT PRIMARY KEY,
  phase_id    TEXT NOT NULL REFERENCES phases(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  environment TEXT NOT NULL DEFAULT '',
  flow        TEXT NOT NULL DEFAULT '',
  direction   TEXT NOT NULL DEFAULT 'Entrada e saída',
  infra       JSONB NOT NULL DEFAULT '[]'::jsonb,
  note        TEXT NOT NULL DEFAULT '',
  position    INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS demos (
  phase_id    TEXT PRIMARY KEY REFERENCES phases(id) ON DELETE CASCADE,
  status      TEXT NOT NULL DEFAULT 'planejada' CHECK (status IN ('planejada', 'andamento', 'realizada')),
  date        TEXT NOT NULL DEFAULT '',
  site        TEXT NOT NULL DEFAULT '',
  objective   TEXT NOT NULL DEFAULT '',
  result      TEXT NOT NULL DEFAULT '',
  steps       JSONB NOT NULL DEFAULT '[]'::jsonb
);

CREATE TABLE IF NOT EXISTS attachments (
  id          TEXT PRIMARY KEY,
  phase_id    TEXT NOT NULL REFERENCES phases(id) ON DELETE CASCADE,
  kind        TEXT NOT NULL CHECK (kind IN ('image', 'file')),
  name        TEXT NOT NULL,
  mime        TEXT NOT NULL DEFAULT '',
  size_bytes  BIGINT NOT NULL DEFAULT 0,
  data_url    TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS comments (
  id          TEXT PRIMARY KEY,
  phase_id    TEXT NOT NULL REFERENCES phases(id) ON DELETE CASCADE,
  author      TEXT NOT NULL,
  text        TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
