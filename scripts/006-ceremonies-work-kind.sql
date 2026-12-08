-- 0.28.0 — a ceremony names the kind of work it holds (jgwill/medicine-wheel#198).
-- `type` stays the ceremony's form; `work_kind` is a name from ontology-core's WORK_KINDS.
ALTER TABLE ceremonies ADD COLUMN IF NOT EXISTS work_kind TEXT;
CREATE INDEX IF NOT EXISTS idx_ceremonies_work_kind ON ceremonies(work_kind);
