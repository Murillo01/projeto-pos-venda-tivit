-- Torna a fase POC opcional por projeto (padrão: apenas Projeto)
ALTER TABLE projects
  ADD COLUMN IF NOT EXISTS has_poc BOOLEAN NOT NULL DEFAULT FALSE;

-- Migra fases 'poc' existentes que possuem dados para 'final' (Projeto), preservando phase_id e links/versões
DELETE FROM phases f_empty
WHERE f_empty.kind = 'final'
  AND f_empty.demand = ''
  AND NOT EXISTS (SELECT 1 FROM phase_components c WHERE c.phase_id = f_empty.id)
  AND NOT EXISTS (SELECT 1 FROM read_points r WHERE r.phase_id = f_empty.id)
  AND NOT EXISTS (SELECT 1 FROM attachments a WHERE a.phase_id = f_empty.id)
  AND NOT EXISTS (SELECT 1 FROM comments cm WHERE cm.phase_id = f_empty.id)
  AND NOT EXISTS (SELECT 1 FROM questionnaire_links ql WHERE ql.phase_id = f_empty.id)
  AND NOT EXISTS (SELECT 1 FROM questionnaire_versions qv WHERE qv.phase_id = f_empty.id)
  AND EXISTS (SELECT 1 FROM phases p_poc WHERE p_poc.project_id = f_empty.project_id AND p_poc.kind = 'poc');

UPDATE phases p_poc
SET kind = 'final'
WHERE p_poc.kind = 'poc'
  AND NOT EXISTS (SELECT 1 FROM phases p_fin WHERE p_fin.project_id = p_poc.project_id AND p_fin.kind = 'final');
